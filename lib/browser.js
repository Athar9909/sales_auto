// Sandboxed server-side browser (Playwright/Chromium) used by agents for research,
// and to render post cards into PNG images that Instagram can publish.
let browserP = null;
async function browser() {
  if (!browserP) {
    browserP = import("playwright").then(({ chromium }) =>
      chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}));
  }
  return browserP;
}

const BLOCKED = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.0\.0\.0|\[?::1)/;

export async function browsePage(url) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol) || BLOCKED.test(u.hostname)) throw new Error("Only public http(s) pages are allowed");
  const ctx = await (await browser()).newContext({ userAgent: "ShivAiXClaude-ResearchBot/1.0" });
  const page = await ctx.newPage();
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
    const title = await page.title();
    const text = (await page.evaluate(() => document.body?.innerText || "")).replace(/\n{3,}/g, "\n\n");
    const links = await page.evaluate(() => [...document.querySelectorAll("a[href]")].slice(0, 40).map((a) => `${a.innerText.trim().slice(0, 60)} -> ${a.href}`));
    return `TITLE: ${title}\nURL: ${page.url()}\n\n${text.slice(0, 12000)}\n\nLINKS:\n${links.join("\n")}`;
  } finally {
    await ctx.close();
  }
}

export async function renderPng(html, width = 1080, height = 1080) {
  const page = await (await browser()).newPage({ viewport: { width, height } });
  try {
    await page.setContent(html, { waitUntil: "load" });
    return await page.screenshot({ type: "png" });
  } finally {
    await page.close();
  }
}

/** Branded square post card built from the agent's content. */
export function cardHtml(content, profile = {}) {
  const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const palette = content.palette || ["#1f3d2b", "#c8a25b", "#f6efe2"];
  return `<!DOCTYPE html><html><head><style>
  *{margin:0;box-sizing:border-box}
  body{width:1080px;height:1080px;font-family:Georgia,serif;background:linear-gradient(135deg,${palette[0]},#0d1f15);color:${palette[2]};display:flex;flex-direction:column;justify-content:space-between;padding:90px}
  .brand{font:600 34px/1 Helvetica,Arial,sans-serif;letter-spacing:.2em;text-transform:uppercase;color:${palette[1]}}
  h1{font-size:${(content.headline || content.title || "").length > 60 ? 70 : 92}px;line-height:1.08;margin-top:40px}
  p{font:400 36px/1.4 Helvetica,Arial,sans-serif;opacity:.85;margin-top:36px}
  .cta{font:700 34px Helvetica,Arial,sans-serif;background:${palette[1]};color:${palette[0]};padding:24px 40px;border-radius:999px;align-self:flex-start}
  .leaf{position:absolute;right:-120px;top:-120px;width:520px;height:520px;border-radius:0 60% 0 60%;background:${palette[1]};opacity:.15;transform:rotate(25deg)}
  </style></head><body><div class="leaf"></div>
  <div><div class="brand">${esc(profile.company_name || "Your brand")}</div>
  <h1>${esc(content.headline || content.title)}</h1><p>${esc(content.subline || "")}</p></div>
  ${content.cta ? `<div class="cta">${esc(content.cta)}</div>` : ""}</body></html>`;
}
