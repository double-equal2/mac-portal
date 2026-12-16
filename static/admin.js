async function load() {
  const d = await api("/admin/overview");
  $("alerts").innerHTML = (d.placeholder_flags ? "Warning: red-flag list is still a placeholder.<br>" : "") + d.urgent.map(r => "<b>URGENT:</b> " + esc(r.description)).join("<br>");
  $("pending").innerHTML = d.pending.map(a => `<p>${time(a.slots?.starts_at)} ${esc(a.student.name)}: ${esc(a.reason)}
    <button onclick="decide(${a.id},'APPROVED')">Approve</button> <button class="danger" onclick="decide(${a.id},'REJECTED')">Reject</button></p>`).join("") || "None";
  document.querySelectorAll(".docs").forEach(s => s.innerHTML = d.doctors.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join(""));
  $("counts").innerHTML = Object.entries(d.counts).map(([k, v]) => `${k}: ${v}`).join("<br>");
}
async function decide(id, s) {
  if (s === "REJECTED" && !confirm("Reject?")) return;
  await api(`/admin/decide/${id}/${s}`, null, "POST");
  load();
}
async function send(path, id) { await api("/admin/" + path, form(id)); $(id).reset(); alert("Saved"); load(); }
init().then(load);
