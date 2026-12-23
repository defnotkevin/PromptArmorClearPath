import unittest
from unittest.mock import patch, Mock
from fastapi import HTTPException, Response
from backend.app.api import auth


class PortalTest(unittest.TestCase):
    def test_cognito_role_boundary(self):
        provider = Mock()
        provider.initiate_auth.return_value = {
            "AuthenticationResult": {"AccessToken": "example"}
        }
        user = {"login": "marketing", "role": "Marketing", "id": "test-id"}
        with patch.multiple(
            auth, client_id="client", cloud=True, cognito=provider, engine=Mock()
        ), patch.object(auth, "rows", return_value=[user]):
            auth.engine.begin.return_value = __import__("contextlib").nullcontext(None)
            body = dict(login="marketing", password="example", portal="reviewer")
            with self.assertRaises(HTTPException) as denied:
                auth.login(body, Response())
            self.assertEqual(denied.exception.status_code, 403)
            response = Response()
            auth.login({**body, "portal": "submitter"}, response)
            provider.initiate_auth.assert_called_with(
                AuthFlow="USER_PASSWORD_AUTH",
                ClientId="client",
                AuthParameters={"USERNAME": "marketing", "PASSWORD": "example"},
            )
            self.assertIn("HttpOnly", response.headers["set-cookie"])
            self.assertIn("Secure", response.headers["set-cookie"])
            self.assertNotIn("example", response.headers["set-cookie"])
