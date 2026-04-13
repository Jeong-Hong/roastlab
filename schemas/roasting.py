"""로스팅 프로파일 스키마"""
from datetime import date, datetime
from typing import List, Optional

from pydantic import BaseModel, Field


# ── 담당자 ──
class OperatorResponse(BaseModel):
    id: int
    name: str

    class Config:
        from_attributes = True


# ── 세션 ──
class SessionCreate(BaseModel):
    operator_name: str = Field(..., min_length=1, max_length=100)
    roaster_id: int
    recipe_id: int
    damper: Optional[float] = None
    drum: Optional[float] = None
    blower: Optional[float] = None
    input_temp: Optional[float] = None
    start_heat: Optional[float] = None
    bbp: Optional[float] = None
    dc: Optional[float] = None
    in_weight: Optional[float] = None
    timer_offset_seconds: int = 0
    memo: str = ""


class SessionUpdate(BaseModel):
    memo: Optional[str] = None
    timer_offset_seconds: Optional[int] = None


class SessionLogCreate(BaseModel):
    elapsed_seconds: int
    temp: Optional[float] = None
    heat_input: Optional[float] = None


class SessionEventCreate(BaseModel):
    event_type: str = Field(..., pattern="^(TP|FIRST_CRACK|END)$")
    elapsed_seconds: int
    temp: Optional[float] = None
    value: Optional[float] = None
    memo: str = ""


class SessionEventUpdate(BaseModel):
    elapsed_seconds: Optional[int] = None
    temp: Optional[float] = None
    value: Optional[float] = None


class SessionEventResponse(BaseModel):
    id: int
    event_type: str
    elapsed_seconds: int
    temp: Optional[float]
    value: Optional[float]
    memo: str

    class Config:
        from_attributes = True


class SessionLogResponse(BaseModel):
    id: int
    elapsed_seconds: int
    temp: Optional[float]
    ror: Optional[float]
    heat_input: Optional[float]

    class Config:
        from_attributes = True


class HeatSlotUpsert(BaseModel):
    temp: Optional[float] = None
    heat: Optional[float] = None


class HeatSlotResponse(BaseModel):
    slot_index: int
    temp: Optional[float]
    heat: Optional[float]

    class Config:
        from_attributes = True


class SessionListResponse(BaseModel):
    id: int
    date: date
    operator_name: str = ""
    roaster_name: str = ""
    recipe_name: str = ""
    in_weight: Optional[float]
    input_temp: Optional[float]
    started_at: datetime
    ended_at: Optional[datetime]
    develop_time: Optional[int]
    is_confirmed: bool
    memo: str = ""
    batch_number: Optional[int] = None

    class Config:
        from_attributes = True


class SessionDetailResponse(SessionListResponse):
    damper: Optional[float]
    drum: Optional[float]
    blower: Optional[float]
    start_heat: Optional[float]
    bbp: Optional[float]
    dc: Optional[float]
    timer_offset_seconds: int = 0
    logs: List[SessionLogResponse] = []
    events: List[SessionEventResponse] = []
    heat_slots: List[HeatSlotResponse] = []
