import time

import jwt
from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
    Response,
)

from backend.app.core.config import check, client_id, cloud, cognito, engine, secret
from backend.app.models.database import get, rows, users

router = APIRouter()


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


@router.post("/login")
def login(body: dict, response: Response):
    name = body["login"].lower().strip()
    if client_id:
        try:
            cognito.initiate_auth(
                AuthFlow="USER_PASSWORD_AUTH",
                ClientId=client_id,
                AuthParameters={"USERNAME": name, "PASSWORD": body["password"]},
            )["AuthenticationResult"]
        except Exception:
            raise HTTPException(401, "Check your username and password")
    with engine.begin() as c:
        u = next((u for u in rows(c, users) if u["login"] == name), None)
    check(u)
    if body.get("portal"):
        check(
            ("reviewer" if staff(u) else "submitter") == body["portal"],
            "This account belongs to the other portal",
            403,
        )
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


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie("cp")
