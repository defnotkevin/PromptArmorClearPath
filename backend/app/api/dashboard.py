import os
from datetime import datetime, timezone

from fastapi import (
    APIRouter,
)

from backend.app.api.auth import U, staff
from backend.app.core.config import engine
from backend.app.models.database import drafts, events, rows, rules, subs, users
from backend.app.processing.screening import (
    channels,
    priority,
    products,
    states,
)
from backend.app.services.submissions import metrics

router = APIRouter()


@router.get("/state")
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
