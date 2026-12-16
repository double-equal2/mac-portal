async function load() {
  await init();
  const me = await api("/me");
  $("profileBox").hidden = !!me.dob;
  const slots = await api("/student/slots");
  $("slots").innerHTML = slots.map(s => `<option value="${s.id}">${time(s.starts_at)} - ${esc(s.profiles.name)}</option>`).join("") || "<option value=''>No free slots</option>";
  const list = await api("/student/appointments");
  $("list").innerHTML = list.map(a => {
    const c = [a.consultations].flat()[0];
    return `<p>${time(a.slots?.starts_at)}: <b>${a.status}</b>
    ${["PENDING_APPROVAL", "APPROVED"].includes(a.status) ? `<button class="danger" onclick="cancelAppt(${a.id})">Cancel</button>` : ""}
    ${c ? `<br>Diagnosis: ${esc(c.diagnosis)}<br>Prescription: ${esc(c.prescription)}<br>Follow-up: ${c.followup_date || "none"}` : ""}</p>`;
  }).join("") || "Nothing yet";
}
async function saveProfile() { await api("/student/profile", form("profile")); load(); }
async function book() { await api("/student/book", form("booking")); load(); }
async function cancelAppt(id) { if (confirm("Cancel this appointment?")) { await api("/student/cancel/" + id, null, "POST"); load(); } }
function emergency() {
  alert(config.phone ? "Call the MAC now: " + config.phone : "Emergency number is not configured. Go to the MAC or get someone nearby to help.");
}
async function report() {
  const r = await api("/student/report", {description: $("issue").value, urgent: $("urg").checked});
  if (r.urgent) emergency(); else alert("Sent");
}
async function ask() { $("ans").textContent = "..."; $("ans").textContent = (await api("/student/ask", {question: $("q").value})).answer; }
load();
