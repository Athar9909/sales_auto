# Deploy ShivAiXClaude on Render (real Instagram, LinkedIn, Gmail)

Allow about 1 hour, mostly spent in the three developer consoles.

## 1. Create the Render service (10 min)
1. On render.com: **New → Blueprint**, connect GitHub and pick this repository. Render reads `render.yaml`.
2. Render asks for the secret values. You can leave them empty for now and fill them in later under **Environment**.
3. Click **Apply**. The first build takes about 5 minutes (it's a Docker image with Chromium).
4. Note your URL, e.g. `https://shivaixclaude.onrender.com`. Below it's called **YOUR_URL**.
   * `plan: starter` is needed for the persistent disk that keeps users and data across deploys. On the free plan, remove the `disk:` block, and know that data then resets on every deploy.

## 2. Claude
* Users paste their own Anthropic API key on the "Connect Claude" step. **Or** set `ANTHROPIC_API_KEY` on Render so everyone can start on your credits.
* Get a key at console.anthropic.com → API keys. A Claude Pro/Max subscription can't be used by a server app.

## 3. Instagram (Meta) ~20 min
1. developers.facebook.com → **Create app** → use case *Manage messaging & content on Instagram* (Instagram API with Instagram Login).
2. Under **Instagram → API setup with Instagram login → Set up Instagram business login**:
   * OAuth redirect URI: `YOUR_URL/oauth/instagram/callback`
3. Copy the **Instagram app ID** and **Instagram app secret** into Render as `INSTAGRAM_CLIENT_ID` / `INSTAGRAM_CLIENT_SECRET`.
4. **App roles → Roles → Instagram testers**: add your Instagram username, then accept the invite in Instagram (Settings → Website permissions → Apps and websites → Tester invites).
5. Your Instagram account must be a **Professional (Business or Creator)** account.
* Works for you and the testers immediately (development mode). For any user to connect, submit **App Review** for `instagram_business_basic` and `instagram_business_content_publish` and complete business verification.

## 4. LinkedIn ~10 min
1. linkedin.com/developers → **Create app** (it needs a LinkedIn company page; create one if needed).
2. **Products**: add *Sign In with LinkedIn using OpenID Connect* and *Share on LinkedIn* (both usually approved instantly).
3. **Auth** tab → Authorized redirect URL: `YOUR_URL/oauth/linkedin/callback`
4. Copy the Client ID and Primary Client Secret into `LINKEDIN_CLIENT_ID` / `LINKEDIN_CLIENT_SECRET`.
* Posts go to the connected person's profile. Posting as a company page needs the Community Management API (separate application).

## 5. Gmail (Google) ~15 min
1. console.cloud.google.com → create a project → **APIs & Services → Library** → enable **Gmail API**.
2. **OAuth consent screen**: External, add your email as a **Test user**, and add the scope `.../auth/gmail.send`.
3. **Credentials → Create OAuth client ID → Web application** → Authorized redirect URI: `YOUR_URL/oauth/gmail/callback`
4. Copy them into `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
* Test users can connect right away. `gmail.send` is a sensitive scope, so Google verification is needed before the public can use it.

## 6. Save & redeploy
After adding the environment variables, Render redeploys automatically. In the app, the cards change from "Not set up yet" to **Connect**, and clicking one opens the real Instagram, LinkedIn or Google login.

## Check it works
1. Sign up on YOUR_URL, connect Claude, and finish onboarding.
2. Connect Instagram, LinkedIn and Gmail. Each should show your real account name.
3. **Run team now**, then open **Approvals** → **Allow once** on a LinkedIn post, and check your LinkedIn profile.
4. Instagram: approve a post. The image is rendered at `YOUR_URL/media/<id>.png`, which Instagram fetches, so the URL must be public (it is on Render).

## Custom domain (optional)
Add it in Render → Settings → Custom domains, set `PUBLIC_URL=https://yourdomain.com`, and update the three redirect URIs to match.
