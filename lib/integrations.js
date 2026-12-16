// Integrations: OAuth connect + the actions agents may take on the founder's behalf.
// Every provider works in two modes:
//   live  - client id/secret configured in .env -> real OAuth and real API calls
//   demo  - nothing configured -> a simulated account; actions are logged, never sent.
import db, { save, id, now } from "./store.js";
import { encrypt, decrypt, token } from "./security.js";

const BASE = () => (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, "");
const IG_VER = process.env.IG_API_VERSION || "v21.0";

export const PROVIDERS = {
  instagram: {
    name: "Instagram", icon: "📸", desc: "Publish posts & reels to your Instagram Business/Creator account",
    env: ["INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET"],
    authUrl: (state) => `https://www.instagram.com/oauth/authorize?` + qs({
      client_id: process.env.INSTAGRAM_CLIENT_ID, redirect_uri: cb("instagram"), response_type: "code", state,
      scope: "instagram_business_basic,instagram_business_content_publish",
    }),
    async exchange(code) {
      const short = await form("https://api.instagram.com/oauth/access_token", {
        client_id: process.env.INSTAGRAM_CLIENT_ID, client_secret: process.env.INSTAGRAM_CLIENT_SECRET,
        grant_type: "authorization_code", redirect_uri: cb("instagram"), code,
      });
      const long = await getJson(`https://graph.instagram.com/access_token?` + qs({
        grant_type: "ig_exchange_token", client_secret: process.env.INSTAGRAM_CLIENT_SECRET, access_token: short.access_token,
      }));
      const me = await getJson(`https://graph.instagram.com/${IG_VER}/me?fields=user_id,username&access_token=${long.access_token}`);
      return { accessToken: long.access_token, accountId: me.user_id || short.user_id, account: "@" + me.username };
    },
  },
  linkedin: {
    name: "LinkedIn", icon: "💼", desc: "Share posts to your LinkedIn profile",
    env: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"],
    authUrl: (state) => `https://www.linkedin.com/oauth/v2/authorization?` + qs({
      response_type: "code", client_id: process.env.LINKEDIN_CLIENT_ID, redirect_uri: cb("linkedin"), state,
      scope: "openid profile email w_member_social",
    }),
    async exchange(code) {
      const t = await form("https://www.linkedin.com/oauth/v2/accessToken", {
        grant_type: "authorization_code", code, redirect_uri: cb("linkedin"),
        client_id: process.env.LINKEDIN_CLIENT_ID, client_secret: process.env.LINKEDIN_CLIENT_SECRET,
      });
      const me = await getJson("https://api.linkedin.com/v2/userinfo", t.access_token);
      return { accessToken: t.access_token, accountId: me.sub, account: me.name || me.email };
    },
  },
  gmail: {
    name: "Gmail", icon: "✉️", desc: "Send outreach & follow-up emails from your Gmail",
    env: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
    authUrl: (state) => `https://accounts.google.com/o/oauth2/v2/auth?` + qs({
      client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: cb("gmail"), response_type: "code", state,
      access_type: "offline", prompt: "consent",
      scope: "openid email https://www.googleapis.com/auth/gmail.send",
    }),
    async exchange(code) {
      const t = await form("https://oauth2.googleapis.com/token", {
        code, client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: cb("gmail"), grant_type: "authorization_code",
      });
      const me = await getJson("https://openidconnect.googleapis.com/v1/userinfo", t.access_token);
      return { accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + t.expires_in * 1000, account: me.email };
    },
  },
  browser: {
    name: "Browser control", icon: "🌐", desc: "Let agents open and read web pages (competitor research, trends, leads) in a sandboxed browser",
    consentOnly: true,
  },
};

export const isLive = (p) => !PROVIDERS[p].consentOnly && PROVIDERS[p].env.every((k) => process.env[k]);
// Simulated accounts only in development / demo; a production deploy shows unconfigured channels as unavailable.
const demoAllowed = () => process.env.DEMO_MODE === "1" || process.env.NODE_ENV !== "production";

export function integrationList(ws) {
  return Object.entries(PROVIDERS).map(([key, p]) => {
    const c = ws.integrations[key];
    return {
      id: key, name: p.name, icon: p.icon, desc: p.desc,
      mode: p.consentOnly ? "consent" : isLive(key) ? "live" : demoAllowed() ? "demo" : "unavailable",
      connected: !!c, account: c?.account || null, connectedAt: c?.connectedAt || null,
      requested: ws.requestedIntegrations?.find((r) => r.id === key)?.reason || null,
    };
  });
}

/** Start connecting. Returns {redirect} for OAuth, or connects immediately (demo / consent). */
export function startConnect(ws, provider) {
  const p = PROVIDERS[provider];
  if (!p) throw new Error("Unknown integration");
  if (!p.consentOnly && !isLive(provider) && !demoAllowed()) throw new Error(`${p.name} isn't set up on this server yet (missing ${p.env.join(" / ")}).`);
  if (p.consentOnly || !isLive(provider)) {
    ws.integrations[provider] = {
      account: p.consentOnly ? "Sandboxed browser" : `Demo ${p.name} account`,
      demo: !p.consentOnly, connectedAt: now(),
    };
    save();
    return { connected: true };
  }
  const state = token();
  db.oauthStates[state] = { wsId: ws.id, provider, at: Date.now() };
  save();
  return { redirect: p.authUrl(state) };
}

export async function finishOAuth(provider, code, state) {
  const st = db.oauthStates[state];
  delete db.oauthStates[state];
  if (!st || st.provider !== provider || Date.now() - st.at > 15 * 60_000) throw new Error("OAuth state invalid or expired");
  const ws = db.workspaces[st.wsId];
  const r = await PROVIDERS[provider].exchange(code);
  ws.integrations[provider] = {
    account: r.account, accountId: r.accountId, connectedAt: now(),
    tokenEnc: encrypt(r.accessToken), refreshEnc: r.refreshToken ? encrypt(r.refreshToken) : null, expiresAt: r.expiresAt || null,
  };
  save();
  return ws;
}

export function disconnect(ws, provider) {
  delete ws.integrations[provider];
  save();
}

// ---------- Actions (only ever executed after approval / "always allow") ----------

export async function executeAction(ws, action, payload) {
  switch (action) {
    case "publish_instagram": return publishInstagram(ws, payload);
    case "publish_linkedin": return publishLinkedIn(ws, payload);
    case "send_email": return sendGmail(ws, payload);
    default: throw new Error(`Unknown action ${action}`);
  }
}

async function publishInstagram(ws, { content, mediaUrl }) {
  const conn = need(ws, "instagram");
  const caption = [content.caption, (content.hashtags || []).map((h) => "#" + h.replace(/^#/, "")).join(" ")].filter(Boolean).join("\n\n");
  const isReel = content.format === "reel";
  const url = mediaUrl || (isReel ? null : `${BASE()}/media/${content.id}.png`);
  if (conn.demo) return { simulated: true, message: `Simulated ${isReel ? "reel" : "post"} on ${conn.account}`, url };
  if (!url) throw new Error("A reel needs a public video URL (MP4). Add one in the approval card.");
  const tok = decrypt(conn.tokenEnc);
  const g = `https://graph.instagram.com/${IG_VER}/${conn.accountId}`;
  const container = await form(`${g}/media`, {
    ...(isReel ? { media_type: "REELS", video_url: url } : { image_url: url }), caption, access_token: tok,
  });
  // Video containers process asynchronously; wait until FINISHED.
  for (let i = 0; isReel && i < 30; i++) {
    const s = await getJson(`https://graph.instagram.com/${IG_VER}/${container.id}?fields=status_code&access_token=${tok}`);
    if (s.status_code === "FINISHED") break;
    if (s.status_code === "ERROR") throw new Error("Instagram could not process the video");
    await new Promise((r) => setTimeout(r, 5000));
  }
  const pub = await form(`${g}/media_publish`, { creation_id: container.id, access_token: tok });
  return { message: `Published to Instagram ${conn.account}`, mediaId: pub.id };
}

async function publishLinkedIn(ws, { content }) {
  const conn = need(ws, "linkedin");
  const text = [content.caption, (content.hashtags || []).map((h) => "#" + h.replace(/^#/, "")).join(" ")].filter(Boolean).join("\n\n");
  if (conn.demo) return { simulated: true, message: `Simulated LinkedIn post on ${conn.account}` };
  const res = await fetch("https://api.linkedin.com/v2/ugcPosts", {
    method: "POST",
    headers: { Authorization: `Bearer ${decrypt(conn.tokenEnc)}`, "Content-Type": "application/json", "X-Restli-Protocol-Version": "2.0.0" },
    body: JSON.stringify({
      author: `urn:li:person:${conn.accountId}`, lifecycleState: "PUBLISHED",
      specificContent: { "com.linkedin.ugc.ShareContent": { shareCommentary: { text }, shareMediaCategory: "NONE" } },
      visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
    }),
  });
  if (!res.ok) throw new Error(`LinkedIn ${res.status}: ${await res.text()}`);
  return { message: `Published to LinkedIn (${conn.account})`, postId: res.headers.get("x-restli-id") };
}

async function sendGmail(ws, { to, subject, body }) {
  const conn = need(ws, "gmail");
  if (conn.demo) return { simulated: true, message: `Simulated email to ${to}` };
  if (conn.expiresAt && Date.now() > conn.expiresAt - 60_000 && conn.refreshEnc) {
    const t = await form("https://oauth2.googleapis.com/token", {
      client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: decrypt(conn.refreshEnc), grant_type: "refresh_token",
    });
    conn.tokenEnc = encrypt(t.access_token);
    conn.expiresAt = Date.now() + t.expires_in * 1000;
    save();
  }
  const mime = [`To: ${to}`, `Subject: ${subject}`, "Content-Type: text/plain; charset=UTF-8", "", body].join("\r\n");
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${decrypt(conn.tokenEnc)}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: Buffer.from(mime).toString("base64url") }),
  });
  if (!res.ok) throw new Error(`Gmail ${res.status}: ${await res.text()}`);
  return { message: `Email sent to ${to}` };
}

function need(ws, p) {
  const c = ws.integrations[p];
  if (!c) throw new Error(`${PROVIDERS[p].name} is not connected`);
  return c;
}
function cb(p) { return `${BASE()}/oauth/${p}/callback`; }
function qs(o) { return new URLSearchParams(o).toString(); }
async function form(url, body) {
  const r = await fetch(url, { method: "POST", body: new URLSearchParams(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`${new URL(url).host}: ${JSON.stringify(j.error || j)}`);
  return j;
}
async function getJson(url, bearer) {
  const r = await fetch(url, { headers: bearer ? { Authorization: `Bearer ${bearer}` } : {} });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`${new URL(url).host}: ${JSON.stringify(j.error || j)}`);
  return j;
}
