# ShivAiXClaude

**Your AI employee team (Marketing · Sales · Management · Content · Support), powered by Claude.**

A founder signs up, connects Claude, chats with an onboarding concierge ("I'm the founder of a tea company and we're launching now…"), connects Instagram, LinkedIn, Gmail and browser access, and presses **Start my business**. A team of Claude agents then plans the launch, creates posts, reel scripts and outreach emails, researches the market, and asks for **Allow once / Always allow / Deny** before anything goes public.

It's an installable PWA (desktop and mobile).

**Deploying for real:** see [DEPLOY.md](DEPLOY.md) for Render plus the Instagram, LinkedIn and Gmail setup.

## Quick start

```bash
npm install
cp .env.example .env      # DEMO_MODE=1 works with no keys at all
npm start                 # http://localhost:3000
```

* **Demo mode** (`DEMO_MODE=1`, no key): Claude is replaced by a scripted stand-in and integrations are simulated, so you can click through the whole flow.
* **Live mode**: each user pastes their own Anthropic API key (encrypted at rest), or you set `ANTHROPIC_API_KEY` so users can start on your platform credits.

## The pipeline

| Step | What happens | Code |
|---|---|---|
| 1. Sign up / log in | scrypt passwords, http-only session cookie, one workspace per user | `server.js` |
| 2. Connect Claude | Own Anthropic API key (validated, AES-256-GCM encrypted) or platform credits | `lib/claude.js` |
| 3. Onboarding concierge | Claude interviews the founder and calls tools: `save_business_profile`, `propose_team`, `request_integrations`, `complete_onboarding`. The profile and team fill in live beside the chat | `lib/onboarding.js` |
| 4. Accounts and permissions | OAuth for Instagram, LinkedIn and Gmail; consent for the sandboxed browser; a default policy per action (ask / always / never); edit the team; autopilot schedule | `lib/integrations.js` |
| 5. Team at work | The management agent plans and delegates first, then the other agents run **in parallel**. Each runs a Claude tool-use loop: `create_content`, `publish_content`, `send_email`, `browse_page`, `web_search`, `create_task`, `save_note`, `report_to_founder` | `lib/agents.js` |
| 6. Approvals | Every publish or email becomes an approval card (with a rendered post image and the reel script). "Always allow" saves the policy, so later requests run straight away | `lib/agents.js` → `decideApproval` |
| 7. Live dashboard | SSE live feed, agent status, content library, decision history, message any agent directly, "Run team now" with an optional direction | `public/app.js` |

### Agent design
* Model `claude-opus-5-5`, adaptive thinking, `effort: medium`, streaming, and server-side refusal fallback (`fallbacks: "default"`) are on.
* Each work session starts from a fresh context made of the system prompt (role, mission, KPIs, business profile, team) and a session brief (inbox tasks, notes, recent content, outcomes of earlier approvals). Memory persists through `save_note`, so context stays small and costs stay predictable.
* Outward actions are never executed by the model directly. They go through `guarded()`, which checks the founder's policy and either runs the action now or queues it.

### Post images
Instagram needs a real image URL, so `create_content` posts are rendered as branded 1080×1080 PNG cards with headless Chromium at `/media/<contentId>.png`. On the approval card the founder can paste their own photo URL instead. **Reels:** agents write the full script (hook, scenes, on-screen text, voice-over, audio). Claude does not generate video, so the founder pastes the MP4 URL before approving. A video-generation API can be added here later.

## Setting up the real integrations

| Provider | Create an app | Redirect URI | Scopes and requirements |
|---|---|---|---|
| Instagram | developers.facebook.com → App → *Instagram API with Instagram Login* | `PUBLIC_URL/oauth/instagram/callback` | `instagram_business_basic`, `instagram_business_content_publish`. Needs an Instagram **Business or Creator** account, and Meta App Review before the public can use it |
| LinkedIn | linkedin.com/developers → add the *Sign In with LinkedIn (OpenID)* and *Share on LinkedIn* products | `PUBLIC_URL/oauth/linkedin/callback` | `openid profile email w_member_social` (posting to company pages needs the Community Management API) |
| Gmail | console.cloud.google.com → OAuth client (Web) + Gmail API | `PUBLIC_URL/oauth/gmail/callback` | `gmail.send` is a sensitive scope, so Google verification is needed for production |

`PUBLIC_URL` must be public HTTPS in production, both for the OAuth callbacks and so Instagram can fetch the post images.

## Important notes

* **Claude Pro/Max cannot be plugged in.** A claude.ai subscription can't be used by third-party apps. Apps use the Claude Developer Platform (API key, billed per usage). The UI explains this.
* **"Full browser control"** here is a sandboxed server-side Chromium that agents use to read public pages (private and localhost addresses are blocked). Controlling the user's own logged-in browser would need a browser extension, which is on the roadmap below.
* **Naming:** check Anthropic's brand guidelines before launching a product with "Claude" in its name. "Powered by Claude" is the usual safe form.
* The JSON-file store (`data/db.json`) is for MVP and single-instance use. Move to Postgres plus a job queue (BullMQ etc.) before scaling.

## Roadmap
- Chrome extension for "act in my own browser" (DMs, comment replies, marketplace listings) with the same approval cards
- Image and video generation provider for reels, plus Instagram carousel publishing
- Web Push notifications for new approval requests
- Analytics ingestion (IG insights, LinkedIn stats, email replies) fed back into agent notes
- Billing (Stripe) for platform-credit plans
- Optional move of the agent loop to Claude Managed Agents (hosted loop and sandbox)
