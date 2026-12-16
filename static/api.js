// Shared by every page: login session and fetch
let sb, config;
const $ = id => document.getElementById(id);
const esc = t => String(t ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const time = t => t ? new Date(t).toLocaleString("en-IN", {timeZone: "Asia/Kolkata"}) : "Walk-in";

async function init() {
  config = await (await fetch("/config")).json();
  sb = supabase.createClient(config.url, config.key);
}
async function api(path, body, method = body ? "POST" : "GET") {
  const {data} = await sb.auth.getSession();
  if (!data.session) location.href = "login.html";
  const res = await fetch(path, {method, body: body && JSON.stringify(body),
    headers: {Authorization: "Bearer " + data.session?.access_token, "Content-Type": "application/json"}});
  const out = await res.json();
  if (!res.ok) { alert(typeof out.detail === "string" ? out.detail : "Check your input"); throw out; }
  return out;
}
const form = id => Object.fromEntries(new FormData($(id)));
async function logout() { await sb.auth.signOut(); location.href = "login.html"; }
