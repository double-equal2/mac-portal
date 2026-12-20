const who = (a) => esc(a.student?.name || a.walk_in_name || "Patient");

function selectPatient(id) {
  $("appt").value = String(id);
  $("diag").focus();
}

async function load() {
  const connected = await init();
  if (!connected) {
    $("reports").innerHTML =
      '<div class="empty">UI Preview Mode — start FastAPI with .env to load live alerts.</div>';
    $("queue").innerHTML =
      '<div class="empty">UI Preview Mode — start FastAPI with .env to load patient queue.</div>';
    return;
  }

  const d = await api("/doctor/queue");
  $("kpiReports").textContent = String(d.reports.length);
  $("kpiQueue").textContent = String(d.appointments.length);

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

  $("queue").innerHTML =
    d.appointments
      .map(
        (a) => `<article class="item-row" style="cursor:pointer;" onclick="selectPatient(${a.id})">
          <div style="flex:1;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="item-title">${who(a)}</span>
              <span class="pill mono">${time(a.slots?.starts_at)}</span>
            </div>
            <div class="item-sub">${esc(a.reason || "No reason entered")}</div>
          </div>
          <span class="pill">Select</span>
        </article>`
      )
      .join("") || '<div class="empty">Patient queue is empty.</div>';

  $("appt").innerHTML =
    d.appointments
      .map((a) => `<option value="${a.id}">${who(a)} — ${time(a.slots?.starts_at)}</option>`)
      .join("") || '<option value="">No assigned patients</option>';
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

load();
