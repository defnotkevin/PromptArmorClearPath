from backend.app.core.config import check
import sqlalchemy as db

from backend.app.processing.screening import (
    now,
    uid,
)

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
