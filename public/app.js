// ShivAiXClaude PWA front-end (no build step). Mobile-first glossy bento UI.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $("#app");
const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ago = (t) => { const s = (Date.now() - Date.parse(t)) / 1000; return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : new Date(t).toLocaleDateString(); };

// Line icons
const P = {
  instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".6" fill="currentColor"/>',
  linkedin: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 10v7M8 7v.01M12 17v-4a2 2 0 0 1 4 0v4M12 10v7"/>',
  gmail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>',
  browser: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  home: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  inbox: '<path d="M4 13h4l1.5 3h5L16 13h4"/><path d="M5 5h14l1 8v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-5z"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M16 5.2a3 3 0 0 1 0 5.6M17.5 14a5 5 0 0 1 3 5"/>',
  play: '<path d="M7 5v14l12-7z"/>', send: '<path d="M5 12h13M13 6l6 6-6 6"/>', arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l2 2"/>', bolt: '<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>',
  shield: '<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z"/><path d="m9 12 2 2 4-4"/>', settings: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3.9a7 7 0 0 0-2-1.2L14.2 3h-4.4l-.4 2.6a7 7 0 0 0-2 1.2l-2.3-.9-2 3.4 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-.9a7 7 0 0 0 2 1.2l.4 2.6h4.4l.4-2.6a7 7 0 0 0 2-1.2l2.3.9 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z"/>',
  check: '<path d="m5 12 5 5 9-10"/>', plus: '<path d="M12 5v14M5 12h14"/>', logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h10"/>',
  film: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 5v14M17 5v14M3 10h4M3 14h4M17 10h4M17 14h4"/>', spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
};
const ic = (n, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24">${P[n] || P.spark}</svg>`;
const avatar = (a) => `<div class="avatar av-${esc(a.role)}">${esc((a.name || a.role || "?")[0].toUpperCase())}</div>`;

async function api(path, opts = {}) {
  const r = await fetch(path, { method: opts.method || (opts.body ? "POST" : "GET"), headers: { "Content-Type": "application/json" }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), { status: r.status });
  return j;
}
function toast(t) { const el = $("#toast"); el.textContent = t; el.style.display = "block"; clearTimeout(toast.t); toast.t = setTimeout(() => (el.style.display = "none"), 3500); }

let me = null, es = null;
const handlers = {};
function connectEvents() {
  if (es) return;
  es = new EventSource("/api/events");
  for (const t of ["activity", "agent", "approval", "team", "onboarding_delta"]) es.addEventListener(t, (e) => handlers[t]?.(JSON.parse(e.data)));
}

async function boot() {
  try { me = await api("/api/me"); } catch { me = null; }
  renderNav();
  $(".tabbar")?.remove(); $(".sticky-cta")?.remove();
  app.onclick = app.onchange = null;
  if (!me) return landing();
  connectEvents();
  ({ claude: connectClaude, onboarding, connect: connectStep, dashboard })[me.step]();
}

function renderNav() {
  $("#nav").innerHTML = me ? `<span class="chip ${me.claude.mode === "live" ? "ok" : "warn"}"><span class="dot"></span>${me.claude.connected ? (me.claude.mode === "live" ? "Claude live" : "Demo") : "Setup"}</span>
    <button class="btn glass icon sm" id="logout" title="Log out">${ic("logout")}</button>` : "";
  $("#logout")?.addEventListener("click", async () => { await api("/api/logout", { body: {} }); location.hash = ""; location.reload(); });
}

function progress(i, label) {
  return `<div class="stephead"><span class="eyebrow">Step ${i} of 4</span><span class="xs muted">${label}</span></div><div class="progress">${[1, 2, 3, 4].map((n) => `<span class="${n <= i ? "on" : ""}"></span>`).join("")}</div>`;
}

// ---------------- Landing + auth ----------------
function landing() {
  app.innerHTML = `<div class="bento">
    <section class="tile dark hero-tile span2 row2"><div class="orb"></div>
      <span class="eyebrow">Your company, staffed</span>
      <h1>A marketing, sales &amp; ops team that <i>never</i> clocks out.</h1>
      <p class="muted" style="max-width:440px">Tell ShivAiXClaude about your business. Your team plans the launch, writes posts and reels, finds buyers, and asks before anything goes public.</p>
    </section>
    <section class="tile span2 row2" id="authtile">
      <div class="tabs"><button class="on" data-t="signup">Create account</button><button data-t="login">Log in</button></div>
      <form id="authf"><div id="namef"><label class="f">Name</label><input name="name" placeholder="Your name" autocomplete="name" /></div>
        <label class="f">Email</label><input name="email" type="email" required autocomplete="email" placeholder="you@company.com" />
        <label class="f">Password</label><input name="password" type="password" required minlength="8" autocomplete="current-password" placeholder="8+ characters" />
        <button class="btn block mt2">Get started ${ic("arrow")}</button></form>
      <p class="xs muted mt">Powered by Claude. Nothing is posted or sent without your permission.</p>
    </section>
    <section class="tile stat"><div class="ico-tile">${ic("instagram")}</div><div><div class="big">3×</div><div class="small muted">posts a week, drafted for you</div></div></section>
    <section class="tile gold stat"><div class="ico-tile">${ic("shield")}</div><div><h3>You approve</h3><div class="small muted">Allow once, or always</div></div></section>
    <section class="tile stat"><div class="ico-tile">${ic("gmail")}</div><div><div class="big">20</div><div class="small muted">buyer leads a week</div></div></section>
    <section class="tile stat"><div class="ico-tile">${ic("users")}</div><div><h3>4 teammates</h3><div class="small muted">Ops · Marketing · Content · Sales</div></div></section>
  </div>`;
  let mode = "signup";
  $$(".tabs button").forEach((b) => b.onclick = () => {
    mode = b.dataset.t; $$(".tabs button").forEach((x) => x.classList.toggle("on", x === b));
    $("#namef").style.display = mode === "signup" ? "" : "none";
    $("#authf .btn").innerHTML = (mode === "signup" ? "Get started " : "Log in ") + ic("arrow");
  });
  $("#authf").onsubmit = async (e) => {
    e.preventDefault();
    try { await api(`/api/${mode}`, { body: Object.fromEntries(new FormData(e.target)) }); boot(); } catch (err) { toast(err.message); }
  };
}

// ---------------- Connect Claude ----------------
function connectClaude() {
  app.innerHTML = `${progress(1, "Connect Claude")}<h2>Power your team</h2><p class="muted small">Claude does the thinking for every teammate. Pick how you'd like to run it.</p>
  <div class="bento mt">
    <section class="tile span2"><div class="row"><div class="ico-tile">${ic("key")}</div><div><h3>Your Anthropic API key</h3><div class="xs muted">Billed to your Anthropic account · encrypted at rest</div></div></div>
      <input id="key" class="mt" type="password" placeholder="sk-ant-…" autocomplete="off" />
      <div class="row mt"><a class="small" href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">Get a key</a><span class="spacer"></span><button class="btn sm" id="savekey">Connect</button></div></section>
    <section class="tile dark span2"><div class="row"><div class="ico-tile" style="color:var(--forest)">${ic("bolt")}</div><div><h3>ShivAiXClaude credits</h3><div class="xs muted">${me.demoAvailable && !me.platformKeyAvailable ? "Preview mode: scripted demo, no AI calls" : "Start right away, nothing to set up"}</div></div></div>
      <button class="btn goldb block mt2" id="platform" ${me.platformKeyAvailable || me.demoAvailable ? "" : "disabled"}>Continue ${ic("arrow")}</button></section>
    <section class="tile span4"><span class="eyebrow">Using Claude Pro or Max?</span><p class="small" style="margin:6px 0 0">Claude subscriptions only work in Claude's own apps; they can't be connected to other products. ShivAiXClaude uses the Claude API, billed separately per use. Your Pro plan isn't affected.</p></section>
  </div>`;
  $("#savekey").onclick = async () => { const b = $("#savekey"); b.disabled = true; b.textContent = "Checking…"; try { await api("/api/claude/key", { body: { apiKey: $("#key").value } }); boot(); } catch (e) { toast(e.message); b.disabled = false; b.textContent = "Connect"; } };
  $("#platform").onclick = async () => { try { await api("/api/claude/platform", { body: {} }); boot(); } catch (e) { toast(e.message); } };
}

// ---------------- Onboarding chat ----------------
async function onboarding() {
  let state = await api("/api/onboarding");
  app.innerHTML = `${progress(2, "Tell us about your business")}<div class="summary" id="summary"></div><div class="chatwrap">
    <section class="tile chat"><div class="msgs" id="msgs"></div>
      <form class="composer" id="cf"><textarea id="ct" rows="1" placeholder="Message…"></textarea><button class="btn" aria-label="Send">${ic("send")}</button></form></section>
    <aside class="side" id="side"></aside></div>`;
  const draw = () => {
    const msgs = state.transcript.length ? state.transcript : [{ role: "assistant", text: "Hi, I'll set up your team.\n\nTell me about the business: what you sell, who buys it, and where you are right now (launching, growing…)." }];
    $("#msgs").innerHTML = msgs.map((m) => `<div class="msg ${m.role}">${esc(m.text)}</div>`).join("");
    $("#msgs").scrollTop = 1e9;
    const p = state.profile || {};
    const facts = Object.entries(p).filter(([, v]) => v && String(v).length);
    $("#summary").innerHTML = `<span class="chip ${facts.length ? "ok" : ""}">${ic("check")} ${facts.length} details saved</span><span class="chip ${state.team?.length ? "ok" : ""}">${ic("users")} ${state.team?.length ? state.team.length + " teammates" : "Team pending"}</span>${state.completed ? `<button class="btn sm" data-next>Continue ${ic("arrow")}</button>` : ""}`;
    $("#side").innerHTML = `<section class="tile"><span class="eyebrow">Business profile</span><div class="kv mt">${facts.map(([k, v]) => `<div><b>${esc(k.replace(/_/g, " "))}</b>${esc(Array.isArray(v) ? v.join(", ") : v)}</div>`).join("") || '<p class="small muted">Fills in as you chat.</p>'}</div></section>
      <section class="tile"><span class="eyebrow">Your team</span><div class="stack mt">${state.team?.length ? state.team.map((a) => `<div class="row">${avatar(a)}<div><b>${esc(a.name)}</b> <span class="xs muted">${esc(a.title)}</span><div class="xs muted">${esc(a.mission)}</div></div></div>`).join("") : '<p class="small muted">Proposed once we understand your goals.</p>'}</div></section>
      ${state.completed ? `<button class="btn block" data-next>Continue to accounts ${ic("arrow")}</button>` : ""}`;
    $$("[data-next]").forEach((b) => b.onclick = () => boot());
  };
  draw();
  let live = null;
  handlers.onboarding_delta = ({ text }) => {
    $(".msg.typing")?.remove();
    if (!live) { live = document.createElement("div"); live.className = "msg assistant"; $("#msgs")?.appendChild(live); }
    live.textContent += text; $("#msgs").scrollTop = 1e9;
  };
  $("#ct").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#cf").requestSubmit(); } };
  $("#cf").onsubmit = async (e) => {
    e.preventDefault();
    const text = $("#ct").value.trim(); if (!text) return;
    $("#ct").value = ""; state.transcript.push({ role: "user", text }); draw();
    const t = document.createElement("div"); t.className = "msg assistant typing"; t.textContent = "Typing…"; $("#msgs").appendChild(t);
    $("#cf button").disabled = true;
    try { state = await api("/api/onboarding/message", { body: { text } }); } catch (err) { toast(err.message); }
    live = null; $("#cf button").disabled = false; draw();
  };
}

// ---------------- Connect accounts + permissions ----------------
async function connectStep() {
  $(".tabbar")?.remove(); $$(".sticky-cta").forEach((e) => e.remove());
  const err = new URLSearchParams(location.hash.split("?")[1] || "").get("error");
  if (err) toast("Connection failed: " + err);
  const [{ integrations, policies, guarded }, ob] = await Promise.all([api("/api/integrations"), api("/api/onboarding")]);
  const started = me.step === "dashboard";
  const auto = (await api("/api/dashboard").catch(() => ({ autopilot: { enabled: true, everyHours: 24 } }))).autopilot || { enabled: true, everyHours: 24 };
  app.innerHTML = `${started ? `<div class="stephead"><span class="eyebrow">Settings</span></div>` : progress(3, "Accounts & permissions")}
  <h2>Connect your channels</h2><p class="muted small">Highlighted ones are what your team asked for.</p>
  <div class="bento mt">${integrations.map((i) => `<section class="tile integ ${i.requested && !i.connected ? "req" : ""}">
      <div class="row"><div class="ico-tile">${ic(i.id)}</div><span class="spacer"></span>${i.connected ? `<span class="chip ok">${ic("check")} On</span>` : i.mode === "demo" ? '<span class="chip warn">Demo</span>' : ""}</div>
      <div><h3>${esc(i.name)}</h3><div class="xs muted">${i.connected ? esc(i.account) : esc(i.requested || i.desc)}</div></div><span class="spacer"></span>
      ${i.connected ? `<button class="btn glass sm" data-dis="${i.id}">Disconnect</button>` : i.mode === "unavailable" ? `<button class="btn glass sm" disabled>Not set up yet</button>` : `<button class="btn sm" data-con="${i.id}">${i.mode === "consent" ? "Allow" : "Connect"}</button>`}</section>`).join("")}
    <section class="tile span2"><div class="row"><div class="ico-tile">${ic("shield")}</div><div><h3>Permissions</h3><div class="xs muted">What happens when a teammate wants to go public</div></div></div>
      <div class="mt">${Object.entries(guarded).map(([k, g]) => `<div class="policy"><span class="small"><b>${esc(g.label)}</b></span><div class="seg" data-pol="${k}">${["ask", "always", "never"].map((v) => `<button class="${(policies[k] || "ask") === v ? "on" : ""}" data-v="${v}">${{ ask: "Ask me", always: "Always allow", never: "Never" }[v]}</button>`).join("")}</div></div>`).join("")}</div></section>
    <section class="tile span2"><div class="row"><div class="ico-tile">${ic("bolt")}</div><div><h3>Autopilot</h3><div class="xs muted">Team runs a work session on a schedule</div></div></div>
      <div class="row mt"><div class="seg" id="autoseg"><button data-a="0" class="${auto.enabled ? "" : "on"}">Off</button>${[6, 12, 24].map((h) => `<button data-a="${h}" class="${auto.enabled && auto.everyHours == h ? "on" : ""}">Every ${h}h</button>`).join("")}</div></div></section>
    <section class="tile span4"><div class="row"><div class="ico-tile">${ic("users")}</div><div><h3>Your team</h3><div class="xs muted">Rename, refocus, add or remove</div></div><span class="spacer"></span>
      <select id="addrole" style="width:auto;padding:9px 12px;font-size:14px">${["marketing", "sales", "management", "content", "support"].map((r) => `<option>${r}</option>`).join("")}</select><button class="btn glass icon" id="add" title="Add">${ic("plus")}</button></div>
      <div class="bento mt" id="team"></div></section>
  </div>
  <div class="sticky-cta"><div class="inner"><span class="small muted" style="flex:1">${integrations.filter((i) => i.connected).length} of ${integrations.length} connected</span>
    ${started ? `<button class="btn" id="back">Done ${ic("check")}</button>` : `<button class="btn goldb" id="start">${ic("play")} Start my business</button>`}</div></div>`;
  document.body.appendChild($(".sticky-cta"));
  let team = ob.team || [];
  let autopilot = { enabled: auto.enabled, everyHours: auto.everyHours || 24 };
  const drawTeam = () => $("#team").innerHTML = team.map((a, i) => `<div class="tile member span2" style="background:rgba(255,255,255,.6)"><div class="row">${avatar(a)}<input value="${esc(a.name)}" data-name="${i}" placeholder="Name" /><button class="btn danger icon" data-rm="${i}" title="Remove">×</button></div><span class="xs muted">${esc(a.title || a.role)}</span><textarea data-mis="${i}" rows="2" placeholder="Mission">${esc(a.mission || "")}</textarea></div>`).join("");
  drawTeam();
  const saveTeam = async () => { team = (await api("/api/team", { method: "PUT", body: { agents: team } })).team; drawTeam(); };
  const click = async (e) => {
    const t = e.target.closest("button"); if (!t) return;
    const d = t.dataset;
    try {
      if (d.con) { t.disabled = true; const r = await api(`/api/integrations/${d.con}/connect`, { body: {} }); if (r.redirect) location.href = r.redirect; else connectStep(); }
      if (d.dis) { await api(`/api/integrations/${d.dis}`, { method: "DELETE" }); connectStep(); }
      if (d.rm !== undefined) { team.splice(+d.rm, 1); await saveTeam(); }
      if (d.v) { const k = t.parentElement.dataset.pol; await api("/api/policies", { method: "PUT", body: { [k]: d.v } }); $$("button", t.parentElement).forEach((b) => b.classList.toggle("on", b === t)); toast("Saved"); }
      if (d.a !== undefined) { autopilot = { enabled: d.a !== "0", everyHours: +d.a || 24 }; $$("#autoseg button").forEach((b) => b.classList.toggle("on", b === t)); if (started) await api("/api/autopilot", { method: "PUT", body: autopilot }); }
      if (t.id === "add") { team.push({ role: $("#addrole").value, name: "" }); await saveTeam(); }
      if (t.id === "back") { location.hash = ""; boot(); }
      if (t.id === "start") { t.disabled = true; await api("/api/team/start", { body: { autopilot: autopilot.enabled, everyHours: autopilot.everyHours } }); location.hash = ""; boot(); }
    } catch (err) { toast(err.message); t.disabled = false; }
  };
  app.onclick = click; $(".sticky-cta").onclick = click;
  app.onchange = async (e) => {
    const d = e.target.dataset;
    if (d.name !== undefined) { team[+d.name].name = e.target.value; await saveTeam(); }
    if (d.mis !== undefined) { team[+d.mis].mission = e.target.value; await saveTeam(); }
  };
}

// ---------------- Dashboard ----------------
let tab = "home";
async function dashboard() {
  $$(".sticky-cta").forEach((e) => e.remove());
  const d = await api("/api/dashboard");
  const pending = d.approvals.filter((a) => a.status === "pending");
  const published = d.content.filter((c) => /published/.test(c.status)).length;
  const working = d.team.filter((a) => a.status === "working");
  const reports = d.activity.filter((e) => e.type === "report").slice(0, 3);
  const nameOf = (id) => d.team.find((a) => a.id === id)?.name || "";
  const views = {
    home: () => `<div class="bento">
      <section class="tile dark status-tile span2"><div class="row"><span class="eyebrow">${esc(d.profile.company_name || "Your company")}</span><span class="spacer"></span>${d.running ? '<span class="chip" style="background:rgba(255,255,255,.12);color:#cfe9d8"><span class="dot pulse"></span>Working</span>' : ""}</div>
        <div><h2 style="font:400 34px/1.05 var(--display)">${d.running ? `${working.length || d.team.length} teammates at work` : "Team is standing by"}</h2>
        <div class="xs muted mt">${d.lastCycleAt ? "Last session " + ago(d.lastCycleAt) : "No sessions yet"} · Autopilot ${d.autopilot.enabled ? `every ${d.autopilot.everyHours}h` : "off"}</div></div>
        <form class="row mt" id="runf"><input id="directive" placeholder="Focus for this session (optional)" /><button class="btn goldb icon" ${d.running ? "disabled" : ""} title="Run team">${ic("play")}</button></form></section>
      <section class="tile gold stat" data-go="inbox" style="cursor:pointer"><span class="eyebrow" style="color:rgba(42,31,12,.6)">Needs you</span><div><div class="big">${pending.length}</div><div class="small muted">approval${pending.length === 1 ? "" : "s"} waiting</div></div></section>
      <section class="tile stat" data-go="content" style="cursor:pointer"><span class="eyebrow">Content</span><div><div class="big">${d.content.length}</div><div class="small muted">${published} published</div></div></section>
      ${d.team.map((a) => `<section class="tile stat" data-go="team" style="cursor:pointer">${avatar(a)}<div><b>${esc(a.name)}</b><div class="xs muted">${esc(a.title)}</div>
        <div class="xs mt" style="color:${a.status === "working" ? "var(--sky)" : "var(--muted)"}"><span class="dot ${a.status === "working" ? "pulse" : ""}"></span> ${a.status === "working" ? esc(a.statusDetail || "Working") : a.lastRunAt ? "Idle · " + ago(a.lastRunAt) : "Idle"}</div></div></section>`).join("")}
      <section class="tile span2" style="align-self:start"><span class="eyebrow">Latest reports</span><div class="feed mt">${reports.map((e) => `<div class="ev ev-report"><span class="mark"></span><div style="flex:1"><time>${esc(nameOf(e.agentId))} · ${ago(e.at)}</time><div class="body">${esc(e.text)}${e.needsFounder ? `<div class="xs mt" style="color:#8a6420"><b>Needs you:</b> ${esc(e.needsFounder)}</div>` : ""}</div></div></div>`).join("") || '<div class="empty">Reports from your team land here.</div>'}</div></section>
      <section class="tile span2" style="align-self:start"><span class="eyebrow">Activity</span><div class="feed mt">${feed(d.activity.slice(0, 12), nameOf)}</div></section>
    </div>`,
    inbox: () => `<h2>Approvals</h2><p class="small muted">Nothing goes public without you.</p><div class="contentgrid mt">${pending.map(apprCard).join("") || '<section class="tile empty">All clear. New requests show up here.</section>'}</div>
      ${d.approvals.some((a) => a.status !== "pending") ? `<section class="tile mt2"><span class="eyebrow">History</span><div class="feed mt">${d.approvals.filter((a) => a.status !== "pending").map((a) => `<div class="ev ${a.status === "executed" ? "ev-published" : a.status === "failed" ? "ev-error" : ""}"><span class="mark"></span><div><time>${ago(a.decidedAt || a.createdAt)} · ${esc(a.status)}</time>${esc(a.label)} ${esc(a.what)}${a.result ? `<div class="xs muted">${esc(a.result.message || a.result.error)}</div>` : ""}</div></div>`).join("")}</div></section>` : ""}`,
    content: () => `<h2>Content</h2><p class="small muted">Everything your team has drafted and published.</p><div class="contentgrid mt">${d.content.map(contentCard).join("") || '<section class="tile empty">No content yet.</section>'}</div>`,
    team: () => `<div class="row"><h2>Team</h2><span class="spacer"></span><button class="btn glass sm" id="settings">${ic("settings")} Settings</button></div>
      <div class="bento mt">${d.team.map((a) => `<section class="tile span2 agent">${avatar(a)}<div style="flex:1;min-width:0"><div class="row"><b>${esc(a.name)}</b><span class="xs muted">${esc(a.title)}</span><span class="spacer"></span>${a.status === "working" ? '<span class="chip blue"><span class="dot pulse"></span>Working</span>' : '<span class="chip">Idle</span>'}</div>
        <div class="small muted mt">${esc(a.mission)}</div>${a.kpis?.length ? `<div class="row wrap mt">${a.kpis.map((k) => `<span class="chip">${esc(k)}</span>`).join("")}</div>` : ""}
        <form data-agent="${a.id}"><input name="t" placeholder="Message ${esc(a.name)}" /><button class="btn icon">${ic("send")}</button></form></div></section>`).join("")}
        <section class="tile span4"><span class="eyebrow">Channels</span><div class="row wrap mt">${d.integrations.map((i) => `<span class="chip ${i.connected ? "ok" : ""}">${ic(i.id)} ${esc(i.name)}</span>`).join("")}</div></section></div>`,
  };
  app.innerHTML = views[tab]();
  if (!$(".tabbar")) document.body.insertAdjacentHTML("beforeend", '<nav class="tabbar"></nav>');
  $(".tabbar").innerHTML = [["home", "home", "Today"], ["inbox", "inbox", "Approvals"], ["content", "grid", "Content"], ["team", "users", "Team"]]
    .map(([k, i, l]) => `<button data-tab="${k}" class="${tab === k ? "on" : ""}">${ic(i)}${l}${k === "inbox" && pending.length ? `<span class="badge">${pending.length}</span>` : ""}</button>`).join("");
  $$(".tabbar button").forEach((b) => b.onclick = () => { tab = b.dataset.tab; window.scrollTo(0, 0); dashboard(); });
  $$("[data-go]").forEach((t) => t.onclick = () => { tab = t.dataset.go; dashboard(); });
  $("#runf") && ($("#runf").onsubmit = async (e) => { e.preventDefault(); try { await api("/api/team/run", { body: { directive: $("#directive").value } }); toast("Session started"); } catch (err) { toast(err.message); } });
  $("#settings") && ($("#settings").onclick = () => connectStep());
  $$("form[data-agent]").forEach((f) => f.onsubmit = async (e) => { e.preventDefault(); const t = f.t.value.trim(); if (!t) return; f.t.value = ""; try { await api(`/api/agents/${f.dataset.agent}/message`, { body: { text: t } }); toast("Sent"); } catch (err) { toast(err.message); } });
  $$("[data-decide]").forEach((b) => b.onclick = async () => {
    const card = b.closest(".appr"); b.disabled = true;
    try {
      const r = await api(`/api/approvals/${card.dataset.id}`, { body: { decision: b.dataset.decide, mediaUrl: card.querySelector("[name=media]")?.value, feedback: card.querySelector("[name=fb]")?.value } });
      toast(r.status === "executed" ? (r.result.message || "Done") : r.status === "failed" ? "Failed: " + r.result.error : "Declined");
    } catch (e) { toast(e.message); }
    dashboard();
  });
}

function feed(items, nameOf) {
  return items.map((e) => `<div class="ev ev-${e.type}"><span class="mark"></span><div><time>${ago(e.at)}</time>${e.type === "report" ? `<b>${esc(nameOf(e.agentId))}:</b> ` : ""}${esc(e.text)}</div></div>`).join("") || '<div class="empty">No activity yet.</div>';
}
function contentPreview(c) {
  if (!c) return "";
  const img = c.platform === "instagram" && c.format !== "reel" ? `<img class="media" src="/media/${c.id}.png" alt="Post preview" loading="lazy" />` : "";
  const reel = c.reel_script ? `<div class="tile" style="padding:12px;background:rgba(22,32,26,.04);box-shadow:none"><div class="row small"><b>${ic("film")}</b><b>${esc(c.reel_script.hook)}</b></div>${(c.reel_script.scenes || []).map((s, i) => `<div class="scene"><b>${i + 1}</b><div>${esc(s.visual)}${s.on_screen_text ? `<div class="xs muted">Text: ${esc(s.on_screen_text)}</div>` : ""}${s.voiceover ? `<div class="xs muted">VO: ${esc(s.voiceover)}</div>` : ""}</div><span class="spacer"></span>${s.seconds ? `<span class="xs muted">${s.seconds}s</span>` : ""}</div>`).join("")}${c.reel_script.audio ? `<div class="xs muted mt">Audio: ${esc(c.reel_script.audio)}</div>` : ""}</div>` : "";
  return `${img}${reel}<pre>${esc(c.caption || "")}${c.hashtags?.length ? "\n\n" + esc(c.hashtags.map((h) => "#" + h.replace(/^#/, "")).join(" ")) : ""}</pre>${c.media_brief ? `<div class="xs muted">Shot idea: ${esc(c.media_brief)}</div>` : ""}`;
}
function contentCard(c) {
  return `<section class="tile content"><div class="row"><div class="ico-tile" style="width:34px;height:34px;border-radius:11px">${ic(c.platform === "email" ? "gmail" : c.platform)}</div><div style="min-width:0"><b>${esc(c.title)}</b><div class="xs muted">${esc(c.agentName)} · ${esc(c.format)}${c.suggested_time ? " · " + esc(c.suggested_time) : ""}</div></div><span class="spacer"></span><span class="chip ${/published/.test(c.status) ? "ok" : /awaiting/.test(c.status) ? "warn" : ""}">${esc(c.status)}</span></div>${contentPreview(c)}</section>`;
}
function apprCard(a) {
  const c = a.payload.content;
  const needsMedia = a.action === "publish_instagram" && c?.format === "reel";
  const icon = a.action === "publish_instagram" ? "instagram" : a.action === "publish_linkedin" ? "linkedin" : "gmail";
  return `<section class="tile appr" data-id="${a.id}"><div class="row"><div class="ico-tile" style="width:34px;height:34px;border-radius:11px">${ic(icon)}</div><div><b>${esc(a.label)}</b><div class="xs muted">${esc(a.agentName)} · ${ago(a.createdAt)}</div></div></div>
    ${a.note ? `<div class="small muted">“${esc(a.note)}”</div>` : ""}
    ${c ? contentPreview(c) : `<pre><b>To</b> ${esc(a.payload.to)}\n<b>Subject</b> ${esc(a.payload.subject)}\n\n${esc(a.payload.body)}</pre>`}
    ${a.action === "publish_instagram" ? `<input name="media" placeholder="${needsMedia ? "Video URL (MP4), required for reels" : "Use your own photo URL (optional)"}" />` : ""}
    <input name="fb" placeholder="Feedback if you decline (optional)" />
    <div class="actions"><button class="btn sm" data-decide="allow">Allow once</button><button class="btn goldb sm" data-decide="always">Always allow</button><button class="btn danger sm deny" data-decide="deny">Decline</button></div></section>`;
}

// live refresh
let rt;
const refresh = () => { clearTimeout(rt); rt = setTimeout(() => { if (me?.step === "dashboard" && $(".tabbar") && !document.activeElement?.matches("input,textarea")) dashboard(); }, 600); };
handlers.activity = handlers.agent = handlers.approval = handlers.team = refresh;

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
window.addEventListener("hashchange", () => { if (location.hash.startsWith("#connect")) boot(); });
boot();
