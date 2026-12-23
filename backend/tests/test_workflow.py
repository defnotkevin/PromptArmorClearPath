"""Exercise the complete API against a disposable local database."""
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import sqlalchemy as db
from fastapi.testclient import TestClient
from PIL import Image

from backend.app import main as cp
from backend.app.api import auth, dashboard, policies, reviews, submissions
from backend.app.models.database import get, runs, versions
from backend.app.processing.screening import deterministic, products, render
from backend.app.workers.scans import finish


class Workflow(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        engine = db.create_engine("sqlite:///" + str(Path(self.temp.name) / "test.db"))
        self.files = {}
        for module in (cp, auth, submissions, dashboard, reviews, policies):
            override = patch.object(module, "engine", engine)
            override.start()
            self.addCleanup(override.stop)
        for module, field, value in [
            (auth, "client_id", None),
            (auth, "cloud", False),
            (submissions, "putfile", self.files.__setitem__),
            (submissions, "readfile", self.files.__getitem__),
        ]:
            override = patch.object(module, field, value)
            override.start()
            self.addCleanup(override.stop)
        cp.meta.create_all(engine)
        with engine.begin() as c:
            cp.seed(c)
        self.m = self.client("marketing")
        self.a = self.client("affiliate")
        self.r = self.client("reviewer")
        self.manager = self.client("manager")
        self.owner = self.m.get("/state").json()["me"]["id"]

    def client(self, name):
        c = TestClient(cp.app, headers={"X-ClearPath": "1"})
        self.assertEqual(c.post("/login", json=dict(login=name)).status_code, 200)
        return c

    def submit(self, **kw):
        data = dict(
            contact_id=self.owner,
            submitter_id=self.owner,
            product=products[0],
            states=["CA"],
            channels=["SMS"],
            launch="2027-03-03",
            campaign="Campaign",
            copy="Guaranteed approval",
        )
        data.update(kw)
        files = []
        for ext in ["PNG", "PDF"]:
            buf = io.BytesIO()
            Image.new("RGB", (300, 100), "white").save(buf, format=ext)
            files.append(("files", ("banner." + ext.lower(), buf.getvalue())))
        res = self.m.post("/submit", data={"payload": json.dumps(data)}, files=files)
        self.assertEqual(res.status_code, 200, res.text)
        s = res.json()
        with cp.engine.begin() as c:
            run = get(c, runs, s["run"])
            v = get(c, versions, s["version"])
            finish(c, run, s, deterministic(v, run["rules"]), "Manual")
        return s

    def test_revision(self):
        s = self.submit()
        item = "/item/" + s["id"]
        path = "/review/" + s["id"]
        self.assertEqual(self.a.get(item).status_code, 403)
        ver = self.r.get(item).json()["versions"][0]
        f = ver["files"][0]
        self.assertEqual(self.a.get("/file/" + f["id"]).status_code, 403)
        self.assertEqual(
            self.m.get("/file/" + f["id"] + "?page=0").headers["content-type"],
            "image/jpeg",
        )
        self.assertEqual(ver["scans"][0]["findings"][0]["code"], "CP-101")
        review = dict(
            version=s["version"],
            run=s["run"],
            decision="Changes requested",
            summary="",
            comments=[
                dict(id="x", text="Internal only", private=True),
                dict(id="y", text="Revise claim", offset=0, quote="Guaranteed"),
            ],
            actions={},
        )
        self.assertEqual(self.m.post(path, json=review).status_code, 403)
        self.assertEqual(self.r.post(path, json=review).status_code, 422)
        review["summary"] = "Please revise"
        self.assertEqual(
            self.r.post(path, json={**review, "decision": "Draft"}).status_code, 200
        )
        self.assertNotIn("Please revise", self.m.get(item).text)
        self.assertEqual(self.r.post(path, json=review).status_code, 200)
        self.assertNotIn("Internal only", self.m.get(item).text)
        self.assertIn("Revise claim", self.m.get(item).text)
        s2 = self.submit(id=s["id"], version=s["version"], copy="Please apply")
        self.assertEqual(s2["number"], 2)
        self.assertEqual(self.r.post(path, json=review).status_code, 409)
        approval = dict(
            version=s2["version"],
            run=s2["run"],
            decision="Approved",
            summary="Checked",
            comments=[],
            actions={},
        )
        self.assertEqual(self.r.post(path, json=approval).status_code, 422)
        self.assertEqual(
            self.r.post(path, json={**approval, "manual": True}).status_code, 200
        )
        self.assertEqual(
            self.m.get(item).json()["versions"][0]["copy"], "Guaranteed approval"
        )

    def test_rule_edit(self):
        s = self.submit()
        rule = self.manager.get("/state").json()["rules"][0]
        rule["keyword"] = "new phrase"
        self.assertEqual(self.r.post("/rule", json=rule).status_code, 403)
        self.assertEqual(self.manager.post("/rule", json=rule).json()["version"], 2)
        self.assertEqual(self.manager.post("/rule", json=rule).status_code, 409)
        self.assertEqual(
            self.r.get("/item/" + s["id"]).json()["versions"][0]["scans"][0]["rules"][
                0
            ]["version"],
            1,
        )

    def test_bad_files(self):
        with self.assertRaises(Exception):
            render(b"<script>", "png")

    def test_missing_csrf_header(self):
        self.assertEqual(TestClient(cp.app).post("/logout").status_code, 403)


if __name__ == "__main__":
    unittest.main()
