from datetime import date, timedelta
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

@router.get("/slots")
def slots(u=Depends(student)):
    return booking.free_slots()

@router.post("/book")
def book(b: schemas.Booking, u=Depends(student)):
    booking.book(u["id"], b.slot_id, b.reason)

@router.get("/appointments")
def mine(u=Depends(student)):
    booking.expire_old()
    return db.table("appointments").select("*, slots(starts_at), consultations(*)").eq("student_id", u["id"]).order("id", desc=True).execute().data

@router.post("/cancel/{aid}")
def cancel(aid: int, u=Depends(student)):
    rows = db.table("appointments").select("*, slots(starts_at)").eq("id", aid).eq("student_id", u["id"]).execute().data
    if not rows:
        raise HTTPException(404, "Not found")
    slot = rows[0]["slots"]
    if slot and booking.when(slot["starts_at"]) - booking.now() < timedelta(hours=2):
        raise HTTPException(400, "Too late to cancel")
    booking.set_status(aid, "CANCELLED", booking.ACTIVE, u["id"])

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
