const who = (a) => esc(a.student?.name || a.walk_in_name || "Patient");
let cachedPastConsultations = [];

function selectPatient(id) {
  switchPanelView("queue");
  $("appt").value = String(id);
  $("diag").focus();
  $("secConsult").scrollIntoView({ behavior: "smooth", block: "start" });
}

function inspectPatientHistory(patientName) {
  switchPanelView("patients");
  $("rxSearch").value = patientName;
  renderPastConsultations();
}

function clearPatientFilter() {
  $("rxSearch").value = "";
  renderPastConsultations();
}

function prepReschedule(id) {
  switchPanelView("requests");
  $("reschedAppt").value = String(id);
  $("reschedPref").focus();
}

function renderPastConsultations() {
  const q = ($("rxSearch")?.value || "").trim().toLowerCase();
  const rows = cachedPastConsultations.filter((a) => {
    if (!q) return true;
    const c = [a.consultations].flat().filter(Boolean)[0] || {};
    const hay = [
      a.student?.name,
      a.student?.email,
      a.walk_in_name,
      c.diagnosis,
      c.prescription,
      c.notes,
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });

  $("rxCountBadge").textContent = `${rows.length} records`;
  $("patientHistoryList").innerHTML =
    rows
      .map((a) => {
        const c = [a.consultations].flat().filter(Boolean)[0];
        const patientName = a.student?.name || a.walk_in_name || "Patient";
        return `<article class="item-row">
          <div style="flex:1; min-width:240px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="item-title">${esc(patientName)}</span>
              ${a.student?.email ? `<span class="pill">${esc(a.student.email)}</span>` : ""}
              <span class="pill">${time(a.slots?.starts_at)}</span>
              ${c?.followup_date ? `<span class="pill pill-warn">Revisit: ${esc(c.followup_date)}</span>` : ""}
            </div>
            ${
              c
                ? `<div class="item-sub" style="margin-top:8px;">
                    <strong>Diagnosis:</strong> ${esc(c.diagnosis)}<br>
                    <strong>Prescription:</strong> ${esc(c.prescription || "None")}<br>
                    <strong>Scribe / Clinical Notes:</strong> ${esc(c.notes || "None")}
                  </div>`
                : '<div class="item-sub">No consultation details saved.</div>'
            }
          </div>
          ${
            c?.id
              ? `<button type="button" class="btn btn-ghost btn-sm" onclick='openScribeModal(${c.id}, ${JSON.stringify(patientName)})'>Add Scribe Note</button>`
              : ""
          }
        </article>`;
      })
      .join("") || '<div class="empty">No matching prescriptions or patient notes found.</div>';
}

function openScribeModal(consultationId, patientName) {
  showModal(
    `Add Scribe Note — ${patientName}`,
    `<div class="field"><label for="scribeNoteInput">Clinical / Scribe Note</label><textarea id="scribeNoteInput" placeholder="Add follow-up observation or scribe note..."></textarea></div>`,
    {
      confirmLabel: "Save Note",
      onConfirm: async () => {
        const noteText = $("scribeNoteInput").value.trim();
        if (!noteText) return toast("Enter a note first", "err");
        await api(`/doctor/consultations/${consultationId}/notes`, { notes: noteText });
        toast("Scribe note added");
        load();
      },
    }
  );
}

async function load() {
  const connected = await init();
  if (!connected) {
    $("reports").innerHTML =
      '<div class="empty">Offline preview mode — start FastAPI with .env to load live alerts.</div>';
    $("queue").innerHTML =
      '<div class="empty">Offline preview mode — start FastAPI with .env to load patient queue.</div>';
    return;
  }

  const d = await api("/doctor/queue");
  cachedPastConsultations = d.past_consultations || [];
  const leaves = d.leaves || [];
  const reschedules = d.reschedule_requests || [];
  const meds = d.medicines || [];
  const medReqs = d.medicine_requests || [];

  $("kpiReports").textContent = String(d.reports.length);
  $("kpiQueue").textContent = String(d.appointments.length);
  $("navQueueCount").textContent = String(d.appointments.length);
  $("kpiRx").textContent = String(cachedPastConsultations.length);
  $("kpiReqs").textContent = String(leaves.length + reschedules.length);
  renderDocDashSnapshot(d);

  $("reports").innerHTML =
    d.reports
      .map(
        (r) => `<article class="item-row ${r.urgent ? "urgent-row" : ""}">
          <div style="flex:1; min-width:180px;">
            <div style="display:flex; align-items:center; gap:8px;">
              ${r.urgent ? statusPill("URGENT") : statusPill("REPORT")}
              <span class="item-title">${who(r)}</span>
            </div>
            <div class="item-sub">${esc(r.description)}</div>
          </div>
          <button type="button" class="btn btn-dark btn-sm" onclick="ack(${r.id})">Acknowledge</button>
        </article>`
      )
      .join("") || '<div class="empty">No pending health reports.</div>';

  const revisitIds = new Set(
    cachedPastConsultations.map((p) => p.student_id).filter(Boolean)
  );
  $("queue").innerHTML =
    d.appointments
      .map((a) => {
        const nameRaw = a.student?.name || a.walk_in_name || "Patient";
        const isRevisit = a.student_id && revisitIds.has(a.student_id);
        return `<article class="item-row">
          <div style="flex:1; min-width:200px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="item-title">${esc(nameRaw)}</span>
              <span class="pill">${time(a.slots?.starts_at)}</span>
              ${isRevisit ? '<span class="pill pill-brand">Revisiting patient</span>' : ""}
            </div>
            <div class="item-sub">${esc(a.reason || "No reason entered")}</div>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            <button type="button" class="btn btn-primary btn-sm" onclick="selectPatient(${a.id})">Consult</button>
            ${
              isRevisit
                ? `<button type="button" class="btn btn-ghost btn-sm" onclick='inspectPatientHistory(${JSON.stringify(nameRaw)})'>Past Rx</button>`
                : ""
            }
            <button type="button" class="btn btn-ghost btn-sm" onclick="prepReschedule(${a.id})">Reschedule</button>
          </div>
        </article>`;
      })
      .join("") || '<div class="empty">Patient queue is empty.</div>';

  const apptOpts =
    d.appointments
      .map((a) => `<option value="${a.id}">${who(a)} — ${time(a.slots?.starts_at)}</option>`)
      .join("") || '<option value="">No assigned patients</option>';
  $("appt").innerHTML = apptOpts;
  $("reschedAppt").innerHTML = apptOpts;

  renderPastConsultations();

  $("docLeavesList").innerHTML =
    leaves
      .map(
        (lv) => `<article class="item-row">
          <div style="flex:1;">
            <div style="display:flex; align-items:center; gap:8px;">
              ${statusPill(lv.status || "APPROVED")}
              <span class="item-title">${esc(lv.reason)}</span>
            </div>
            <div class="item-sub">${time(lv.starts_at)} to ${time(lv.ends_at)}</div>
          </div>
        </article>`
      )
      .join("") || '<div class="empty">No leave applications submitted.</div>';

  $("reschedList").innerHTML =
    reschedules
      .map(
        (rq) => `<article class="item-row">
          <div style="flex:1;">
            <div style="display:flex; align-items:center; gap:8px;">
              ${statusPill(rq.status)}
              <span class="item-title">Appt #${esc(rq.appointment_id)}</span>
              ${rq.preferred_time ? `<span class="pill">${esc(rq.preferred_time)}</span>` : ""}
            </div>
            <div class="item-sub">${esc(rq.reason)}</div>
          </div>
        </article>`
      )
      .join("") || '<div class="empty">No reschedule requests submitted.</div>';

  $("docMedStockBadge").textContent = `${meds.length} listed`;
  $("docMedicinesList").innerHTML =
    meds
      .map(
        (m) => `<article class="item-row">
          <div style="flex:1;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="item-title">${esc(m.name)}</span>
              ${m.strength ? `<span class="pill">${esc(m.strength)}</span>` : ""}
              ${m.available ? '<span class="pill pill-ok">Available</span>' : '<span class="pill pill-danger">Out of stock</span>'}
            </div>
            <div class="item-sub">Stock: ${esc(m.stock_qty)}${m.notes ? ` — ${esc(m.notes)}` : ""}</div>
          </div>
        </article>`
      )
      .join("") || '<div class="empty">No medicine inventory available.</div>';

  $("docMedReqsList").innerHTML =
    medReqs
      .map(
        (r) => `<article class="item-row">
          <div style="flex:1;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              ${statusPill(r.status)}
              <span class="item-title">${esc(r.medicine_name)}</span>
              ${r.strength ? `<span class="pill">${esc(r.strength)}</span>` : ""}
            </div>
            ${r.reason ? `<div class="item-sub">${esc(r.reason)}</div>` : ""}
          </div>
        </article>`
      )
      .join("") || '<div class="empty">No medicine requests submitted yet.</div>';
}

async function ack(id) {
  await api("/doctor/ack/" + id, null, "POST");
  toast("Report acknowledged");
  load();
}

async function save() {
  const apptId = $("appt").value;
  if (!apptId) return toast("Select an appointment first", "err");
  const body = form("consult");
  body.followup_date ||= null;
  await api("/doctor/consult/" + apptId, body);
  toast("Consultation saved and marked completed");
  $("consult").reset();
  load();
}

async function applyDoctorLeave() {
  await api("/doctor/leave", form("docLeaveForm"));
  $("docLeaveForm").reset();
  toast("Leave application submitted to MAC Admin");
  load();
}

async function submitRescheduleRequest() {
  const apptId = $("reschedAppt").value;
  if (!apptId) return toast("Select an appointment first", "err");
  await api(`/doctor/appointments/${apptId}/reschedule-request`, form("reschedForm"));
  $("reschedForm").reset();
  toast("Reschedule request sent to MAC Admin");
  load();
}

async function submitDoctorMedicineRequest() {
  await api("/doctor/medicine-requests", form("docMedForm"));
  $("docMedForm").reset();
  toast("Doctor medicine request sent to MAC Admin");
  load();
}

function renderDocDashSnapshot(d) {
  const parts = [];
  for (const r of (d.reports || []).slice(0, 2)) {
    parts.push(`<div class="item-row ${r.urgent ? "urgent-row" : ""}">
      <div>${r.urgent ? statusPill("URGENT") : statusPill("REPORT")} <strong>${who(r)}:</strong> ${esc(r.description)}</div>
      <button type="button" class="btn btn-dark btn-sm" onclick="switchPanelView('queue')">Review</button>
    </div>`);
  }
  for (const a of (d.appointments || []).slice(0, 3)) {
    parts.push(`<div class="item-row">
      <div><strong>${who(a)}</strong> — ${time(a.slots?.starts_at)}${a.reason ? ` (${esc(a.reason)})` : ""}</div>
      <button type="button" class="btn btn-primary btn-sm" onclick="selectPatient(${a.id})">Consult</button>
    </div>`);
  }
  $("docDashSnapshot").innerHTML =
    parts.join("") || '<div class="empty">No unacknowledged reports or waiting patients right now.</div>';
}

switchPanelView("dashboard");
load();
