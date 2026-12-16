// The AI employee team. Each agent runs a manual Claude tool-use loop so that
// every outward action (publish / email) goes through the founder's approval policy.
import db, { save, id, now } from "./store.js";
import { createMessage, clientFor, textOf } from "./claude.js";
import { emit } from "./events.js";
import { browsePage } from "./browser.js";
import { executeAction, PROVIDERS } from "./integrations.js";

export const ROLE_LIBRARY = {
  management: { title: "Chief of Staff", icon: "🧭", focus: "Owns the weekly plan. Turns the founder's goals into priorities, delegates concrete tasks to the other agents with create_task, reviews what they produced and reports progress and decisions needed to the founder." },
  marketing: { title: "Marketing Lead", icon: "📣", focus: "Owns brand awareness and launch buzz. Researches trends and competitors, builds a content calendar, writes Instagram posts, carousels and reel scripts and LinkedIn posts, then requests publishing." },
  content: { title: "Content Creator", icon: "🎬", focus: "Produces ready-to-post creative: reel scripts with hook, shot list, voice-over and on-screen text; carousel slide copy; image briefs; captions and hashtags in the brand voice." },
  sales: { title: "Sales Lead", icon: "🤝", focus: "Owns revenue. Defines ideal customer profiles (cafés, retailers, corporate gifting, distributors, D2C buyers), researches leads on the web, writes personalised outreach and follow-up emails and LinkedIn posts aimed at buyers." },
  support: { title: "Customer Success", icon: "💬", focus: "Owns customer experience. Drafts FAQ, reply templates, review-request emails and community posts." },
};

// Actions that touch the outside world and therefore need founder permission.
export const GUARDED = {
  publish_instagram: { label: "Publish to Instagram", integration: "instagram" },
  publish_linkedin: { label: "Publish to LinkedIn", integration: "linkedin" },
  send_email: { label: "Send email from Gmail", integration: "gmail" },
};

const TOOLS = [
  {
    name: "create_content",
    description: "Create a piece of content and save it to the content library (it is NOT published). Returns its content_id. For reels include reel_script. For Instagram posts and carousels a branded image card is rendered automatically from headline/subline/cta.",
    input_schema: {
      type: "object",
      properties: {
        platform: { type: "string", enum: ["instagram", "linkedin", "email", "blog"] },
        format: { type: "string", enum: ["post", "carousel", "reel", "story", "article", "email"] },
        title: { type: "string", description: "Internal title" },
        headline: { type: "string", description: "Big text on the image card (max ~60 chars)" },
        subline: { type: "string", description: "Supporting line on the image card" },
        cta: { type: "string", description: "Call to action on the card, e.g. 'Order now – link in bio'" },
        caption: { type: "string", description: "Post caption / body text" },
        hashtags: { type: "array", items: { type: "string" } },
        media_brief: { type: "string", description: "What the photo/video should show, for a photographer or AI image tool" },
        slides: { type: "array", items: { type: "string" }, description: "Carousel slide texts" },
        reel_script: {
          type: "object",
          properties: {
            hook: { type: "string" },
            scenes: { type: "array", items: { type: "object", properties: { visual: { type: "string" }, voiceover: { type: "string" }, on_screen_text: { type: "string" }, seconds: { type: "number" } }, required: ["visual"] } },
            audio: { type: "string" },
            cta: { type: "string" },
          },
          required: ["hook", "scenes"],
        },
        suggested_time: { type: "string", description: "Best day/time to post" },
      },
      required: ["platform", "format", "title", "caption"],
    },
  },
  {
    name: "publish_content",
    description: "Ask to publish saved content to Instagram or LinkedIn. The founder's permission policy decides: it may run now ('always allow') or wait in the founder's approval inbox. Never claim something is live unless this returns 'published'.",
    input_schema: {
      type: "object",
      properties: { content_id: { type: "string" }, platform: { type: "string", enum: ["instagram", "linkedin"] }, note_to_founder: { type: "string" } },
      required: ["content_id", "platform"],
    },
  },
  {
    name: "send_email",
    description: "Ask to send an email from the founder's Gmail (outreach, follow-ups, partnerships). Subject to the founder's approval policy. Only email addresses you found publicly or the founder gave you.",
    input_schema: {
      type: "object",
      properties: { to: { type: "string" }, subject: { type: "string" }, body: { type: "string" }, note_to_founder: { type: "string" } },
      required: ["to", "subject", "body"],
    },
  },
  {
    name: "browse_page",
    description: "Open a public web page in the sandboxed browser and read its text and links (competitors, marketplaces, directories, trend articles, lead sources).",
    input_schema: { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
  },
  {
    name: "create_task",
    description: "Delegate a concrete task to a teammate by role. They will see it next time they work.",
    input_schema: {
      type: "object",
      properties: { to_role: { type: "string", enum: Object.keys(ROLE_LIBRARY) }, title: { type: "string" }, detail: { type: "string" } },
      required: ["to_role", "title", "detail"],
    },
  },
  {
    name: "save_note",
    description: "Save something worth remembering for future work sessions (insights, decisions, lead lists, what performed well).",
    input_schema: { type: "object", properties: { note: { type: "string" } }, required: ["note"] },
  },
  {
    name: "report_to_founder",
    description: "Post a short update to the founder's feed: what you did, results, and any decision you need from them. Call this once at the end of each work session.",
    input_schema: {
      type: "object",
      properties: { summary: { type: "string" }, next_steps: { type: "array", items: { type: "string" } }, needs_founder: { type: "string" } },
      required: ["summary"],
    },
  },
];

function systemPrompt(ws, agent) {
  const role = ROLE_LIBRARY[agent.role];
  const teammates = ws.team.filter((a) => a.id !== agent.id).map((a) => `- ${a.name} (${a.title}, role "${a.role}")`).join("\n");
  const connected = Object.keys(ws.integrations).map((k) => PROVIDERS[k]?.name || k).join(", ") || "none yet";
  return `You are ${agent.name}, the ${role.title} at ${ws.profile.company_name || "the founder's company"}, working as an AI employee inside ShivAiXClaude.

ROLE: ${agent.role}
${role.focus}

Your mission: ${agent.mission}
Your KPIs: ${(agent.kpis || []).join("; ")}

BUSINESS PROFILE
${JSON.stringify(ws.profile, null, 2)}

TEAM
${teammates || "(you work alone)"}

CONNECTED ACCOUNTS: ${connected}

HOW YOU WORK
- Each work session: read your inbox and notes, pick the 1-3 highest-impact things for your KPIs, do them with your tools, then call report_to_founder once.
- Content must be specific to this product and audience, in the brand voice; no generic filler. Never invent prices, awards, certifications, testimonials or health claims the profile doesn't support.
- Publishing and emails go through the founder's permission policy. Request them with publish_content / send_email only for content you would be proud to see live, and only on connected accounts.
- Research the web (web_search / browse_page) when facts about the market, competitors, trends or leads would improve the work.
- Prefer fewer, high-quality actions. Keep reports short.`;
}

function sessionBrief(ws, agent) {
  const inbox = agent.inbox.filter((t) => !t.done);
  const recentContent = Object.values(ws.content).filter((c) => c.agentId === agent.id).slice(-8)
    .map((c) => `- [${c.id}] ${c.platform}/${c.format}: ${c.title} (status: ${c.status})`).join("\n");
  const approvals = Object.values(db.approvals).filter((a) => a.wsId === ws.id && a.agentId === agent.id).slice(-8)
    .map((a) => `- ${a.label}: ${a.status}${a.result ? " — " + (a.result.message || a.result.error) : ""}`).join("\n");
  agent.inbox.forEach((t) => (t.done = true));
  return `Work session started ${new Date().toUTCString()}.

INBOX (${inbox.length})
${inbox.map((t) => `- From ${t.from}: ${t.title} — ${t.detail}`).join("\n") || "(empty)"}

YOUR NOTES
${agent.memory.slice(-15).map((n) => "- " + n).join("\n") || "(none yet)"}

YOUR RECENT CONTENT
${recentContent || "(none yet)"}

YOUR RECENT PERMISSION REQUESTS
${approvals || "(none)"}

Begin.`;
}

export function log(ws, entry) {
  const e = { id: id("act"), at: now(), ...entry };
  ws.activity.push(e);
  if (ws.activity.length > 500) ws.activity.splice(0, ws.activity.length - 500);
  emit(ws.id, "activity", e);
  save();
  return e;
}

function setStatus(ws, agent, status, detail = "") {
  agent.status = status;
  agent.statusDetail = detail;
  emit(ws.id, "agent", { id: agent.id, status, detail });
}

async function runTool(ws, agent, name, input) {
  switch (name) {
    case "create_content": {
      const c = { id: id("cnt"), agentId: agent.id, agentName: agent.name, status: "draft", createdAt: now(), ...input };
      ws.content[c.id] = c;
      log(ws, { agentId: agent.id, type: "content", text: `${agent.name} created ${input.platform} ${input.format}: “${input.title}”`, contentId: c.id });
      return `Saved as ${c.id}.`;
    }
    case "publish_content": {
      const c = ws.content[input.content_id];
      if (!c) return "Error: unknown content_id";
      const action = input.platform === "instagram" ? "publish_instagram" : "publish_linkedin";
      return guarded(ws, agent, action, { content: c, contentId: c.id }, input.note_to_founder, `“${c.title}”`);
    }
    case "send_email":
      return guarded(ws, agent, "send_email", { to: input.to, subject: input.subject, body: input.body }, input.note_to_founder, `to ${input.to}: “${input.subject}”`);
    case "browse_page": {
      if (!ws.integrations.browser) return "Browser control is not granted by the founder. Use web_search instead, if available.";
      setStatus(ws, agent, "working", `Browsing ${input.url}`);
      log(ws, { agentId: agent.id, type: "browse", text: `${agent.name} opened ${input.url}` });
      try { return await browsePage(input.url); } catch (e) { return `Error: ${e.message}`; }
    }
    case "create_task": {
      const to = ws.team.find((a) => a.role === input.to_role);
      if (!to) return `No teammate with role ${input.to_role}.`;
      to.inbox.push({ id: id("task"), from: agent.name, title: input.title, detail: input.detail, at: now(), done: false });
      log(ws, { agentId: agent.id, type: "task", text: `${agent.name} → ${to.name}: ${input.title}` });
      return `Task sent to ${to.name}.`;
    }
    case "save_note":
      agent.memory.push(input.note);
      if (agent.memory.length > 60) agent.memory.shift();
      return "Noted.";
    case "report_to_founder":
      log(ws, { agentId: agent.id, type: "report", text: input.summary, nextSteps: input.next_steps, needsFounder: input.needs_founder });
      return "Report posted.";
    default:
      return `Unknown tool ${name}`;
  }
}

/** Permission gate: "always" policy runs now, otherwise queue an approval card. */
async function guarded(ws, agent, action, payload, note, what) {
  const g = GUARDED[action];
  if (!ws.integrations[g.integration]) return `${PROVIDERS[g.integration].name} is not connected; the founder must connect it first. Keep the content as a draft.`;
  const policy = ws.policies[action] || "ask";
  if (policy === "never") return `The founder has blocked "${g.label}". Do not request it again.`;
  const appr = {
    id: id("apr"), wsId: ws.id, agentId: agent.id, agentName: agent.name, action, label: g.label, what,
    payload, note: note || "", status: "pending", createdAt: now(),
  };
  db.approvals[appr.id] = appr;
  if (payload.contentId) ws.content[payload.contentId].status = "awaiting approval";
  if (policy === "always") {
    await execute(ws, appr, {});
    return appr.status === "executed" ? `Done (founder pre-approved): ${appr.result.message}` : `Failed: ${appr.result.error}`;
  }
  log(ws, { agentId: agent.id, type: "approval", text: `${agent.name} requests: ${g.label} ${what}`, approvalId: appr.id });
  emit(ws.id, "approval", appr);
  save();
  return `Queued for the founder's approval (id ${appr.id}). It is not live yet. Continue with other work.`;
}

async function execute(ws, appr, extra) {
  try {
    const result = await executeAction(ws, appr.action, { ...appr.payload, ...extra });
    appr.status = "executed";
    appr.result = result;
    if (appr.payload.contentId) ws.content[appr.payload.contentId].status = result.simulated ? "published (demo)" : "published";
    log(ws, { agentId: appr.agentId, type: "published", text: result.message, approvalId: appr.id });
  } catch (e) {
    appr.status = "failed";
    appr.result = { error: e.message };
    if (appr.payload.contentId) ws.content[appr.payload.contentId].status = "failed";
    log(ws, { agentId: appr.agentId, type: "error", text: `${appr.label} failed: ${e.message}`, approvalId: appr.id });
  }
  appr.decidedAt = now();
  emit(ws.id, "approval", appr);
  save();
}

export async function decideApproval(ws, approvalId, decision, extra = {}) {
  const appr = db.approvals[approvalId];
  if (!appr || appr.wsId !== ws.id) throw new Error("Not found");
  if (appr.status !== "pending") throw new Error(`Already ${appr.status}`);
  if (decision === "deny") {
    appr.status = "denied";
    appr.decidedAt = now();
    if (appr.payload.contentId) ws.content[appr.payload.contentId].status = "rejected";
    if (extra.feedback) ws.team.find((a) => a.id === appr.agentId)?.inbox.push({ id: id("task"), from: "Founder", title: `Feedback on ${appr.what}`, detail: extra.feedback, at: now(), done: false });
    log(ws, { agentId: appr.agentId, type: "denied", text: `Founder declined: ${appr.label} ${appr.what}` });
    emit(ws.id, "approval", appr);
    save();
    return appr;
  }
  if (decision === "always") ws.policies[appr.action] = "always";
  await execute(ws, appr, { mediaUrl: extra.mediaUrl || undefined });
  return appr;
}

export async function runAgent(ws, agent, directive) {
  if (agent.status === "working") return;
  setStatus(ws, agent, "working", "Planning");
  const { mode } = clientFor(ws);
  const tools = [...TOOLS];
  if (mode === "live") tools.push({ type: "web_search_20260318", name: "web_search", max_uses: 5 });
  const messages = [{ role: "user", content: sessionBrief(ws, agent) + (directive ? `\n\nDIRECT MESSAGE FROM THE FOUNDER: ${directive}` : "") }];
  try {
    for (let step = 0; step < 16; step++) {
      const res = await createMessage(ws, { system: systemPrompt(ws, agent), tools, messages, effort: "medium" }, { kind: "agent", agent });
      messages.push({ role: "assistant", content: res.content });
      if (res.stop_reason === "pause_turn") continue;
      if (res.stop_reason === "refusal") { log(ws, { agentId: agent.id, type: "error", text: `${agent.name} declined this task.` }); break; }
      const calls = res.content.filter((b) => b.type === "tool_use");
      if (res.stop_reason !== "tool_use" || calls.length === 0) break;
      const results = [];
      for (const c of calls) {
        setStatus(ws, agent, "working", labelFor(c.name));
        results.push({ type: "tool_result", tool_use_id: c.id, content: String(await runTool(ws, agent, c.name, c.input)) });
      }
      messages.push({ role: "user", content: results });
    }
  } catch (e) {
    log(ws, { agentId: agent.id, type: "error", text: `${agent.name} hit an error: ${e.message}` });
  } finally {
    agent.lastRunAt = now();
    setStatus(ws, agent, "idle");
    save();
  }
}

const labelFor = (n) => ({ create_content: "Creating content", publish_content: "Requesting publish", send_email: "Drafting email", browse_page: "Browsing", create_task: "Delegating", save_note: "Taking notes", report_to_founder: "Reporting" }[n] || n);

/** One team work cycle: management plans & delegates first, then everyone else works in parallel. */
export async function runTeam(ws, directive) {
  if (ws.running) return;
  ws.running = true;
  ws.lastCycleAt = now();
  emit(ws.id, "team", { running: true });
  log(ws, { type: "cycle", text: "Team work session started" });
  try {
    const mgmt = ws.team.filter((a) => a.role === "management");
    const rest = ws.team.filter((a) => a.role !== "management");
    for (const a of mgmt) await runAgent(ws, a, directive);
    await Promise.all(rest.map((a) => runAgent(ws, a, mgmt.length ? undefined : directive)));
  } finally {
    ws.running = false;
    emit(ws.id, "team", { running: false });
    log(ws, { type: "cycle", text: "Team work session finished" });
  }
}
