import os
from pathlib import Path

from backend.app.core.config import cloud, s3


def putfile(key, raw):
    if cloud:
        s3.put_object(Bucket=os.environ["BUCKET"], Key="uploads/" + key, Body=raw)
    else:
        path = Path(os.getenv("UPLOADS", ".deploy/uploads"))
        path.mkdir(parents=True, exist_ok=True)
        (path / key).write_bytes(raw)


def readfile(key):
    return (
        s3.get_object(Bucket=os.environ["BUCKET"], Key="uploads/" + key)["Body"].read()
        if cloud
        else (Path(os.getenv("UPLOADS", ".deploy/uploads")) / key).read_bytes()
    )
