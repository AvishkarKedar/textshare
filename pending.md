# pending.md — textshare / anonshare open items

Shared task list for **Avishkar (owner)** and **the agent (Super Z)**.
Anything done gets moved to the bottom "Completed" section (or deleted) — never silently.

**Last updated:** 2026-12-08 (mobile landing rhythm cleanup live; custom room codes + first-paint -25% live; CI green)
**Live state at last check:** `code.avishkarkedar.com` on the current deploy (mobile rhythm + custom-code copy confirmed live in served HTML) · CI run for 74d0f43 all steps green · Worker relay healthy (`/health/stats` live) · custom-code availability check verified live ("MOBCHECK is free") · VLM review of mobile 412/375 + desktop 1280: PASS/SHIP

---

## P0 ~~(mixed owner/agent): CI + Pages builds failing since 49790f2~~ ✅ RESOLVED 2026-12-08 (CI #139 green, Pages deploy current)

Two stacked causes, both fixed and verified:

1. **npm-11 lockfile format drift** (fixed in `559ec6d`): the prune session had
   regenerated `package-lock.json` with npm 11, whose `libc` fields npm 10
   (CI's Node 22) silently strips, rewriting the lockfile and re-resolving
   drifted entries on every cloud install. Lockfile normalized to the npm-10
   format, CI now installs with `npm ci`, `.nvmrc` pins Node 22.
2. **The actual Build-step killer (found via the job log after the first fix
   still failed): the dep-prune removed the last transitive package that
   hoisted `@types/node`, so `next build`'s TypeScript step died with
   "Please install @types/node" on every clean cloud install (runs #135-138).**
   Locally invisible — the sandbox parent dir's `node_modules` leaks into
   module resolution. Fixed in `4593903`: `@types/node ^26.6.6` restored as a
   devDependency (exact pre-prune lockfile version), lockfile +18 lines,
   byte-stable under npm 10 AND npm 11.

Verified end-to-end: CI #139 all 10 steps green · Pages serving the current
deploy (new CSP + `/api/status` shape live) · `live-endpoint-verify` 40/40 ·
browser E2E desktop (two-tab sync) + Pixel 7 clean, zero console errors.

> **Lesson on record:** local gates can be fooled by parent-directory
> `node_modules` leakage — the repo must explicitly carry every `@types/*`
> package the build needs.

---

## P3 (owner, recommended, ~3 min): set PROXY_AUTH_KEY to enable per-visitor rate limiting

Every relay REST call is proxied same-origin by the Pages Function, so the Worker sees the
Pages egress IP for **all** visitors — one shared rate-limit bucket (300 requests/min,
20 room creations/min for the entire site). The code is already live on both sides:
the proxy now forwards the real client IP (`x-client-ip`) authenticated by `x-proxy-auth`, and
the Worker keys all three limiter sites on it. To switch it on, set the SAME random value in
BOTH places:

1. **Pages** → anonshare project → Settings → Environment variables → `PROXY_AUTH_KEY` = `<random 32+ chars>`
2. **Worker** → textshare-sync → Settings → Variables and Secrets → `PROXY_AUTH_KEY` = `<same value>`
   (or `cd worker && npx wrangler secret put PROXY_AUTH_KEY`)

Until both are set, the Worker (safely) ignores the forwarded IP and keeps the shared-bucket
behavior. Visitors cannot spoof these headers — unit-tested in `tests/proxy.test.ts`.

---

## P0 (owner, 1 line): compiler features are hidden — how to bring them back

All code-execution (runner/compiler) UI is hidden behind a single flag:
**`src/lib/flags.ts` → `COMPILER_ENABLED = false`** (deployed 2026-10-15, hidden for a viva
presentation). Hidden surfaces: Run button + ⌘↵, /run and /learn slash commands, their
command-palette entries, terminal drawer, stdin status-bar chip, teamwork "run" action, runner
FAQ category, status-modal runner cards, privacy/terms runner sections, and landing copy that
advertised running code. The underlying execution path (`functions/api/run.ts`, Worker `/run`)
is untouched. To restore: flip the flag to `true`, run the test suite (the `/run`-related
assertions are flag-aware), and push.

---

## P0 ~~(owner): restore the `code` DNS record~~ ✅ RESOLVED 2026-10-12

Owner restored the record; `code.avishkark.in` is the default domain again (the temporary
`data.avishkark.in` window is over). The relay REST proxy below makes any future temporary
domain swap a zero-code-change event anyway.

---

## P1 ~~(owner): paste a fresh PAT so the agent can push~~ ✅ RESOLVED 2026-10-12

PAT provided in chat and used to push. > **SECURITY REMINDER:** the classic token
(`ghp_38UH...`) pasted in chat should be **revoked** now that the work is pushed.

---

## P2 ~~(owner): Worker source changes waiting for the first successful Workers Builds deploy~~ ✅ RESOLVED 2026-11-27

The Workers Builds pipeline now deploys on every push to `main` (verified live: the `runner_moved`
503, `ok:true` in the 426 body, the new `/health/stats` endpoint, and the admin CORS fix are all
live; a push went from commit to live in ~90 s).

---

## P3 (owner, optional, ~1 min): add a `www` DNS record for canonical redirects

`www.code.avishkark.in` is NXDOMAIN (no record). The app already ships the
301 www->canonical redirect middleware (safe GET/HEAD only, APIs untouched) —
it just never sees traffic because the record doesn't exist. If you want the
www variant to resolve (old links, SEO canonicalization), add in CF DNS:
**CNAME · www · textshare.pages.dev · Proxied**. Purely optional — the site
is fully functional at the bare domain.

---
## Relay state — 2026-11-27 (VPS decommissioned)

The Oracle VPS relay — both `relay.avishkark.in` and the later
`relay.avishkarkedar.com` name — was shut down by the owner and answers 502.
The Cloudflare Worker `textshare-sync.avishkarkedar.workers.dev` is the sole
relay: `DEFAULT_RELAY` is the Worker, `FALLBACK_RELAY` is empty, and the
same-origin proxy refuses the retired hosts (403 `relay_not_allowed`). The VPS
relay source (`relay/`) and its VPS-only diagnostics were removed from the
repo. `/api/run` stays on wandbox.org while the compiler UI is hidden.

---

## P0 — ~~URGENT~~ ✅ RESOLVED 2026-09-27 (owner redeployed the VPS relay)

Probed live on 2026-09-23 — every run on `relay.avishkark.in/run` fails:

| language | result |
|----------|--------|
| python / bash / javascript | `bwrap: Creating new namespace failed: Resource temporarily unavailable` (fails in ~4 ms, persistent across retries) |
| go | bwrap starts, but compile dies with `write $WORK/b009/_pkg_.a: file too large` (old RLIMIT_FSIZE too small for Go builds) |

This means the **Run button in production (code.avishkark.in) is effectively dead right now** for python, bash, JS, Go — and C/C++/Java go through the same bwrap sandbox, so they are hit by the namespace failure too.

**Do this (one SSH session, ~5 min):**

```bash
# 1. Diagnose the namespace exhaustion
cat /proc/sys/user/max_user_namespaces
ps aux | grep -c bwrap          # strays? kill them, or just reboot the VPS

# 2. Redeploy the v5.3 relay (also fixes the JS/Go/Rust memcap + Go build size limit + python bundle)
cd /opt/anonshare-relay          # or wherever the repo lives
git pull                         # picks up runner fixes + the python bundle
systemctl restart anonshare-relay # or: pm2 restart anonshare-relay / docker compose up -d --build
journalctl -u anonshare-relay -n 20   # confirm: "python bundle: installed ..."
```

If `git pull` on the VPS complains (history was force-pushed to reach v5.3): `git fetch origin && git reset --hard origin/main`.

**Verify after redeploy** (agent can also do this on request):

```bash
curl -s -X POST https://relay.avishkark.in/run -H "Content-Type: application/json" \
  -d '{"language":"python","code":"print(1+1)","stdin":""}'          # → "2"
curl -s -X POST https://relay.avishkark.in/run -H "Content-Type: application/json" \
  -d '{"language":"go","code":"package main\nimport \"fmt\"\nfunc main(){fmt.Println(\"go works\")}","stdin":""}'
```

Note: the relay's `/health` reports `version: 4` **even in the new code** — don't use that field to judge the deploy; judge by the run probes above.

---

## P1 — ✅ RESOLVED (PAT provided; agent pushes working)

> **SECURITY REMINDER:** both tokens shared in chat (classic `ghp_71Q8...` + fine-grained `github_pat_11BXQCH5...`) should be **revoked** now that the work is pushed — they were pasted in plaintext.

The agent's PAT was lost when the session restarted; nothing can be pushed since.
Create a fine-grained PAT (repo **AvishkarKedar/textshare**, **Contents: read & write**) and paste it in chat — or push the agent's commits yourself.
Pushing to `main` auto-deploys to Cloudflare Pages (code.avishkark.in) within ~2 min.

---

## P2 (agent): re-apply the lost rename / generated-file sync fixes — ✅ COMPLETED 2026-09-27

Both fixes are now live in origin/main:
1. **Rename sync** — `updateYFile(fileId, meta)` in `src/lib/session.ts` + `setFileLanguage` routes through it when a session is active (merged earlier).
2. **Generated-file sync** — `insertGeneratedUi` in `src/lib/store.ts` now routes through `addYFile(name, "html", gen.html)` when a session is active (commit 1373e89, browser-verified: the generated file appears in the owner's AND peers' tab bars and the full HTML content syncs).

Renamed-file and generated-file behavior verified end-to-end in a two-session local stack.

---

## P3 (agent): /goal2 — Run support for HTML + Go — ✅ RESOLVED 2026-09-27

- **Go: verified end-to-end.** `functions/api/run.ts` whitelists `go`; production relay executes it (probe 2026-09-27: `go works`, exit 0, ~5.2s).
- **HTML: implemented.** Pressing Run on `.html/.htm/.svg/.md/.markdown/.xml` files mounts the live interactive Web Preview and logs `$ render <file> · live interactive preview mounted` in the terminal (`runCode` branch in `src/lib/store.ts`).

---

- _Nothing open._ The failover ownerless-room race below was **fixed, deployed, and live-verified on 2026-09-27 (M-21)**: a `create=1&o=<owner_token>` reconnect carrying valid room auth (`a=<auth>` hash-match) now claims/updates ownership of an ownerless room on both `relay/server.js` (HTTP preflight + WS upgrade) and `worker/src/index.js` (persisted to DO storage); `/room/:code/exists` reports `ownerless` and the owner client auto-sends the claim when it sees the flag. Verified: 18/18 protocol assertions + full browser flow (joiner self-heal → ownerless room → owner rejoin → promotion → owner delete succeeds → both peers killed). **Deployment status:** Both VPS Relay (`relay.avishkark.in`) and Cloudflare Worker (`textshare-sync.avishkarkedar.workers.dev`) have been deployed and verified live.

---

## Completed (context only)

- v5.3 live on code.avishkark.in and previously verified end-to-end in production (CI #79 green): stdin UX (python `input()` ×2 verified), editor keyboard intelligence, `.c`→C++ auto-routing, real room delete, mobile 390 px clean.
- Voice/whiteboard removed cleanly in v5.2; typing indicators + color attribution restored.

---

## P4 (owner, ~10 min): Google indexing — the one step the agent cannot do

On-page SEO is complete and deployed (M-23 + keyword patch: title, description, keywords,
JSON-LD WebApplication/WebSite/FAQPage, sitemap.xml, robots.txt, OG/Twitter cards, IndexNow
key for Bing/Yandex). The site is **not yet in Google's index** (verified 2026-09-27 via web
search — zero results). Indexing is the remaining blocker; ranking follows after.

**Do this once (10 minutes):**

1. Open https://search.google.com/search-console → "Add property".
2. Choose **URL prefix** → `https://code.avishkark.in` (simplest) — or **Domain** `avishkark.in`
   (covers all subdomains, needs a DNS TXT record at your registrar/Cloudflare).
3. Verify ownership:
   - URL-prefix method "HTML tag" gives a meta tag like
     `<meta name="google-site-verification" content="XXXX" />` — **paste that content value
     into the chat and the agent will embed it + push** (Next.js `verification.google` field).
   - (Alternative: upload the HTML verification file — send it and the agent adds it to `public/`.)
4. In Search Console: **Sitemaps → submit `sitemap.xml` → Submit.**
5. **URL Inspection** (top search bar) → paste `https://code.avishkark.in/` → **Request indexing.**
6. Google typically indexes within 1–7 days after a request. Check progress: URL Inspection →
   "Page indexing" report (also shows crawl errors if any).

**Optional but compounds ranking (backlinks — the honest lever for generic keywords):**
- Post the site once on Reddit (r/webdev, r/programming tools threads), Hacker News Show HN,
  or Product Hunt launch. The GitHub README already links the site (do-follow from a strong domain).
- Bing Webmaster Tools (https://www.bing.com/webmasters) — can import straight from Search
  Console; Bing/DuckDuckGo/Yandex are already pinged via IndexNow (key
  `public/1e3f60e998e276d63c5f3711f3651cb9.txt`).

**Expectations (honest):** "Anonshare" → top result within days of indexing (unique brand,
all signals aligned). "live code" / "code share" / "live text share" — competitive generic
terms owned by Microsoft Live Share, GitHub et al.; a 1-day-old site with no backlinks will
not outrank them immediately. Rankings grow with usage signals + backlinks over weeks/months.
