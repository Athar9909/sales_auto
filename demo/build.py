# Builds demo/index.html: a single-file preview of the PWA with the server simulated in-browser.
import re, base64, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
app = (root/"public/app.js").read_text()
css = (root/"public/styles.css").read_text()
backend = (root/"demo/backend.js").read_text()
icon = "data:image/svg+xml;base64," + base64.b64encode((root/"public/icon.svg").read_bytes()).decode()

app = re.sub(r"async function api\(path, opts = \{\}\) \{.*?\n\}\n",
  'async function api(path, opts = {}) { return window.__demoApi(opts.method || (opts.body ? "POST" : "GET"), path, opts.body); }\n', app, flags=re.S)
app = app.replace('if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");\n', "")
app = app.replace('`<img class="media" src="/media/${c.id}.png" alt="Post preview" loading="lazy" />`', "postCard(c)")
app += '''
function postCard(c) {
  return `<div class="media postcard"><div class="pc-brand">${esc((window.__brand && window.__brand()) || "")}</div><div class="pc-h">${esc(c.headline || c.title)}</div><div class="pc-s">${esc(c.subline || "")}</div>${c.cta ? `<span class="pc-cta">${esc(c.cta)}</span>` : ""}</div>`;
}
'''
for a, z in [
  ("<h3>ShivAiXClaude credits</h3>", "<h3>Use my Claude plan</h3>"),
  ('${me.demoAvailable && !me.platformKeyAvailable ? "Preview mode: scripted demo, no AI calls" : "Start right away, nothing to set up"}', "Runs on your claude.ai account. Claude asks you once to allow it."),
  ('<span class="eyebrow">Using Claude Pro or Max?</span><p class="small" style="margin:6px 0 0">Claude subscriptions only work in Claude\'s own apps; they can\'t be connected to other products. ShivAiXClaude uses the Claude API, billed separately per use. Your Pro plan isn\'t affected.</p>',
   '<span class="eyebrow">About this preview</span><p class="small" style="margin:6px 0 0">Here your team thinks with your own Claude plan, so replies come from Claude for real. Publishing to Instagram, LinkedIn and Gmail is simulated. The full app runs teams on an Anthropic API key.</p>'),
]:
    assert a in app, a[:40]
    app = app.replace(a, z)
assert "__demoApi" in app and "postCard(c)" in app
css += '''
.postcard{position:relative;overflow:hidden;display:flex;flex-direction:column;gap:10px;padding:9% 8%;background:linear-gradient(135deg,#1f3d2b,#0d1f15);color:#f6efe2;container-type:inline-size}
.postcard::after{content:"";position:absolute;right:-22%;top:-22%;width:52%;height:52%;border-radius:0 60% 0 60%;background:#c8a25b;opacity:.16;transform:rotate(25deg)}
.pc-brand{font:600 3.2cqw/1 var(--font);letter-spacing:.2em;text-transform:uppercase;color:#c8a25b}
.pc-h{font:400 9cqw/1.05 var(--display);margin-top:4%}.pc-s{font-size:3.6cqw;opacity:.85}
.pc-cta{margin-top:auto;align-self:flex-start;background:#c8a25b;color:#1f3d2b;font-weight:700;font-size:3.3cqw;padding:2.4cqw 4cqw;border-radius:999px}
.demo-note{display:block;text-align:center;font-size:12.5px;color:var(--muted);margin:22px 0 0}
.demo-note button{border:0;background:none;color:var(--forest2);text-decoration:underline;cursor:pointer;font-size:12.5px}
:root{color-scheme:light}
'''
html = f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>ShivAiXClaude preview</title>
<meta name="claude:search" content="Interactive preview of ShivAiXClaude, an app that gives founders an AI employee team for marketing, sales and management. Sign up, chat with an onboarding concierge, connect Instagram, LinkedIn and Gmail, then watch agents draft posts, reel scripts and emails and approve each one. Glossy bento-style mobile-first dashboard, like a startup operations app." />
<meta name="theme-color" content="#f2ede3" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&display=swap" />
<style>{css}</style>
</head>
<body>
<header class="topbar"><a class="logo" href="#"><img src="{icon}" alt="" /><span>ShivAi<em>×</em>Claude</span></a><nav id="nav"></nav></header>
<main id="app"><div class="loading">Loading…</div></main>
<div id="toast"></div>
<footer class="demo-note">Preview: Claude runs on your own plan; posting and email are simulated. <button onclick="__demoReset()">Restart preview</button></footer>
<script>
{{
{backend}
window.__brand = () => {{ try {{ return JSON.parse(localStorage.getItem(DB_KEY))?.ws?.profile?.company_name || ""; }} catch {{ return ""; }} }};
}}
</script>
<script type="module">
{app}
</script>
</body>
</html>
'''
(root/"demo/index.html").write_text(html)
print("built", len(html))
