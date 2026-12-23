from datetime import date
from typing import Literal

from pydantic import BaseModel, Field


class Content(BaseModel):
    copy_text: str = Field(alias="copy", max_length=20000)
    product: str
    channels: list[str]
    states: list[str]
    launch: date
    live: bool = False
    context: str = Field(default="", max_length=2000)
    title: str = Field(default="", max_length=120)
    end: str = ""
    response: str = Field(default="", max_length=2000)


class Note(BaseModel):
    id: str
    text: str = Field(min_length=1, max_length=2000)
    quote: str = ""
    offset: int = -1
    file: str = ""
    private: bool = False
    required: bool = False
    finding: str = ""


class Review(BaseModel):
    version: str
    run: str
    decision: Literal["Approved", "Changes requested", "Escalated", "Draft"]
    summary: str = Field(max_length=4000)
    comments: list[Note]
    actions: dict[str, str]
    manual: bool = False
    proposed: str = "Changes requested"


class Rule(BaseModel):
    id: str = ""
    code: str = Field(pattern="^[A-Z0-9-]{2,25}$")
    keyword: str = Field(max_length=300)
    policy: str = Field(min_length=5, max_length=1500)
    suggestion: str = Field(min_length=2, max_length=500)
    severity: str
    scope: str
    channel: str
    product: str
    enabled: bool
    start: date
    end: str = ""
    version: int = 0
