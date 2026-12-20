let cachedDoctors = [];
let cachedSlots = [];

function toggleDocPw() {
  const input = $("docPass");
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  $("docPwToggle").textContent = show ? "Hide" : "Show";
}

function toggleStuPw() {
  const input = $("stuPass");
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  $("stuPwToggle").textContent = show ? "Hide" : "Show";
}

function toggleNotifyTarget() {
  const all = $("notifyAll").checked;
  $("notifyTargetWrap").hidden = all;
}

function renderAlerts(d) {
  const alertHtml = [];
  if (!d.emergency_phone_configured) {
    alertHtml.push(
      '<div class="banner banner-warn"><strong>Safety Notice:</strong> MAC_EMERGENCY_PHONE is not configured in .env yet.</div>'
    );
  }
  if (d.placeholder_flags) {
    alertHtml.push(
      '<div class="banner banner-warn"><strong>Warning:</strong> red_flags.json still contains placeholder keywords pending MAC doctor approval.</div>'
    );
  }
  $("alerts").innerHTML = alertHtml.join("");
}

function renderAmbulances(rows) {
  $("ambBadge").textContent = `${rows.length} requests`;
  $("ambulancesList").innerHTML =
    rows
      .map((a) => {
        const whoLabel =
          a.booking_for === "SOMEONE_ELSE"
            ? `For Someone Else: ${a.patient_name}`
            : `For Self: ${a.patient_name}`;
        return `<article class="item-row urgent-row">
          <div style="flex:1; min-width:220px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              ${statusPill(a.status)}
              <span class="item-title">${esc(whoLabel)}</span>
            </div>
            <div class="item-sub">
              <strong>Dispatch to:</strong> ${esc(a.location)}<br>
              <strong>Callback Phone:</strong> <a href="tel:${esc(a.contact_phone)}" style="text-decoration:underline;">${esc(a.contact_phone)}</a>
              ${a.notes ? `<br><strong>Notes:</strong> ${esc(a.notes)}` : ""}
            </div>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            <button type="button" class="btn btn-danger btn-sm" onclick="setAmbulanceStatus(${a.id}, 'DISPATCHED')">Dispatch</button>
            <button type="button" class="btn btn-dark btn-sm" onclick="setAmbulanceStatus(${a.id}, 'ARRIVED')">Arrived</button>
            <button type="button" class="btn btn-primary btn-sm" onclick="setAmbulanceStatus(${a.id}, 'COMPLETED')">Complete</button>
            ${
              a.requested_by
                ? `<button type="button" class="btn btn-ghost btn-sm" onclick='openFineModal(${JSON.stringify(a.requested_by)}, ${JSON.stringify(a.requester?.name || a.requester?.email || a.patient_name)}, ${a.id})'>Impose Fine</button>`
                : ""
            }
          </div>
        </article>`;
      })
      .join("") || '<div class="empty">No ambulance requests right now.</div>';
}

function renderUrgentReports(rows) {
  $("urgentBadge").textContent = `${rows.length} urgent`;
  $("urgentReportsList").innerHTML =
    rows
      .map(
        (r) => `<article class="item-row urgent-row">
          <div style="flex:1;">
            <div style="display:flex; align-items:center; gap:8px;">
              ${statusPill("URGENT")}
              <span class="item-title">${esc(r.student?.name || r.student?.email || "Student")}</span>
            </div>
            <div class="item-sub">${esc(r.description)}</div>
          </div>
          <button type="button" class="btn btn-dark btn-sm" onclick="ackReport(${r.id})">Acknowledge</button>
        </article>`
      )
      .join("") || '<div class="empty">No unacknowledged urgent reports.</div>';
}

function doctorSelectHtml(idPrefix, selectedId) {
  const opts = cachedDoctors
    .map(
      (x) =>
        `<option value="${x.id}" ${x.id === selectedId ? "selected" : ""}>${esc(x.name || x.email)}</option>`
    )
    .join("");
  return `<select id="${idPrefix}" style="width:auto; min-width:150px; padding:6px 8px; font-size:0.8rem;">${opts}</select>`;
}

function slotSelectHtml(idPrefix, selectedSlotId) {
  const opts =
    `<option value="">Keep current slot</option>` +
    cachedSlots
      .map(
        (s) =>
          `<option value="${s.id}" ${s.id === selectedSlotId ? "selected" : ""}>${time(s.starts_at)} — ${esc(s.profiles?.name || "")}</option>`
      )
      .join("");
  return `<select id="${idPrefix}" style="width:auto; min-width:170px; padding:6px 8px; font-size:0.8rem;">${opts}</select>`;
}

function renderPendingAndActive(d) {
  $("pendingBadge").textContent = `${d.pending.length} pending`;
  $("pending").innerHTML =
    d.pending
      .map(
        (a) => `<article class="item-row">
          <div style="flex:1; min-width:220px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="item-title">${esc(a.student?.name || "Student")}</span>
              <span class="pill mono">${time(a.slots?.starts_at)}</span>
            </div>
            <div class="item-sub">${esc(a.reason || "No reason entered")}</div>
            <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:8px;">
              ${doctorSelectHtml(`assignDoc_${a.id}`, a.doctor_id)}
              ${slotSelectHtml(`assignSlot_${a.id}`, a.slot_id)}
            </div>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            <button type="button" class="btn btn-primary btn-sm" onclick="assignAndApprove(${a.id}, true)">Assign &amp; Approve</button>
            <button type="button" class="btn btn-danger btn-sm" onclick="decide(${a.id}, 'REJECTED')">Reject</button>
          </div>
        </article>`
      )
      .join("") || '<div class="empty">No pending approvals.</div>';

  const approved = (d.active_appointments || []).filter((a) => a.status === "APPROVED");
  $("activeBadge").textContent = `${approved.length} active`;
  $("activeVisits").innerHTML =
    approved
      .map(
        (a) => `<article class="item-row">
          <div style="flex:1; min-width:200px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="item-title">${esc(a.student?.name || a.walk_in_name || "Patient")}</span>
              <span class="pill mono">${time(a.slots?.starts_at)}</span>
              <span class="pill">${esc(a.doctor?.name || "Doctor")}</span>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:8px;">
              ${doctorSelectHtml(`reassignDoc_${a.id}`, a.doctor_id)}
              <button type="button" class="btn btn-ghost btn-sm" onclick="reassignOnly(${a.id})">Reassign</button>
            </div>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            <button type="button" class="btn btn-dark btn-sm" onclick="setApptStatus(${a.id}, 'COMPLETED')">Complete</button>
            <button type="button" class="btn btn-ghost btn-sm" onclick="setApptStatus(${a.id}, 'NO_SHOW')">No-Show</button>
            <button type="button" class="btn btn-danger btn-sm" onclick="setApptStatus(${a.id}, 'CANCELLED')">Cancel</button>
          </div>
        </article>`
      )
      .join("") || '<div class="empty">No active approved visits.</div>';
}

function renderComplaintsAndLeaves(d) {
  const complaints = d.complaints || [];
  const openCount = complaints.filter((c) => c.status === "OPEN" || c.status === "IN_PROGRESS").length;
  $("compBadge").textContent = `${openCount} open`;
  $("complaintsList").innerHTML =
    complaints
      .map(
        (c) => `<article class="item-row">
          <div style="flex:1; min-width:200px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              ${statusPill(c.status)}
              <span class="item-title">${esc(c.subject)}</span>
            </div>
            <div class="item-sub">${esc(c.student?.name || c.student?.email || "Student")}: ${esc(c.body)}</div>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            <button type="button" class="btn btn-ghost btn-sm" onclick="setComplaintStatus(${c.id}, 'IN_PROGRESS')">In Progress</button>
            <button type="button" class="btn btn-primary btn-sm" onclick="setComplaintStatus(${c.id}, 'RESOLVED')">Resolve</button>
          </div>
        </article>`
      )
      .join("") || '<div class="empty">No student complaints registered.</div>';

  $("leavesList").innerHTML = (d.leaves || [])
    .map((lv) => {
      const st = lv.status || "APPROVED";
      return `<article class="item-row">
        <div style="flex:1;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            ${statusPill(st)}
            <span class="item-title">${esc(lv.doctor?.name || "Doctor")} — ${esc(lv.reason)}</span>
          </div>
          <div class="item-sub">${time(lv.starts_at)} to ${time(lv.ends_at)}</div>
        </div>
        ${
          st === "PENDING"
            ? `<div style="display:flex; gap:6px;">
                <button type="button" class="btn btn-primary btn-sm" onclick="decideLeave(${lv.id}, 'APPROVED')">Approve</button>
                <button type="button" class="btn btn-danger btn-sm" onclick="decideLeave(${lv.id}, 'REJECTED')">Reject</button>
              </div>`
            : ""
        }
      </article>`;
    })
    .join("");

  const reschedules = d.reschedule_requests || [];
  $("reschedBadge").textContent = `${reschedules.filter((r) => r.status === "PENDING").length} pending`;
  $("rescheduleList").innerHTML =
    reschedules
      .map(
        (rq) => `<article class="item-row">
          <div style="flex:1;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              ${statusPill(rq.status)}
              <span class="item-title">${esc(rq.doctor?.name || "Doctor")} · Appt #${esc(rq.appointment_id)}</span>
              ${rq.preferred_time ? `<span class="pill">${esc(rq.preferred_time)}</span>` : ""}
            </div>
            <div class="item-sub">${esc(rq.reason)}</div>
          </div>
          ${
            rq.status === "PENDING"
              ? `<div style="display:flex; gap:6px;">
                  <button type="button" class="btn btn-primary btn-sm" onclick="decideReschedule(${rq.id}, 'APPROVED')">Approve</button>
                  <button type="button" class="btn btn-danger btn-sm" onclick="decideReschedule(${rq.id}, 'REJECTED')">Reject</button>
                </div>`
              : ""
          }
        </article>`
      )
      .join("") || '<div class="empty">No doctor reschedule requests.</div>';

  $("historyList").innerHTML =
    (d.history || [])
      .map(
        (h) => `<div class="item-row" style="padding:9px 12px;">
          <span class="mono" style="font-size:0.8rem;">Appt #${esc(h.appointment_id)}</span>
          ${statusPill(h.status)}
        </div>`
      )
      .join("") || '<div class="empty">No recent transitions logged.</div>';

  const meds = d.medicines || [];
  $("medStockBadge").textContent = `${meds.length} listed`;
  $("medicinesList").innerHTML =
    meds
      .map(
        (m) => `<article class="item-row">
          <div style="flex:1;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="item-title">${esc(m.name)}</span>
              ${m.strength ? `<span class="pill mono">${esc(m.strength)}</span>` : ""}
              ${m.available ? '<span class="pill pill-ok">Available</span>' : '<span class="pill pill-danger">Out of stock</span>'}
            </div>
            <div class="item-sub">Stock: ${esc(m.stock_qty)}${m.notes ? ` · ${esc(m.notes)}` : ""}</div>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" onclick="toggleMedicine(${m.id}, ${!m.available})">
            ${m.available ? "Mark Out of Stock" : "Mark Available"}
          </button>
        </article>`
      )
      .join("") || '<div class="empty">No medicines added yet.</div>';

  const medReqs = d.medicine_requests || [];
  $("medReqBadge").textContent = `${medReqs.length} requests`;
  $("medRequestsList").innerHTML =
    medReqs
      .map((r) => {
        const roleTag = (r.requester_role || r.student?.role || "STUDENT").toUpperCase();
        const roleBadge =
          roleTag === "DOCTOR"
            ? '<span class="pill pill-brand">Doctor Request</span>'
            : '<span class="pill">Student Request</span>';
        return `<article class="item-row">
          <div style="flex:1; min-width:200px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              ${roleBadge}
              ${statusPill(r.status)}
              <span class="item-title">${esc(r.medicine_name)}</span>
              ${r.strength ? `<span class="pill mono">${esc(r.strength)}</span>` : ""}
            </div>
            <div class="item-sub">${esc(r.student?.name || r.student?.email || "Requester")}${r.reason ? ` — ${esc(r.reason)}` : ""}</div>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            <button type="button" class="btn btn-ghost btn-sm" onclick="setMedRequestStatus(${r.id}, 'APPROVED')">Approve</button>
            <button type="button" class="btn btn-primary btn-sm" onclick="setMedRequestStatus(${r.id}, 'PROCURED')">Procured</button>
            <button type="button" class="btn btn-danger btn-sm" onclick="setMedRequestStatus(${r.id}, 'UNAVAILABLE')">Unavailable</button>
          </div>
        </article>`;
      })
      .join("") || '<div class="empty">No medicine requests yet.</div>';
}

async function load() {
  const connected = await init();
  if (!connected) {
    $("alerts").innerHTML =
      '<div class="banner banner-warn">UI Preview Mode — start FastAPI with .env to load live approvals, dispatch queue, and complaints.</div>';
    $("counts").innerHTML = [
      "PENDING APPROVAL",
      "APPROVED",
      "AMBULANCE REQUESTS",
      "OPEN COMPLAINTS",
    ]
      .map(
        (label) => `<div class="kpi-card">
          <div class="kpi-label">${label}</div>
          <div class="kpi-value mono">—</div>
        </div>`
      )
      .join("");
    return;
  }

  const d = await api("/admin/overview");
  cachedDoctors = d.doctors || [];
  cachedSlots = d.free_slots || [];

  const docOptions =
    cachedDoctors
      .map((x) => `<option value="${x.id}">${esc(x.name || x.email)}</option>`)
      .join("") || '<option value="">No doctors created yet</option>';
  document.querySelectorAll(".docs").forEach((s) => {
    s.innerHTML = docOptions;
  });

  const stuOpts =
    (d.students || [])
      .map((s) => `<option value="${s.id}">${esc(s.name || s.email)} (${esc(s.email)})</option>`)
      .join("") || '<option value="">No students registered yet</option>';
  document.querySelectorAll(".students-select").forEach((el) => {
    el.innerHTML = stuOpts;
  });

  const openComplaints = (d.complaints || []).filter((c) => c.status !== "CLOSED" && c.status !== "RESOLVED").length;
  const activeAmbulances = (d.ambulances || []).filter((a) => a.status !== "COMPLETED" && a.status !== "CANCELLED").length;
  const unpaidFines = (d.fines || []).filter((f) => f.status === "UNPAID").length;
  $("navAmbCount").textContent = String(activeAmbulances);
  $("navPendingCount").textContent = String((d.pending || []).length);
  $("navFinesCount").textContent = String(unpaidFines);
  $("navCompCount").textContent = String(openComplaints);

  $("counts").innerHTML = [
    ["Pending Approval", d.counts?.PENDING_APPROVAL || 0],
    ["Approved Visits", d.counts?.APPROVED || 0],
    ["Ambulance Active", activeAmbulances],
    ["Open Complaints", openComplaints],
    ["Unpaid Fines", unpaidFines],
  ]
    .map(
      ([label, val]) => `<div class="kpi-card">
        <div class="kpi-label">${label}</div>
        <div class="kpi-value mono">${val}</div>
      </div>`
    )
    .join("");

  renderAlerts(d);
  renderAmbulances(d.ambulances || []);
  renderUrgentReports(d.urgent || []);
  renderPendingAndActive(d);
  renderComplaintsAndLeaves(d);
  renderFinesLedger(d.fines || []);
  renderAdminDashSnapshot(d);
}

async function assignAndApprove(aid, approve) {
  const doctorId = $(`assignDoc_${aid}`).value;
  const slotVal = $(`assignSlot_${aid}`).value;
  await api(`/admin/appointments/${aid}/assign`, {
    doctor_id: doctorId,
    slot_id: slotVal ? Number(slotVal) : null,
    approve,
  });
  toast("Doctor assigned and student notified");
  load();
}

async function reassignOnly(aid) {
  const doctorId = $(`reassignDoc_${aid}`).value;
  await api(`/admin/appointments/${aid}/assign`, { doctor_id: doctorId, approve: false });
  toast("Doctor reassigned");
  load();
}

async function setApptStatus(aid, status) {
  if (status === "CANCELLED") {
    const ok = await confirmAction("Cancel appointment?", "This releases the slot and marks the visit cancelled.");
    if (!ok) return;
  }
  await api(`/admin/appointments/${aid}/status`, { status });
  toast(`Appointment marked ${status.toLowerCase()}`);
  load();
}

async function decide(id, status) {
  if (status === "REJECTED") {
    const ok = await confirmAction("Reject appointment?", "The student's hold will be released and marked REJECTED.");
    if (!ok) return;
  }
  await api(`/admin/decide/${id}/${status}`, null, "POST");
  toast(`Appointment ${status.toLowerCase()}`);
  load();
}

async function setAmbulanceStatus(id, status) {
  await api(`/admin/ambulance/${id}/status`, { status });
  toast(`Ambulance status updated: ${status.toLowerCase()}`);
  load();
}

async function ackReport(id) {
  await api(`/admin/reports/${id}/ack`, null, "POST");
  toast("Urgent report acknowledged");
  load();
}

async function setComplaintStatus(id, status) {
  await api(`/admin/complaints/${id}/status`, { status });
  toast(`Complaint marked ${status.toLowerCase()}`);
  load();
}

async function sendStudentNotification() {
  const payload = {
    send_to_all: $("notifyAll").checked,
    recipient_id: $("notifyAll").checked ? null : $("notifyStudent").value || null,
    title: $("notifyTitle").value.trim(),
    body: $("notifyBody").value.trim(),
  };
  const res = await api("/admin/notifications", payload);
  $("notifyForm").reset();
  toggleNotifyTarget();
  toast(`Notification sent to ${res.sent} student(s)`);
}

async function send(path, id, successMsg) {
  await api("/admin/" + path, form(id));
  $(id).reset();
  toast(successMsg);
  load();
}

async function addStudentAccount() {
  const payload = form("stuForm");
  if (!payload.dob) payload.dob = null;
  if (!payload.gender) payload.gender = null;
  if (!payload.hostel) payload.hostel = null;
  await api("/admin/student", payload);
  $("stuForm").reset();
  toast("Student account provisioned");
  load();
}

async function addMedicine() {
  const payload = {
    name: $("medName").value.trim(),
    strength: $("medStrength").value.trim(),
    stock_qty: Number($("medQty").value || 0),
    available: $("medAvail").checked,
    notes: $("medNotes").value.trim(),
  };
  await api("/admin/medicines", payload);
  $("medForm").reset();
  $("medQty").value = "50";
  $("medAvail").checked = true;
  toast("Medicine added to MAC inventory");
  load();
}

async function toggleMedicine(id, available) {
  await api(`/admin/medicines/${id}/status`, { available });
  toast(available ? "Medicine marked available" : "Medicine marked out of stock");
  load();
}

async function setMedRequestStatus(id, status) {
  await api(`/admin/medicine-requests/${id}/status`, { status });
  toast(`Medicine request marked ${status.toLowerCase()}`);
  load();
}

async function decideLeave(id, status) {
  await api(`/admin/leaves/${id}/decide`, { status });
  toast(`Doctor leave ${status.toLowerCase()}`);
  load();
}

async function decideReschedule(id, status) {
  await api(`/admin/reschedule-requests/${id}/status`, { status });
  toast(`Reschedule request ${status.toLowerCase()}`);
  load();
}

function renderFinesLedger(fines) {
  const unpaid = fines.filter((f) => f.status === "UNPAID").length;
  $("finesBadge").textContent = `${unpaid} unpaid`;
  $("finesList").innerHTML =
    fines
      .map(
        (f) => `<article class="item-row ${f.status === "UNPAID" ? "urgent-row" : ""}">
          <div style="flex:1; min-width:200px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              ${statusPill(f.status)}
              <span class="item-title mono">INR ${esc(f.amount)}</span>
              <span class="pill">${esc(f.student?.name || f.student?.email || "Student")}</span>
              ${f.ambulance_request_id ? `<span class="pill">Ambulance #${esc(f.ambulance_request_id)}</span>` : ""}
            </div>
            <div class="item-sub">${esc(f.reason)}</div>
          </div>
          ${
            f.status === "UNPAID"
              ? `<div style="display:flex; gap:6px;">
                  <button type="button" class="btn btn-primary btn-sm" onclick="setFineStatus(${f.id}, 'PAID')">Mark Paid</button>
                  <button type="button" class="btn btn-ghost btn-sm" onclick="setFineStatus(${f.id}, 'WAIVED')">Waive</button>
                </div>`
              : ""
          }
        </article>`
      )
      .join("") || '<div class="empty">No fines imposed yet.</div>';
}

function openFineModal(studentId, studentLabel, ambId) {
  showModal(
    `Impose Fine — ${studentLabel}`,
    `<div class="field"><label for="modalFineAmt">Fine Amount (INR)</label><input id="modalFineAmt" type="number" min="1" step="1" placeholder="e.g., 500"></div>
     <div class="field"><label for="modalFineReason">Reason</label><textarea id="modalFineReason" placeholder="Called ambulance #${ambId} without medical need..."></textarea></div>`,
    {
      confirmLabel: "Impose Fine",
      danger: true,
      onConfirm: async () => {
        const amount = Number($("modalFineAmt").value || 0);
        const reason = $("modalFineReason").value.trim();
        if (amount <= 0 || !reason) return toast("Enter valid amount and reason", "err");
        await api("/admin/fines", { student_id: studentId, ambulance_request_id: ambId, amount, reason });
        toast(`Fine of INR ${amount} imposed`);
        load();
      },
    }
  );
}

async function submitFineForm() {
  const payload = form("fineForm");
  payload.amount = Number(payload.amount || 0);
  await api("/admin/fines", payload);
  $("fineForm").reset();
  toast("Fine imposed on student account");
  load();
}

async function setFineStatus(id, status) {
  await api(`/admin/fines/${id}/status`, { status });
  toast(`Fine marked ${status.toLowerCase()}`);
  load();
}

function renderAdminDashSnapshot(d) {
  const parts = [];
  for (const a of (d.ambulances || []).filter((x) => x.status !== "COMPLETED").slice(0, 2)) {
    parts.push(`<div class="item-row urgent-row">
      <div>${statusPill(a.status)} <strong>${esc(a.patient_name)}</strong> at ${esc(a.location)}</div>
      <button type="button" class="btn btn-danger btn-sm" onclick="switchPanelView('emergency')">Dispatch</button>
    </div>`);
  }
  for (const p of (d.pending || []).slice(0, 2)) {
    parts.push(`<div class="item-row">
      <div><strong>Pending Request:</strong> ${esc(p.student?.name || "Student")} (${time(p.slots?.starts_at)})</div>
      <button type="button" class="btn btn-primary btn-sm" onclick="switchPanelView('approvals')">Assign</button>
    </div>`);
  }
  $("adminDashSnapshot").innerHTML =
    parts.join("") || '<div class="empty">No active ambulance dispatches or pending approvals right now.</div>';
}

function parseCsvRows(text) {
  const rows = [];
  let row = [], cell = "", inQuotes = false;
  const clean = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i], next = clean[i + 1];
    if (ch === '"' && inQuotes && next === '"') { cell += '"'; i++; }
    else if (ch === '"') { inQuotes = !inQuotes; }
    else if (ch === "," && !inQuotes) { row.push(cell.trim()); cell = ""; }
    else if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (ch === "\r" && next === "\n") i++;
      row.push(cell.trim());
      if (row.some((v) => v !== "")) rows.push(row);
      row = []; cell = "";
    } else { cell += ch; }
  }
  row.push(cell.trim());
  if (row.some((v) => v !== "")) rows.push(row);
  return rows;
}

function triggerDoctorCsv() {
  const input = $("docCsvFile");
  input.value = "";
  input.click();
}

function downloadDoctorCsvTemplate() {
  const sample = "name,email,password\nDr. Demo One,doctor.demo1@smvdu.ac.in,TempPass#2026\nDr. Demo Two,doctor.demo2@smvdu.ac.in,TempPass#2026\n";
  const blob = new Blob([sample], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "doctors_template.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}

async function handleDoctorCsv(input) {
  const file = input.files?.[0];
  if (!file) return;
  const box = $("docImportResult");
  box.hidden = true;

  const csvText = await file.text();
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    toast("CSV must include a header row and at least one doctor", "err");
    return;
  }

  const headers = rows[0].map((h) => h.toLowerCase());
  const nameIdx = headers.indexOf("name");
  const emailIdx = headers.indexOf("email");
  const passIdx = headers.indexOf("password");
  if (nameIdx === -1 || emailIdx === -1 || passIdx === -1) {
    box.className = "banner banner-danger";
    box.textContent = "Missing required columns: name, email, password.";
    box.hidden = false;
    return;
  }

  const records = rows.slice(1).map((r) => ({
    name: r[nameIdx] || "",
    email: r[emailIdx] || "",
    password: r[passIdx] || "",
  }));

  const previewList = records
    .slice(0, 5)
    .map((r) => `<li><strong>${esc(r.name)}</strong> — <span class="mono">${esc(r.email)}</span></li>`)
    .join("");
  const extra = records.length > 5 ? `<p class="item-sub">...and ${records.length - 5} more.</p>` : "";

  if (!sb) {
    showModal(
      `CSV Parsed (${records.length} doctors)`,
      `<p>UI Preview Mode: parsed from <strong>${esc(file.name)}</strong>. Connect FastAPI + Supabase to create accounts.</p><ul style="margin:8px 0 0 18px;">${previewList}</ul>${extra}`
    );
    return;
  }

  showModal(
    `Import ${records.length} doctor${records.length === 1 ? "" : "s"}?`,
    `<p>Accounts will be created from <strong>${esc(file.name)}</strong>:</p><ul style="margin:8px 0 0 18px;">${previewList}</ul>${extra}`,
    {
      confirmLabel: "Import Doctors",
      onConfirm: async () => {
        const res = await api("/admin/doctors/import", { csv_text: csvText });
        const createdCount = res.created.length;
        const failedCount = res.failed.length;
        box.className = `banner ${failedCount ? "banner-warn" : "banner-ok"}`;
        box.innerHTML =
          `Imported <strong>${createdCount}</strong> doctor(s).` +
          (failedCount
            ? ` <strong>${failedCount}</strong> failed:<br>` +
              res.failed.map((f) => `Row ${f.row} (${esc(f.email)}): ${esc(f.error)}`).join("<br>")
            : "");
        box.hidden = false;
        toast(`Imported ${createdCount} doctor(s)`);
        load();
      },
    }
  );
}

switchPanelView("dashboard");
load();
