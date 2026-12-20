from datetime import datetime, timedelta, timezone

from conftest import auth_header


def test_doctor_queue_consult_scribe_leave_reschedule_and_medicine_request(client, fake_db):
    start = datetime.now(timezone.utc) + timedelta(hours=10)
    slot = fake_db.table("slots").insert({"doctor_id": "doc-1", "starts_at": start.isoformat()}).execute().data[0]
    appt = fake_db.table("appointments").insert({
        "student_id": "stu-1",
        "doctor_id": "doc-1",
        "slot_id": slot["id"],
        "reason": "Cough",
        "status": "APPROVED",
    }).execute().data[0]
    rep = fake_db.table("reports").insert({"student_id": "stu-1", "description": "High fever", "urgent": True, "acknowledged_by": None}).execute().data[0]

    q = client.get("/doctor/queue", headers=auth_header("tok-doctor"))
    assert q.status_code == 200
    assert len(q.json()["appointments"]) == 1
    assert len(q.json()["reports"]) == 1

    # Acknowledge urgent report
    assert client.post(f"/doctor/ack/{rep['id']}", headers=auth_header("tok-doctor")).status_code == 200

    # Request reschedule for approved appointment
    resched = client.post(
        f"/doctor/appointments/{appt['id']}/reschedule-request",
        json={"preferred_time": "Tomorrow 3 PM", "reason": "Ward round"},
        headers=auth_header("tok-doctor"),
    )
    assert resched.status_code == 200
    assert resched.json()["status"] == "PENDING"

    # Cross-doctor cannot consult or append notes
    assert client.post(
        f"/doctor/consult/{appt['id']}",
        json={"diagnosis": "Viral", "notes": "Rest", "prescription": "Paracetamol"},
        headers=auth_header("tok-doctor2"),
    ).status_code == 404

    # Doctor 1 completes consultation with revisit date -> notifies student
    consult = client.post(
        f"/doctor/consult/{appt['id']}",
        json={"diagnosis": "Viral fever", "notes": "Temp 101F", "prescription": "Paracetamol 500mg", "followup_date": "2026-12-28"},
        headers=auth_header("tok-doctor"),
    )
    assert consult.status_code == 200
    cid = consult.json()["id"]
    assert any(n["type"] == "FOLLOWUP_RECOMMENDED" for n in fake_db.tables["notifications"])

    # Append scribe note (doctor 2 blocked, doctor 1 allowed)
    assert client.post(f"/doctor/consultations/{cid}/notes", json={"notes": "X"}, headers=auth_header("tok-doctor2")).status_code == 404
    note_ok = client.post(f"/doctor/consultations/{cid}/notes", json={"notes": "Hydration advised"}, headers=auth_header("tok-doctor"))
    assert note_ok.status_code == 200
    assert "Hydration advised" in note_ok.json()["notes"]

    # Doctor applies for leave (PENDING) and requests medicine (tagged DOCTOR)
    lv = client.post(
        "/doctor/leave",
        json={"starts_at": (start + timedelta(days=1)).isoformat(), "ends_at": (start + timedelta(days=2)).isoformat(), "reason": "Conference"},
        headers=auth_header("tok-doctor"),
    )
    assert lv.status_code == 200
    assert lv.json()["status"] == "PENDING"

    med_req = client.post(
        "/doctor/medicine-requests",
        json={"medicine_name": "Azithromycin", "strength": "500mg", "reason": "OPD stock"},
        headers=auth_header("tok-doctor"),
    )
    assert med_req.status_code == 200
    assert med_req.json()["requester_role"] == "DOCTOR"
