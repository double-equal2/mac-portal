function toggleDocPw() {
  const input = $("docPass");
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  $("docPwToggle").textContent = show ? "Hide" : "Show";
}

async function load() {
  const connected = await init();
  if (!connected) {
    $("alerts").innerHTML =
      '<div class="banner banner-warn">UI Preview Mode — start FastAPI with .env to load live approvals and counts.</div>';
    $("counts").innerHTML = [
      "PENDING_APPROVAL",
      "APPROVED",
      "COMPLETED",
      "CANCELLED",
    ]
      .map(
        (label) => `<div class="kpi-card">
          <div class="kpi-label">${label.replaceAll("_", " ")}</div>
          <div class="kpi-value mono">—</div>
        </div>`
      )
      .join("");
    return;
  }

  const d = await api("/admin/overview");
  const alertHtml = [];
  if (d.placeholder_flags) {
    alertHtml.push(
      '<div class="banner banner-warn"><strong>Warning:</strong> red_flags.json still contains placeholder keywords pending MAC doctor approval.</div>'
    );
  }
  for (const r of d.urgent) {
    alertHtml.push(
      `<div class="banner banner-danger"><strong>URGENT REPORT:</strong> ${esc(r.description)}</div>`
    );
  }
  $("alerts").innerHTML = alertHtml.join("");

  $("pendingBadge").textContent = `${d.pending.length} pending`;
  $("pending").innerHTML =
    d.pending
      .map(
        (a) => `<article class="item-row">
          <div style="flex:1; min-width:200px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="item-title">${esc(a.student?.name || "Student")}</span>
              <span class="pill mono">${time(a.slots?.starts_at)}</span>
            </div>
            <div class="item-sub">${esc(a.reason || "No reason entered")}</div>
          </div>
          <div style="display:flex; gap:8px;">
            <button type="button" class="btn btn-primary btn-sm" onclick="decide(${a.id}, 'APPROVED')">Approve</button>
            <button type="button" class="btn btn-danger btn-sm" onclick="decide(${a.id}, 'REJECTED')">Reject</button>
          </div>
        </article>`
      )
      .join("") || '<div class="empty">No pending approvals.</div>';

  const docOptions =
    d.doctors
      .map((x) => `<option value="${x.id}">${esc(x.name)}</option>`)
      .join("") || '<option value="">No doctors created yet</option>';
  document.querySelectorAll(".docs").forEach((s) => {
    s.innerHTML = docOptions;
  });

  const entries = Object.entries(d.counts);
  $("counts").innerHTML =
    entries
      .map(
        ([k, v]) => `<div class="kpi-card">
          <div class="kpi-label">${esc(k.replaceAll("_", " "))}</div>
          <div class="kpi-value mono">${v}</div>
        </div>`
      )
      .join("") ||
    '<div class="kpi-card"><div class="kpi-label">Appointments</div><div class="kpi-value mono">0</div></div>';
}

async function decide(id, status) {
  if (status === "REJECTED") {
    const ok = await confirmAction(
      "Reject appointment?",
      "The student's hold will be released and marked REJECTED."
    );
    if (!ok) return;
  }
  await api(`/admin/decide/${id}/${status}`, null, "POST");
  toast(`Appointment ${status.toLowerCase()}`);
  load();
}

async function send(path, id, successMsg) {
  await api("/admin/" + path, form(id));
  $(id).reset();
  toast(successMsg);
  load();
}

load();
