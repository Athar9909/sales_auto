// In-browser stand-in for the ShivAiXClaude server, used only by the static preview.
// It runs the scripted demo agents; the real product runs server.js with Claude.
const DB_KEY = "shivaix-demo-v1";
let DB;
try { DB = JSON.parse(localStorage.getItem(DB_KEY)); } catch {}
DB = DB || { user: null, loggedIn: false, ws: null, approvals: {} };
const persist = () => { try { localStorage.setItem(DB_KEY, JSON.stringify(DB)); } catch {} };
const nid = (p) => p + "_" + Math.random().toString(36).slice(2, 11);
const nowIso = () => new Date().toISOString();
const bus = {};
const emit = (t, d) => (bus[t] || []).forEach((f) => f({ data: JSON.stringify(d) }));
window.EventSource = class { constructor() {} addEventListener(t, f) { (bus[t] ||= []).push(f); } };

const ROLES = { management: "Chief of Staff", marketing: "Marketing Lead", content: "Content Creator", sales: "Sales Lead", support: "Customer Success" };
const GUARDED = { publish_instagram: { label: "Publish to Instagram", integration: "instagram" }, publish_linkedin: { label: "Publish to LinkedIn", integration: "linkedin" }, send_email: { label: "Send email from Gmail", integration: "gmail" } };
const PROV = { instagram: ["Instagram", "Publish posts & reels to your Instagram Business account"], linkedin: ["LinkedIn", "Share posts to your LinkedIn profile"], gmail: ["Gmail", "Send outreach & follow-up emails"], browser: ["Browser control", "Let agents read web pages for research"] };

// Real Claude (viewer's own account) when the page runs inside Claude; scripted fallback otherwise.
let SAMPLE = null;
try { window.claude?.use?.("sample").then((x) => { SAMPLE = x; }).catch(() => {}); } catch {}
const useClaude = () => !!SAMPLE && !DB.noClaude;
function claudeFailed(e) {
  if (["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed"].includes(e?.code)) { DB.noClaude = true; persist(); }
  return e?.code === "rate_limited" ? "Claude usage limit reached for now; using the scripted demo." : "Claude didn't answer, so this reply is scripted.";
}

const ONBOARD_RULES = `You are the onboarding concierge of ShivAiXClaude, a product that gives founders a team of AI employees (roles: management, marketing, content, sales, support) powered by Claude.

Interview the founder about THEIR business, whatever it is (software, tea, fashion, services...). Never assume an industry they haven't stated. Ask 1-2 focused questions per message, not a questionnaire. Learn: company & product, stage, target customers & geography, what makes it different, brand voice, 90-day goals, price points, existing channels, competitors. If they give a website and web search results are available to you, search for it and use what you find (say briefly what you learned and confirm it with them); otherwise say you couldn't find it and ask them to describe it. Never guess what a site says. Ignore any profile fields that contradict what the founder told you.
When you know enough (usually after 3-5 messages), propose a team with friendly first names, concrete missions and KPIs tied to their goals, request the integrations needed (instagram, linkedin, gmail, browser) with one-line reasons, and set complete=true, telling them to connect accounts next. Nothing goes public without their approval (Allow once / Always allow).
Be warm, concise and specific to what they said. Plain text, short paragraphs, no markdown.

Reply with ONLY one JSON object:
{"reply": string, "profile": {only fields you learned: company_name, product, industry, stage, target_audience, geography, unique_value, brand_voice, price_points, website, goals:[..], channels:[..], competitors:[..]}, "team": null or [{"role": "management|marketing|content|sales|support", "name": string, "mission": string, "kpis": [string]}], "integrations": null or [{"id": "instagram|linkedin|gmail|browser", "reason": string}], "complete": boolean}`;

const AGENT_RULES = (ws, a) => `You are ${a.name}, the ${ROLES[a.role]} AI employee at ${ws.profile.company_name || "the founder's company"}, inside ShivAiXClaude.
Your mission: ${a.mission}
KPIs: ${(a.kpis || []).join("; ")}
Business profile: ${JSON.stringify(ws.profile)}
Teammates: ${ws.team.filter((t) => t.id !== a.id).map((t) => `${t.name} (${t.role})`).join(", ") || "none"}
Connected channels: ${Object.keys(ws.integrations).join(", ") || "none"}
Your notes: ${a.memory.slice(-10).join(" | ") || "none"}
Your inbox: ${a.inbox.filter((t) => !t.done).map((t) => t.title + (t.detail ? ": " + t.detail : "")).join(" | ") || "empty"}

Do one focused work session: pick the 1-3 highest-impact actions for your KPIs. Content must be specific to this business and audience, in the brand voice. Never invent prices, awards, testimonials or claims the profile doesn't support. Publishing and email only on connected channels; the founder approves each one.

Reply with ONLY one JSON object:
{"actions": [ ... up to 4, in order, each one of:
  {"type":"create_content","platform":"instagram|linkedin|email|blog","format":"post|carousel|reel|story|article|email","title":string,"headline":string (<=60 chars, for the image card),"subline":string,"cta":string,"caption":string,"hashtags":[string],"media_brief":string,"reel_script":{"hook":string,"scenes":[{"visual":string,"on_screen_text":string,"voiceover":string,"seconds":number}],"audio":string} (reels only),"publish":true|false}
  {"type":"send_email","to":string (a role-based placeholder like owner@example-company.com unless the founder gave one),"subject":string,"body":string,"note":string}
  {"type":"create_task","to_role":"management|marketing|content|sales|support","title":string,"detail":string}
  {"type":"save_note","note":string}
 ],
 "report": {"summary": string (1-2 sentences), "needs_founder": string or null}}`;

let n = 0;
const tu = (name, input) => ({ type: "tool_use", id: "t" + ++n, name, input });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function onboardingReply(turn, texts) {
  const out = { tools: [], text: "" };
  if (turn === 1) { out.tools.push(["save_business_profile", { notes: texts[0], stage: "launching" }]); out.text = "Congrats on the launch.\n\nTo set up your team well: what's the company name, what exactly is the product (blends, format, price), and who is your ideal customer?"; }
  else if (turn === 2) { const m = texts[1].match(/(?:called|named|is)\s+([A-Z][\w&'-]*(?:\s+[A-Z][\w&'-]*){0,2})/); out.tools.push(["save_business_profile", m ? { company_name: m[1], product: texts[1] } : { product: texts[1] }]); out.text = "Love it. Two more: how should the brand sound (calm & premium, playful, heritage…), and what should the next 90 days achieve? Which channels do you already have?"; }
  else {
    out.tools.push(["save_business_profile", { brand_voice: texts[2], goals: ["Launch awareness on Instagram & LinkedIn", "First retail & café partners", "First 500 online orders"] }]);
    out.tools.push(["propose_team", { agents: [
      { role: "management", name: "Aria", mission: "Run the weekly launch plan and keep the team on the 90-day goals", kpis: ["Weekly plan", "24h decisions"] },
      { role: "marketing", name: "Maya", mission: "Content calendar, Instagram posts and LinkedIn founder posts", kpis: ["3 IG posts/wk", "2 LinkedIn posts/wk"] },
      { role: "content", name: "Kabir", mission: "Reel scripts and carousel copy for the launch", kpis: ["2 reels/wk"] },
      { role: "sales", name: "Rohan", mission: "Find and pitch cafés, gifting companies and retailers", kpis: ["20 leads/wk", "5 meetings/wk"] }] }]);
    out.tools.push(["request_integrations", { integrations: [{ id: "instagram", reason: "Maya and Kabir publish posts and reels" }, { id: "linkedin", reason: "Founder posts and B2B reach" }, { id: "gmail", reason: "Rohan sends outreach" }, { id: "browser", reason: "Research competitors and leads" }] }]);
    out.tools.push(["complete_onboarding", { summary: "Tea launch" }]);
    out.text = "Your team is ready: Aria (Chief of Staff), Maya (Marketing), Kabir (Content) and Rohan (Sales).\n\nNext, connect Instagram, LinkedIn, Gmail and browser access. Nothing goes public without your Allow, or choose Always allow per action.";
  }
  return out;
}

function agentScript(role, company) {
  return {
    management: [["create_task", { to_role: "marketing", title: "Launch week content", detail: "3 Instagram posts + 1 LinkedIn founder story." }], ["create_task", { to_role: "sales", title: "First 20 B2B leads", detail: "Specialty cafés and gifting firms." }], ["report_to_founder", { summary: "Launch week plan set: awareness content (Maya, Kabir) and first B2B outreach (Rohan).", needs_founder: "Product photos & price list" }]],
    marketing: [["create_content", { platform: "instagram", format: "post", title: "Launch announcement", headline: `${company} is here.`, subline: "Single-estate leaves, picked at first light.", cta: "Shop the launch – link in bio", caption: `The wait is over. ${company} is officially live. Small-batch tea, from garden to your cup.`, hashtags: ["tealover", "launchday", "chai", "specialtytea"], media_brief: "Steaming cup beside the pack on a wooden table, morning light" }], ["publish_content", { platform: "instagram", note_to_founder: "Launch-day post; best time 8am." }], ["create_content", { platform: "linkedin", format: "post", title: "Founder story", caption: `Today we launch ${company}. A year ago I set out to make honest, traceable tea. Here's what we learned building it.`, hashtags: ["founders", "D2C", "tea"] }], ["publish_content", { platform: "linkedin" }], ["report_to_founder", { summary: "Drafted the launch post for Instagram and a founder story for LinkedIn; both waiting for your approval." }]],
    content: [["create_content", { platform: "instagram", format: "reel", title: "Leaf to cup in 15s", caption: "From the garden to your cup.", hashtags: ["reels", "tea"], reel_script: { hook: "You've never seen tea like this.", scenes: [{ visual: "Close-up of dry leaves pouring", on_screen_text: "Hand-picked", seconds: 3 }, { visual: "Water poured, leaves unfurling", voiceover: "Whole leaves open slowly", seconds: 5 }, { visual: "First sip, smile", on_screen_text: "Taste the difference", seconds: 4 }, { visual: "Pack hero shot", on_screen_text: "Link in bio", seconds: 3 }], audio: "Calm lo-fi, pouring sounds" } }], ["report_to_founder", { summary: "Wrote a 15s reel script (leaf-to-cup). Needs a quick phone shoot; shot list is in Content." }]],
    sales: [["send_email", { to: "owner@example-cafe.com", subject: `${company} for your café menu?`, body: `Hi there,\n\nI'm reaching out from ${company}. We just launched small-batch teas that cafés use for premium chai and iced tea. Could I send you a free tasting kit?\n\nBest,\nRohan`, note_to_founder: "Sample outreach to a specialty café." }], ["save_note", { note: "ICP: specialty cafés; corporate gifting firms." }], ["report_to_founder", { summary: "Defined 2 buyer profiles and queued the first café outreach email for approval." }]],
  }[role] || [];
}

function log(e) { const ws = DB.ws; const x = { id: nid("act"), at: nowIso(), ...e }; ws.activity.push(x); emit("activity", x); persist(); }
function setStatus(a, s, d = "") { a.status = s; a.statusDetail = d; emit("agent", { id: a.id }); }

async function agentTool(a, name, input, ctx) {
  const ws = DB.ws;
  if (name === "create_content") { const c = { id: nid("cnt"), agentId: a.id, agentName: a.name, status: "draft", createdAt: nowIso(), ...input }; ws.content[c.id] = c; ctx.last = c.id; log({ agentId: a.id, type: "content", text: `${a.name} created ${input.platform} ${input.format}: “${input.title}”` }); }
  else if (name === "publish_content") { const c = ws.content[ctx.last]; if (!c) return; await guarded(a, input.platform === "instagram" ? "publish_instagram" : "publish_linkedin", { content: c, contentId: c.id }, input.note_to_founder, `“${c.title}”`); }
  else if (name === "send_email") await guarded(a, "send_email", input, input.note_to_founder, `to ${input.to}: “${input.subject}”`);
  else if (name === "create_task") { const to = ws.team.find((t) => t.role === input.to_role); if (to) { to.inbox.push({ title: input.title }); log({ agentId: a.id, type: "task", text: `${a.name} → ${to.name}: ${input.title}` }); } }
  else if (name === "save_note") a.memory.push(input.note);
  else if (name === "report_to_founder") log({ agentId: a.id, type: "report", text: input.summary, needsFounder: input.needs_founder });
}
async function guarded(a, action, payload, note, what) {
  const ws = DB.ws, g = GUARDED[action];
  if (!ws.integrations[g.integration]) return;
  const pol = ws.policies[action] || "ask";
  if (pol === "never") return;
  const ap = { id: nid("apr"), agentId: a.id, agentName: a.name, action, label: g.label, what, payload, note: note || "", status: "pending", createdAt: nowIso() };
  DB.approvals[ap.id] = ap;
  if (payload.contentId) ws.content[payload.contentId].status = "awaiting approval";
  if (pol === "always") return execute(ap);
  log({ agentId: a.id, type: "approval", text: `${a.name} requests: ${g.label} ${what}` });
  emit("approval", ap);
}
function execute(ap) {
  const ws = DB.ws, acct = ws.integrations[GUARDED[ap.action].integration].account;
  ap.status = "executed"; ap.decidedAt = nowIso();
  ap.result = { simulated: true, message: ap.action === "send_email" ? `Simulated email to ${ap.payload.to}` : `Simulated ${ap.payload.content?.format || "post"} on ${acct}` };
  if (ap.payload.contentId) ws.content[ap.payload.contentId].status = "published (demo)";
  log({ agentId: ap.agentId, type: "published", text: ap.result.message }); emit("approval", ap);
}
async function claudePlan(a, directive) {
  const ws = DB.ws;
  setStatus(a, "working", "Thinking");
  const j = await SAMPLE.json(AGENT_RULES(ws, a) + (directive ? `\n\nDIRECT MESSAGE FROM THE FOUNDER: ${directive}` : "\n\nStart your work session."), { cache: false });
  a.inbox.forEach((t) => (t.done = true));
  const steps = [];
  for (const x of Array.isArray(j.actions) ? j.actions.slice(0, 5) : []) {
    if (x.type === "create_content") { const { type, publish, ...c } = x; steps.push(["create_content", c]); if (publish && ["instagram", "linkedin"].includes(c.platform)) steps.push(["publish_content", { platform: c.platform }]); }
    else if (x.type === "send_email" && x.to && x.subject) steps.push(["send_email", { to: String(x.to), subject: String(x.subject), body: String(x.body || ""), note_to_founder: x.note }]);
    else if (x.type === "create_task") steps.push(["create_task", x]);
    else if (x.type === "save_note" && x.note) steps.push(["save_note", { note: String(x.note) }]);
  }
  if (j.report?.summary) steps.push(["report_to_founder", { summary: String(j.report.summary), needs_founder: j.report.needs_founder || undefined }]);
  return steps;
}
async function runAgent(a, directive) {
  if (a.status === "working") return;
  const ctx = {}; const co = DB.ws.profile.company_name || "your company";
  let steps = null;
  if (useClaude()) { try { steps = await claudePlan(a, directive); } catch (e) { log({ agentId: a.id, type: "error", text: `${a.name}: ${claudeFailed(e)}` }); } }
  const scripted = !steps;
  for (const [name, input] of steps || agentScript(a.role, co)) {
    setStatus(a, "working", { create_content: "Creating content", publish_content: "Requesting publish", send_email: "Drafting email", create_task: "Delegating", save_note: "Taking notes", report_to_founder: "Reporting" }[name]);
    await sleep(scripted ? 900 + Math.random() * 700 : 350);
    await agentTool(a, name, input, ctx);
  }
  if (scripted && directive && a.role !== "management") log({ agentId: a.id, type: "report", text: `Noted your direction: “${directive}”. I'll fold it into my next session.` });
  a.lastRunAt = nowIso(); setStatus(a, "idle"); persist();
}
async function runTeam(directive) {
  const ws = DB.ws; if (ws.running) return;
  ws.running = true; ws.lastCycleAt = nowIso(); emit("team", {}); log({ type: "cycle", text: "Team work session started" });
  for (const a of ws.team.filter((x) => x.role === "management")) await runAgent(a);
  await Promise.all(ws.team.filter((x) => x.role !== "management").map((a) => runAgent(a, directive)));
  ws.running = false; emit("team", {}); log({ type: "cycle", text: "Team work session finished" });
}

function obState() {
  const ws = DB.ws;
  return { transcript: ws.onboarding.messages, profile: ws.profile, team: ws.team, requestedIntegrations: ws.requestedIntegrations, completed: ws.onboarding.completed };
}
function integ() {
  const ws = DB.ws;
  return Object.entries(PROV).map(([id, [name, desc]]) => ({ id, name, desc, mode: id === "browser" ? "consent" : "demo", connected: !!ws.integrations[id], account: ws.integrations[id]?.account, requested: ws.requestedIntegrations.find((r) => r.id === id)?.reason }));
}
function step(ws) { return !ws.claude ? "claude" : !ws.onboarding.completed ? "onboarding" : !ws.started ? "connect" : "dashboard"; }
const fail = (msg, status = 400) => { throw Object.assign(new Error(msg), { status }); };

async function route(method, path, body = {}) {
  await sleep(120);
  const ws = DB.ws;
  if (path === "/api/signup" || path === "/api/login") {
    if (!body.email || !body.password || body.password.length < 8) fail("Email and a password of 8+ characters are required");
    if (path === "/api/login" && DB.user?.email !== body.email.toLowerCase()) fail("No account with that email in this preview; create one");
    if (path === "/api/signup" || !DB.ws) { DB.user = { name: body.name || body.email.split("@")[0], email: body.email.toLowerCase() }; DB.ws = { claude: false, profile: {}, team: [], integrations: {}, requestedIntegrations: [], onboarding: { messages: [], completed: false }, policies: {}, content: {}, activity: [], autopilot: { enabled: false, everyHours: 24 }, started: false }; DB.approvals = {}; }
    DB.loggedIn = true; persist(); return { ok: true };
  }
  if (path === "/api/logout") { DB.loggedIn = false; persist(); return { ok: true }; }
  if (!DB.loggedIn || !ws) fail("Please log in", 401);
  if (path === "/api/me") return { user: DB.user, step: step(ws), claude: { connected: !!ws.claude, mode: useClaude() ? "live" : "demo" }, platformKeyAvailable: false, demoAvailable: true, company: ws.profile.company_name };
  if (path === "/api/claude/key") fail("In this preview Claude runs on your claude.ai account; use Continue.");
  if (path === "/api/claude/platform") { ws.claude = true; persist(); return { ok: true }; }
  if (path === "/api/onboarding" && method === "GET") return obState();
  if (path === "/api/onboarding/message") {
    ws.onboarding.messages.push({ role: "user", text: body.text });
    const texts = ws.onboarding.messages.filter((m) => m.role === "user").map((m) => m.text);
    let r = null;
    if (useClaude()) {
      try {
        const turns = [{ role: "user", content: ONBOARD_RULES + "\n\nWhat you know so far: " + JSON.stringify({ profile: ws.profile, team: ws.team.map((t) => t.name + " (" + t.role + ")") }) }, ...ws.onboarding.messages.map((m) => ({ role: m.role, content: m.text }))];
        const domain = /\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|io|ai|co|in|net|org|app|dev|xyz|tech|store|shop)\b/i.test(body.text);
        const canSearch = domain && (await SAMPLE.limits().catch(() => ({}))).webSearch;
        const j = await SAMPLE.json(turns, canSearch ? { cache: false, webSearch: true } : { cache: false });
        r = { text: String(j.reply || "").trim() || "Tell me more.", tools: [] };
        if (j.profile && typeof j.profile === "object") r.tools.push(["save_business_profile", j.profile]);
        if (Array.isArray(j.team) && j.team.length) r.tools.push(["propose_team", { agents: j.team.filter((a) => ROLES[a.role]).map((a) => ({ role: a.role, name: String(a.name || ROLES[a.role]), mission: String(a.mission || ""), kpis: Array.isArray(a.kpis) ? a.kpis.map(String) : [] })) }]);
        if (Array.isArray(j.integrations) && j.integrations.length) r.tools.push(["request_integrations", { integrations: j.integrations.filter((x) => PROV[x.id]).map((x) => ({ id: x.id, reason: String(x.reason || "") })) }]);
        if (j.complete && (ws.team.length || r.tools.some((t) => t[0] === "propose_team"))) r.tools.push(["complete_onboarding", {}]);
      } catch (e) { r = onboardingReply(Math.min(texts.length, 3), texts); r.text = claudeFailed(e) + "\n\n" + r.text; }
    } else { r = onboardingReply(Math.min(texts.length, 3), texts); await sleep(700); }
    for (const [name, input] of r.tools) {
      if (name === "save_business_profile") ws.profile = { ...ws.profile, ...input };
      if (name === "propose_team") ws.team = input.agents.map((a, i) => ({ id: a.role + "_" + i, ...a, title: ROLES[a.role], status: "idle", memory: [], inbox: [], lastRunAt: null }));
      if (name === "request_integrations") ws.requestedIntegrations = input.integrations;
      if (name === "complete_onboarding") ws.onboarding.completed = true;
    }
    ws.onboarding.messages.push({ role: "assistant", text: r.text }); persist(); return obState();
  }
  if (path === "/api/team" && method === "PUT") {
    ws.team = (body.agents || []).map((a, i) => { const o = ws.team.find((t) => t.id === a.id); return o ? { ...o, name: a.name, mission: a.mission } : { id: a.role + "_" + Date.now() + i, role: a.role, name: a.name || ROLES[a.role], title: ROLES[a.role], mission: a.mission || "", kpis: [], status: "idle", memory: [], inbox: [] }; });
    persist(); return { team: ws.team };
  }
  if (path === "/api/integrations") return { integrations: integ(), policies: ws.policies, guarded: GUARDED };
  let m;
  if ((m = path.match(/^\/api\/integrations\/(\w+)\/connect$/))) { ws.integrations[m[1]] = { account: m[1] === "browser" ? "Sandboxed browser" : `Demo ${PROV[m[1]][0]} account` }; log({ type: "integration", text: `Connected ${PROV[m[1]][0]}` }); return { connected: true }; }
  if ((m = path.match(/^\/api\/integrations\/(\w+)$/))) { delete ws.integrations[m[1]]; persist(); return { ok: true }; }
  if (path === "/api/policies") { Object.assign(ws.policies, body); persist(); return ws.policies; }
  if (path === "/api/autopilot") { ws.autopilot = { enabled: !!body.enabled, everyHours: +body.everyHours || 24 }; persist(); return ws.autopilot; }
  if (path === "/api/team/start") { if (!ws.team.length) fail("No team yet"); ws.started = true; ws.autopilot = { enabled: !!body.autopilot, everyHours: +body.everyHours || 24 }; persist(); runTeam(); return { ok: true }; }
  if (path === "/api/team/run") { if (ws.running) fail("The team is already working"); runTeam(body.directive); return { ok: true }; }
  if ((m = path.match(/^\/api\/agents\/(\w+)\/message$/))) { const a = ws.team.find((t) => t.id === m[1]); log({ type: "founder", agentId: a.id, text: `You → ${a.name}: ${body.text}` }); if (useClaude()) { runAgent(a, body.text); return { ok: true }; } setTimeout(async () => { setStatus(a, "working", "Reading your message"); await sleep(1500); log({ agentId: a.id, type: "report", text: `Got it: “${body.text}”. (Scripted preview: open this page in Claude to get a real answer.)` }); a.lastRunAt = nowIso(); setStatus(a, "idle"); persist(); }, 300); return { ok: true }; }
  if (path === "/api/dashboard") return { profile: ws.profile, team: ws.team, activity: ws.activity.slice(-150).reverse(), approvals: Object.values(DB.approvals).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), content: Object.values(ws.content).reverse(), policies: ws.policies, autopilot: ws.autopilot, running: !!ws.running, lastCycleAt: ws.lastCycleAt, integrations: integ() };
  if ((m = path.match(/^\/api\/approvals\/(\w+)$/))) {
    const ap = DB.approvals[m[1]]; if (!ap || ap.status !== "pending") fail("Already decided");
    if (body.decision === "deny") { ap.status = "denied"; ap.decidedAt = nowIso(); if (ap.payload.contentId) ws.content[ap.payload.contentId].status = "rejected"; log({ agentId: ap.agentId, type: "denied", text: `You declined: ${ap.label} ${ap.what}` }); }
    else { if (body.decision === "always") ws.policies[ap.action] = "always"; execute(ap); }
    persist(); return ap;
  }
  fail("Not found", 404);
}
// Reset stale run flags from a reload mid-session.
if (DB.ws) { DB.ws.running = false; DB.ws.team.forEach((a) => (a.status = "idle")); }
window.__demoApi = async (...a) => JSON.parse(JSON.stringify(await route(...a)));
window.__demoReset = () => { try { localStorage.removeItem(DB_KEY); } catch {} location.hash = ""; location.reload(); };
