import types

from conftest import auth_header


def test_public_config_and_email_domain_check(client):
    cfg = client.get("/config")
    assert cfg.status_code == 200
    assert cfg.json()["email_domain"] == "smvdu.ac.in"

    ok = client.post("/auth/check-email", json={"email": "student@smvdu.ac.in"})
    assert ok.status_code == 200
    assert ok.json()["allowed"] is True

    bad = client.post("/auth/check-email", json={"email": "outsider@gmail.com"})
    assert bad.status_code == 200
    assert bad.json()["allowed"] is False


def test_missing_or_invalid_token_returns_401(client):
    assert client.get("/me").status_code == 401
    assert client.get("/me", headers=auth_header("bad-token")).status_code == 401


def test_first_login_enforces_domain_and_ignores_metadata_role(client, fake_db):
    fake_db.tokens["tok-new-smvdu"] = types.SimpleNamespace(
        id="new-stu-1",
        email="Fresh@smvdu.ac.in",
        user_metadata={"role": "ADMIN", "name": "Fresh Student", "dob": "2005-02-02", "hostel": "Shivalik"},
    )
    resp = client.get("/me", headers=auth_header("tok-new-smvdu"))
    assert resp.status_code == 200
    body = resp.json()
    assert body["role"] == "STUDENT"
    assert body["name"] == "Fresh Student"

    fake_db.tokens["tok-outsider"] = types.SimpleNamespace(
        id="outsider-1",
        email="outsider@gmail.com",
        user_metadata={},
    )
    denied = client.get("/me", headers=auth_header("tok-outsider"))
    assert denied.status_code == 403


def test_role_isolation_across_all_three_panels(client):
    # Student cannot access doctor or admin APIs
    assert client.get("/doctor/queue", headers=auth_header("tok-student")).status_code == 403
    assert client.get("/admin/overview", headers=auth_header("tok-student")).status_code == 403

    # Doctor cannot access student or admin APIs
    assert client.get("/student/appointments", headers=auth_header("tok-doctor")).status_code == 403
    assert client.get("/admin/overview", headers=auth_header("tok-doctor")).status_code == 403

    # Admin cannot access student or doctor APIs
    assert client.get("/student/appointments", headers=auth_header("tok-admin")).status_code == 403
    assert client.get("/doctor/queue", headers=auth_header("tok-admin")).status_code == 403
