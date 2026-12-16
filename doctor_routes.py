from fastapi import APIRouter, Depends, HTTPException
import booking, schemas
from auth import require
from supabase_client import db

router = APIRouter(prefix="/doctor")
doctor = require("DOCTOR")

@router.get("/queue")
def queue(u=Depends(doctor)):
    appts = db.table("appointments").select("*, slots(starts_at), student:profiles!student_id(name)").eq("doctor_id", u["id"]).eq("status", "APPROVED").execute().data
    reports = db.table("reports").select("*, student:profiles!student_id(name)").is_("acknowledged_by", "null").order("urgent", desc=True).order("id").execute().data
    return {"appointments": appts, "reports": reports}

@router.post("/ack/{rid}")
def acknowledge(rid: int, u=Depends(doctor)):
    db.table("reports").update({"acknowledged_by": u["id"]}).eq("id", rid).execute()

@router.post("/consult/{aid}")
def consult(aid: int, c: schemas.Consultation, u=Depends(doctor)):
    # A doctor can only write for their own patients
    if not db.table("appointments").select("id").eq("id", aid).eq("doctor_id", u["id"]).execute().data:
        raise HTTPException(404, "Not found")
    booking.set_status(aid, "COMPLETED", ["APPROVED"], u["id"])
    db.table("consultations").insert({"appointment_id": aid, **c.model_dump(mode="json")}).execute()
