import base64
import hashlib
import re
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import (
    FastAPI,
    Request,
)
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.app.api import auth, dashboard, policies, reviews, submissions
from backend.app.core.config import client_id, engine
from backend.app.models.database import meta
from backend.app.services.submissions import seed
from backend.app.workers.scans import work


@asynccontextmanager
async def lifespan(app):
    meta.create_all(engine)
    with engine.begin() as c:
        seed(c)
    threading.Thread(target=work, daemon=True).start()
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
for group in (auth, dashboard, submissions, reviews, policies):
    app.include_router(group.router)

# Hash Next's fixed hydration scripts instead of allowing arbitrary inline JS.
out = Path(__file__).resolve().parents[2] / "frontend/out"
page = out / "index.html"
scripts = (
    re.findall(r"<script[^>]*>(.*?)</script>", page.read_text(), re.S)
    if page.exists()
    else []
)
hashes = " ".join(
    "'sha256-" + base64.b64encode(hashlib.sha256(s.encode()).digest()).decode() + "'"
    for s in scripts
    if s
)


@app.middleware("http")
async def security(req: Request, call_next):
    if req.method != "GET" and req.headers.get("x-clearpath") != "1":
        return JSONResponse({"detail": "Invalid request"}, 403)
    if int(req.headers.get("content-length", "0")) > 22000000:
        return JSONResponse({"detail": "Upload exceeds 20 MB"}, 413)
    res = await call_next(req)
    res.headers.update(
        {
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "script-src 'self' "
            + hashes
            + "; default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        }
    )
    return res


@app.get("/")
def home():
    return FileResponse(page)


@app.get("/health")
def health():
    return {"ok": True, "local": not bool(client_id)}


if out.is_dir():
    app.mount("/", StaticFiles(directory=out), name="frontend")
