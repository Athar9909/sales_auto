// Claude client factory. Each workspace brings its own Anthropic API key
// (encrypted at rest); the platform key in ANTHROPIC_API_KEY is the fallback.
// With no key at all and DEMO_MODE=1, a scripted mock lets you click through the flow.
import Anthropic from "@anthropic-ai/sdk";
import { decrypt } from "./security.js";
import { mockCreate } from "./mock.js";

export const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";
// Fallback on safety refusals is enabled by default (server-side routing by refusal category).
const BETAS = ["server-side-fallback-2026-07-01"];

export function clientFor(ws) {
  const key = ws?.claude?.apiKeyEnc ? decrypt(ws.claude.apiKeyEnc) : process.env.ANTHROPIC_API_KEY;
  if (key) return { mode: "live", client: new Anthropic({ apiKey: key }) };
  if (process.env.DEMO_MODE === "1") return { mode: "demo", client: null };
  return { mode: "none", client: null };
}

export function claudeReady(ws) {
  return clientFor(ws).mode !== "none";
}

/** One Messages API call. Streams under the hood (long agent turns), returns the final message. */
export async function createMessage(ws, params, ctx = {}) {
  const { mode, client } = clientFor(ws);
  if (mode === "demo") return mockCreate(params, ctx);
  if (mode === "none") throw new Error("Claude is not connected. Add your Anthropic API key in Settings.");
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 32000,
    output_config: { effort: params.effort || "medium" },
    betas: BETAS,
    fallbacks: "default",
    ...omit(params, ["effort"]),
  });
  if (ctx.onText) stream.on("text", ctx.onText);
  return stream.finalMessage();
}

export async function validateKey(apiKey) {
  const c = new Anthropic({ apiKey });
  await c.models.retrieve(MODEL);
  return true;
}

export function textOf(message) {
  return message.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
}

function omit(o, keys) {
  const r = { ...o };
  for (const k of keys) delete r[k];
  return r;
}
