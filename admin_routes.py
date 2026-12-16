from collections import Counter
from datetime import timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
import booking, schemas
from auth import require
from supabase_client import db
from urgent import FLAGS

router = APIRouter(prefix="/admin")
admin = require("ADMIN")
IST = timezone(timedelta(hours=5, minutes=30))

@router.get("/overview")
def overview(u=Depends(admin)):
    booking.expire_old()
    appts = db.table("appointments").select("*, slots(starts_at), student:profiles!student_id(name)").order("id", desc=True).execute().data
    return {"pending": [a for a in appts if a["status"] == "PENDING_APPROVAL"],
            "counts": Counter(a["status"] for a in appts),
            "doctors": db.table("profiles").select("id,name").eq("role", "DOCTOR").execute().data,
            "urgent": db.table("reports").select("description").eq("urgent", True).is_("acknowledged_by", "null").execute().data,
            "placeholder_flags": any("PLACEHOLDER" in f for f in FLAGS)}

@router.post("/decide/{aid}/{status}")
def decide(aid: int, status: str, u=Depends(admin)):
    if status not in ("APPROVED", "REJECTED"):
        raise HTTPException(400, "Bad status")
    booking.set_status(aid, status, ["PENDING_APPROVAL"], u["id"])

@router.post("/doctor")
def add_doctor(d: schemas.NewDoctor, u=Depends(admin)):
    new = db.auth.admin.create_user({"email": d.email, "password": d.password, "email_confirm": True}).user
    db.table("profiles").insert({"id": new.id, "email": d.email, "name": d.name, "role": "DOCTOR"}).execute()

@router.post("/slots")
def add_slots(s: schemas.NewSlots, u=Depends(admin)):
    t, end, rows = s.start.replace(tzinfo=IST), s.end.replace(tzinfo=IST), []
    while t + timedelta(minutes=15) <= end and len(rows) < 100:
        rows.append({"doctor_id": s.doctor_id, "starts_at": t.isoformat()})
        t += timedelta(minutes=15)
    if not rows:
        raise HTTPException(400, "Check start and end")
    db.table("slots").upsert(rows, on_conflict="doctor_id,starts_at", ignore_duplicates=True).execute()

@router.post("/walkin")
def walk_in(w: schemas.WalkIn, u=Depends(admin)):
    db.table("appointments").insert({"walk_in_name": w.name, "doctor_id": w.doctor_id, "reason": w.reason, "status": "APPROVED"}).execute()
