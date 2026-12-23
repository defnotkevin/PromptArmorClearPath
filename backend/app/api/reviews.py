from fastapi import (
    APIRouter,
)

from backend.app.api.auth import U, staff
from backend.app.core.config import check, engine
from backend.app.models.database import (
    add,
    attachments,
    drafts,
    get,
    log,
    reviews,
    runs,
    save,
    subs,
    users,
    versions,
)
from backend.app.processing.screening import (
    now,
    uid,
)
from backend.app.schemas.contracts import Review
from backend.app.workers.scans import startscan

router = APIRouter()


@router.post("/review/{id}")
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


@router.post("/action/{id}")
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
