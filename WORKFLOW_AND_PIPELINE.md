# SMVDU MAC Portal — Complete Project Workflow & Pipeline

This document explains how every part of the **SMVDU Medical Aid Center (MAC) Portal** works in exact order—from authentication and role routing through the Student, Doctor, and Admin workflows, down to the local and CI testing pipeline.

---

## 1. System Architecture & Request Lifecycle

```mermaid
flowchart LR
  U["Browser (static/*.html + *.js)"] -->|"1. Sign in / Sign up"| SB["Supabase Auth"]
  U -->|"2. Bearer JWT + JSON"| API["FastAPI (main.py)"]
  API -->|"3. Verify JWT & load profile"| AUTH["auth.py (current_user / require)"]
  AUTH -->|"4. Route by role"| ROUTES["student_routes / doctor_routes / admin_routes"]
  ROUTES -->|"5. Domain rules"| LOGIC["booking.py / urgent.py / assistant.py"]
  LOGIC -->|"6. PostgREST & RPC"| DB["supabase_client.py -> Supabase DB"]
  LOGIC -->|"7. RAG (Ask MAC)"| GEM["Gemini (gemini-embedding-2 + gemini-3.8-flash)"]
```

1. **Static Frontend (`static/`):** Served by FastAPI at `/` (with `index.html` redirecting to `login.html`), or standalone via `python3 -m http.server` in **UI Preview Mode** when `/config` is unavailable.
2. **Initialization (`static/api.js` -> `init()`):** Every page calls `GET /config` on load to fetch `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `MAC_EMERGENCY_PHONE`, and `EMAIL_DOMAIN`.
3. **Authentication (`auth.py`):** Every protected endpoint passes the browser's `Authorization: Bearer <access_token>` header through `current_user()`, which validates the token via `db.auth.get_user(...)` and loads the user's `role` (`STUDENT`, `DOCTOR`, `ADMIN`) from the `profiles` table.
4. **Role Guard (`require(role)`):** `student_routes.py`, `doctor_routes.py`, and `admin_routes.py` each enforce their role at the router dependency level, returning HTTP `403` on cross-role requests.

---

## 2. Repository Structure

| Path | Purpose |
|---|---|
| `main.py` | FastAPI app entrypoint, `/config`, `/auth/check-email`, `/me`, static mount |
| `supabase_client.py` | Loads `.env` and initializes shared Supabase client (`db`) using `SUPABASE_SECRET_KEY` |
| `auth.py` | JWT verification, `@smvdu.ac.in` first-login onboarding, `require(role)` |
| `schemas.py` | Pydantic v2 request schemas across Auth, Student, Doctor, and Admin |
| `booking.py` | Slot availability (`Asia/Kolkata`), hold expiry, double-booking guard, status transitions |
| `urgent.py` + `red_flags.json` | Non-AI keyword matcher for urgent health reports |
| `assistant.py` + `knowledge/` | `google-genai` RAG ingestion & Q&A pipeline (`gemini-embedding-2` + `gemini-3.8-flash`) |
| `student_routes.py` | `/student/*` APIs (booking, cancels, notifications, records, complaints, ambulance, medicines, fines, Ask MAC) |
| `doctor_routes.py` | `/doctor/*` APIs (queue, past consultations, scribe notes, leave apply, reschedule requests, medicine requests) |
| `admin_routes.py` | `/admin/*` APIs (user provisioning, CSV import, slots, assign/approve, leaves, reschedules, dispatch, medicines, fines, complaints, notifications) |
| `static/` | `login.html`, `admin-login.html`, `student.html`+`student.js`, `doctor.html`+`doctor.js`, `admin.html`+`admin.js`, `api.js`, `style.css`, `smvdu-logo.png` |
| `tests/` | `conftest.py` (`InMemorySupabase`), `test_auth.py`, `test_student_panel.py`, `test_doctor_panel.py`, `test_admin_panel.py`, `e2e/panels.spec.mjs` |
| `scripts/run_tests.sh` | Local 3-stage test pipeline (`ruff` -> `pytest` -> `playwright test`) |
| `.github/workflows/test.yml` | GitHub Actions CI pipeline running on `push` to `main` and `pull_request` |

---

## 3. Authentication & Onboarding Flow (In Order)

```mermaid
sequenceDiagram
  participant User
  participant LoginUI as login.html / admin-login.html
  participant API as FastAPI (main.py / auth.py)
  participant SB as Supabase Auth

  User->>LoginUI: Choose "Log in" or "Student sign up"
  alt Student sign up
    LoginUI->>API: POST /auth/check-email {email}
    API-->>LoginUI: {allowed: true/false, domain: "smvdu.ac.in"}
    LoginUI->>SB: sb.auth.signUp({email, password, options: {data}})
    SB-->>LoginUI: session (or verification email required)
  else Log in
    LoginUI->>SB: sb.auth.signInWithPassword({email, password})
    SB-->>LoginUI: access_token
  end
  LoginUI->>API: GET /me (Bearer access_token)
  API->>API: First login? Check @smvdu.ac.in, insert profiles (role=STUDENT)
  API-->>LoginUI: {id, email, role, dob, ...}
  LoginUI->>User: Redirect to student.html / doctor.html / admin.html
```

- **Admin Login (`static/admin-login.html`):** Sign-in only (no signup tab). After `GET /me`, if `me.role !== "ADMIN"`, the page immediately signs the user out (`sb.auth.signOut()`) and shows an access-denied message.
- **Role Security:** `auth.py` always sets `role = "STUDENT"` on self-signup regardless of `user_metadata`; only an `ADMIN` can provision `DOCTOR` or `STUDENT` accounts via `/admin/doctor`, `/admin/doctors/import`, or `/admin/student`.

---

## 4. End-to-End Operational Workflows

### Workflow A: Admin Provisioning & Slot Publishing
1. **Provision Doctors:** Admin adds one doctor (`POST /admin/doctor`) or bulk-imports a `name,email,password` CSV (`POST /admin/doctors/import`), which creates confirmed Supabase Auth users and `DOCTOR` rows in `profiles`.
2. **Provision Students (optional):** Admin can also add `@smvdu.ac.in` students directly via `POST /admin/student`.
3. **Publish Slots:** Admin picks a doctor, slot duration (default `15` min), and IST start/end range -> `POST /admin/slots` generates non-overlapping intervals in `slots`.
4. **Doctor Leave:** Admin can post leave directly (`POST /admin/leave`, status `APPROVED`) or approve/reject a doctor's leave application (`POST /admin/leaves/{lid}/decide`).

### Workflow B: Student Booking → Admin Assignment → Doctor Consultation → Revisit

```mermaid
stateDiagram-v2
  [*] --> PENDING_APPROVAL: Student POST /student/book (24h hold <= starts_at)
  PENDING_APPROVAL --> EXPIRED: booking.expire_old() past hold_expires_at
  PENDING_APPROVAL --> APPROVED: Admin /decide or /assign
  PENDING_APPROVAL --> REJECTED: Admin /decide
  PENDING_APPROVAL --> CANCELLED: Student (>=2h before) or Admin
  APPROVED --> CANCELLED: Student (>=2h before) or Admin
  APPROVED --> COMPLETED: Doctor /doctor/consult/{aid} or Admin
  APPROVED --> NO_SHOW: Admin /admin/appointments/{aid}/status
```

1. **Discover Free Slots (`GET /student/doctors`, `GET /student/slots?doctor_id=&day=`):**
   - `booking.free_slots()` runs `expire_old()`, filters out slots already held by `PENDING_APPROVAL` / `APPROVED` / `COMPLETED` / `NO_SHOW` appointments, excludes slots overlapping `APPROVED` `doctor_leaves`, and limits results to the next **7 days** computed in `Asia/Kolkata`.
2. **Request Appointment (`POST /student/book`):**
   - Enforces max **2 active bookings** per student and max **1 per doctor**.
   - Sets `hold_expires_at = min(now + 24h, slot.starts_at)`. Unique index conflict returns `409`.
3. **Admin Approval & Doctor Assignment (`POST /admin/appointments/{aid}/assign` or `/admin/decide/{aid}/{status}`):**
   - Admin can keep or reassign `doctor_id` and `slot_id`, approve/reject, write a `history` row, and automatically push a notification to the student (`notifications` table).
   - For walk-ins, `POST /admin/walkin` creates an `APPROVED` visit directly.
4. **Doctor Consultation & Scribe Notes (`GET /doctor/queue`, `POST /doctor/consult/{aid}`, `POST /doctor/consultations/{cid}/notes`):**
   - Queued revisiting patients display a **Revisiting patient** badge and **Past Rx** shortcut to view previous diagnosis, prescription, clinical notes, and revisit date.
   - Completing a consultation marks the appointment `COMPLETED`, saves `consultations`, and if `followup_date` is set, notifies the student (`FOLLOWUP_RECOMMENDED`).
   - Doctors can append follow-up scribe notes anytime via `POST /doctor/consultations/{cid}/notes` (enforces `doctor_id` ownership).
5. **Student Prescriptions & Revisit (`student.html` -> Prescriptions & Revisits):**
   - Student views past diagnoses, notes, prescriptions, and `followup_date`, and clicks **Book Revisit** to pre-load that doctor, date, and revisit reason into the booking panel.

### Workflow C: Doctor Leave & Meet Reschedule
1. **Apply for Leave (`POST /doctor/leave`):** Inserts `doctor_leaves` with `status = "PENDING"`. Pending leaves do **not** block slots or alert students until Admin approves via `POST /admin/leaves/{lid}/decide`. Once `APPROVED`, `booking.free_slots()` excludes those times and `GET /student/notifications` surfaces `"Dr. X is unavailable from ... to ..."`.
2. **Request Reschedule (`POST /doctor/appointments/{aid}/reschedule-request`):** Doctor requests a time change for an `APPROVED` visit; Admin sees it under **Approvals & Visits** and updates it via `POST /admin/reschedule-requests/{rid}/status` + `/admin/appointments/{aid}/assign`.

### Workflow D: Urgent Health Reports, Ambulance Dispatch & Misuse Fines
1. **Emergency & Ambulance (`POST /student/ambulance`):**
   - Student chooses **For Myself (`SELF`)** or **For Someone Else (`SOMEONE_ELSE`, requiring `patient_name`)**, enters `location`, `contact_phone`, and `notes`.
   - Backend saves to `ambulance_requests` (`DISPATCH_REQUESTED`) **and** inserts an `urgent = True` alert into `reports` so doctors and admins see it immediately. UI opens the Emergency Guidance modal showing `MAC_EMERGENCY_PHONE` (or explicit unconfigured message—never a made-up number).
2. **Symptom Report (`POST /student/report`):** `urgent.is_urgent()` checks `self_marked` or `red_flags.json` keywords (no AI). Unacknowledged urgent reports pin to the top of doctor/admin queues until `POST /doctor/ack/{rid}` or `POST /admin/reports/{rid}/ack`.
3. **Admin Dispatch & Misuse Fine (`POST /admin/ambulance/{amb_id}/status`, `POST /admin/fines`, `POST /admin/fines/{fid}/status`):**
   - Admin updates dispatch status (`DISPATCHED` -> `ARRIVED` -> `COMPLETED`), which notifies the caller.
   - If the ambulance was called without medical need, Admin clicks **Impose Fine** on the ambulance card (or uses **Student Fines**) to impose an INR fine on the `requested_by` student account. The student receives a notification and sees it under **Fines & Dues** (`GET /student/fines`). Admin can later mark fines `PAID` or `WAIVED`.

### Workflow E: Medicine Availability & Tagged Requests
1. **Admin Stock (`POST /admin/medicines`, `POST /admin/medicines/{mid}/status`):** Admin adds stocked medicines and toggles Available / Out of Stock.
2. **Student & Doctor Views (`GET /student/medicines`, `GET /doctor/queue`):** Both students (under **Medicine Availability**) and doctors (under **Medicine Requests**) can search current MAC stock.
3. **Tagged Requests (`POST /student/medicine-requests`, `POST /doctor/medicine-requests`):**
   - Requests from students are stored with `requester_role = "STUDENT"`.
   - Requests from doctors are stored with `requester_role = "DOCTOR"`.
   - Admin sees both in **Medicine Requests (Doctor & Student)** with clear **Doctor Request** vs **Student Request** badges and updates status (`APPROVED`, `PROCURED`, `UNAVAILABLE`) via `POST /admin/medicine-requests/{req_id}/status`.

### Workflow F: Student Complaints & Admin Notifications
- **Complaints (`support_tickets` — separate from clinical `reports`):** Students submit via `POST /student/complaints` (`GET /student/complaints`). Admin tracks and updates status (`OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`) via `POST /admin/complaints/{cid}/status`, notifying the student.
- **Notifications (`notifications`):** Admin sends targeted or broadcast student alerts via `POST /admin/notifications`; students view all notices + doctor leaves via `GET /student/notifications` and mark read via `POST /student/notifications/{nid}/read`.

### Workflow G: Ask MAC RAG Assistant (`assistant.py`)
1. **Ingestion (`python assistant.py`):** Splits `knowledge/*.txt` on blank lines, embeds via `gemini-embedding-2` (`output_dimensionality: 768`, `title: {t} | text: {part}`), and stores in `kb_chunks`.
2. **Query (`POST /student/ask`):** Enforces **18+ age check** on `dob` (`403` if under 18 or missing DOB), embeds query (`task: question answering | query: {q}`), retrieves via `match_chunks` RPC (`score > 0.5`), falls back to `"I don't have that information. Please contact the MAC."` if weak, and answers via `gemini-3.8-flash` with non-clinical system rules. Returns `503` if Gemini is unavailable.

---

## 5. Complete API Endpoint Summary

| Group | Endpoints |
|---|---|
| **Public / Auth** | `GET /config`, `POST /auth/check-email`, `GET /me` |
| **Student (`/student`)** | `POST /profile`, `GET /doctors`, `GET /slots`, `POST /book`, `GET /appointments`, `POST /cancel/{aid}`, `GET /notifications`, `POST /notifications/{nid}/read`, `GET /complaints`, `POST /complaints`, `GET /ambulance`, `POST /ambulance`, `GET /fines`, `GET /medicines`, `GET /medicine-requests`, `POST /medicine-requests`, `POST /report`, `POST /ask` |
| **Doctor (`/doctor`)** | `GET /queue`, `POST /ack/{rid}`, `POST /consult/{aid}`, `POST /consultations/{cid}/notes`, `POST /leave`, `POST /appointments/{aid}/reschedule-request`, `POST /medicine-requests` |
| **Admin (`/admin`)** | `GET /overview`, `POST /decide/{aid}/{status}`, `POST /appointments/{aid}/assign`, `POST /appointments/{aid}/status`, `POST /doctor`, `POST /doctors/import`, `POST /student`, `POST /slots`, `POST /leave`, `POST /leaves/{lid}/decide`, `POST /reschedule-requests/{rid}/status`, `POST /notifications`, `POST /complaints/{cid}/status`, `POST /ambulance/{amb_id}/status`, `POST /fines`, `POST /fines/{fid}/status`, `POST /reports/{rid}/ack`, `POST /medicines`, `POST /medicines/{mid}/status`, `POST /medicine-requests/{req_id}/status`, `POST /walkin` |

---

## 6. Database Tables & RPC Expected in Supabase

- **Core tables:** `profiles`, `slots`, `appointments`, `history`, `consultations`, `reports`, `doctor_leaves`, `notifications`, `support_tickets`, `ambulance_requests`, `medicines`, `medicine_requests`, `reschedule_requests`, `fines`, `kb_chunks`
- **RPC:** `match_chunks(q vector(768))` for cosine-similarity lookup in `assistant.py`

---

## 7. Testing & CI Pipeline (In Order)

```mermaid
flowchart LR
  S1["Stage 1: Ruff Lint (.venv/bin/ruff check .)"] --> S2["Stage 2: Backend API Suite (.venv/bin/pytest -v)"]
  S2 --> S3["Stage 3: Frontend E2E UI (npx playwright test)"]
```

1. **Stage 1 — Lint (`ruff.toml`):** Runs `.venv/bin/ruff check .` across all Python modules and tests (`E`, `F`, `B`, `SIM` rules).
2. **Stage 2 — Backend API Tests (`tests/test_*.py`):** Uses `TestClient(main.app)` backed by `InMemorySupabase` (`tests/conftest.py`) to test Auth/RBAC (`test_auth.py`), Student flows (`test_student_panel.py`), Doctor flows (`test_doctor_panel.py`), and Admin flows (`test_admin_panel.py`).
3. **Stage 3 — Frontend E2E UI Tests (`tests/e2e/panels.spec.mjs`):** `playwright.config.mjs` starts `python3 -m http.server 8012 --directory static` and runs headless Chromium across `login.html`, `admin-login.html`, `student.html`, `doctor.html`, and `admin.html` (tabs, sidebar switching, mobile drawer, password toggle, ambulance `SOMEONE_ELSE` toggle, Emergency modal, dark theme, CSV modal, broadcast toggle, zero `pageerror`).

Run locally from `mac-portal/`:
```bash
./scripts/run_tests.sh
```

In GitHub Actions (`.github/workflows/test.yml`), the same 3 stages run automatically on every `push` to `main` and every `pull_request`.

---

## 8. Running the App Locally

- **Frontend UI Preview Mode (no `.env` required):**
  ```bash
  python3 -m http.server 8000 --bind 127.0.0.1 --directory static
  ```
  Open `http://127.0.0.1:8000/login.html` (or `/student.html`, `/doctor.html`, `/admin.html`, `/admin-login.html`).
- **Full Stack Mode (requires `.env` with `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and optionally `MAC_EMERGENCY_PHONE`, `EMAIL_DOMAIN`, `GEMINI_API_KEY`):**
  ```bash
  .venv/bin/uvicorn main:app --reload
  ```
