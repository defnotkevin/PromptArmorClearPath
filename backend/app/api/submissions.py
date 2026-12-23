import hashlib
import json
import secrets
from pathlib import Path

from fastapi import (
    APIRouter,
    File,
    Form,
    HTTPException,
    Response,
    UploadFile,
)

from backend.app.api.auth import U, staff, visible
from backend.app.core.config import check, engine
from backend.app.models.database import (
    add,
    attachments,
    campaigns,
    drafts,
    get,
    log,
    reviews,
    rows,
    runs,
    subs,
    users,
    versions,
)
from backend.app.processing.screening import (
    render,
    uid,
)
from backend.app.schemas.contracts import Content
from backend.app.services.storage import putfile, readfile
from backend.app.services.submissions import newversion, valid

router = APIRouter()


@router.post("/form-draft")
def form_draft(b: dict, u=U):
    check(len(json.dumps(b)) < 150000, "Draft too long", 422)
    key = "form-" + u["id"]
    with engine.begin() as c:
        c.execute(drafts.delete().where(drafts.c.id == key))
        if b:
            add(c, drafts, dict(id=key, author_id=u["id"], payload=b))
    return True


@router.post("/submit")
def submit(payload: str = Form(), files: list[UploadFile] = File(default=[]), u=U):
    try:
        b = json.loads(payload)
        x = Content.model_validate(b)
    except Exception:
        raise HTTPException(422, "Check the form fields")
    valid(x)
    with engine.begin() as c:
        owner = get(c, users, b["submitter_id"])
        check(not staff(owner), "Select a marketing or affiliate submitter", 422)
        check(staff(u) or owner == u)
        contact = get(c, users, b["contact_id"])
        check(contact["org"] == "ClearPath")
        fileset = []
        if b.get("id"):
            s = get(c, subs, b["id"], True)
            check(
                s["submitter_id"] == u["id"] == owner["id"]
                and s["contact_id"] == contact["id"]
            )
            check(
                s["status"] in ["Changes requested", "Approved"]
                and b.get("version") == s["version"],
                "Refresh to see the current version",
                409,
            )
            fileset = [
                a
                for a in rows(c, attachments, version_id=s["version"])
                if a["id"] in b.get("keep", [])
            ]
        else:
            if b.get("campaign_id"):
                camp = get(c, campaigns, b["campaign_id"])
                check(camp["owner"] == owner["id"])
            else:
                title = b.get("campaign", "").strip()
                check(0 < len(title) <= 100, "Enter campaign name", 422)
                camp = add(c, campaigns, dict(id=uid(), owner=owner["id"], name=title))
            s = add(
                c,
                subs,
                dict(
                    id=uid(),
                    ref="SUB-" + secrets.token_hex(4).upper(),
                    campaign=camp["name"],
                    campaign_id=camp["id"],
                    number=0,
                    reviewer="",
                    submitter_id=owner["id"],
                    name=owner["name"],
                    email=owner["email"],
                    type=owner["role"],
                    org=owner["org"],
                    contact_id=contact["id"],
                    contact=contact["name"],
                    contactEmail=contact["email"],
                ),
            )
        check(len(fileset) + len(files) <= 5, "Maximum 5 attachments", 422)
        for f in files:
            data = f.file.read(8000001)
            check(0 < len(data) <= 8000000, "Maximum 8 MB per file", 422)
            ext = f.filename.rsplit(".", 1)[-1].lower()
            try:
                pages = render(data, ext)
            except Exception:
                raise HTTPException(
                    422, "Use a readable PDF (max 8 pages), PNG or JPEG (max 16 MP)"
                )
            key = uid()
            putfile(key, data)
            for p, raw in enumerate(pages):
                putfile(key + "-" + str(p), raw)
            fileset.append(
                dict(
                    name=Path(f.filename).name[:128],
                    blob=key,
                    pages=len(pages),
                    size=len(data),
                    digest=hashlib.sha256(data).hexdigest(),
                )
            )
        check(sum(a["pages"] for a in fileset) <= 12, "Maximum 12 total pages", 422)
        check(x.copy_text.strip() or fileset, "Add copy or files", 422)
        newversion(c, s, x.model_dump(mode="json", by_alias=True), fileset)
        if not b.get("id"):
            c.execute(drafts.delete().where(drafts.c.id == "form-" + u["id"]))
        log(c, u, "Submitted version " + str(s["number"]), s)
        return s


@router.get("/file/{id}")
def download(id: str, page: int = -1, u=U):
    with engine.begin() as c:
        a = get(c, attachments, id)
        visible(u, get(c, subs, get(c, versions, a["version_id"])["submission_id"]))
        if page == -1:
            return Response(
                readfile(a["blob"]),
                media_type="application/octet-stream",
                headers={"Content-Disposition": "attachment"},
            )
        check(0 <= page < a["pages"])
        return Response(readfile(a["blob"] + "-" + str(page)), media_type="image/jpeg")


@router.get("/item/{id}")
def detail(id: str, u=U):
    with engine.begin() as c:
        s = get(c, subs, id)
        visible(u, s)
        vs = sorted(rows(c, versions, submission_id=id), key=lambda v: v["number"])
        for v in vs:
            v["files"] = sorted(
                rows(c, attachments, version_id=v["id"]), key=lambda a: a["position"]
            )
            v["reviews"] = sorted(
                rows(c, reviews, version_id=v["id"]), key=lambda a: a["at"]
            )
            if staff(u):
                v["scans"] = sorted(
                    rows(c, runs, version_id=v["id"]), key=lambda a: a["at"]
                )
                v["draft"] = next(
                    iter(rows(c, drafts, author_id=u["id"], id=u["id"] + v["id"])), {}
                )
            else:
                v["reviews"] = [r for r in v["reviews"] if r["decision"] != "Escalated"]
                for r in v["reviews"]:
                    r.pop("actions", None)
                    r["comments"] = [m for m in r["comments"] if not m["private"]]
        return dict(s=s, versions=vs)
