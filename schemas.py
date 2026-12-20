"""Shapes of the data the frontend sends."""
from datetime import date, datetime
from typing import Literal
from pydantic import BaseModel, Field

class EmailCheck(BaseModel):
    email: str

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

class Complaint(BaseModel):
    subject: str = Field(min_length=2, max_length=200)
    body: str = Field(min_length=3, max_length=2000)

class UpdateTicketStatus(BaseModel):
    status: Literal["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]
    note: str = Field(default="", max_length=500)

class AmbulanceRequest(BaseModel):
    booking_for: Literal["SELF", "SOMEONE_ELSE"]
    patient_name: str | None = Field(default=None, max_length=150)
    location: str = Field(min_length=2, max_length=200)
    contact_phone: str = Field(min_length=5, max_length=30)
    notes: str = Field(default="", max_length=1000)

class UpdateAmbulanceStatus(BaseModel):
    status: Literal["DISPATCH_REQUESTED", "DISPATCHED", "ARRIVED", "COMPLETED", "CANCELLED"]

class ImposeFine(BaseModel):
    student_id: str
    ambulance_request_id: int | None = None
    amount: float = Field(gt=0, le=50000)
    reason: str = Field(min_length=2, max_length=500)

class UpdateFineStatus(BaseModel):
    status: Literal["UNPAID", "PAID", "WAIVED"]

class Question(BaseModel):
    question: str

class Consultation(BaseModel):
    diagnosis: str
    notes: str = ""
    prescription: str = ""
    followup_date: date | None = None

class ConsultationNoteAppend(BaseModel):
    notes: str = Field(min_length=1, max_length=2000)

class RescheduleRequestCreate(BaseModel):
    preferred_time: str = Field(default="", max_length=150)
    reason: str = Field(min_length=2, max_length=500)

class RescheduleRequestStatus(BaseModel):
    status: Literal["PENDING", "APPROVED", "REJECTED"]

class DoctorLeaveStatus(BaseModel):
    status: Literal["APPROVED", "REJECTED"]

class NewDoctor(BaseModel):
    email: str
    password: str
    name: str

class NewStudent(BaseModel):
    email: str
    password: str
    name: str
    dob: date | None = None
    gender: str | None = None
    hostel: str | None = None

class MedicineItem(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    strength: str = Field(default="", max_length=80)
    stock_qty: int = Field(default=0, ge=0, le=100000)
    available: bool = True
    notes: str = Field(default="", max_length=300)

class MedicineToggle(BaseModel):
    available: bool
    stock_qty: int | None = Field(default=None, ge=0, le=100000)

class MedicineRequestCreate(BaseModel):
    medicine_name: str = Field(min_length=2, max_length=150)
    strength: str = Field(default="", max_length=80)
    reason: str = Field(default="", max_length=500)

class UpdateMedicineRequestStatus(BaseModel):
    status: Literal["REQUESTED", "APPROVED", "PROCURED", "UNAVAILABLE"]
    note: str = Field(default="", max_length=300)

class DoctorCsvImport(BaseModel):
    csv_text: str

class NewSlots(BaseModel):
    doctor_id: str
    start: datetime
    end: datetime
    slot_minutes: int = Field(default=15, ge=5, le=120)

class DoctorLeave(BaseModel):
    doctor_id: str
    starts_at: datetime
    ends_at: datetime
    reason: str = Field(min_length=2, max_length=300)

class DoctorLeaveApply(BaseModel):
    starts_at: datetime
    ends_at: datetime
    reason: str = Field(min_length=2, max_length=300)

class AssignDoctor(BaseModel):
    doctor_id: str
    slot_id: int | None = None
    approve: bool = True
    note: str = Field(default="", max_length=300)

class AdminAppointmentStatus(BaseModel):
    status: Literal["CANCELLED", "COMPLETED", "NO_SHOW"]

class AdminNotification(BaseModel):
    recipient_id: str | None = None
    send_to_all: bool = False
    title: str = Field(min_length=2, max_length=200)
    body: str = Field(min_length=2, max_length=1000)

class WalkIn(BaseModel):
    name: str
    doctor_id: str
    reason: str
