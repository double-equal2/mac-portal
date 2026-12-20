from datetime import datetime, timedelta, timezone

from conftest import auth_header


def _seed_slot(fake_db, doctor_id="doc-1", hours_ahead=24):
    start = datetime.now(timezone.utc) + timedelta(hours=hours_ahead)
    res = fake_db.table("slots").insert({"doctor_id": doctor_id, "starts_at": start.isoformat()}).execute()
    return res.data[0], start


def test_student_doctor_date_slot_booking_and_cancel_policy(client, fake_db):
    slot_far, start_far = _seed_slot(fake_db, doctor_id="doc-1", hours_ahead=24)
    slot_soon, _ = _seed_slot(fake_db, doctor_id="doc-2", hours_ahead=1)
    ist_day = start_far.astimezone(timezone(timedelta(hours=5, minutes=30))).date().isoformat()

    docs = client.get("/student/doctors", headers=auth_header("tok-student"))
    assert docs.status_code == 200
    assert len(docs.json()) == 2

    filtered = client.get(f"/student/slots?doctor_id=doc-1&day={ist_day}", headers=auth_header("tok-student"))
    assert filtered.status_code == 200
    assert [s["id"] for s in filtered.json()] == [slot_far["id"]]

    # Book far slot -> PENDING_APPROVAL; double-booking same slot -> 409
    booked = client.post("/student/book", json={"slot_id": slot_far["id"], "reason": "Fever"}, headers=auth_header("tok-student"))
    assert booked.status_code == 200
    assert booked.json()["status"] == "PENDING_APPROVAL"

    dup = client.post("/student/book", json={"slot_id": slot_far["id"], "reason": "Again"}, headers=auth_header("tok-student"))
    assert dup.status_code == 409

    # Book <2h slot and verify cancel cutoff enforces 400
    assert client.post("/student/book", json={"slot_id": slot_soon["id"], "reason": "Checkup"}, headers=auth_header("tok-student")).status_code == 200
    appts = client.get("/student/appointments", headers=auth_header("tok-student")).json()
    soon_appt = next(a for a in appts if a["slot_id"] == slot_soon["id"])
    far_appt = next(a for a in appts if a["slot_id"] == slot_far["id"])

    assert client.post(f"/student/cancel/{soon_appt['id']}", headers=auth_header("tok-student")).status_code == 400
    assert client.post(f"/student/cancel/{far_appt['id']}", headers=auth_header("tok-student")).status_code == 200


def test_student_complaints_ambulance_medicines_fines_and_age_gate(client, fake_db):
    # Complaint -> support_tickets
    comp = client.post("/student/complaints", json={"subject": "Water dispenser", "body": "Empty at waiting area"}, headers=auth_header("tok-student"))
    assert comp.status_code == 200
    assert comp.json()["status"] == "OPEN"
    assert len(client.get("/student/complaints", headers=auth_header("tok-student")).json()) == 1

    # Ambulance SOMEONE_ELSE requires patient_name
    bad_amb = client.post(
        "/student/ambulance",
        json={"booking_for": "SOMEONE_ELSE", "location": "Gate 2", "contact_phone": "9999999999"},
        headers=auth_header("tok-student"),
    )
    assert bad_amb.status_code == 400

    ok_amb = client.post(
        "/student/ambulance",
        json={"booking_for": "SOMEONE_ELSE", "patient_name": "Friend Demo", "location": "Hostel B", "contact_phone": "9999999999", "notes": "Injury"},
        headers=auth_header("tok-student"),
    )
    assert ok_amb.status_code == 200
    assert any(r["urgent"] is True for r in fake_db.tables["reports"])

    # Medicines & Medicine request
    fake_db.table("medicines").insert({"name": "Paracetamol", "strength": "500mg", "stock_qty": 40, "available": True, "notes": ""}).execute()
    assert len(client.get("/student/medicines", headers=auth_header("tok-student")).json()) == 1

    mreq = client.post("/student/medicine-requests", json={"medicine_name": "ORS", "strength": "21g", "reason": "Dehydration"}, headers=auth_header("tok-student"))
    assert mreq.status_code == 200
    assert mreq.json()["requester_role"] == "STUDENT"

    # Under-18 student blocked from Ask MAC assistant
    young_ask = client.post("/student/ask", json={"question": "Timings?"}, headers=auth_header("tok-young"))
    assert young_ask.status_code == 403

    # Notifications & fines visible to student
    fake_db.table("fines").insert({"student_id": "stu-1", "ambulance_request_id": 1, "amount": 500, "reason": "Unnecessary call", "status": "UNPAID"}).execute()
    fines = client.get("/student/fines", headers=auth_header("tok-student")).json()
    assert len(fines) == 1 and fines[0]["amount"] == 500
