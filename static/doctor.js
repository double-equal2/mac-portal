const who = a => esc(a.student?.name || a.walk_in_name);
async function load() {
  const d = await api("/doctor/queue");
  $("reports").innerHTML = d.reports.map(r => `<p>${r.urgent ? "<b>URGENT</b> " : ""}${who(r)}: ${esc(r.description)} <button onclick="ack(${r.id})">Acknowledge</button></p>`).join("") || "None";
  $("queue").innerHTML = d.appointments.map(a => `<p>${time(a.slots?.starts_at)} ${who(a)}: ${esc(a.reason)}</p>`).join("") || "Empty";
  $("appt").innerHTML = d.appointments.map(a => `<option value="${a.id}">${who(a)}</option>`).join("");
}
async function ack(id) { await api("/doctor/ack/" + id, null, "POST"); load(); }
async function save() {
  const body = form("consult");
  body.followup_date ||= null;
  await api("/doctor/consult/" + $("appt").value, body);
  $("consult").reset();
  load();
}
init().then(load);
