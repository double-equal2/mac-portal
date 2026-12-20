from datetime import date, datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
import assistant, booking, schemas
from auth import require
from supabase_client import db
from urgent import is_urgent

router = APIRouter(prefix="/student")
student = require("STUDENT")

@router.post("/profile")
def profile(p: schemas.Profile, u=Depends(student)):
    if u["dob"]:
        raise HTTPException(400, "Profile already saved")
    db.table("profiles").update(p.model_dump(mode="json")).eq("id", u["id"]).execute()
    return {"saved": True}

@router.get("/doctors")
def doctors(u=Depends(student)):
    return db.table("profiles").select("id,name").eq("role", "DOCTOR").order("name").execute().data

@router.get("/slots")
def slots(doctor_id: str | None = None, day: date | None = None, u=Depends(student)):
    return booking.free_slots(doctor_id=doctor_id or None, day=day)

@router.post("/book")
def book(b: schemas.Booking, u=Depends(student)):
    booking.book(u["id"], b.slot_id, b.reason)
    return {"status": "PENDING_APPROVAL"}

@router.get("/appointments")
def mine(u=Depends(student)):
    booking.expire_old()
    return (
        db.table("appointments")
        .select("*, slots(starts_at), doctor:profiles!doctor_id(name), consultations(*)")
        .eq("student_id", u["id"])
        .order("id", desc=True)
        .execute()
        .data
    )

@router.post("/cancel/{aid}")
def cancel(aid: int, u=Depends(student)):
    rows = db.table("appointments").select("*, slots(starts_at)").eq("id", aid).eq("student_id", u["id"]).execute().data
    if not rows:
        raise HTTPException(404, "Not found")
    slot = rows[0]["slots"]
    if slot and booking.when(slot["starts_at"]) - booking.now() < timedelta(hours=2):
        raise HTTPException(400, "Too late to cancel")
    booking.set_status(aid, "CANCELLED", booking.ACTIVE, u["id"])
    return {"status": "CANCELLED"}

@router.get("/notifications")
def notifications(u=Depends(student)):
    notices = (
        db.table("notifications")
        .select("*")
        .eq("recipient_id", u["id"])
        .order("id", desc=True)
        .execute()
        .data
    )
    leaves = (
        db.table("doctor_leaves")
        .select("*, doctor:profiles!doctor_id(name)")
        .gt("ends_at", booking.now().isoformat())
        .order("starts_at")
        .execute()
        .data
    )
    approved_leaves = [lv for lv in leaves if lv.get("status") in (None, "APPROVED")]
    return {"notifications": notices, "doctor_leaves": approved_leaves}

@router.post("/notifications/{nid}/read")
def mark_notification_read(nid: int, u=Depends(student)):
    rows = (
        db.table("notifications")
        .update({"read_at": datetime.now(timezone.utc).isoformat()})
        .eq("id", nid)
        .eq("recipient_id", u["id"])
        .execute()
        .data
    )
    if not rows:
        raise HTTPException(404, "Notification not found")
    return rows[0]

@router.get("/complaints")
def list_complaints(u=Depends(student)):
    return (
        db.table("support_tickets")
        .select("*")
        .eq("student_id", u["id"])
        .order("id", desc=True)
        .execute()
        .data
    )

@router.post("/complaints")
def create_complaint(c: schemas.Complaint, u=Depends(student)):
    row = (
        db.table("support_tickets")
        .insert({
            "student_id": u["id"],
            "subject": c.subject.strip(),
            "body": c.body.strip(),
            "status": "OPEN",
        })
        .execute()
        .data[0]
    )
    return row

@router.get("/ambulance")
def list_ambulance_requests(u=Depends(student)):
    return (
        db.table("ambulance_requests")
        .select("*")
        .eq("requested_by", u["id"])
        .order("id", desc=True)
        .execute()
        .data
    )

@router.get("/fines")
def list_fines(u=Depends(student)):
    return (
        db.table("fines")
        .select("*")
        .eq("student_id", u["id"])
        .order("id", desc=True)
        .execute()
        .data
    )

@router.get("/medicines")
def list_medicines(u=Depends(student)):
    return db.table("medicines").select("*").order("name").execute().data

@router.get("/medicine-requests")
def list_medicine_requests(u=Depends(student)):
    return (
        db.table("medicine_requests")
        .select("*")
        .eq("student_id", u["id"])
        .order("id", desc=True)
        .execute()
        .data
    )

@router.post("/medicine-requests")
def create_medicine_request(req: schemas.MedicineRequestCreate, u=Depends(student)):
    return (
        db.table("medicine_requests")
        .insert({
            "student_id": u["id"],
            "requester_role": "STUDENT",
            "medicine_name": req.medicine_name.strip(),
            "strength": req.strength.strip(),
            "reason": req.reason.strip(),
            "status": "REQUESTED",
        })
        .execute()
        .data[0]
    )

@router.post("/ambulance")
def book_ambulance(req: schemas.AmbulanceRequest, u=Depends(student)):
    target_name = u.get("name") or u["email"]
    if req.booking_for == "SOMEONE_ELSE":
        if not req.patient_name or not req.patient_name.strip():
            raise HTTPException(400, "Enter the patient's name when booking for someone else")
        target_name = req.patient_name.strip()

    saved = (
        db.table("ambulance_requests")
        .insert({
            "requested_by": u["id"],
            "booking_for": req.booking_for,
            "patient_name": target_name,
            "location": req.location.strip(),
            "contact_phone": req.contact_phone.strip(),
            "notes": req.notes.strip(),
            "status": "DISPATCH_REQUESTED",
        })
        .execute()
        .data[0]
    )
    # Surface immediately in doctor/admin urgent queue as well (no AI involved).
    db.table("reports").insert({
        "student_id": u["id"],
        "description": f"[AMBULANCE - {req.booking_for}] For {target_name} at {req.location.strip()} (Tel: {req.contact_phone.strip()}). {req.notes.strip()}".strip(),
        "urgent": True,
    }).execute()
    return saved

@router.post("/report")
def report(r: schemas.Report, u=Depends(student)):
    urgent = is_urgent(r.description, r.urgent)
    db.table("reports").insert({"student_id": u["id"], "description": r.description, "urgent": urgent}).execute()
    return {"urgent": urgent}

@router.post("/ask")
def ask(q: schemas.Question, u=Depends(student)):
    if not u["dob"] or (date.today() - date.fromisoformat(u["dob"])).days < 18 * 365.25:
        raise HTTPException(403, "Assistant is for users 18+")
    try:
        return {"answer": assistant.answer(q.question[:500])}
    except Exception:
        raise HTTPException(503, "Assistant unavailable")
