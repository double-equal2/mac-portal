"""Shapes of the data the frontend sends."""
from datetime import date, datetime
from pydantic import BaseModel

class Profile(BaseModel):
    name: str
    dob: date
    gender: str
    hostel: str

class Booking(BaseModel):
    slot_id: int
    reason: str

class Report(BaseModel):
    description: str
    urgent: bool = False

class Question(BaseModel):
    question: str

class Consultation(BaseModel):
    diagnosis: str
    notes: str = ""
    prescription: str = ""
    followup_date: date | None = None

class NewDoctor(BaseModel):
    email: str
    password: str
    name: str

class DoctorCsvImport(BaseModel):
    csv_text: str

class NewSlots(BaseModel):
    doctor_id: str
    start: datetime
    end: datetime

class WalkIn(BaseModel):
    name: str
    doctor_id: str
    reason: str
