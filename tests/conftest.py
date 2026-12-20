import os
import sys
import types
from copy import deepcopy
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test")
os.environ.setdefault("SUPABASE_SECRET_KEY", "sb_secret_test")
os.environ.setdefault("EMAIL_DOMAIN", "smvdu.ac.in")

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import admin_routes  # noqa: E402
import auth  # noqa: E402
import booking  # noqa: E402
import doctor_routes  # noqa: E402
import main  # noqa: E402
import student_routes  # noqa: E402
import supabase_client  # noqa: E402


class _Query:
    def __init__(self, store: "InMemorySupabase", name: str) -> None:
        self.store = store
        self.name = name
        self.op = "select"
        self.payload = None
        self.filters: list = []
        self._order_col: str | None = None
        self._order_desc = False
        self._limit: int | None = None
        self._on_conflict: str | None = None
        self._ignore_dup = False

    def select(self, *_a):
        return self

    def eq(self, col: str, val):
        self.filters.append(lambda r: r.get(col) == val)
        return self

    def in_(self, col: str, vals):
        allowed = set(vals)
        self.filters.append(lambda r: r.get(col) in allowed)
        return self

    def is_(self, col: str, val):
        if val == "null":
            self.filters.append(lambda r: r.get(col) is None)
        return self

    def gt(self, col: str, val):
        self.filters.append(lambda r: r.get(col) is not None and str(r.get(col)) > str(val))
        return self

    def lt(self, col: str, val):
        self.filters.append(lambda r: r.get(col) is not None and str(r.get(col)) < str(val))
        return self

    def order(self, col: str, desc: bool = False):
        self._order_col = col
        self._order_desc = desc
        return self

    def limit(self, n: int):
        self._limit = n
        return self

    def insert(self, payload):
        self.op = "insert"
        self.payload = payload
        return self

    def update(self, payload):
        self.op = "update"
        self.payload = payload
        return self

    def upsert(self, payload, on_conflict: str = "", ignore_duplicates: bool = False):
        self.op = "upsert"
        self.payload = payload
        self._on_conflict = on_conflict
        self._ignore_dup = ignore_duplicates
        return self

    def delete(self):
        self.op = "delete"
        return self

    def _matches(self, row: dict) -> bool:
        return all(fn(row) for fn in self.filters)

    def _hydrate(self, row: dict) -> dict:
        out = deepcopy(row)
        profiles = {p["id"]: p for p in self.store.tables["profiles"]}
        slots = {s["id"]: s for s in self.store.tables["slots"]}
        if self.name == "slots" and row.get("doctor_id") in profiles:
            out["profiles"] = {"name": profiles[row["doctor_id"]].get("name")}
        if self.name == "appointments":
            sid, did, slot_id = row.get("student_id"), row.get("doctor_id"), row.get("slot_id")
            if sid in profiles:
                out["student"] = {"id": sid, "name": profiles[sid].get("name"), "email": profiles[sid].get("email")}
            if did in profiles:
                out["doctor"] = {"id": did, "name": profiles[did].get("name")}
            if slot_id in slots:
                out["slots"] = {"starts_at": slots[slot_id]["starts_at"]}
            out["consultations"] = [
                deepcopy(c) for c in self.store.tables["consultations"] if c.get("appointment_id") == row.get("id")
            ]
        if self.name in ("reports", "support_tickets", "medicine_requests") and row.get("student_id") in profiles:
            p = profiles[row["student_id"]]
            out["student"] = {"name": p.get("name"), "email": p.get("email"), "role": p.get("role")}
        if self.name in ("doctor_leaves", "reschedule_requests") and row.get("doctor_id") in profiles:
            out["doctor"] = {"name": profiles[row["doctor_id"]].get("name")}
        if self.name == "ambulance_requests" and row.get("requested_by") in profiles:
            p = profiles[row["requested_by"]]
            out["requester"] = {"name": p.get("name"), "email": p.get("email")}
        if self.name == "fines" and row.get("student_id") in profiles:
            p = profiles[row["student_id"]]
            out["student"] = {"name": p.get("name"), "email": p.get("email")}
        return out

    def execute(self):
        rows = self.store.tables.setdefault(self.name, [])
        if self.op == "insert":
            items = self.payload if isinstance(self.payload, list) else [self.payload]
            created = []
            for item in items:
                rec = deepcopy(item)
                if "id" not in rec:
                    rec["id"] = self.store.next_id(self.name)
                if self.name == "profiles" and "role" not in rec:
                    rec["role"] = "STUDENT"
                if self.name == "appointments":
                    dup = any(
                        a.get("slot_id") == rec.get("slot_id")
                        and rec.get("slot_id") is not None
                        and a.get("status") in ("PENDING_APPROVAL", "APPROVED", "COMPLETED", "NO_SHOW")
                        for a in rows
                    )
                    if dup:
                        raise RuntimeError("unique_violation")
                rows.append(rec)
                created.append(self._hydrate(rec))
            return types.SimpleNamespace(data=created)

        if self.op == "upsert":
            items = self.payload if isinstance(self.payload, list) else [self.payload]
            keys = [k.strip() for k in (self._on_conflict or "").split(",") if k.strip()]
            out = []
            for item in items:
                exists = any(all(r.get(k) == item.get(k) for k in keys) for r in rows) if keys else False
                if exists and self._ignore_dup:
                    continue
                rec = deepcopy(item)
                if "id" not in rec:
                    rec["id"] = self.store.next_id(self.name)
                rows.append(rec)
                out.append(self._hydrate(rec))
            return types.SimpleNamespace(data=out)

        if self.op == "update":
            updated = []
            for r in rows:
                if self._matches(r):
                    r.update(deepcopy(self.payload))
                    updated.append(self._hydrate(r))
            return types.SimpleNamespace(data=updated)

        if self.op == "delete":
            kept, removed = [], []
            for r in rows:
                (removed if self._matches(r) else kept).append(r)
            self.store.tables[self.name] = kept
            return types.SimpleNamespace(data=removed)

        matched = [self._hydrate(r) for r in rows if self._matches(r)]
        if self._order_col:
            matched.sort(key=lambda r: r.get(self._order_col) or "", reverse=self._order_desc)
        if self._limit is not None:
            matched = matched[: self._limit]
        return types.SimpleNamespace(data=matched)


class InMemorySupabase:
    def __init__(self) -> None:
        self._seq: dict[str, int] = {}
        self.tokens: dict[str, types.SimpleNamespace] = {}
        self.tables: dict[str, list[dict]] = {
            "profiles": [
                {"id": "stu-1", "email": "stu1@smvdu.ac.in", "name": "Demo Student", "role": "STUDENT", "dob": "2004-05-10", "gender": "MALE", "hostel": "Vindhyachal"},
                {"id": "stu-under18", "email": "young@smvdu.ac.in", "name": "Minor Student", "role": "STUDENT", "dob": "2012-01-01", "gender": "FEMALE", "hostel": "Vaishno"},
                {"id": "doc-1", "email": "doc1@smvdu.ac.in", "name": "Dr. Demo One", "role": "DOCTOR"},
                {"id": "doc-2", "email": "doc2@smvdu.ac.in", "name": "Dr. Demo Two", "role": "DOCTOR"},
                {"id": "adm-1", "email": "admin@smvdu.ac.in", "name": "MAC Admin", "role": "ADMIN"},
            ],
            "slots": [],
            "appointments": [],
            "history": [],
            "reports": [],
            "consultations": [],
            "doctor_leaves": [],
            "notifications": [],
            "support_tickets": [],
            "ambulance_requests": [],
            "medicines": [],
            "medicine_requests": [],
            "reschedule_requests": [],
            "fines": [],
        }
        self.tokens = {
            "tok-student": types.SimpleNamespace(id="stu-1", email="stu1@smvdu.ac.in", user_metadata={}),
            "tok-young": types.SimpleNamespace(id="stu-under18", email="young@smvdu.ac.in", user_metadata={}),
            "tok-doctor": types.SimpleNamespace(id="doc-1", email="doc1@smvdu.ac.in", user_metadata={}),
            "tok-doctor2": types.SimpleNamespace(id="doc-2", email="doc2@smvdu.ac.in", user_metadata={}),
            "tok-admin": types.SimpleNamespace(id="adm-1", email="admin@smvdu.ac.in", user_metadata={}),
        }
        self.auth = types.SimpleNamespace(
            get_user=self._get_user,
            admin=types.SimpleNamespace(create_user=self._admin_create_user),
        )

    def next_id(self, name: str) -> int:
        self._seq[name] = self._seq.get(name, 0) + 1
        return self._seq[name]

    def table(self, name: str) -> _Query:
        return _Query(self, name)

    def _get_user(self, token: str):
        user = self.tokens.get(token)
        if not user:
            raise ValueError("Invalid token")
        return types.SimpleNamespace(user=user)

    def _admin_create_user(self, payload: dict):
        uid = f"auth-{self.next_id('auth_users')}"
        return types.SimpleNamespace(
            user=types.SimpleNamespace(id=uid, email=payload["email"], user_metadata={})
        )


@pytest.fixture
def fake_db():
    store = InMemorySupabase()
    for mod in (supabase_client, auth, booking, student_routes, doctor_routes, admin_routes):
        mod.db = store
    return store


@pytest.fixture
def client(fake_db):
    return TestClient(main.app)


def auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}
