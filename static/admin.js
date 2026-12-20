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

load();
