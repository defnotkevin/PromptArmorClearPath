from fastapi import (
    APIRouter,
)

from backend.app.api.auth import U
from backend.app.core.config import check, engine
from backend.app.models.database import add, get, log, rows, rules, save
from backend.app.processing.screening import (
    channels,
    levels,
    now,
    products,
    states,
    uid,
)
from backend.app.schemas.contracts import Rule

router = APIRouter()


@router.post("/rule")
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
