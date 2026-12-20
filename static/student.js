let cachedDoctors = [];
let cachedSlots = [];
let cachedMedicines = [];

function todayIstIso(offsetDays = 0) {
  const nowIst = new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" })
  );
  nowIst.setDate(nowIst.getDate() + offsetDays);
  const y = nowIst.getFullYear();
  const m = String(nowIst.getMonth() + 1).padStart(2, "0");
  const d = String(nowIst.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function slotIstTime(isoStr) {
  return new Date(isoStr).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function renderEmergencyBanner() {
  const banner = $("emergencyPhoneBanner");
  if (!banner) return;
  if (config?.phone) {
    banner.className = "banner banner-danger";
    banner.innerHTML = `<strong>MAC Emergency Phone:</strong> <a href="tel:${esc(config.phone)}" style="text-decoration:underline; font-weight:700;">${esc(config.phone)}</a> — Call immediately for life-threatening emergencies.`;
  } else {
    banner.className = "banner banner-warn";
    banner.textContent =
      "MAC emergency phone number is not configured yet. Go directly to the MAC or contact campus security immediately.";
  }
}

function toggleAmbulancePatient() {
  const isOther = $("ambFor").value === "SOMEONE_ELSE";
  $("ambPatientWrap").hidden = !isOther;
  $("ambPatientName").required = isOther;
  if (!isOther) $("ambPatientName").value = "";
}

function renderSlotControls(slots) {
  const select = $("slots");
  const chips = $("slotChips");
  select.innerHTML =
    slots
      .map(
        (s) =>
          `<option value="${s.id}">${time(s.starts_at)} — ${esc(s.profiles?.name || "Doctor")}</option>`
      )
      .join("") || '<option value="">No free slots for selected doctor/date</option>';

  if (!slots.length) {
    chips.innerHTML =
      '<div class="empty" style="grid-column:1/-1; padding:12px;">No available slots match this doctor and date. Try another date or "All available doctors".</div>';
    return;
  }

  chips.innerHTML = slots
    .map(
      (s, idx) =>
        `<button type="button" class="slot-chip ${idx === 0 ? "selected" : ""}" data-slot="${s.id}" onclick="pickSlot(${s.id})">
          <div>${slotIstTime(s.starts_at)}</div>
          <div style="font-size:0.7rem; opacity:0.85;">${esc(s.profiles?.name || "Doctor")}</div>
        </button>`
    )
    .join("");
  select.value = String(slots[0].id);
}

function pickSlot(id) {
  $("slots").value = String(id);
  syncSlotChip(id);
}

function syncSlotChip(id) {
  document.querySelectorAll(".slot-chip").forEach((btn) => {
    btn.classList.toggle("selected", btn.dataset.slot === String(id));
  });
}

async function refreshSlotFilters() {
  if (!sb) return;
  const doctorId = $("slotDoctor").value;
  const day = $("slotDate").value;
  const params = new URLSearchParams();
  if (doctorId) params.set("doctor_id", doctorId);
  if (day) params.set("day", day);
  const query = params.toString() ? `?${params.toString()}` : "";
  const filtered = await api(`/student/slots${query}`);
  renderSlotControls(filtered);
}

function bookRevisit(doctorId, followupDate, diagnosis) {
  switchPanelView("book");
  if (doctorId) $("slotDoctor").value = doctorId;
  const minDate = todayIstIso(0);
  const maxDate = todayIstIso(7);
  if (followupDate && followupDate >= minDate && followupDate <= maxDate) {
    $("slotDate").value = followupDate;
  } else {
    $("slotDate").value = "";
  }
  $("bookReason").value = `Revisit: ${diagnosis || "Follow-up consultation"}`.slice(0, 120);
  refreshSlotFilters();
  $("secBook").scrollIntoView({ behavior: "smooth", block: "start" });
  toast("Doctor and revisit note loaded — pick an available time slot");
}

function renderNotifications(data) {
  const notices = data.notifications || [];
  const leaves = data.doctor_leaves || [];
  const unread = notices.filter((n) => !n.read_at).length;
  $("unreadBadge").textContent = `${unread} unread`;
  $("kpiAlerts").textContent = String(unread + leaves.length);
  $("navUnreadCount").textContent = String(unread + leaves.length);

  const items = [];
  for (const lv of leaves) {
    const docName = lv.doctor?.name || "Doctor";
    items.push(`<article class="item-row urgent-row">
      <div style="flex:1;">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          ${statusPill("UNAVAILABLE")}
          <span class="item-title">${esc(docName)} is unavailable</span>
        </div>
        <div class="item-sub">${time(lv.starts_at)} to ${time(lv.ends_at)} — ${esc(lv.reason)}</div>
      </div>
    </article>`);
  }
  for (const n of notices) {
    items.push(`<article class="item-row">
      <div style="flex:1;">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          ${statusPill(n.read_at ? "READ" : "NEW")}
          <span class="item-title">${esc(n.title)}</span>
        </div>
        <div class="item-sub">${esc(n.body)}</div>
      </div>
      ${
        !n.read_at
          ? `<button type="button" class="btn btn-ghost btn-sm" onclick="markRead(${n.id})">Mark read</button>`
          : ""
      }
    </article>`);
  }
  $("notificationsList").innerHTML =
    items.join("") || '<div class="empty">No notifications or doctor unavailability alerts.</div>';
}

function renderRecordsAndRevisits(appointments) {
  const completed = appointments.filter((a) => {
    const c = [a.consultations].flat().filter(Boolean)[0];
    return a.status === "COMPLETED" || !!c;
  });
  const revisitsDue = completed.filter((a) => {
    const c = [a.consultations].flat().filter(Boolean)[0];
    return !!c?.followup_date;
  }).length;
  $("kpiRevisits").textContent = String(revisitsDue);

  $("recordsList").innerHTML =
    completed
      .map((a) => {
        const c = [a.consultations].flat().filter(Boolean)[0] || {};
        const docName = a.doctor?.name || "MAC Doctor";
        const fdate = c.followup_date || "";
        return `<article class="item-row">
          <div style="flex:1; min-width:220px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="item-title">${esc(docName)}</span>
              <span class="pill mono">${time(a.slots?.starts_at)}</span>
              ${fdate ? `<span class="pill pill-warn">Revisit: ${esc(fdate)}</span>` : ""}
            </div>
            <div class="item-sub" style="margin-top:6px;">
              <strong>Diagnosis:</strong> ${esc(c.diagnosis || "Pending")}<br>
              <strong>Clinical Notes:</strong> ${esc(c.notes || "None")}<br>
              <strong>Prescription:</strong> ${esc(c.prescription || "None")}
            </div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" onclick='bookRevisit(${JSON.stringify(a.doctor_id || "")}, ${JSON.stringify(fdate)}, ${JSON.stringify(c.diagnosis || "")})'>
            Book Revisit
          </button>
        </article>`;
      })
      .join("") || '<div class="empty">No completed consultations or prescriptions yet.</div>';
}

async function load() {
  $("slotDate").min = todayIstIso(0);
  $("slotDate").max = todayIstIso(7);
  const connected = await init();
  renderEmergencyBanner();

  if (!connected) {
    $("slotChips").innerHTML =
      '<div class="empty" style="grid-column:1/-1; padding:12px;">UI Preview Mode — connect FastAPI + .env to view live doctor time slots.</div>';
    $("list").innerHTML =
      '<div class="empty">UI Preview Mode — connect FastAPI with .env to load live appointments.</div>';
    return;
  }

  const me = await api("/me");
  if (me.name) {
    $("welcomeSub").textContent = `Signed in as ${me.name} (${me.email}).`;
  }
  $("profileBox").hidden = !!me.dob;

  cachedDoctors = await api("/student/doctors");
  $("slotDoctor").innerHTML =
    '<option value="">All available doctors</option>' +
    cachedDoctors.map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join("");

  cachedSlots = await api("/student/slots");
  $("kpiSlots").textContent = String(cachedSlots.length);
  await refreshSlotFilters();

  const [list, notifData, complaints, ambulances, medicines, medRequests, fines] = await Promise.all([
    api("/student/appointments"),
    api("/student/notifications"),
    api("/student/complaints"),
    api("/student/ambulance"),
    api("/student/medicines"),
    api("/student/medicine-requests"),
    api("/student/fines"),
  ]);
  cachedMedicines = medicines || [];
  renderMedicinesList();
  renderMedicineRequests(medRequests || []);
  renderFines(fines || []);

  const activeCount = list.filter((a) => ["PENDING_APPROVAL", "APPROVED"].includes(a.status)).length;
  $("kpiActive").textContent = `${activeCount} / 2`;
  $("navActiveCount").textContent = String(activeCount);
  $("apptCount").textContent = `${list.length} total`;

  $("list").innerHTML =
    list
      .map((a) => {
        const canCancel = ["PENDING_APPROVAL", "APPROVED"].includes(a.status);
        return `<article class="item-row">
          <div style="flex:1; min-width:200px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="item-title">${time(a.slots?.starts_at)}</span>
              ${statusPill(a.status)}
              <span class="pill">${esc(a.doctor?.name || "Doctor")}</span>
            </div>
            ${a.reason ? `<div class="item-sub">Reason: ${esc(a.reason)}</div>` : ""}
          </div>
          ${
            canCancel
              ? `<button type="button" class="btn btn-danger btn-sm" onclick="cancelAppt(${a.id})">Cancel</button>`
              : ""
          }
        </article>`;
      })
      .join("") || '<div class="empty">No appointments booked yet.</div>';

  renderNotifications(notifData);
  renderRecordsAndRevisits(list);

  $("complaintsList").innerHTML =
    complaints
      .map(
        (c) => `<article class="item-row">
          <div style="flex:1;">
            <div style="display:flex; align-items:center; gap:8px;">
              ${statusPill(c.status)}
              <span class="item-title">${esc(c.subject)}</span>
            </div>
            <div class="item-sub">${esc(c.body)}</div>
          </div>
        </article>`
      )
      .join("") || '<div class="empty">No complaints submitted yet.</div>';

  $("ambulanceList").innerHTML =
    ambulances
      .map(
        (a) => `<article class="item-row urgent-row">
          <div style="flex:1;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              ${statusPill(a.status)}
              <span class="item-title">${esc(a.booking_for === "SOMEONE_ELSE" ? `For ${a.patient_name}` : "For Myself")}</span>
            </div>
            <div class="item-sub">Location: ${esc(a.location)} · Phone: ${esc(a.contact_phone)}</div>
          </div>
        </article>`
      )
      .join("");

  renderDashSnapshot(list, notifData, fines || []);
}

function renderFines(fines) {
  const unpaid = fines.filter((f) => f.status === "UNPAID");
  const unpaidTotal = unpaid.reduce((acc, f) => acc + Number(f.amount || 0), 0);
  $("kpiFines").textContent = `INR ${unpaidTotal}`;
  $("finesBadge").textContent = `${unpaid.length} unpaid`;
  $("navFinesCount").textContent = String(unpaid.length);

  $("finesList").innerHTML =
    fines
      .map(
        (f) => `<article class="item-row ${f.status === "UNPAID" ? "urgent-row" : ""}">
          <div style="flex:1;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              ${statusPill(f.status)}
              <span class="item-title mono">INR ${esc(f.amount)}</span>
              ${f.ambulance_request_id ? `<span class="pill">Ambulance #${esc(f.ambulance_request_id)}</span>` : ""}
            </div>
            <div class="item-sub">${esc(f.reason)}</div>
          </div>
        </article>`
      )
      .join("") || '<div class="empty">No fines imposed on your account.</div>';
}

function renderDashSnapshot(list, notifData, fines) {
  const parts = [];
  for (const f of fines.filter((x) => x.status === "UNPAID").slice(0, 2)) {
    parts.push(`<div class="item-row urgent-row">
      <div><strong>Unpaid Ambulance Fine:</strong> INR ${esc(f.amount)} — ${esc(f.reason)}</div>
      <button type="button" class="btn btn-danger btn-sm" onclick="switchPanelView('fines')">View Fines</button>
    </div>`);
  }
  for (const lv of (notifData.doctor_leaves || []).slice(0, 2)) {
    parts.push(`<div class="item-row">
      <div><strong>Doctor Unavailable:</strong> ${esc(lv.doctor?.name || "Doctor")} (${time(lv.starts_at)} – ${time(lv.ends_at)})</div>
      <button type="button" class="btn btn-ghost btn-sm" onclick="switchPanelView('notifications')">Details</button>
    </div>`);
  }
  for (const a of list.slice(0, 2)) {
    parts.push(`<div class="item-row">
      <div><strong>${esc(a.doctor?.name || "Appointment")}:</strong> ${time(a.slots?.starts_at)} ${statusPill(a.status)}</div>
      <button type="button" class="btn btn-ghost btn-sm" onclick="switchPanelView('book')">Manage</button>
    </div>`);
  }
  $("dashSnapshot").innerHTML =
    parts.join("") || '<div class="empty">No upcoming visits, doctor leaves, or fines today.</div>';
}

function renderMedicinesList() {
  const q = ($("medSearch")?.value || "").trim().toLowerCase();
  const availCount = cachedMedicines.filter((m) => m.available).length;
  $("medAvailBadge").textContent = `${availCount} available`;
  const rows = cachedMedicines.filter(
    (m) =>
      !q ||
      m.name.toLowerCase().includes(q) ||
      String(m.strength || "").toLowerCase().includes(q)
  );
  $("medicinesList").innerHTML =
    rows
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
        </article>`
      )
      .join("") || '<div class="empty">No medicines match your search.</div>';
}

function renderMedicineRequests(rows) {
  $("medRequestsList").innerHTML =
    rows
      .map(
        (r) => `<article class="item-row">
          <div style="flex:1;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              ${statusPill(r.status)}
              <span class="item-title">${esc(r.medicine_name)}</span>
              ${r.strength ? `<span class="pill mono">${esc(r.strength)}</span>` : ""}
            </div>
            ${r.reason ? `<div class="item-sub">${esc(r.reason)}</div>` : ""}
          </div>
        </article>`
      )
      .join("") || '<div class="empty">No medicine requests submitted yet.</div>';
}

async function submitMedicineRequest() {
  await api("/student/medicine-requests", form("medReqForm"));
  $("medReqForm").reset();
  toast("Medicine request sent to MAC administration");
  switchPanelView("dashboard");
load();
}

async function saveProfile() {
  await api("/student/profile", form("profile"));
  toast("Student profile saved");
  switchPanelView("dashboard");
load();
}

async function book() {
  const payload = form("booking");
  if (!payload.slot_id) return toast("Select an available time slot first", "err");
  await api("/student/book", payload);
  toast("Appointment requested (pending admin approval)");
  $("bookReason").value = "";
  switchPanelView("dashboard");
load();
}

async function cancelAppt(id) {
  const confirmed = await confirmAction(
    "Cancel appointment?",
    "This frees the consultation slot for other students."
  );
  if (!confirmed) return;
  await api("/student/cancel/" + id, null, "POST");
  toast("Appointment cancelled");
  switchPanelView("dashboard");
load();
}

async function markRead(id) {
  await api(`/student/notifications/${id}/read`, null, "POST");
  switchPanelView("dashboard");
load();
}

async function submitComplaint() {
  await api("/student/complaints", form("complaintForm"));
  $("complaintForm").reset();
  toast("Complaint registered with MAC staff");
  switchPanelView("dashboard");
load();
}

async function requestAmbulance() {
  const payload = form("ambulanceForm");
  if (payload.booking_for === "SOMEONE_ELSE" && !String(payload.patient_name || "").trim()) {
    return toast("Enter the patient's name", "err");
  }
  await api("/student/ambulance", payload);
  $("ambulanceForm").reset();
  toggleAmbulancePatient();
  toast("Ambulance dispatch requested");
  emergency();
  switchPanelView("dashboard");
load();
}

function emergency() {
  const phone = config?.phone;
  const body = phone
    ? `<p>Urgent cases never wait for approval. Call the SMVDU Medical Aid Center or ambulance desk immediately:</p>
       <div class="banner banner-danger" style="margin-top:10px; font-weight:700; font-size:1.1rem;">${esc(phone)}</div>`
    : `<div class="banner banner-warn">Emergency phone number is not configured yet. Go directly to the MAC or get campus security / someone nearby to assist immediately.</div>`;
  showModal("Emergency & Ambulance Guidance", body);
}

async function report() {
  const description = $("issue").value.trim();
  if (!description) return toast("Describe your symptoms first", "err");
  const r = await api("/student/report", { description, urgent: $("urg").checked });
  $("issue").value = "";
  $("urg").checked = false;
  if (r.urgent) emergency();
  else toast("Health report submitted to MAC staff");
}

async function ask() {
  const question = $("q").value.trim();
  if (!question) return toast("Enter a question first", "err");
  $("ans").hidden = false;
  $("ans").textContent = "Searching MAC knowledge base...";
  try {
    const res = await api("/student/ask", { question });
    $("ans").textContent = res.answer;
  } catch {
    $("ans").textContent = "Assistant is currently unavailable.";
  }
}

switchPanelView("dashboard");
load();
