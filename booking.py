"""All appointment rules live here."""
from datetime import date, datetime, timedelta, timezone
from fastapi import HTTPException
from supabase_client import db

ACTIVE = ["PENDING_APPROVAL", "APPROVED"]
IST = timezone(timedelta(hours=5, minutes=30))
def now():
    return datetime.now(timezone.utc)

def when(text):
    return datetime.fromisoformat(text)

def expire_old():
    db.table("appointments").update({"status": "EXPIRED"}).eq("status", "PENDING_APPROVAL").lt("hold_expires_at", now().isoformat()).execute()

def _slot_blocked_by_leave(slot, leaves):
    s_start = when(slot["starts_at"])
    for lv in leaves:
        if lv.get("status") not in (None, "APPROVED"):
            continue
        if lv["doctor_id"] == slot["doctor_id"] and when(lv["starts_at"]) <= s_start < when(lv["ends_at"]):
            return True
    return False

def free_slots(doctor_id: str | None = None, day: date | None = None):
    expire_old()
    taken = db.table("appointments").select("slot_id").in_("status", ACTIVE + ["COMPLETED", "NO_SHOW"]).execute().data
    taken_ids = {a["slot_id"] for a in taken}
    leaves = db.table("doctor_leaves").select("doctor_id,starts_at,ends_at,status").gt("ends_at", now().isoformat()).execute().data

    query = (
        db.table("slots")
        .select("*, profiles(name)")
        .gt("starts_at", now().isoformat())
        .lt("starts_at", (now() + timedelta(days=7)).isoformat())
        .order("starts_at")
    )
    if doctor_id:
        query = query.eq("doctor_id", doctor_id)
    slots = query.execute().data

    available = [s for s in slots if s["id"] not in taken_ids and not _slot_blocked_by_leave(s, leaves)]
    if day is not None:
        available = [s for s in available if when(s["starts_at"]).astimezone(IST).date() == day]
    return available

def book(student_id, slot_id, reason):
    slot = next((s for s in free_slots() if s["id"] == slot_id), None)
    if not slot:
        raise HTTPException(409, "Slot not available")
    mine = db.table("appointments").select("doctor_id").eq("student_id", student_id).in_("status", ACTIVE).execute().data
    if len(mine) >= 2 or any(a["doctor_id"] == slot["doctor_id"] for a in mine):
        raise HTTPException(400, "Limit: 2 active bookings, 1 per doctor")
    hold = min(now() + timedelta(hours=24), when(slot["starts_at"]))
    try:
        db.table("appointments").insert({
            "student_id": student_id,
            "slot_id": slot_id,
            "doctor_id": slot["doctor_id"],
            "reason": reason,
            "status": "PENDING_APPROVAL",
            "hold_expires_at": hold.isoformat(),
        }).execute()
    except Exception:
        raise HTTPException(409, "Slot just got booked")

def set_status(appt_id, new, allowed_from, actor):
    done = db.table("appointments").update({"status": new}).eq("id", appt_id).in_("status", allowed_from).execute().data
    if not done:
        raise HTTPException(400, "Action not allowed")
    db.table("history").insert({"appointment_id": appt_id, "status": new, "actor": actor}).execute()
