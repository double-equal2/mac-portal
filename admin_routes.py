import csv
import io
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

def _create_doctor_account(name: str, email: str, password: str):
    clean_name, clean_email = name.strip(), email.strip().lower()
    if not clean_name or "@" not in clean_email or len(password) < 6:
        raise ValueError("Requires non-empty name, valid email, and password >= 6 chars")
    new = db.auth.admin.create_user({"email": clean_email, "password": password, "email_confirm": True}).user
    db.table("profiles").insert({"id": new.id, "email": clean_email, "name": clean_name, "role": "DOCTOR"}).execute()
    return {"email": clean_email, "name": clean_name}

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
    try:
        return _create_doctor_account(d.name, d.email, d.password)
    except ValueError as exc:
        raise HTTPException(400, str(exc))

@router.post("/doctors/import")
def import_doctors(payload: schemas.DoctorCsvImport, u=Depends(admin)):
    text = payload.csv_text.lstrip("\ufeff").strip()
    if not text:
        raise HTTPException(400, "CSV file is empty")
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise HTTPException(400, "CSV header row is missing")
    headers = {h.strip().lower(): h for h in reader.fieldnames if h}
    required = {"name", "email", "password"}
    if not required.issubset(headers):
        raise HTTPException(400, "CSV must include columns: name, email, password")

    created, failed = [], []
    for idx, row in enumerate(reader, start=2):
        name = (row.get(headers["name"]) or "").strip()
        email = (row.get(headers["email"]) or "").strip()
        password = (row.get(headers["password"]) or "").strip()
        if not any((name, email, password)):
            continue
        try:
            created.append(_create_doctor_account(name, email, password))
        except Exception as exc:
            failed.append({"row": idx, "email": email or "(blank)", "error": str(exc)})
    return {"created": created, "failed": failed}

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
