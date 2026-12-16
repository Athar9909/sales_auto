// ShivAiXClaude — AI employee team for founders, powered by Claude.
import fs from "fs";
import express from "express";
import cookieParser from "cookie-parser";
import Anthropic from "@anthropic-ai/sdk";
import db, { save, id, now } from "./lib/store.js";
import { hashPassword, verifyPassword, encrypt, token } from "./lib/security.js";
import { validateKey, clientFor, MODEL } from "./lib/claude.js";
import { onboardingTurn, publicOnboardingState } from "./lib/onboarding.js";
import { integrationList, startConnect, finishOAuth, disconnect } from "./lib/integrations.js";
import { runTeam, runAgent, decideApproval, log, GUARDED, ROLE_LIBRARY } from "./lib/agents.js";
import { subscribe } from "./lib/events.js";
import { renderPng, cardHtml } from "./lib/browser.js";

// Load .env without extra deps
if (fs.existsSync(".env")) for (const l of fs.readFileSync(".env", "utf8").split("\n")) {
  const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

// Clear run flags left over from a previous process.
for (const ws of Object.values(db.workspaces)) { ws.running = false; ws.team?.forEach((a) => (a.status = "idle")); }

const app = express();
app.set("trust proxy", 1); // behind Render's HTTPS proxy
app.get("/healthz", (req, res) => res.json({ ok: true }));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
app.use(express.static("public"));

const COOKIE = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 30 * 864e5 };

function auth(req, res, next) {
  const s = db.sessions[req.cookies.sid];
  const user = s && db.users[s.userId];
  if (!user) return res.status(401).json({ error: "Please log in" });
  req.user = user;
  req.ws = db.workspaces[user.workspaceId];
  next();
}
const wrap = (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch((e) => {
  console.error(e);
  const status = e instanceof Anthropic.AuthenticationError ? 401 : e instanceof Anthropic.RateLimitError ? 429 : 400;
  res.status(status).json({ error: e.message });
});

function step(ws) {
  if (!ws.claude.connected) return "claude";
  if (!ws.onboarding.completed) return "onboarding";
  if (!ws.started) return "connect";
  return "dashboard";
}

// ---------- Auth ----------
app.post("/api/signup", wrap((req, res) => {
  const { name, email, password } = req.body;
  if (!email || !password || password.length < 8) throw new Error("Email and a password of 8+ characters are required");
  const em = email.trim().toLowerCase();
  if (Object.values(db.users).some((u) => u.email === em)) throw new Error("An account with this email exists");
  const wsId = id("ws");
  db.workspaces[wsId] = {
    id: wsId, createdAt: now(), claude: { connected: false }, profile: {}, team: [], integrations: {},
    requestedIntegrations: [], onboarding: { messages: [], completed: false }, policies: {}, content: {}, activity: [],
    autopilot: { enabled: false, everyHours: 24 }, started: false,
  };
  const user = { id: id("usr"), name: name || em.split("@")[0], email: em, password: hashPassword(password), workspaceId: wsId, createdAt: now() };
  db.users[user.id] = user;
  const sid = token();
  db.sessions[sid] = { userId: user.id, at: now() };
  save();
  res.cookie("sid", sid, COOKIE).json({ ok: true });
}));

app.post("/api/login", wrap((req, res) => {
  const user = Object.values(db.users).find((u) => u.email === String(req.body.email || "").trim().toLowerCase());
  if (!user || !verifyPassword(req.body.password || "", user.password)) throw new Error("Wrong email or password");
  const sid = token();
  db.sessions[sid] = { userId: user.id, at: now() };
  save();
  res.cookie("sid", sid, COOKIE).json({ ok: true });
}));

app.post("/api/logout", (req, res) => { delete db.sessions[req.cookies.sid]; save(); res.clearCookie("sid").json({ ok: true }); });

app.get("/api/me", auth, (req, res) => {
  const ws = req.ws;
  res.json({
    user: { name: req.user.name, email: req.user.email },
    step: step(ws),
    claude: { connected: ws.claude.connected, via: ws.claude.via, mode: clientFor(ws).mode, model: MODEL },
    platformKeyAvailable: !!process.env.ANTHROPIC_API_KEY, demoAvailable: process.env.DEMO_MODE === "1",
    company: ws.profile.company_name || null,
  });
});

// ---------- Connect Claude ----------
app.post("/api/claude/key", auth, wrap(async (req, res) => {
  const key = String(req.body.apiKey || "").trim();
  if (!key.startsWith("sk-ant-")) throw new Error("That doesn't look like an Anthropic API key (sk-ant-…)");
  await validateKey(key);
  req.ws.claude = { connected: true, via: "own-key", apiKeyEnc: encrypt(key), last4: key.slice(-4) };
  save();
  res.json({ ok: true });
}));
app.post("/api/claude/platform", auth, wrap((req, res) => {
  if (!process.env.ANTHROPIC_API_KEY && process.env.DEMO_MODE !== "1") throw new Error("No platform credits configured; add your own API key");
  req.ws.claude = { connected: true, via: process.env.ANTHROPIC_API_KEY ? "platform" : "demo" };
  save();
  res.json({ ok: true });
}));
app.delete("/api/claude", auth, (req, res) => { req.ws.claude = { connected: false }; save(); res.json({ ok: true }); });

// ---------- Onboarding ----------
app.get("/api/onboarding", auth, (req, res) => res.json(publicOnboardingState(req.ws)));
app.post("/api/onboarding/message", auth, wrap(async (req, res) => {
  const text = String(req.body.text || "").trim().slice(0, 4000);
  if (!text) throw new Error("Empty message");
  res.json(await onboardingTurn(req.ws, text));
}));
app.put("/api/team", auth, wrap((req, res) => {
  // Founder edits the proposed team (rename, remove, add roles).
  const agents = (req.body.agents || []).filter((a) => ROLE_LIBRARY[a.role]);
  req.ws.team = agents.map((a, i) => {
    const old = req.ws.team.find((t) => t.id === a.id);
    return old ? { ...old, name: a.name, mission: a.mission } : {
      id: `${a.role}_${Date.now()}_${i}`, role: a.role, name: a.name || ROLE_LIBRARY[a.role].title, title: ROLE_LIBRARY[a.role].title,
      mission: a.mission || ROLE_LIBRARY[a.role].focus, kpis: [], status: "idle", memory: [], inbox: [], lastRunAt: null,
    };
  });
  save();
  res.json({ team: req.ws.team });
}));

// ---------- Integrations ----------
app.get("/api/integrations", auth, (req, res) => res.json({ integrations: integrationList(req.ws), policies: req.ws.policies, guarded: GUARDED }));
app.post("/api/integrations/:p/connect", auth, wrap((req, res) => {
  const r = startConnect(req.ws, req.params.p);
  if (r.connected) log(req.ws, { type: "integration", text: `Connected ${req.params.p}` });
  res.json(r);
}));
app.delete("/api/integrations/:p", auth, (req, res) => { disconnect(req.ws, req.params.p); res.json({ ok: true }); });
app.get("/oauth/:p/callback", async (req, res) => {
  try {
    if (req.query.error) throw new Error(String(req.query.error_description || req.query.error));
    const ws = await finishOAuth(req.params.p, String(req.query.code), String(req.query.state));
    log(ws, { type: "integration", text: `Connected ${req.params.p} (${ws.integrations[req.params.p].account})` });
    res.redirect("/#connect");
  } catch (e) {
    res.redirect(`/#connect?error=${encodeURIComponent(e.message)}`);
  }
});

// ---------- Team ----------
app.post("/api/team/start", auth, wrap((req, res) => {
  if (!req.ws.team.length) throw new Error("No team yet — finish onboarding first");
  req.ws.started = true;
  req.ws.autopilot = { enabled: !!req.body.autopilot, everyHours: Number(req.body.everyHours) || 24 };
  save();
  runTeam(req.ws, "This is the very first work session right after onboarding. Kick off the launch.");
  res.json({ ok: true });
}));
app.post("/api/team/run", auth, wrap((req, res) => {
  if (req.ws.running) throw new Error("The team is already working");
  runTeam(req.ws, req.body.directive);
  res.json({ ok: true });
}));
app.post("/api/agents/:id/message", auth, wrap((req, res) => {
  const agent = req.ws.team.find((a) => a.id === req.params.id);
  if (!agent) throw new Error("Agent not found");
  const text = String(req.body.text || "").slice(0, 4000);
  log(req.ws, { type: "founder", agentId: agent.id, text: `You → ${agent.name}: ${text}` });
  runAgent(req.ws, agent, text);
  res.json({ ok: true });
}));
app.get("/api/dashboard", auth, (req, res) => {
  const ws = req.ws;
  res.json({
    profile: ws.profile, team: ws.team.map(({ memory, ...a }) => ({ ...a, notes: memory.length, icon: ROLE_LIBRARY[a.role]?.icon })),
    activity: ws.activity.slice(-150).reverse(),
    approvals: Object.values(db.approvals).filter((a) => a.wsId === ws.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 60),
    content: Object.values(ws.content).reverse(),
    policies: ws.policies, guarded: GUARDED, autopilot: ws.autopilot, running: !!ws.running, lastCycleAt: ws.lastCycleAt,
    integrations: integrationList(ws),
  });
});
app.post("/api/approvals/:id", auth, wrap(async (req, res) => {
  const { decision, mediaUrl, feedback } = req.body;
  if (!["allow", "always", "deny"].includes(decision)) throw new Error("decision must be allow | always | deny");
  res.json(await decideApproval(req.ws, req.params.id, decision, { mediaUrl, feedback }));
}));
app.put("/api/policies", auth, wrap((req, res) => {
  for (const [k, v] of Object.entries(req.body)) if (GUARDED[k] && ["ask", "always", "never"].includes(v)) req.ws.policies[k] = v;
  save();
  res.json(req.ws.policies);
}));
app.put("/api/autopilot", auth, wrap((req, res) => {
  req.ws.autopilot = { enabled: !!req.body.enabled, everyHours: Math.max(1, Number(req.body.everyHours) || 24) };
  save();
  res.json(req.ws.autopilot);
}));
app.get("/api/events", auth, (req, res) => {
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" }).flushHeaders();
  res.write(": connected\n\n");
  subscribe(req.ws.id, res);
  const ping = setInterval(() => res.write(": ping\n\n"), 25000);
  res.on("close", () => clearInterval(ping));
});

// Public post images (Instagram fetches image_url from here). Content ids are unguessable.
const pngCache = new Map();
app.get("/media/:cid.png", async (req, res) => {
  const ws = Object.values(db.workspaces).find((w) => w.content?.[req.params.cid]);
  if (!ws) return res.sendStatus(404);
  try {
    if (!pngCache.has(req.params.cid)) pngCache.set(req.params.cid, await renderPng(cardHtml(ws.content[req.params.cid], ws.profile)));
    res.type("png").set("Cache-Control", "public, max-age=86400").send(pngCache.get(req.params.cid));
  } catch (e) {
    res.status(500).send(e.message);
  }
});

// ---------- Autopilot scheduler ----------
setInterval(() => {
  for (const ws of Object.values(db.workspaces)) {
    if (!ws.started || !ws.autopilot?.enabled || ws.running) continue;
    const last = ws.lastCycleAt ? Date.parse(ws.lastCycleAt) : 0;
    if (Date.now() - last > ws.autopilot.everyHours * 3600_000) runTeam(ws);
  }
}, 60_000);

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => console.log(`ShivAiXClaude running on http://localhost:${PORT}  (model ${MODEL}${process.env.DEMO_MODE === "1" ? ", DEMO_MODE" : ""})`));
