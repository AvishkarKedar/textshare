<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# anonshare Agent Operating Instructions & Invariants

## MANDATORY: Continuous Documentation Synchronization
Whenever you make any change to this repository, you **MUST** synchronize the corresponding documentation file as defined in [COMMANDS.md](COMMANDS.md):
- **Features / Product Requirements / Personas** → Update [`PRD.md`](PRD.md)
- **Architecture / Protocols / Data Flows / APIs** → Update [`Architecture.md`](Architecture.md)
- **Rules / Invariants / Anti-Patterns / Security** → Update [`rules.md`](rules.md)
- **UI / Styling / Themes / Components / Mobile** → Update [`design.md`](design.md)
- **Tasks / Roadmap / Bug Fixes / Changelogs** → Update [`tasks.md`](tasks.md)
- **Incidents / Debugging / Post-Mortems / Lessons** → Update [`memory.md`](memory.md)

## Current System Snapshot (2026-12-08, v5.6.0)
- **Version**: 5.6.0 (`package.json`, `/api/status`, `/api`, JSON-LD `softwareVersion` in sync).
- **CI (2026-12-08b, staged)**: the 2026-12-08 prune had regenerated `package-lock.json` with npm 11 — its `libc` fields are stripped by npm 10 (CI's Node 22), silently rewriting the lockfile + re-resolving entries on every cloud install (why CI/Pages builds failed while every local gate passed). Lockfile re-normalized to the npm-10 format (byte-stable under npm 10 AND 11); CI now uses `npm ci`, checkout@v6/setup-node@v6, a build-failure diagnostics step, `.nvmrc` (22). CI runs eslint + `npm audit --audit-level=high` + worker dry-run. Tests: 32 (crypto, app-core, proxy).
- **Lockfile rule (NEVER break this)**: do NOT regenerate the root `package-lock.json` with npm 11 — always `npx npm@10 install` (or plain edits + `npm install --package-lock-only` via npm 10) so CI's Node-22 npm 10 stays byte-compatible. Verify with `npx npm@10 install` twice (lockfile must not change) before pushing.
- **Production endpoints**: `code.avishkarkedar.com` (CF Pages, static export + `functions/api/*`; `code.avishkark.in` 301-redirects there) · `textshare-sync.avishkarkedar.workers.dev` (the sole relay — CF Worker with Durable Objects Room/Limiter/Registry) · `admincode.avishkarkedar.com` (admin panel; `admincode.avishkark.in` 301s to the main site). The Oracle VPS relay `relay.avishkark.in` was **decommissioned 2026-11-27** and removed from the repo; the same-origin proxy refuses it with 403 `relay_not_allowed`.
- **Search Engine Optimization (M-23)**: Complete Google search dominance metadata suite: canonical link, target keywords (`AnonShare`, `anonshare`, `Anon Share`, `encrypted code editor`, `pair programming`), OpenGraph 1200x630 card, Twitter summary_large_image card, crawler `robots.txt` directives with sitemap reference, `sitemap.xml` with `<lastmod>`, high-res PWA manifest, semantic `<main>` tag, and comprehensive Schema.org JSON-LD structured data (`WebApplication`, `WebSite`, `FAQPage` rich snippet schemas).
- **UI De-Jargon & Cleanup (M-22)**: 48 unused `shadcn/ui` components and dead `Testimonials.tsx` removed; technical crypto jargon removed from Hero, StatsStrip, RoomEntryDialog, and FilesDrawer (retained in FAQ / Security modals); TopBar touch target height raised to `h-8 sm:h-7` with larger invite button; footer converted to 3 columns; supported language count aligned to 8.
- **Relay topology (2026-11-27, Cloudflare-only)**: `DEFAULT_RELAY` is the Worker and `FALLBACK_RELAY` is empty, so `relayCandidates()` in `src/lib/relay.ts` is a single-entry list — no cross-relay hop. Rooms self-heal with `create=1` re-connects; Worker WS 101 responses pass through `applyCors` untouched. The historical M-20 cross-relay failover mechanism is intact and re-enables itself if `FALLBACK_RELAY` is ever set again. Code execution never runs on the relay: `/api/run` delegates to wandbox.org (runner UI currently hidden behind `COMPILER_ENABLED`).
- **Ownerless-room promotion (M-21, live-verified)**: if a joiner's self-heal re-creates a room before the owner returns (failover race), the owner's `create=1&o=<token>` reconnect — gated by valid room auth (`a=<auth>` must hash-match) — claims/updates ownership on BOTH `relay/server.js` and `worker/src/index.js` (Worker persists the claim). `/room/:code/exists` now reports `ownerless`; the owner client auto-sends the claim when it sees that flag. First-claim-wins; wrong-auth claims are rejected at the socket.
- **Remote selection sharing (M-21)**: live selection ranges (`from,to` + fileId) broadcast inside the awareness `user.sel` field (throttled 200 ms, E2EE); receivers render them as tinted overlays in each peer's color. Ranges are re-anchored as Yjs relative positions on arrival so concurrent edits shift the highlight instead of desyncing it.
- **Admin auth**: `ADMIN_PASSWORD` secret on each relay (fail-closed; NO hardcoded fallback); 12h HMAC bearer tokens.
- **Mobile**: Run is a TopBar button only (fixed Run FAB removed in M-20). Symbol-key accessory bar is collapsible (M-21): chevron hides the 40px bar, editor gains the height back, a pill above the nav re-opens it; `mbarCollapsed` is session state in the store. Command palette, chat drawer, files drawer, symbol keys, and bottom nav verified working at 320–390px with zero console errors.
- **Dev quirk (fixed)**: `next dev` via 127.0.0.1 needs `allowedDevOrigins: ["localhost", "127.0.0.1"]` (Next 16 blocks its own dev chunks otherwise → page renders but never hydrates, zero console errors).
- **Test suite**: `npm test` → vitest, **32/32 passing** (tests/app-core.test.ts + tests/relay-crypto.test.ts + tests/proxy.test.ts).

## Critical Engineering Invariants:
1. **CSP React Hydration**: NEVER remove `'unsafe-inline'` from `public/_headers`. Next.js static exports require `'unsafe-inline'` for React hydration scripts (`self.__next_f.push`).
2. **Zero Mock / Fake Data**: Never use `Math.random()` in audio meters, speaking avatars, or peer states.
3. **Author Integrity**: Author is Avishkar Kedar ([https://avishkark.in](https://avishkark.in) · `avishkarkedar+text@gmail.com`). License is MIT.
4. **Static Export Routing**: All dynamic API functions must live in `functions/api/*.ts`, NEVER in `src/app/api/`.
5. **Strict TypeScript & Testing**: Code must pass `npx tsc --noEmit` and `npm test` (32/32 passing) before every deployment.
6. **Yjs Session Routing**: ANY change to the `files` array (add/remove/rename/insert, including generated-UI files) must go through the session API (`addYFile` / `removeYFile` / `updateYFile`) when a session is active — plain `setState` gets rolled back by `mirrorFiles()` and never reaches peers.
