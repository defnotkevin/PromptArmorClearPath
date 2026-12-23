"""The real OpenAI SDK with a local mock transport. No account or network is needed."""
import json
import unittest
from unittest.mock import patch

import httpx
from openai import OpenAI

from backend.app.processing import screening as p


class ModelContract(unittest.TestCase):
    def setUp(self):
        self.v = dict(
            copy="Guaranteed approval",
            product=p.products[0],
            channels=["SMS"],
            launch="2027-01-02",
            states=["CA"],
        )
        self.rules = p.seed_rules()[:1]
        self.tool = "lookup_policies"
        self.calls = 0

    def respond(self, request):
        self.calls += 1
        data = json.loads(request.content)
        if self.calls == 1:
            self.assertEqual(len(data["tools"]), 1)
            self.assertEqual(data["tools"][0]["function"]["name"], "lookup_policies")
            self.assertFalse(data["parallel_tool_calls"])
            self.assertEqual(data["messages"][1]["content"][-1]["type"], "image_url")
            msg = dict(
                role="assistant",
                content=None,
                tool_calls=[
                    dict(
                        id="call_1",
                        type="function",
                        function=dict(name=self.tool, arguments="{}"),
                    )
                ],
            )
            reason = "tool_calls"
        else:
            self.assertNotIn("tools", data)
            self.assertEqual(
                json.loads(data["messages"][-1]["content"])[0]["code"], "CP-101"
            )
            ok = dict(
                code="CP-101",
                quote="Guaranteed",
                source="Copy",
                reason="Review",
                revision="Qualify",
            )
            issues = [
                ok,
                {**ok, "code": "FAKE"},
                {**ok, "quote": "Invented"},
                {**ok, "source": "File 2 page 1"},
            ]
            msg = dict(
                role="assistant", content=json.dumps(dict(issues=issues, unreadable=[]))
            )
            reason = "stop"
        return httpx.Response(
            200,
            json=dict(
                id="completion",
                created=1,
                object="chat.completion",
                model="test",
                choices=[dict(index=0, message=msg, finish_reason=reason)],
            ),
        )

    def run_model(self):
        with httpx.Client(transport=httpx.MockTransport(self.respond)) as http:
            client = OpenAI(api_key="unit-test", http_client=http)
            with patch.object(p, "OpenAI", return_value=client):
                return p.analyze(self.v, self.rules, {"File 1 page 1": b"fake image"})

    def test_only_valid_citations_survive(self):
        findings, incomplete = self.run_model()
        self.assertTrue(incomplete)
        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0]["quote"], "Guaranteed")

    def test_unknown_tool_denied(self):
        self.tool = "approve"
        with self.assertRaises(ValueError):
            self.run_model()
        self.assertEqual(self.calls, 1)

    def test_state_scope_and_dates(self):
        r = next(r for r in p.seed_rules() if r["scope"] == "CA")
        self.assertTrue(p.applicable(r, self.v))
        self.assertFalse(p.applicable(r, {**self.v, "states": ["NY"]}))
        self.assertFalse(p.applicable({**r, "end": "2025-01-01"}, self.v))
