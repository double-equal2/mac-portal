async function load() {
  const connected = await init();
  if (!connected) {
    $("list").innerHTML =
      '<div class="empty">UI Preview Mode — start FastAPI with .env to load live appointments.</div>';
    return;
  }

  const me = await api("/me");
  if (me.name) {
    $("welcomeSub").textContent = `Signed in as ${me.name} (${me.email}).`;
  }
  $("profileBox").hidden = !!me.dob;

  const slots = await api("/student/slots");
  $("kpiSlots").textContent = String(slots.length);
  $("slots").innerHTML =
    slots
      .map(
        (s) =>
          `<option value="${s.id}">${time(s.starts_at)} — ${esc(s.profiles?.name || "Doctor")}</option>`
      )
      .join("") || '<option value="">No free slots available</option>';

  const list = await api("/student/appointments");
  const activeCount = list.filter((a) =>
    ["PENDING_APPROVAL", "APPROVED"].includes(a.status)
  ).length;
  const doneCount = list.filter((a) => a.status === "COMPLETED").length;

  $("kpiActive").textContent = `${activeCount} / 2`;
  $("kpiDone").textContent = String(doneCount);
  $("apptCount").textContent = `${list.length} total`;

  $("list").innerHTML =
    list
      .map((a) => {
        const c = [a.consultations].flat().filter(Boolean)[0];
        const canCancel = ["PENDING_APPROVAL", "APPROVED"].includes(a.status);
        return `<article class="item-row">
          <div style="flex:1; min-width:220px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="item-title">${time(a.slots?.starts_at)}</span>
              ${statusPill(a.status)}
            </div>
            ${a.reason ? `<div class="item-sub">Reason: ${esc(a.reason)}</div>` : ""}
            ${
              c
                ? `<div class="item-sub" style="margin-top:8px; padding-top:8px; border-top:1px solid var(--line);">
                    <strong>Diagnosis:</strong> ${esc(c.diagnosis)}<br>
                    <strong>Prescription:</strong> ${esc(c.prescription || "None")}<br>
                    <strong>Follow-up:</strong> ${esc(c.followup_date || "None")}
                  </div>`
                : ""
            }
          </div>
          ${
            canCancel
              ? `<button type="button" class="btn btn-danger btn-sm" onclick="cancelAppt(${a.id})">Cancel</button>`
              : ""
          }
        </article>`;
      })
      .join("") || '<div class="empty">No appointments booked yet.</div>';
}

async function saveProfile() {
  await api("/student/profile", form("profile"));
  toast("Student profile saved");
  load();
}

async function book() {
  const payload = form("booking");
  if (!payload.slot_id) return toast("Select an available slot first", "err");
  await api("/student/book", payload);
  toast("Appointment requested (pending admin approval)");
  $("booking").reset();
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
  load();
}

function emergency() {
  const phone = config?.phone;
  const body = phone
    ? `<p>Urgent cases never wait for approval. Call the SMVDU Medical Aid Center immediately:</p>
       <div class="banner banner-danger" style="margin-top:10px; font-weight:700; font-size:1.1rem;">${esc(phone)}</div>`
    : `<div class="banner banner-warn">Emergency phone number is not configured yet. Go directly to the MAC or get campus security / someone nearby to assist immediately.</div>`;
  showModal("Medical Emergency Guidance", body);
}

async function report() {
  const description = $("issue").value.trim();
  if (!description) return toast("Describe your symptoms first", "err");
  const r = await api("/student/report", {
    description,
    urgent: $("urg").checked,
  });
  $("issue").value = "";
  $("urg").checked = false;
  if (r.urgent) {
    emergency();
  } else {
    toast("Health report submitted to MAC staff");
  }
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

load();
