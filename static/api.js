// Shared by every page: theme, toast, confirm/emergency modals, Supabase init, and fetch
let sb, config;
const $ = (id) => document.getElementById(id);
const esc = (t) =>
  String(t ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const time = (t) =>
  t ? new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "Walk-in";
const form = (id) => Object.fromEntries(new FormData($(id)));

function applySavedTheme() {
  const saved = localStorage.getItem("mac_theme") || "light";
  document.documentElement.dataset.theme = saved;
}
applySavedTheme();

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("mac_theme", next);
  const btn = $("themeBtn");
  if (btn) btn.textContent = next === "dark" ? "Light" : "Dark";
}

function toast(message, type = "ok") {
  let stack = $("toastStack");
  if (!stack) {
    stack = document.createElement("div");
    stack.id = "toastStack";
    stack.className = "toast-stack";
    document.body.appendChild(stack);
  }
  const el = document.createElement("div");
  el.className = `toast ${type === "err" ? "toast-err" : "toast-ok"}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

function setConnPill(connected, label) {
  const pill = $("connPill");
  if (!pill) return;
  pill.className = `pill ${connected ? "pill-lime" : "pill-warn"}`;
  pill.textContent = label;
}

function statusPill(status) {
  const s = String(status || "");
  const label = s.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  const cls =
    s === "APPROVED" || s === "COMPLETED" || s === "PAID" || s === "RESOLVED" || s === "PROCURED"
      ? "pill-ok"
      : s === "PENDING_APPROVAL" || s === "PENDING" || s === "IN_PROGRESS" || s === "REQUESTED"
        ? "pill-warn"
        : s === "REJECTED" ||
            s === "NO_SHOW" ||
            s === "URGENT" ||
            s === "UNPAID" ||
            s === "DISPATCH_REQUESTED" ||
            s === "DISPATCHED" ||
            s === "UNAVAILABLE"
          ? "pill-danger"
          : "";
  return `<span class="pill ${cls}">${esc(label)}</span>`;
}

function toggleSidebar(forceOpen) {
  const sbEl = $("appSidebar");
  const bdEl = $("drawerBackdrop");
  if (!sbEl || !bdEl) return;
  const next = typeof forceOpen === "boolean" ? forceOpen : !sbEl.classList.contains("open");
  sbEl.classList.toggle("open", next);
  bdEl.classList.toggle("open", next);
}

function switchPanelView(tab) {
  document.querySelectorAll(".nav-item[data-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  document.querySelectorAll("[data-section]").forEach((sec) => {
    const sections = String(sec.dataset.section || "").split(/\s+/);
    sec.hidden = !sections.includes(tab);
  });
  const activeNav = document.querySelector(`.nav-item[data-tab="${tab}"]`);
  const titleEl = $("activeViewTitle");
  if (activeNav && titleEl) {
    titleEl.textContent = activeNav.dataset.label || "Dashboard";
  }
  toggleSidebar(false);
}

function showModal(title, bodyHtml, { confirmLabel, danger = false, onConfirm } = {}) {
  let backdrop = $("sharedModal");
  if (!backdrop) {
    backdrop = document.createElement("div");
    backdrop.id = "sharedModal";
    backdrop.className = "modal-backdrop";
    backdrop.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true">
      <h3 id="modalTitle"></h3>
      <div id="modalBody" class="item-sub" style="font-size:0.9rem"></div>
      <div class="modal-actions" id="modalActions"></div>
    </div>`;
    document.body.appendChild(backdrop);
  }
  $("modalTitle").textContent = title;
  $("modalBody").innerHTML = bodyHtml;
  const actions = $("modalActions");
  actions.innerHTML = "";

  const close = () => {
    backdrop.hidden = true;
  };
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "btn btn-ghost btn-sm";
  closeBtn.textContent = onConfirm ? "Cancel" : "Close";
  closeBtn.onclick = close;
  actions.appendChild(closeBtn);

  if (onConfirm) {
    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = `btn btn-sm ${danger ? "btn-danger" : "btn-primary"}`;
    okBtn.textContent = confirmLabel || "Confirm";
    okBtn.onclick = async () => {
      close();
      await onConfirm();
    };
    actions.appendChild(okBtn);
  }
  backdrop.hidden = false;
}

function confirmAction(title, message) {
  return new Promise((resolve) => {
    showModal(title, `<p>${esc(message)}</p>`, {
      confirmLabel: "Confirm",
      danger: true,
      onConfirm: () => resolve(true),
    });
  });
}

async function init() {
  const themeBtn = $("themeBtn");
  if (themeBtn) {
    themeBtn.textContent =
      document.documentElement.dataset.theme === "dark" ? "Light" : "Dark";
  }
  try {
    const res = await fetch("/config");
    if (!res.ok) throw new Error("Backend /config unavailable");
    config = await res.json();
    if (!config.url || !config.key) throw new Error("Supabase config missing");
    sb = supabase.createClient(config.url, config.key);
    setConnPill(true, "Connected");
    return true;
  } catch {
    config = { phone: null };
    setConnPill(false, "Offline preview");
    return false;
  }
}

async function api(path, body, method = body ? "POST" : "GET") {
  if (!sb) throw new Error("Backend / Supabase not connected");
  const { data } = await sb.auth.getSession();
  if (!data.session) {
    location.href = "login.html";
    throw new Error("Session required");
  }
  const res = await fetch(path, {
    method,
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      Authorization: "Bearer " + data.session.access_token,
      "Content-Type": "application/json",
    },
  });
  const out = await res.json();
  if (!res.ok) {
    const msg = typeof out.detail === "string" ? out.detail : "Check your input";
    toast(msg, "err");
    throw out;
  }
  return out;
}

async function logout() {
  if (!sb) {
    location.href = "login.html";
    return;
  }
  await sb.auth.signOut();
  location.href = "login.html";
}
