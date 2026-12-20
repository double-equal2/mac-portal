import csv
import io
import os
from collections import Counter
from datetime import datetime, timedelta, timezone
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

def _notify(recipient_id: str, n_type: str, title: str, body: str):
    db.table("notifications").insert({
        "recipient_id": recipient_id,
        "type": n_type,
        "title": title,
        "body": body,
    }).execute()

@router.get("/overview")
def overview(u=Depends(admin)):
    booking.expire_old()
    appts = (
        db.table("appointments")
        .select("*, slots(starts_at), student:profiles!student_id(name,email), doctor:profiles!doctor_id(name)")
        .order("id", desc=True)
        .execute()
        .data
    )
    doctors = db.table("profiles").select("id,name,email").eq("role", "DOCTOR").order("name").execute().data
    students = db.table("profiles").select("id,name,email").eq("role", "STUDENT").order("name").execute().data
    urgent = (
        db.table("reports")
        .select("id,description,urgent,student:profiles!student_id(name,email)")
        .eq("urgent", True)
        .is_("acknowledged_by", "null")
        .order("id", desc=True)
        .execute()
        .data
    )
    complaints = (
        db.table("support_tickets")
        .select("*, student:profiles!student_id(name,email)")
        .order("id", desc=True)
        .execute()
        .data
    )
    ambulances = (
        db.table("ambulance_requests")
        .select("*, requester:profiles!requested_by(name,email)")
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
    medicines = db.table("medicines").select("*").order("name").execute().data
    medicine_requests = (
        db.table("medicine_requests")
        .select("*, student:profiles!student_id(name,email,role)")
        .order("id", desc=True)
        .execute()
        .data
    )
    reschedule_requests = (
        db.table("reschedule_requests")
        .select("*, doctor:profiles!doctor_id(name)")
        .order("id", desc=True)
        .execute()
        .data
    )
    fines = (
        db.table("fines")
        .select("*, student:profiles!student_id(name,email)")
        .order("id", desc=True)
        .execute()
        .data
    )
    history = db.table("history").select("*").order("id", desc=True).limit(15).execute().data
    return {
        "pending": [a for a in appts if a["status"] == "PENDING_APPROVAL"],
        "active_appointments": [a for a in appts if a["status"] in ("PENDING_APPROVAL", "APPROVED")],
        "counts": Counter(a["status"] for a in appts),
        "doctors": doctors,
        "students": students,
        "free_slots": booking.free_slots(),
        "urgent": urgent,
        "complaints": complaints,
        "ambulances": ambulances,
        "leaves": leaves,
        "medicines": medicines,
        "medicine_requests": medicine_requests,
        "reschedule_requests": reschedule_requests,
        "fines": fines,
        "history": history,
        "placeholder_flags": any("PLACEHOLDER" in f for f in FLAGS),
        "emergency_phone_configured": bool((os.getenv("MAC_EMERGENCY_PHONE") or "").strip()),
    }

@router.post("/decide/{aid}/{status}")
def decide(aid: int, status: str, u=Depends(admin)):
    if status not in ("APPROVED", "REJECTED"):
        raise HTTPException(400, "Bad status")
    booking.set_status(aid, status, ["PENDING_APPROVAL"], u["id"])
    appt = db.table("appointments").select("student_id, slots(starts_at)").eq("id", aid).execute().data
    if appt and appt[0].get("student_id"):
        when_str = appt[0]["slots"]["starts_at"] if appt[0].get("slots") else "your scheduled visit"
        _notify(
            appt[0]["student_id"],
            f"APPOINTMENT_{status}",
            f"Appointment {status.lower()}",
            f"Your MAC appointment ({when_str}) was {status.lower()} by administration.",
        )
    return {"status": status}

@router.post("/appointments/{aid}/assign")
def assign_doctor(aid: int, payload: schemas.AssignDoctor, u=Depends(admin)):
    rows = db.table("appointments").select("*").eq("id", aid).execute().data
    if not rows:
        raise HTTPException(404, "Appointment not found")
    appt = rows[0]
    if appt["status"] not in ("PENDING_APPROVAL", "APPROVED"):
        raise HTTPException(400, "Only pending or approved appointments can be reassigned")

    updates = {"doctor_id": payload.doctor_id}
    if payload.slot_id is not None and payload.slot_id != appt.get("slot_id"):
        free = next((s for s in booking.free_slots(doctor_id=payload.doctor_id) if s["id"] == payload.slot_id), None)
        if not free:
            raise HTTPException(409, "Selected slot is not available for that doctor")
        updates["slot_id"] = payload.slot_id
        updates["doctor_id"] = free["doctor_id"]

    new_status = "APPROVED" if (payload.approve and appt["status"] == "PENDING_APPROVAL") else appt["status"]
    updates["status"] = new_status
    db.table("appointments").update(updates).eq("id", aid).execute()
    db.table("history").insert({"appointment_id": aid, "status": new_status, "actor": u["id"]}).execute()

    if appt.get("student_id"):
        doc = db.table("profiles").select("name").eq("id", updates["doctor_id"]).execute().data
        doc_name = doc[0]["name"] if doc else "assigned doctor"
        msg = f"Your appointment has been assigned to {doc_name} ({new_status})."
        if payload.note.strip():
            msg += f" Note: {payload.note.strip()}"
        _notify(appt["student_id"], "DOCTOR_ASSIGNED", "Doctor assigned to your visit", msg)
    return {"id": aid, **updates}

@router.post("/appointments/{aid}/status")
def update_appointment_status(aid: int, payload: schemas.AdminAppointmentStatus, u=Depends(admin)):
    allowed = ["PENDING_APPROVAL", "APPROVED"] if payload.status == "CANCELLED" else ["APPROVED"]
    booking.set_status(aid, payload.status, allowed, u["id"])
    return {"id": aid, "status": payload.status}

@router.post("/doctor")
def add_doctor(d: schemas.NewDoctor, u=Depends(admin)):
    try:
        return _create_doctor_account(d.name, d.email, d.password)
    except ValueError as exc:
        raise HTTPException(400, str(exc))

@router.post("/student")
def add_student(s: schemas.NewStudent, u=Depends(admin)):
    clean_name, clean_email = s.name.strip(), s.email.strip().lower()
    if not clean_name or "@" not in clean_email or len(s.password) < 6:
        raise HTTPException(400, "Requires non-empty name, valid email, and password >= 6 chars")
    domain = os.getenv("EMAIL_DOMAIN", "smvdu.ac.in").strip().lower()
    if not clean_email.endswith("@" + domain):
        raise HTTPException(400, f"Student email must end with @{domain}")
    new = db.auth.admin.create_user({"email": clean_email, "password": s.password, "email_confirm": True}).user
    row = {"id": new.id, "email": clean_email, "name": clean_name, "role": "STUDENT"}
    if s.dob:
        row["dob"] = s.dob.isoformat()
    if s.gender:
        row["gender"] = s.gender.strip()
    if s.hostel:
        row["hostel"] = s.hostel.strip()
    db.table("profiles").insert(row).execute()
    return {"id": new.id, "email": clean_email, "name": clean_name, "role": "STUDENT"}

@router.post("/medicines")
def add_medicine(m: schemas.MedicineItem, u=Depends(admin)):
    return (
        db.table("medicines")
        .insert({
            "name": m.name.strip(),
            "strength": m.strength.strip(),
            "stock_qty": m.stock_qty,
            "available": m.available,
            "notes": m.notes.strip(),
        })
        .execute()
        .data[0]
    )

@router.post("/medicines/{mid}/status")
def update_medicine_status(mid: int, payload: schemas.MedicineToggle, u=Depends(admin)):
    updates = {"available": payload.available}
    if payload.stock_qty is not None:
        updates["stock_qty"] = payload.stock_qty
    rows = db.table("medicines").update(updates).eq("id", mid).execute().data
    if not rows:
        raise HTTPException(404, "Medicine not found")
    return rows[0]

@router.post("/medicine-requests/{req_id}/status")
def update_medicine_request_status(req_id: int, payload: schemas.UpdateMedicineRequestStatus, u=Depends(admin)):
    rows = (
        db.table("medicine_requests")
        .update({"status": payload.status})
        .eq("id", req_id)
        .execute()
        .data
    )
    if not rows:
        raise HTTPException(404, "Medicine request not found")
    req = rows[0]
    if req.get("student_id"):
        msg = f"Your request for {req['medicine_name']} is now {payload.status.replace('_', ' ')}."
        if payload.note.strip():
            msg += f" Note: {payload.note.strip()}"
        _notify(req["student_id"], "MEDICINE_REQUEST_UPDATED", "Medicine request updated", msg)
    return req

@router.post("/doctors/import")
def import_doctors(payload: schemas.DoctorCsvImport, u=Depends(admin)):
    text = payload.csv_text.lstrip("\ufeff").strip()
    if not text:
        raise HTTPException(400, "CSV file is empty")
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise HTTPException(400, "CSV header row is missing")
    headers = {h.strip().lower(): h for h in reader.fieldnames if h}
    if not {"name", "email", "password"}.issubset(headers):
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
    t = s.start if s.start.tzinfo else s.start.replace(tzinfo=IST)
    end = s.end if s.end.tzinfo else s.end.replace(tzinfo=IST)
    step = timedelta(minutes=s.slot_minutes)
    rows = []
    while t + step <= end and len(rows) < 100:
        rows.append({"doctor_id": s.doctor_id, "starts_at": t.isoformat()})
        t += step
    if not rows:
        raise HTTPException(400, "Check start and end")
    db.table("slots").upsert(rows, on_conflict="doctor_id,starts_at", ignore_duplicates=True).execute()
    return {"created": len(rows)}

@router.post("/leave")
def add_doctor_leave(leave: schemas.DoctorLeave, u=Depends(admin)):
    starts = leave.starts_at if leave.starts_at.tzinfo else leave.starts_at.replace(tzinfo=IST)
    ends = leave.ends_at if leave.ends_at.tzinfo else leave.ends_at.replace(tzinfo=IST)
    if ends <= starts:
        raise HTTPException(400, "Leave end must be after start")
    return db.table("doctor_leaves").insert({
        "doctor_id": leave.doctor_id,
        "starts_at": starts.isoformat(),
        "ends_at": ends.isoformat(),
        "reason": leave.reason.strip(),
        "status": "APPROVED",
    }).execute().data[0]

@router.post("/leaves/{lid}/decide")
def decide_doctor_leave(lid: int, payload: schemas.DoctorLeaveStatus, u=Depends(admin)):
    rows = db.table("doctor_leaves").update({"status": payload.status}).eq("id", lid).execute().data
    if not rows:
        raise HTTPException(404, "Leave request not found")
    lv = rows[0]
    _notify(
        lv["doctor_id"],
        "LEAVE_DECIDED",
        f"Leave request {payload.status.lower()}",
        f"Your leave ({lv['starts_at']} to {lv['ends_at']}) was {payload.status.lower()}.",
    )
    return lv

@router.post("/reschedule-requests/{rid}/status")
def decide_reschedule_request(rid: int, payload: schemas.RescheduleRequestStatus, u=Depends(admin)):
    rows = db.table("reschedule_requests").update({"status": payload.status}).eq("id", rid).execute().data
    if not rows:
        raise HTTPException(404, "Reschedule request not found")
    return rows[0]

@router.post("/fines")
def impose_fine(payload: schemas.ImposeFine, u=Depends(admin)):
    row = {
        "student_id": payload.student_id,
        "ambulance_request_id": payload.ambulance_request_id,
        "amount": round(payload.amount, 2),
        "reason": payload.reason.strip(),
        "status": "UNPAID",
        "imposed_by": u["id"],
    }
    saved = db.table("fines").insert(row).execute().data[0]
    _notify(
        payload.student_id,
        "FINE_IMPOSED",
        f"Ambulance misuse fine imposed (INR {row['amount']})",
        f"MAC Admin imposed a fine of INR {row['amount']}: {row['reason']}",
    )
    return saved

@router.post("/fines/{fid}/status")
def update_fine_status(fid: int, payload: schemas.UpdateFineStatus, u=Depends(admin)):
    rows = db.table("fines").update({"status": payload.status}).eq("id", fid).execute().data
    if not rows:
        raise HTTPException(404, "Fine record not found")
    fine = rows[0]
    _notify(
        fine["student_id"],
        "FINE_UPDATED",
        f"Fine marked {payload.status.lower()}",
        f"Your fine of INR {fine['amount']} ({fine['reason']}) is now {payload.status}.",
    )
    return fine

@router.post("/notifications")
def send_notification(payload: schemas.AdminNotification, u=Depends(admin)):
    if payload.send_to_all:
        students = db.table("profiles").select("id").eq("role", "STUDENT").execute().data
        if not students:
            return {"sent": 0}
        rows = [
            {
                "recipient_id": s["id"],
                "type": "ADMIN_BROADCAST",
                "title": payload.title.strip(),
                "body": payload.body.strip(),
            }
            for s in students
        ]
        db.table("notifications").insert(rows).execute()
        return {"sent": len(rows)}

    if not payload.recipient_id:
        raise HTTPException(400, "Choose a student or enable send to all students")
    _notify(payload.recipient_id, "ADMIN_NOTICE", payload.title.strip(), payload.body.strip())
    return {"sent": 1}

@router.post("/complaints/{cid}/status")
def update_complaint(cid: int, payload: schemas.UpdateTicketStatus, u=Depends(admin)):
    rows = (
        db.table("support_tickets")
        .update({"status": payload.status})
        .eq("id", cid)
        .execute()
        .data
    )
    if not rows:
        raise HTTPException(404, "Complaint not found")
    ticket = rows[0]
    msg = f"Your complaint '{ticket['subject']}' is now {payload.status.replace('_', ' ')}."
    if payload.note.strip():
        msg += f" MAC note: {payload.note.strip()}"
    _notify(ticket["student_id"], "COMPLAINT_UPDATED", "Complaint status updated", msg)
    return ticket

@router.post("/ambulance/{amb_id}/status")
def update_ambulance(amb_id: int, payload: schemas.UpdateAmbulanceStatus, u=Depends(admin)):
    rows = (
        db.table("ambulance_requests")
        .update({"status": payload.status})
        .eq("id", amb_id)
        .execute()
        .data
    )
    if not rows:
        raise HTTPException(404, "Ambulance request not found")
    req = rows[0]
    if req.get("requested_by"):
        _notify(
            req["requested_by"],
            "AMBULANCE_STATUS",
            f"Ambulance update: {payload.status.replace('_', ' ')}",
            f"Ambulance request for {req['patient_name']} at {req['location']} is now {payload.status.replace('_', ' ')}.",
        )
    return req

@router.post("/reports/{rid}/ack")
def acknowledge_report(rid: int, u=Depends(admin)):
    rows = (
        db.table("reports")
        .update({"acknowledged_by": u["id"]})
        .eq("id", rid)
        .execute()
        .data
    )
    if not rows:
        raise HTTPException(404, "Report not found")
    return rows[0]

@router.post("/walkin")
def walk_in(w: schemas.WalkIn, u=Depends(admin)):
    row = db.table("appointments").insert({
        "walk_in_name": w.name,
        "doctor_id": w.doctor_id,
        "reason": w.reason,
        "status": "APPROVED",
    }).execute().data[0]
    db.table("history").insert({
        "appointment_id": row["id"],
        "status": "APPROVED",
        "actor": f"{u['id']} @ {datetime.now(timezone.utc).isoformat()}",
    }).execute()
    return row
