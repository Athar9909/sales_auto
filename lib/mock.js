// DEMO_MODE only: a scripted stand-in for Claude so the full product flow can be
// clicked through without an API key. Real behaviour comes from lib/claude.js.
let n = 0;
const tu = (name, input) => ({ type: "tool_use", id: `toolu_demo_${++n}`, name, input });
const msg = (content, stop) => ({ content, stop_reason: stop || (content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn") });
const txt = (text) => ({ type: "text", text });

export async function mockCreate(params, ctx) {
  await new Promise((r) => setTimeout(r, 400));
  return ctx.kind === "onboarding" ? onboarding(params, ctx) : agent(params);
}

function onboarding({ messages }, ctx) {
  const userTexts = messages.filter((m) => m.role === "user" && typeof m.content === "string");
  const last = messages[messages.length - 1];
  const turn = userTexts.length;
  const afterTools = Array.isArray(last.content);
  const say = (t) => { ctx.onText?.(t); return msg([txt(t)]); };
  if (turn === 1 && !afterTools) return msg([tu("save_business_profile", { notes: userTexts[0].content, stage: "launching" })]);
  if (turn === 1) return say("Congrats on the launch.\n\nTo set up your team well: what's the company name, what exactly is the product (blends, format, price), and who is your ideal customer?");
  if (turn === 2 && !afterTools) return msg([tu("save_business_profile", { product: userTexts[1].content, company_name: guessName(userTexts[1].content) })]);
  if (turn === 2) return say("Love it. Two more: how should the brand sound (e.g. calm & premium, playful, heritage), and what should the next 90 days achieve? Also tell me which channels you already have.");
  if (turn === 3 && !afterTools) {
    return msg([
      tu("save_business_profile", { brand_voice: userTexts[2].content, goals: ["Build launch awareness on Instagram & LinkedIn", "Win first retail & café partners", "First 500 D2C orders"] }),
      tu("propose_team", { agents: [
        { role: "management", name: "Aria", mission: "Run the weekly launch plan and keep the team focused on the 90-day goals", kpis: ["Weekly plan shipped", "Founder decisions turned around in 24h"] },
        { role: "marketing", name: "Maya", mission: "Make the launch visible: content calendar, Instagram posts & LinkedIn founder posts", kpis: ["3 IG posts/week", "2 LinkedIn posts/week", "Follower growth"] },
        { role: "content", name: "Kabir", mission: "Produce reels scripts and carousel copy for the launch", kpis: ["2 reels/week"] },
        { role: "sales", name: "Rohan", mission: "Find and pitch cafés, gifting companies and retailers", kpis: ["20 qualified leads/week", "5 meetings/week"] },
      ] }),
      tu("request_integrations", { integrations: [
        { id: "instagram", reason: "Maya and Kabir publish posts and reels" },
        { id: "linkedin", reason: "Founder-voice launch posts and B2B reach" },
        { id: "gmail", reason: "Rohan sends outreach and follow-ups" },
        { id: "browser", reason: "Research competitors, trends and leads" },
      ] }),
      tu("complete_onboarding", { summary: "Tea brand launch: awareness + first B2B partners + D2C orders" }),
    ]);
  }
  return say("Your team is ready: Aria (Chief of Staff), Maya (Marketing), Kabir (Content) and Rohan (Sales).\n\nNext, connect Instagram, LinkedIn, Gmail and browser access. Nothing goes public without your Allow — or choose Always allow per action. Then press “Start my business”.");
}

function guessName(t) {
  const m = t.match(/(?:called|named|is)\s+([A-Z][\w&'-]*(?:\s+[A-Z][\w&'-]*){0,2})/);
  return m ? m[1] : "Your Tea Co.";
}

function agent({ system, messages }) {
  const role = (system.match(/ROLE: (\w+)/) || [])[1];
  const company = (system.match(/"company_name": "([^"]+)"/) || [])[1] || "our tea";
  const results = messages.filter((m) => Array.isArray(m.content) && m.content[0]?.type === "tool_result");
  const step = results.length;
  const lastId = () => (JSON.stringify(results.at(-1)?.content).match(/cnt_[\w-]+/) || [])[0];
  const scripts = {
    management: [
      () => tu("create_task", { to_role: "marketing", title: "Launch week content", detail: "3 Instagram posts + 1 LinkedIn founder story this week, focused on origin and taste." }),
      () => tu("create_task", { to_role: "sales", title: "First 20 B2B leads", detail: "Specialty cafés and corporate gifting firms in our city. Personalised emails." }),
      () => tu("report_to_founder", { summary: "Launch week plan set: awareness content (Maya, Kabir) and first B2B outreach (Rohan).", next_steps: ["Approve posts in your inbox", "Share 3 product photos"], needs_founder: "Product photos & price list" }),
    ],
    marketing: [
      () => tu("create_content", { platform: "instagram", format: "post", title: "Launch announcement", headline: `${company} is here.`, subline: "Single-estate leaves, picked at first light.", cta: "Shop the launch – link in bio", caption: `The wait is over. ${company} is officially live. Small-batch tea, from garden to your cup.`, hashtags: ["tealover", "launchday", "chai", "specialtytea"], media_brief: "Steaming cup beside the pack on a wooden table, morning light" }),
      () => tu("publish_content", { content_id: lastId(), platform: "instagram", note_to_founder: "Launch-day post; best time 8am." }),
      () => tu("create_content", { platform: "linkedin", format: "post", title: "Founder story", caption: `Today we launch ${company}. A year ago I set out to make honest, traceable tea... Here's what we learned building it.`, hashtags: ["founders", "D2C", "tea"] }),
      () => tu("publish_content", { content_id: lastId(), platform: "linkedin" }),
      () => tu("report_to_founder", { summary: "Drafted launch post for Instagram and founder story for LinkedIn; both waiting for your approval." }),
    ],
    content: [
      () => tu("create_content", { platform: "instagram", format: "reel", title: "Leaf to cup in 15s", caption: "From the garden to your cup.", hashtags: ["reels", "tea", "asmr"], reel_script: { hook: "You've never seen tea like this.", scenes: [{ visual: "Close-up of dry leaves pouring", on_screen_text: "Hand-picked", seconds: 3 }, { visual: "Water poured, leaves unfurling", voiceover: "Whole leaves open slowly", seconds: 5 }, { visual: "First sip, smile", on_screen_text: "Taste the difference", seconds: 4 }, { visual: "Pack hero shot", on_screen_text: "Link in bio", seconds: 3 }], audio: "Calm lo-fi, pouring ASMR", cta: "Order your first pack" } }),
      () => tu("report_to_founder", { summary: "Wrote a 15s reel script (leaf-to-cup). Needs a quick phone shoot; shot list is in Content." }),
    ],
    sales: [
      () => tu("send_email", { to: "owner@example-cafe.com", subject: `${company} for your café menu?`, body: `Hi there,\n\nI'm reaching out from ${company}. We just launched small-batch teas that cafés use for premium chai and iced tea. Could I send you a free tasting kit?\n\nBest,\nRohan` , note_to_founder: "Sample outreach to a specialty café." }),
      () => tu("save_note", { note: "ICP 1: specialty cafés (premium chai). ICP 2: corporate gifting firms." }),
      () => tu("report_to_founder", { summary: "Defined 2 buyer profiles and queued the first café outreach email for approval." }),
    ],
  };
  const s = scripts[role] || scripts.marketing;
  if (step < s.length) return msg([s[step]()]);
  return msg([txt("Session complete.")]);
}
