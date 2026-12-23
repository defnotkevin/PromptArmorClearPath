import os
import secrets
from pathlib import Path

import boto3
import sqlalchemy as db
from fastapi import (
    HTTPException,
)

cloud = bool(os.getenv("POOL"))
if not cloud and Path(".env").exists():
    for line in Path(".env").read_text().splitlines():
        if line.startswith(
            ("OPENAI_API_KEY=", "MODEL=", "COGNITO_CLIENT_ID=", "AWS_DEFAULT_REGION=")
        ):
            k, val = line.split("=", 1)
            os.environ.setdefault(k, val.strip().strip('"').strip("'"))
secret = os.environ["SESSION_SECRET"] if cloud else secrets.token_hex(32)
client_id = os.getenv("CLIENT") if cloud else os.getenv("COGNITO_CLIENT_ID")
if cloud and not client_id:
    raise RuntimeError("Missing Cognito client ID")
cognito = (
    boto3.client(
        "cognito-idp", region_name=os.getenv("AWS_DEFAULT_REGION", "us-east-1")
    )
    if client_id
    else None
)
s3 = None
if cloud:
    s3 = boto3.client("s3")
    url = db.URL.create(
        "postgresql+psycopg",
        username="cpadmin",
        password=os.environ["DB_PASSWORD"],
        host=os.environ["DB_HOST"],
        database="clearpath",
        query={"sslmode": "require"},
    )
else:
    url = os.getenv("DATABASE_URL", "sqlite:///clearpath.db")
engine = db.create_engine(url, pool_pre_ping=True)


def check(condition, msg="Access denied", status=403):
    if not condition:
        raise HTTPException(status, msg)
