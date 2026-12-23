from processing import (
    uid,
    now,
    states,
    products,
    channels,
    levels,
    seed_rules,
    applicable,
    priority,
    analyze,
    deterministic,
    render,
)
from datetime import date, datetime, timezone
from typing import Literal
from pydantic import BaseModel, Field
import os, threading, json
import boto3, jwt, hashlib, time, secrets, logging
from pathlib import Path
import sqlalchemy as db
from fastapi import (
    FastAPI,
    HTTPException,
    Request,
    Response,
    Depends,
    UploadFile,
    File,
    Form,
)
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from contextlib import asynccontextmanager
from datetime import timedelta


cloud = bool(os.getenv("POOL"))
if not cloud and Path(".env").exists():
    for line in Path(".env").read_text().splitlines():
        if line.startswith(("OPENAI_API_KEY=", "MODEL=")):
            k, val = line.split("=", 1)
            os.environ.setdefault(k, val.strip().strip('"').strip("'"))
secret = os.environ["SESSION_SECRET"] if cloud else secrets.token_hex(32)
if cloud:
    cognito = boto3.client("cognito-idp")
    s3 = boto3.client("s3")
    url = db.URL.create(
        "postgresql+psycopg",
        username="cpadmin",
        password=os.environ["DB_PASSWORD"],
        host=os.environ["DB_HOST"],
        database="clearpath",
        query={"sslmode": "require"},
    )
else:
    url = os.getenv("DATABASE_URL", "sqlite:///clearpath.db")
engine = db.create_engine(url, pool_pre_ping=True)
meta = db.MetaData()


def table(name, **refs):
    return db.Table(
        name,
        meta,
        db.Column("id", db.String, primary_key=True),
        *[
            db.Column(
                k, db.String, db.ForeignKey(t + ".id"), nullable=False, index=True
            )
            for k, t in refs.items()
        ],
        db.Column("data", db.JSON, nullable=False),
    )


users = table("users")
campaigns = table("campaigns")
subs = table(
    "submissions", submitter_id="users", campaign_id="campaigns", contact_id="users"
)
versions = table("versions", submission_id="submissions")
attachments = table("attachments", version_id="versions")
rules = table("rules")
runs = table("runs", version_id="versions")
reviews = table("reviews", version_id="versions", author_id="users")
events = table("events")
drafts = table("drafts", author_id="users")


def check(condition, msg="Access denied", status=403):
    if not condition:
        raise HTTPException(status, msg)


def rows(c, t, **filters):
    return list(c.execute(db.select(t.c.data).filter_by(**filters)).scalars())


def get(c, t, id, lock=False):
    q = db.select(t.c.data).where(t.c.id == id)
    x = c.scalar(q.with_for_update() if lock else q)
    check(x is not None, "Record not found", 404)
    return x


def add(c, t, x):
    c.execute(t.insert().values(data=x, **{k: x[k] for k in t.c.keys() if k != "data"}))
    return x


def save(c, t, x):
    c.execute(t.update().where(t.c.id == x["id"]).values(data=x))


def log(c, u, action, s=None, private=False):
    add(
        c,
        events,
        dict(
            id=uid(),
            at=now(),
            actor=u["name"] if u else "System",
            action=action,
            submission=(s or {}).get("id"),
            version=(s or {}).get("number"),
            private=private,
        ),
    )


def putfile(key, raw):
    if cloud:
        s3.put_object(Bucket=os.environ["BUCKET"], Key="uploads/" + key, Body=raw)
    else:
        path = Path(os.getenv("UPLOADS", ".deploy/uploads"))
        path.mkdir(parents=True, exist_ok=True)
        (path / key).write_bytes(raw)


def readfile(key):
    return (
        s3.get_object(Bucket=os.environ["BUCKET"], Key="uploads/" + key)["Body"].read()
        if cloud
        else (Path(os.getenv("UPLOADS", ".deploy/uploads")) / key).read_bytes()
    )


def startscan(c, s, v, live=False):
    run = add(
        c,
        runs,
        dict(
            id=uid(),
            version_id=v["id"],
            at=now(),
            state="Queued",
            live=live,
            rules=[r for r in rows(c, rules) if applicable(r, v)],
            findings=[],
        ),
    )
    s.update(run=run["id"], processing="Queued", risk="Unassessed", findings=0)
    save(c, subs, s)


def finish(c, r, s, findings, status):
    risk = max(
        [f["severity"] for f in findings]
        or ["Low" if status == "Complete" else "Unassessed"],
        key=levels.index,
    )
    r.update(state=status, findings=findings, ended=now(), risk=risk)
    save(c, runs, r)
    if s["run"] == r["id"]:
        s.update(processing=status, risk=risk, findings=len(findings))
        save(c, subs, s)
        log(c, None, "Screening • " + status, s)


def work():
    while True:
        time.sleep(1)
        try:
            with engine.begin() as c:
                q = (
                    db.select(runs.c.data)
                    .where(runs.c.data["state"].as_string().in_(["Queued", "Running"]))
                    .with_for_update(skip_locked=True)
                )
                r = next(
                    (
                        x
                        for x in c.execute(q).scalars()
                        if x["state"] == "Queued" or time.time() - x["started"] > 300
                    ),
                    None,
                )
                if not r:
                    continue
                v = get(c, versions, r["version_id"])
                r.update(state="Running", started=time.time())
                save(c, runs, r)
                files = rows(c, attachments, version_id=v["id"])
            found = deterministic(v, r["rules"])
            status = "Keywords only • AI key missing"
            if not r.get("live"):
                status = "Keywords only • manual check"
            elif os.getenv("OPENAI_API_KEY"):
                try:
                    images = {
                        f"File {i+1} page {p+1}": readfile(a["blob"] + "-" + str(p))
                        for i, a in enumerate(
                            sorted(files, key=lambda x: x["position"])
                        )
                        for p in range(a["pages"])
                    }
                    extra, partial = analyze(v, r["rules"], images)
                    for f in extra:
                        if not any(
                            (x["code"], x["quote"], x["source"])
                            == (f["code"], f["quote"], f["source"])
                            for x in found
                        ):
                            found.append(f)
                    status = "Partial • inspect manually" if partial else "Complete"
                except Exception as e:
                    status = "AI failed • " + type(e).__name__
            with engine.begin() as c:
                finish(c, r, get(c, subs, v["submission_id"], True), found, status)
        except Exception:
            logging.exception("Worker failure")
            time.sleep(5)


def newversion(c, s, data, files):
    s.update(
        number=s["number"] + 1,
        status="Pending review",
        queued=now(),
        version=uid(),
        **{k: data[k] for k in ["product", "launch", "channels", "states"]},
    )
    v = add(
        c,
        versions,
        dict(
            **data,
            id=s["version"],
            submission_id=s["id"],
            at=now(),
            number=s["number"],
            digest=hashlib.sha256(
                (
                    json.dumps(data, sort_keys=True)
                    + "".join(f["digest"] for f in files)
                ).encode()
            ).hexdigest(),
        ),
    )
    for i, f in enumerate(files):
        add(c, attachments, {**f, "id": uid(), "position": i, "version_id": v["id"]})
    startscan(c, s, v, data.get("live", False))
    return v


def seed(c):
    if rows(c, users):
        return
    for login, name, role, org in [
        ("reviewer", "Avery Chen", "Reviewer", "ClearPath"),
        ("manager", "Jordan Blake", "Manager", "ClearPath"),
        ("marketing", "Maya Patel", "Marketing", "ClearPath"),
        ("affiliate", "Noah Reed", "Affiliate", "Northstar Media"),
    ]:
        add(
            c,
            users,
            dict(
                id=uid(),
                login=login,
                name=name,
                role=role,
                org=org,
                email=login
                + "@"
                + ("northstar" if login == "affiliate" else "clearpath")
                + ".example",
            ),
        )
    for r in seed_rules():
        add(c, rules, r)
    people = sorted(
        rows(c, users),
        key=lambda p: ["reviewer", "manager", "marketing", "affiliate"].index(
            p["login"]
        ),
    )
    for i, (title, copy) in enumerate(
        [
            (
                "Summer rate drop",
                "Get guaranteed approval and zero fees on a personal loan. Apply today.",
            ),
            (
                "Everyday rewards",
                "Earn rewards on eligible purchases. Limited time only.",
            ),
            (
                "First home journey",
                "Check your mortgage prequalification options. Prequalification does not guarantee final approval.",
            ),
            ("Fresh start loans", "Personal loan rates as low as 4.9%. Apply today."),
            (
                "Travel essentials",
                "Get instant approval for a travel card with no fees.",
            ),
            (
                "Homebuyer guide",
                "Learn how mortgage prequalification works before you shop.",
            ),
            (
                "Holiday refinance",
                "Explore your personal loan options. Conditions apply.",
            ),
            (
                "Cashback launch",
                "Get the best rates with a credit card designed for you.",
            ),
            (
                "Keys to tomorrow",
                "Check if you prequalify for a mortgage. Final approval is separate.",
            ),
        ]
    ):
        owner = next(
            p
            for p in people
            if p["login"] == ("marketing" if i % 2 == 0 else "affiliate")
        )
        camp = add(c, campaigns, dict(id=uid(), name=title, owner=owner["id"]))
        s = add(
            c,
            subs,
            dict(
                id=uid(),
                ref=f"SUB-{1001+i}",
                number=0,
                campaign_id=camp["id"],
                campaign=title,
                submitter_id=owner["id"],
                contact_id=people[2]["id"],
                reviewer="",
                name=owner["name"],
                email=owner["email"],
                org=owner["org"],
                type=owner["role"],
                contact=people[2]["name"],
                contactEmail=people[2]["email"],
            ),
        )
        v = newversion(
            c,
            s,
            dict(
                copy=copy,
                product=products[i % 3],
                launch=str(date.today() + timedelta(days=i * 2 + 1)),
                channels=[channels[i % len(channels)]],
                states=[states[i + 2], "TX"],
                context="Sample submission",
            ),
            [],
        )
        s["queued"] = (
            datetime.now(timezone.utc) - timedelta(hours=i * 7 + 2)
        ).isoformat()
        s["status"] = [
            "Pending review",
            "In review",
            "Approved",
            "Pending review",
            "Pending review",
            "In review",
            "Approved",
            "Changes requested",
            "Pending review",
        ][i]
        if s["status"] != "Pending review":
            s["reviewer"] = people[0]["id"]
        run = get(c, runs, s["run"])
        log(c, owner, "Submitted sample", s)
        finish(c, run, s, deterministic(v, run["rules"]), "Sample • keywords")
        if s["status"] in ["Approved", "Changes requested"]:
            add(
                c,
                reviews,
                dict(
                    id=uid(),
                    version_id=v["id"],
                    author_id=people[0]["id"],
                    author=people[0]["name"],
                    decision=s["status"],
                    summary="Approved for selected distribution."
                    if i != 7
                    else "Please substantiate the comparison or remove “best rates”.",
                    comments=[],
                    actions={},
                    at=now(),
                    run=s["run"],
                ),
            )
            log(c, people[0], s["status"], s)


@asynccontextmanager
async def lifespan(app):
    meta.create_all(engine)
    with engine.begin() as c:
        seed(c)
    threading.Thread(target=work, daemon=True).start()
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/static", StaticFiles(directory="static"), name="static")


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
            "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        }
    )
    return res


@app.get("/")
def home():
    return FileResponse("static/index.html")


@app.get("/health")
def health():
    return {"ok": True, "local": not cloud}


def user(req: Request):
    try:
        ident = jwt.decode(req.cookies.get("cp", ""), secret, algorithms=["HS256"])[
            "sub"
        ]
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Sign in to continue")
    with engine.begin() as c:
        return get(c, users, ident)


U = Depends(user)


def staff(u):
    return u["role"] in ["Reviewer", "Manager"]


def visible(u, s):
    check(staff(u) or s["submitter_id"] == u["id"])


@app.post("/login")
def login(body: dict, response: Response):
    name = body["login"].lower().strip()
    if cloud:
        try:
            cognito.initiate_auth(
                AuthFlow="USER_PASSWORD_AUTH",
                ClientId=os.environ["CLIENT"],
                AuthParameters={"USERNAME": name, "PASSWORD": body["password"]},
            )["AuthenticationResult"]
        except Exception:
            raise HTTPException(401, "Check your username and password")
    with engine.begin() as c:
        u = next((u for u in rows(c, users) if u["login"] == name), None)
    check(u)
    response.set_cookie(
        "cp",
        jwt.encode(
            dict(sub=u["id"], exp=int(time.time()) + 14400), secret, algorithm="HS256"
        ),
        httponly=True,
        secure=cloud,
        samesite="strict",
        max_age=14400,
    )
    return True


@app.post("/logout")
def logout(response: Response):
    response.delete_cookie("cp")


def metrics(c):
    decisions = rows(c, reviews)
    actions = [v for r in decisions for v in r["actions"].values()]
    dismissed = sum(x.startswith("Dismiss: ") for x in actions)
    accepted = actions.count("Accepted")
    rule_counts = {}
    for scan in rows(c, runs):
        for finding in scan["findings"]:
            key = finding["code"]
            rule_counts[key] = rule_counts.get(key, 0) + 1
    return dict(
        accepted=accepted,
        dismissed=dismissed,
        common=sorted(rule_counts.items(), key=lambda t: -t[1])[:6],
    )


@app.get("/state")
def state(u=U):
    with engine.begin() as c:
        items = rows(c, subs, **({} if staff(u) else {"submitter_id": u["id"]}))
        for s in items:
            s["priority"] = priority(s)
            s["waiting"] = (
                round(
                    (
                        datetime.now(timezone.utc) - datetime.fromisoformat(s["queued"])
                    ).total_seconds()
                    / 3600,
                    1,
                )
                if s["status"] not in ["Approved", "Changes requested"]
                else 0
            )
            s.setdefault("findings", 0)
        return dict(
            metrics=metrics(c) if staff(u) else {},
            me=u,
            intakeDraft=next(
                iter(rows(c, drafts, author_id=u["id"], id="form-" + u["id"])), {}
            ).get("payload"),
            people=[
                p
                for p in rows(c, users)
                if staff(u) or p["org"] == "ClearPath" or p == u
            ],
            items=items,
            products=products,
            channels=channels,
            states=states,
            ai=bool(os.getenv("OPENAI_API_KEY")),
            rules=rows(c, rules) if staff(u) else [],
            events=sorted(
                [
                    e
                    for e in rows(c, events)
                    if staff(u)
                    or (
                        not e["private"] and e["submission"] in [s["id"] for s in items]
                    )
                ],
                key=lambda e: e["at"],
                reverse=True,
            ),
        )


@app.post("/form-draft")
def form_draft(b: dict, u=U):
    check(len(json.dumps(b)) < 150000, "Draft too long", 422)
    key = "form-" + u["id"]
    with engine.begin() as c:
        c.execute(drafts.delete().where(drafts.c.id == key))
        if b:
            add(c, drafts, dict(id=key, author_id=u["id"], payload=b))
    return True


class Content(BaseModel):
    copy_text: str = Field(alias="copy", max_length=20000)
    product: str
    channels: list[str]
    states: list[str]
    launch: date
    live: bool = False
    context: str = Field(default="", max_length=2000)
    title: str = Field(default="", max_length=120)
    end: str = ""
    response: str = Field(default="", max_length=2000)


def valid(x):
    check(
        x.product in products
        and x.states
        and set(x.states) <= set(states)
        and x.channels
        and set(x.channels) <= set(channels),
        "Select product, states and channels",
        422,
    )
    check(not x.end or x.end >= x.launch.isoformat(), "End date is before launch", 422)


@app.post("/submit")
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


@app.get("/file/{id}")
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


@app.get("/item/{id}")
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


class Note(BaseModel):
    id: str
    text: str = Field(min_length=1, max_length=2000)
    quote: str = ""
    offset: int = -1
    file: str = ""
    private: bool = False
    required: bool = False
    finding: str = ""


class Review(BaseModel):
    version: str
    run: str
    decision: Literal["Approved", "Changes requested", "Escalated", "Draft"]
    summary: str = Field(max_length=4000)
    comments: list[Note]
    actions: dict[str, str]
    manual: bool = False
    proposed: str = "Changes requested"


@app.post("/review/{id}")
def review(id: str, b: Review, u=U):
    check(staff(u))
    with engine.begin() as c:
        s = get(c, subs, id, True)
        check(s["submitter_id"] != u["id"], "Self review is disabled")
        check(
            s["version"] == b.version
            and s["run"] == b.run
            and s["status"] in ["Pending review", "In review", "Escalated"],
            "Review has changed. Refresh the page.",
            409,
        )
        check(
            (not s["reviewer"] or s["reviewer"] == u["id"] or u["role"] == "Manager")
            and (s["status"] != "Escalated" or u["role"] == "Manager"),
            "Assigned to another reviewer",
        )
        v = get(c, versions, b.version)
        for m in b.comments:
            if m.file:
                check(get(c, attachments, m.file)["version_id"] == b.version)
            if m.quote:
                check(
                    m.offset >= 0
                    and v["copy"][m.offset : m.offset + len(m.quote)] == m.quote,
                    "Highlight has changed",
                    422,
                )
        key = u["id"] + b.version
        c.execute(drafts.delete().where(drafts.c.id == key))
        if b.decision == "Approved":
            check(
                not any(a == "Accepted" for a in b.actions.values()),
                "Resolve accepted findings before approval",
                422,
            )
        record = dict(
            **b.model_dump(),
            version_id=b.version,
            author_id=u["id"],
            author=u["name"],
            at=now(),
        )
        s["reviewer"] = u["id"]
        if b.decision == "Draft":
            add(c, drafts, dict(**record, id=key))
            if s["status"] != "Escalated":
                s["status"] = "In review"
        else:
            check(b.summary.strip(), "Explain your decision", 422)
            check(s["processing"] != "Queued", "Wait for processing to finish", 409)
            run = get(c, runs, b.run)
            if b.decision == "Approved":
                check(
                    b.manual or run["state"] == "Complete",
                    "Confirm manual review for incomplete scans",
                    422,
                )
                check(
                    all(
                        b.actions.get(f["id"], "").startswith("Dismiss: ")
                        and b.actions[f["id"]][9:].strip()
                        for f in run["findings"]
                    ),
                    "Dismiss each finding with a reason before approval",
                    422,
                )
                check(
                    not any(m.required and not m.private for m in b.comments),
                    "Resolve required changes before approving",
                    422,
                )
            s["status"] = b.decision
            if b.decision == "Escalated":
                s["reviewer"] = ""
            add(c, reviews, dict(**record, id=uid()))
        save(c, subs, s)
        log(
            c,
            u,
            "Review draft saved" if b.decision == "Draft" else b.decision,
            s,
            b.decision in ["Draft", "Escalated"],
        )
        return s


@app.post("/action/{id}")
def action(id: str, b: dict, u=U):
    check(staff(u))
    with engine.begin() as c:
        s = get(c, subs, id, True)
        check(
            s["status"] not in ["Approved", "Changes requested"], "Review closed", 409
        )
        if "assign" in b:
            check(
                u["role"] == "Manager"
                or (
                    b["assign"] == u["id"]
                    and not s["reviewer"]
                    and s["status"] != "Escalated"
                )
            )
            p = get(c, users, b["assign"])
            check(
                staff(p)
                and p["id"] != s["submitter_id"]
                and (s["status"] != "Escalated" or p["role"] == "Manager")
            )
            s.update(reviewer=p["id"], status="In review")
            save(c, subs, s)
            log(c, u, "Assigned to " + p["name"], s)
        else:
            check(s["processing"] != "Queued", "Already scanning", 409)
            startscan(c, s, get(c, versions, s["version"]), b.get("live") is True)
            log(c, u, "New scan requested", s)
        return s


class Rule(BaseModel):
    id: str = ""
    code: str = Field(pattern="^[A-Z0-9-]{2,25}$")
    keyword: str = Field(max_length=300)
    policy: str = Field(min_length=5, max_length=1500)
    suggestion: str = Field(min_length=2, max_length=500)
    severity: str
    scope: str
    channel: str
    product: str
    enabled: bool
    start: date
    end: str = ""
    version: int = 0


@app.post("/rule")
def rule(b: Rule, u=U):
    check(u["role"] == "Manager")
    check(
        b.scope in ["Federal", "Internal", *states]
        and b.product in ["All", *products]
        and b.channel in ["All", *channels]
        and b.severity in levels[1:]
    )
    with engine.begin() as c:
        check(
            not b.end or b.end >= b.start.isoformat(),
            "Expiration before effective date",
            422,
        )
        if b.id:
            old = get(c, rules, b.id, True)
            check(
                old["version"] == b.version and old["code"] == b.code,
                "Rule changed. Refresh first.",
                409,
            )
        else:
            check(
                not any(r["code"] == b.code for r in rows(c, rules)), "Code in use", 409
            )
        r = {
            **b.model_dump(mode="json"),
            "id": b.id or uid(),
            "version": b.version + 1,
            "updated": now(),
        }
        (save if b.id else add)(c, rules, r)
        log(c, u, "Updated " + b.code + " • v" + str(r["version"]), private=True)
        return r
