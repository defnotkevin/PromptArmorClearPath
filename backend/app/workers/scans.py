import logging
import os
import time

import sqlalchemy as db

from backend.app.core.config import engine
from backend.app.models.database import (
    add,
    attachments,
    get,
    log,
    rows,
    rules,
    runs,
    save,
    subs,
    versions,
)
from backend.app.processing.screening import (
    analyze,
    applicable,
    deterministic,
    levels,
    now,
    uid,
)
from backend.app.services.storage import readfile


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
