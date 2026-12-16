// Onboarding concierge: a Claude conversation that interviews the founder,
// builds a structured business profile, designs the AI team and asks for integrations.
import db, { save, now } from "./store.js";
import { createMessage, textOf } from "./claude.js";
import { emit } from "./events.js";
import { ROLE_LIBRARY } from "./agents.js";
import { PROVIDERS } from "./integrations.js";

const SYSTEM = `You are the onboarding concierge of ShivAiXClaude, a product that gives founders a team of AI employees (Marketing, Sales, Management, Content, Support) powered by Claude.

Your job in this conversation:
1. Greet the founder warmly and learn about their business. Ask 1-2 focused questions per message, never a long questionnaire. Cover: company & product, stage (pre-launch / launching / growing), target customers & geography, what makes the product different, brand voice, goals for the next 90 days, budget/price points, existing channels (website, Instagram, LinkedIn, email list), competitors.
2. As soon as you learn facts, call save_business_profile with whatever fields you have (partial updates are fine). Call it often.
3. When you understand which roles they need, call propose_team. Use roles from: ${Object.keys(ROLE_LIBRARY).join(", ")}. Give each agent a concrete mission and KPIs tied to the founder's goals.
4. Call request_integrations with the accounts the team needs (from: ${Object.keys(PROVIDERS).join(", ")}) and one-line reasons. Explain that every public action (posting, emailing) will ask them for "Allow once" or "Always allow" first.
5. When the profile is reasonably complete and the team is proposed, call complete_onboarding and tell them to connect their accounts on the next screen, then press "Start my business".

Be concise, friendly and practical. Do not invent facts about their business; ask instead. Use short paragraphs, no heavy markdown.`;

const TOOLS = [
  {
    name: "save_business_profile",
    description: "Save or update facts about the founder's business. Send only the fields you learned; they are merged into the profile.",
    input_schema: {
      type: "object",
      properties: {
        company_name: { type: "string" }, product: { type: "string" }, industry: { type: "string" },
        stage: { type: "string" }, target_audience: { type: "string" }, geography: { type: "string" },
        unique_value: { type: "string" }, brand_voice: { type: "string" }, price_points: { type: "string" },
        goals: { type: "array", items: { type: "string" } }, channels: { type: "array", items: { type: "string" } },
        competitors: { type: "array", items: { type: "string" } }, website: { type: "string" }, launch_date: { type: "string" },
        notes: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "propose_team",
    description: "Propose the AI employee team for this business.",
    input_schema: {
      type: "object",
      properties: {
        agents: {
          type: "array",
          items: {
            type: "object",
            properties: {
              role: { type: "string", enum: Object.keys(ROLE_LIBRARY) },
              name: { type: "string", description: "A friendly first name for this AI employee" },
              mission: { type: "string" },
              kpis: { type: "array", items: { type: "string" } },
            },
            required: ["role", "name", "mission", "kpis"],
            additionalProperties: false,
          },
        },
      },
      required: ["agents"],
      additionalProperties: false,
    },
  },
  {
    name: "request_integrations",
    description: "Ask the founder to connect accounts the team needs.",
    input_schema: {
      type: "object",
      properties: {
        integrations: {
          type: "array",
          items: {
            type: "object",
            properties: { id: { type: "string", enum: Object.keys(PROVIDERS) }, reason: { type: "string" } },
            required: ["id", "reason"],
            additionalProperties: false,
          },
        },
      },
      required: ["integrations"],
      additionalProperties: false,
    },
  },
  {
    name: "complete_onboarding",
    description: "Mark onboarding finished once the profile and team are ready.",
    input_schema: { type: "object", properties: { summary: { type: "string" } }, required: ["summary"], additionalProperties: false },
  },
];

function runTool(ws, name, input) {
  switch (name) {
    case "save_business_profile":
      ws.profile = { ...ws.profile, ...input };
      return "Saved.";
    case "propose_team":
      ws.team = input.agents.map((a, i) => ({
        id: `${a.role}_${i}`, ...a, title: ROLE_LIBRARY[a.role].title,
        status: "idle", memory: [], inbox: [], lastRunAt: null,
      }));
      return `Team of ${ws.team.length} proposed and shown to the founder.`;
    case "request_integrations":
      ws.requestedIntegrations = input.integrations;
      return "Integration cards are now shown to the founder.";
    case "complete_onboarding":
      ws.onboarding.completed = true;
      ws.onboarding.summary = input.summary;
      return "Onboarding marked complete. The founder now sees the Connect step.";
    default:
      return `Unknown tool ${name}`;
  }
}

export async function onboardingTurn(ws, userText) {
  const msgs = ws.onboarding.messages;
  msgs.push({ role: "user", content: userText });
  for (let i = 0; i < 8; i++) {
    const res = await createMessage(ws, { system: SYSTEM, tools: TOOLS, messages: msgs, effort: "low" }, {
      kind: "onboarding",
      onText: (t) => emit(ws.id, "onboarding_delta", { text: t }),
    });
    msgs.push({ role: "assistant", content: res.content });
    if (res.stop_reason === "refusal") break;
    const calls = res.content.filter((b) => b.type === "tool_use");
    if (res.stop_reason !== "tool_use" || calls.length === 0) break;
    msgs.push({
      role: "user",
      content: calls.map((c) => ({ type: "tool_result", tool_use_id: c.id, content: runTool(ws, c.name, c.input) })),
    });
  }
  ws.updatedAt = now();
  save();
  return publicOnboardingState(ws);
}

export function publicOnboardingState(ws) {
  const transcript = [];
  for (const m of ws.onboarding.messages) {
    if (typeof m.content === "string") transcript.push({ role: m.role, text: m.content });
    else {
      const t = m.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
      if (t) transcript.push({ role: m.role, text: t });
    }
  }
  return {
    transcript,
    profile: ws.profile,
    team: ws.team,
    requestedIntegrations: ws.requestedIntegrations,
    completed: !!ws.onboarding.completed,
  };
}
