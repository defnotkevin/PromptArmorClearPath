import hashlib
import json
from datetime import date, datetime, timedelta, timezone

from backend.app.core.config import check
from backend.app.models.database import (
    add,
    attachments,
    campaigns,
    get,
    log,
    reviews,
    rows,
    rules,
    runs,
    subs,
    users,
    versions,
)
from backend.app.processing.screening import (
    channels,
    deterministic,
    now,
    products,
    seed_rules,
    states,
    uid,
)
from backend.app.workers.scans import finish, startscan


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
