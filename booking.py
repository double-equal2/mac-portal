"""All appointment rules live here."""
from datetime import datetime, timedelta, timezone
from fastapi import HTTPException
from supabase_client import db

ACTIVE = ["PENDING_APPROVAL", "APPROVED"]
now = lambda: datetime.now(timezone.utc)
when = lambda text: datetime.fromisoformat(text)

def expire_old():
    db.table("appointments").update({"status": "EXPIRED"}).eq("status", "PENDING_APPROVAL").lt("hold_expires_at", now().isoformat()).execute()

def free_slots():
    expire_old()
    taken = db.table("appointments").select("slot_id").in_("status", ACTIVE + ["COMPLETED", "NO_SHOW"]).execute().data
    taken = {a["slot_id"] for a in taken}
    slots = db.table("slots").select("*, profiles(name)").gt("starts_at", now().isoformat()).lt("starts_at", (now() + timedelta(days=7)).isoformat()).order("starts_at").execute().data
    return [s for s in slots if s["id"] not in taken]

def book(student_id, slot_id, reason):
    slot = next((s for s in free_slots() if s["id"] == slot_id), None)
    if not slot:
        raise HTTPException(409, "Slot not available")
    mine = db.table("appointments").select("doctor_id").eq("student_id", student_id).in_("status", ACTIVE).execute().data
    if len(mine) >= 2 or any(a["doctor_id"] == slot["doctor_id"] for a in mine):
        raise HTTPException(400, "Limit: 2 active bookings, 1 per doctor")
    hold = min(now() + timedelta(hours=24), when(slot["starts_at"]))
    try:
        db.table("appointments").insert({"student_id": student_id, "slot_id": slot_id, "doctor_id": slot["doctor_id"], "reason": reason, "status": "PENDING_APPROVAL", "hold_expires_at": hold.isoformat()}).execute()
    except Exception:  # unique index: someone else got it first
        raise HTTPException(409, "Slot just got booked")

def set_status(appt_id, new, allowed_from, actor):
    # Updates only if the old status is allowed
    done = db.table("appointments").update({"status": new}).eq("id", appt_id).in_("status", allowed_from).execute().data
    if not done:
        raise HTTPException(400, "Action not allowed")
    db.table("history").insert({"appointment_id": appt_id, "status": new, "actor": actor}).execute()
