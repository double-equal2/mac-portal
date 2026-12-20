from datetime import datetime, timedelta, timezone

from conftest import auth_header


def test_admin_users_csv_slots_assign_medicines_fines_and_notifications(client, fake_db):
    # 1. Add single doctor, CSV bulk import, and add student
    assert client.post("/admin/doctor", json={"name": "Dr. Single", "email": "single@smvdu.ac.in", "password": "Password#1"}, headers=auth_header("tok-admin")).status_code == 200

    csv_resp = client.post(
        "/admin/doctors/import",
        json={"csv_text": "name,email,password\nDr. Batch One,batch1@smvdu.ac.in,TempPass#1\nBad Row,invalid,123\n"},
        headers=auth_header("tok-admin"),
    )
    assert csv_resp.status_code == 200
    assert len(csv_resp.json()["created"]) == 1
    assert len(csv_resp.json()["failed"]) == 1

    assert client.post("/admin/student", json={"name": "Outside", "email": "bad@gmail.com", "password": "Password#1"}, headers=auth_header("tok-admin")).status_code == 400
    assert client.post("/admin/student", json={"name": "New Student", "email": "newstu@smvdu.ac.in", "password": "Password#1"}, headers=auth_header("tok-admin")).status_code == 200

    # 2. Publish 15-min slots & assign doctor + approve pending appointment
    t_start = datetime.now(timezone.utc) + timedelta(days=1)
    t_end = t_start + timedelta(minutes=30)
    slots_resp = client.post("/admin/slots", json={"doctor_id": "doc-2", "start": t_start.isoformat(), "end": t_end.isoformat(), "slot_minutes": 15}, headers=auth_header("tok-admin"))
    assert slots_resp.status_code == 200 and slots_resp.json()["created"] == 2
    slot_doc2 = fake_db.tables["slots"][0]

    pending_appt = fake_db.table("appointments").insert({"student_id": "stu-1", "doctor_id": "doc-1", "slot_id": None, "reason": "Migraine", "status": "PENDING_APPROVAL"}).execute().data[0]
    assigned = client.post(
        f"/admin/appointments/{pending_appt['id']}/assign",
        json={"doctor_id": "doc-2", "slot_id": slot_doc2["id"], "approve": True, "note": "Room 3"},
        headers=auth_header("tok-admin"),
    )
    assert assigned.status_code == 200 and assigned.json()["status"] == "APPROVED"

    # 3. Send broadcast notification to students
    sent = client.post("/admin/notifications", json={"send_to_all": True, "title": "Health Camp", "body": "Saturday 10 AM"}, headers=auth_header("tok-admin"))
    assert sent.status_code == 200 and sent.json()["sent"] >= 1

    # 4. Medicines inventory & tagged doctor vs student requests
    med = client.post("/admin/medicines", json={"name": "Cetirizine", "strength": "10mg", "stock_qty": 80, "available": True}, headers=auth_header("tok-admin")).json()
    assert client.post(f"/admin/medicines/{med['id']}/status", json={"available": False, "stock_qty": 0}, headers=auth_header("tok-admin")).json()["available"] is False

    doc_mreq = client.post("/doctor/medicine-requests", json={"medicine_name": "Amoxicillin", "strength": "500mg", "reason": "Clinic"}, headers=auth_header("tok-doctor")).json()
    assert client.post(f"/admin/medicine-requests/{doc_mreq['id']}/status", json={"status": "PROCURED"}, headers=auth_header("tok-admin")).json()["status"] == "PROCURED"

    # 5. Ambulance dispatch + impose misuse fine + mark paid
    amb = client.post("/student/ambulance", json={"booking_for": "SELF", "location": "Sports Complex", "contact_phone": "9999999999"}, headers=auth_header("tok-student")).json()
    assert client.post(f"/admin/ambulance/{amb['id']}/status", json={"status": "DISPATCHED"}, headers=auth_header("tok-admin")).json()["status"] == "DISPATCHED"

    fine = client.post("/admin/fines", json={"student_id": "stu-1", "ambulance_request_id": amb["id"], "amount": 750, "reason": "Prank call"}, headers=auth_header("tok-admin")).json()
    assert fine["status"] == "UNPAID" and fine["amount"] == 750
    assert client.post(f"/admin/fines/{fine['id']}/status", json={"status": "PAID"}, headers=auth_header("tok-admin")).json()["status"] == "PAID"

    # 6. Overview contains all controller feeds including doctor-tagged medicine requests and fines
    ov = client.get("/admin/overview", headers=auth_header("tok-admin")).json()
    assert any(r.get("requester_role") == "DOCTOR" for r in ov["medicine_requests"])
    assert len(ov["fines"]) == 1
