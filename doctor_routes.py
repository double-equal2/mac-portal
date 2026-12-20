from datetime import timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
import booking, schemas
from auth import require
from supabase_client import db

router = APIRouter(prefix="/doctor")
doctor = require("DOCTOR")
IST = timezone(timedelta(hours=5, minutes=30))

@router.get("/queue")
def queue(u=Depends(doctor)):
    appts = (
        db.table("appointments")
        .select("*, slots(starts_at), student:profiles!student_id(id,name,email)")
        .eq("doctor_id", u["id"])
        .eq("status", "APPROVED")
        .order("id")
        .execute()
        .data
    )
    reports = (
        db.table("reports")
        .select("*, student:profiles!student_id(name)")
        .is_("acknowledged_by", "null")
        .order("urgent", desc=True)
        .order("id")
        .execute()
        .data
    )
    past = (
        db.table("appointments")
        .select("*, slots(starts_at), student:profiles!student_id(id,name,email), consultations(*)")
        .eq("doctor_id", u["id"])
        .eq("status", "COMPLETED")
        .order("id", desc=True)
        .execute()
        .data
    )
    leaves = (
        db.table("doctor_leaves")
        .select("*")
        .eq("doctor_id", u["id"])
        .order("id", desc=True)
        .execute()
        .data
    )
    reschedules = (
        db.table("reschedule_requests")
        .select("*")
        .eq("doctor_id", u["id"])
        .order("id", desc=True)
        .execute()
        .data
    )
    medicines = db.table("medicines").select("*").order("name").execute().data
    medicine_requests = (
        db.table("medicine_requests")
        .select("*")
        .eq("student_id", u["id"])
        .order("id", desc=True)
        .execute()
        .data
    )
    return {
        "appointments": appts,
        "reports": reports,
        "past_consultations": past,
        "leaves": leaves,
        "reschedule_requests": reschedules,
        "medicines": medicines,
        "medicine_requests": medicine_requests,
    }

@router.post("/ack/{rid}")
def acknowledge(rid: int, u=Depends(doctor)):
    db.table("reports").update({"acknowledged_by": u["id"]}).eq("id", rid).execute()
    return {"acknowledged": True}

@router.post("/consult/{aid}")
def consult(aid: int, c: schemas.Consultation, u=Depends(doctor)):
    rows = db.table("appointments").select("id,student_id").eq("id", aid).eq("doctor_id", u["id"]).execute().data
    if not rows:
        raise HTTPException(404, "Not found")
    booking.set_status(aid, "COMPLETED", ["APPROVED"], u["id"])
    saved = db.table("consultations").insert({"appointment_id": aid, **c.model_dump(mode="json")}).execute().data[0]
    if rows[0].get("student_id") and c.followup_date:
        db.table("notifications").insert({
            "recipient_id": rows[0]["student_id"],
            "type": "FOLLOWUP_RECOMMENDED",
            "title": "Revisit recommended",
            "body": f"{u.get('name') or 'Your doctor'} recommended a revisit on {c.followup_date.isoformat()}.",
        }).execute()
    return saved

@router.post("/consultations/{cid}/notes")
def append_patient_note(cid: int, payload: schemas.ConsultationNoteAppend, u=Depends(doctor)):
    rows = db.table("consultations").select("id,appointment_id,notes").eq("id", cid).execute().data
    if not rows:
        raise HTTPException(404, "Consultation not found")
    cons = rows[0]
    owned = (
        db.table("appointments")
        .select("id")
        .eq("id", cons["appointment_id"])
        .eq("doctor_id", u["id"])
        .execute()
        .data
    )
    if not owned:
        raise HTTPException(404, "Consultation not found")
    existing = (cons.get("notes") or "").strip()
    updated_notes = f"{existing}\n{payload.notes.strip()}".strip() if existing else payload.notes.strip()
    return (
        db.table("consultations")
        .update({"notes": updated_notes})
        .eq("id", cid)
        .execute()
        .data[0]
    )

@router.post("/leave")
def apply_leave(leave: schemas.DoctorLeaveApply, u=Depends(doctor)):
    starts = leave.starts_at if leave.starts_at.tzinfo else leave.starts_at.replace(tzinfo=IST)
    ends = leave.ends_at if leave.ends_at.tzinfo else leave.ends_at.replace(tzinfo=IST)
    if ends <= starts:
        raise HTTPException(400, "Leave end must be after start")
    return (
        db.table("doctor_leaves")
        .insert({
            "doctor_id": u["id"],
            "starts_at": starts.isoformat(),
            "ends_at": ends.isoformat(),
            "reason": leave.reason.strip(),
            "status": "PENDING",
        })
        .execute()
        .data[0]
    )

@router.post("/appointments/{aid}/reschedule-request")
def request_reschedule(aid: int, req: schemas.RescheduleRequestCreate, u=Depends(doctor)):
    rows = (
        db.table("appointments")
        .select("id,status")
        .eq("id", aid)
        .eq("doctor_id", u["id"])
        .execute()
        .data
    )
    if not rows:
        raise HTTPException(404, "Appointment not found")
    if rows[0]["status"] != "APPROVED":
        raise HTTPException(400, "Only approved appointments can be requested for reschedule")
    return (
        db.table("reschedule_requests")
        .insert({
            "appointment_id": aid,
            "doctor_id": u["id"],
            "preferred_time": req.preferred_time.strip(),
            "reason": req.reason.strip(),
            "status": "PENDING",
        })
        .execute()
        .data[0]
    )

@router.post("/medicine-requests")
def request_medicine(req: schemas.MedicineRequestCreate, u=Depends(doctor)):
    return (
        db.table("medicine_requests")
        .insert({
            "student_id": u["id"],
            "requester_role": "DOCTOR",
            "medicine_name": req.medicine_name.strip(),
            "strength": req.strength.strip(),
            "reason": req.reason.strip(),
            "status": "REQUESTED",
        })
        .execute()
        .data[0]
    )
