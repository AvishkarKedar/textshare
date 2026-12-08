# AnonShare

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE) [![CI](https://github.com/AvishkarKedar/textshare/actions/workflows/ci.yml/badge.svg)](https://github.com/AvishkarKedar/textshare/actions/workflows/ci.yml) [![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

A live, end-to-end encrypted collaborative editor. Open a room, name it, share
the six-character code, and write together — text, code, chat, and files — with
everything sealed in the browser before it leaves. The built-in code runner
(currently hidden behind `COMPILER_ENABLED`) executes on the public Wandbox
sandbox. Nothing is stored once everyone leaves.

**[code.avishkarkedar.com](https://code.avishkarkedar.com)** (`code.avishkark.in`
redirects there) — this README documents the working tree at v5.6.0.

> The GitHub repository and the relay Worker are still named
> `textshare` for legacy reasons. Renaming a running Worker would break every
> invite link already shared, so only the product name changed.

---

## Table of contents

- [What it is](#what-it-is)
- [Features](#features)
- [How it works](#how-it-works)
- [Slash commands](#slash-commands)
- [The code runner](#the-code-runner)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Running locally](#running-locally)
- [Testing](#testing)
- [Deployment](#deployment)
- [Limits](#limits)
- [Known gaps](#known-gaps)
- [Security](#security)
- [Contributing](#contributing)
- [Licence](#licence)
- [Contact](#contact)

---

## What it is

AnonShare is a zero-setup shared scratchpad: no account, no email, no cookies
for tracking, no analytics tied to individuals. You type a room name, pick a
lifetime (10 minutes, 1 hour, or 24 hours after the last person leaves),
optionally set a password, and hand the generated room code to someone. From
that moment you are editing the same documents with live cursors, chat, and
encrypted file sharing.

The privacy claim is structural, not a policy statement: documents are a
[Yjs](https://docs.yjs.dev/) CRDT encrypted in the browser with AES-GCM-256
under a key derived from the room code and password. The relay that moves the
bytes — a Cloudflare Worker (`textshare-sync.avishkarkedar.workers.dev`), the
sole relay since the VPS relay was decommissioned in 2026-11 — only ever
handles sealed ciphertext plus routing metadata (IP for rate limiting, message
sizes, peer counts). It holds no key that could decrypt what it carries, and
rooms evaporate when their TTL expires.

The same site is also a small code playground (the runner UI is currently
hidden behind `COMPILER_ENABLED = false` in `src/lib/flags.ts`). The Run button
sends the active file to `/api/run`, a Pages Function that executes it on the
public Wandbox sandbox (wandbox.org) — code handed to a runner is not
end-to-end encrypted, because the runner must read it. A learn panel ships
runnable starter files
(including stdin examples), an LLM council can review the active file when the
deployment has an AI binding, and a session goal can be pinned for everyone in
the room.

---

## Features

**Rooms and privacy** — every room gets a compulsory name (it replicates to
every peer's header, so an unnamed room can't masquerade as "Untitled
session"); optional password; read-only (lock) mode; suspend; permanent delete
that kills every socket and purges the room plus its encrypted file chunks;
an invite modal with code, link, and QR-code sharing (edit/view role encoded
in the link); TTL of 10 minutes / 1 hour / 24 hours after the last
participant leaves; room codes are six characters from an unambiguous alphabet
(no `I`, `L`, `O`, `0`, `1`) and are reserved exclusively at creation, so a
collision returns `409` and the client picks another code.

**Real-time collaboration** — a custom lightweight editor (a transparent
textarea layered over a live syntax-highlighted overlay) on a Yjs CRDT, so two
people typing on the same line converge without losing a keystroke and there
is no server-side merge; live remote cursors and selection ranges tinted in
each author's colour; "X is typing…" indicators (per-location: editor or
chat); multi-file tabs with per-author chat attribution, message pinning,
threads, and code blocks; optional display name at room entry (blank gives a
random guest handle like `raven-otter-42`, persisted locally); encrypted
file sharing up to 25 MB per file; automatic reconnect with exponential
backoff and room self-heal after a relay restart;
offline loading of the app itself via a service-worker app shell.

**The code runner** — run the active file with `Ctrl`/`Cmd` `Enter` or the Run
button; eight languages on a bubblewrap + prlimit sandbox with no network,
ephemeral per-run workspaces, and per-language resource caps; stdin support
(one line per `input()` / `scanf` / `cin` read — the terminal drawer has a
dedicated input box); C++-in-a-`.c`-file auto-detection routes to g++ instead
of failing; HTML/SVG/Markdown files mount a live interactive preview instead
of executing; TypeScript is accepted and executed as JavaScript; a curated
Python bundle (numpy, pandas, sympy, matplotlib, requests, beautifulsoup4,
pillow) is pre-installed on the runner, owner-configurable via
`PY_BOOTSTRAP_PACKAGES`.

**Learning and review tools** — a teamwork panel (`/teamwork`) showing who is
in the room right now, invite actions, and room facts; a learn panel (`/learn`)
of runnable starter files across all eight languages, including stdin-teaching
examples; an LLM council (`/llm-council`) where three reviewer personas (bug
hunter, clarity judge, test designer) analyse the active file — when the Pages
project has the Workers AI binding this is a real LLM review, and when it does
not the endpoint answers honestly with `configured: false` rather than
fabricating reviews; a session goal (`/goal`) that pins a shared objective,
replicated through the encrypted document so everyone sees the same banner.

**Interface** — command palette (`Ctrl`/`Cmd` `K`) with recents; slash
commands in the editor (type `/`, 24 commands); five themes (Vanta Black,
Paper, Dracula, Nord, Monokai), persisted per browser with dark as the
default; zen mode; find and replace with case-sensitive and regex modes; real
per-file history
("time machine") plus named snapshots; syntax highlighting toggle; markdown
preview; in-app browser drawer with document chips; notifications panel with
mentions; onboarding tour; a live status modal that actually probes the relay
(no hardcoded uptime); keyboard-shortcut overlay (`?`); mobile layout with a
collapsible symbol bar.

---

## How it works

Five moving parts, one wire protocol:

```
┌────────────────────────────────────────────────────────────────────┐
│                              Browser                               │
│   Next.js app (static export, served by Cloudflare Pages)          │
│   - Yjs CRDT docs: files / texts / chat / shared meta / goal       │
│   - Awareness: cursors, selections, presence, typing               │
│   - AES-GCM-256 sealing under a key derived in-browser             │
│     (PBKDF2-SHA256, 600,000 rounds) — key never transmitted        │
└────────────┬───────────────────────────────┬───────────────────────┘
   sealed binary WSS frames       HTTPS POST /api/run (edge function)
             ▼                              ▼
┌───────────────────────────────────┐  ┌─────────────────────────────────┐
│ Relay — Cloudflare Worker         │  │ Cloudflare Pages Functions      │
│ textshare-sync.avishkarkedar.     │  │ functions/api/{run,status,      │
│ workers.dev                       │  │ crypto,generate,council}.ts and │
│ one Durable Object per room       │  │ relay/[[path]].ts (same-origin  │
│ (Room, Limiter, Registry)         │  │ REST proxy → the Worker)        │
│ - room log + fan-out              │  └───────────────┬─────────────────┘
│ - encrypted chunk store           │                  │ HTTPS
│ - IP / create / auth rate limits  │                  ▼
│ - no code runner                  │          wandbox.org (public sandbox)
└───────────────────────────────────┘
```

### What the relays can and cannot see

They see: that a room code exists, how many sockets are attached, message
sizes and timing, your IP (for rate limiting), a salted SHA-256 of your auth
token, a hash of the owner token, and — only if the operator enables
`ADMIN_PASSWORD` — a moderation index of active room codes with creation
time, TTL, and whether a password is set. They cannot see: content, chat,
display names, cursors, file bytes (every chunk is AES-GCM sealed before
upload), the password, or the key. Compromising either relay yields opaque
blobs.

### The key and the token

One password produces two unrelated values via PBKDF2-SHA256 at 600,000
iterations with **different salts**:

```
key  = PBKDF2(code + ":" + password, salt = "textshare|CODE")       -> AES-GCM 256
auth = PBKDF2(code + ":" + password, salt = "textshare-auth|CODE")  -> 256-bit token
```

The key never leaves the browser. The `auth` token is presented to the relay
to prove you know the password; because the salt differs, it reveals nothing
about the key. The relay stores only `SHA-256(auth)`, so its storage holds
nothing replayable. The salt strings still read `textshare`: they are
cryptographic constants, not branding — changing them would lock every
existing room out of its own data.

### Joining a room

A failed WebSocket upgrade gives JavaScript no status code, so the client
proves its token over plain HTTP first:

```
create: POST /room/CODE?create=1&excl=1&a=<auth>&o=<owner>&ttl=<ttl>&p=<0|1>   -> 426 | 409 | 429
join:   GET  /room/CODE?a=<auth>[&o=<owner>]        -> 426 accepted | 403 wrong password | 404 gone | 423 suspended
exists: GET  /room/CODE/exists                       -> { exists, peers, hasPassword, auth, suspended, locked, ownerless? }
sync:   WSS  /room/CODE?a=<auth>&o=<owner>&cid=<id>  (binary frames, type byte + payload)
```

`426 Upgrade Required` means the token was accepted; `403` means the password
is wrong — a wrong password is refused outright rather than connecting you to
a room whose bytes you cannot decrypt.

### Owner rights

Creating a room mints a random 256-bit owner token, kept in that browser's
local storage (`ts.own.<CODE>`). Only that browser can lock, suspend, change
the TTL of, or delete the room via `POST /room/:code/admin` — and a
participant the owner grants edit rights to (T_GRANT) can write to a locked
room. The relays hold only hashes of these tokens. Clear your storage and the
rights are gone for good; nobody can recover them for you, by design.

### Failover and self-healing

The client walks an ordered candidate list (`relayCandidates()` in
`src/lib/relay.ts`): the home relay, then `FALLBACK_RELAY` when one is
configured. Since the VPS relay was decommissioned the list holds a single
entry — the Cloudflare Worker — so there is no cross-relay hop; the mechanism
stays so a second relay can be added by setting `FALLBACK_RELAY`. Room
creation and join fail over on infrastructure errors only (a busy/collision/4xx
verdict is final and not worth retrying elsewhere). A live connection that
drops reconnects with exponential backoff (up to 15 s). If the relay has lost
the room (erased by its TTL, or a Durable Object reset), an established session
reconnects with `create=1` so the room springs back and is re-seeded from that
browser's Yjs document; the auth token still gates who may resurrect it.
If a re-creation race left the room ownerless, the owner's reconnect claims
ownership back and delete/lock/suspend keep working.

---

## Slash commands

The complete registry lives in `src/lib/store.ts` (`SLASH_COMMANDS`); this
table matches it verbatim. In the editor, type `/` and filter with the
keyboard:

| Trigger | Action | What it does |
|---|---|---|
| `/run` | Run code | execute the active file |
| `/goal` | Set a goal | pin a session objective |
| `/teamwork` | Teamwork panel | who's in · invite · room facts |
| `/learn` | Learn by example | runnable starter files |
| `/llm-council` | LLM council | AI agents review the active file |
| `/faq` | FAQs & Help | honest answers to all questions |
| `/help` | Show help | list all slash commands |
| `/generative` | Generative UI | build UI from a prompt |
| `/browser` | Open browser | in-app web view with doc chips |
| `/crypto` | Crypto explainer | see the real PBKDF2 flow |
| `/status` | System status | relay metrics + health check |
| `/security` | Threat model | honest security write-up |
| `/history` | Time machine | travel through revisions |
| `/snap` | Name a snapshot | bookmark this moment |
| `/export` | Export project ZIP | download all files as .zip |
| `/files` | Open files drawer | upload + share files |
| `/share` | Copy share link | copy room URL to clipboard |
| `/find` | Find in file | search + replace (⌘F) |
| `/format` | Format code | prettify the active file |
| `/syntax` | Toggle syntax highlight | color the editor |
| `/clear` | Clear editor | wipe the active file |
| `/zen` | Toggle zen mode | distraction-free editor |
| `/tour` | Restart tour | guided onboarding walkthrough |
| `/shrug` | Shrug | send `¯\_(ツ)_/¯` to chat |

---

## The code runner

The runner UI is currently hidden (`COMPILER_ENABLED = false` in
`src/lib/flags.ts`); the backend below is intact for when it is switched back on.

Execution flows `runCode()` → `POST /api/run` (Pages edge function, which
validates language/source/stdin against the supported set, enforces size caps
and a best-effort per-IP rate limit) → `POST https://wandbox.org/api/compile.json`
(the public [wandbox.org](https://wandbox.org) sandbox). Each language runs on a
pinned compiler (cpython 3.12, node 20, TypeScript 5, gcc 13, go 1.23, rust 1.82,
OpenJDK 22); when Wandbox retires a pin, the newest matching compiler is resolved
automatically at run time. Nothing runs on the relay: the Cloudflare Worker relay
has no runner and never executes user code. Code sent to a runner is **not**
end-to-end encrypted — a runner must read it to execute it.

| Language | Accepted names | Toolchain (wandbox.org) | Notes |
|---|---|---|---|
| Python | `python`, `py` | cpython 3.12 | stdlib only — no third-party packages on the public runner |
| JavaScript | `javascript`, `js`, `node`, `typescript`, `ts` | node 20 / TypeScript 5 | TypeScript compiles and runs natively |
| C | `c` | gcc 13 | C++-only headers/`std::` auto-route to g++ (checked on client and edge) |
| C++ | `cpp`, `c++` | g++ 13 | |
| Go | `go`, `golang` | go 1.23 | |
| Rust | `rust`, `rs` | rustc 1.82 | compiles routinely take ~20 s |
| bash | `bash`, `sh` | bash | |
| Java | `java` | OpenJDK 22 | a `public class` is auto-renamed to Wandbox's `prog` convention |

**stdin is supported in every language.** The terminal drawer has a dedicated
input box; input is piped to the program and stdin is closed (EOF) when the
box is empty, so a blocking `input()` fails fast instead of hanging.

**Runner limits:** 28 s per compile+run (Wandbox ceiling; the client's own
watchdog fires at 45 s), 256 KB source, 64 KB stdin, 20 runs per IP per
minute. Unsupported input returns an honest `400 language_not_supported`
listing the supported set.

---

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 App Router (React 19), static export to `dist/` |
| Styling & UI | Tailwind CSS 4, Lucide icons, Radix UI primitives, framer-motion |
| State | Zustand 5 with `persist` middleware (`src/lib/store.ts`) |
| Realtime data | Yjs 13 CRDT + `y-protocols` awareness over binary WebSockets |
| Crypto | Browser-native Web Crypto: AES-GCM-256, PBKDF2-SHA256 (600,000 rounds) |
| Relay | Cloudflare Worker, Durable Objects (`worker/`) — the sole relay since the VPS relay was decommissioned (2026-11) |
| Functions API | Cloudflare Pages Functions (`functions/api/`) |
| Offline | Service worker app shell (`public/sw.js`) |
| Tests | Vitest (`npm test`) plus live verification scripts in `scripts/` |
| Hosting | Cloudflare Pages (`code.avishkarkedar.com`; `code.avishkark.in` redirects) + Cloudflare Workers |

---

## Project structure

```
.
├── src/                        the Next.js App Router application (the whole UI)
│   ├── app/                    layout.tsx, page.tsx (landing + editor in one route),
│   │                           globals.css (design tokens + the 5 themes)
│   ├── components/
│   │   ├── landing/            hero, animated demo card, how-it-works, use cases,
│   │   │                       stats strip, FAQ, CTA banner, footer
│   │   ├── editor/             AppShell, TopBar, TabBar, EditorStage, FindBar,
│   │   │                       TerminalDrawer (stdin box), ChatSidebar, GoalBanner,
│   │   │                       MarkdownPreview, MobileNav, StatusBar
│   │   ├── palette/            CommandPalette, SlashCommandPopup, RoomEntryDialog,
│   │   │                       TeamworkPanel, LearnPanel, CouncilModal, InviteModal,
│   │   │                       SettingsPanel, HistoryDrawer, FilesDrawer, GenerativeModal,
│   │   │                       BrowserDrawer, CryptoModal, StatusModal, SecurityModal,
│   │   │                       NotificationsPanel, OnboardingTour, ShortcutsOverlay, …
│   │   └── ui/                 shared primitives (toast/sonner wrappers)
│   └── lib/                    store.ts (zustand state, SLASH_COMMANDS, SHORTCUTS),
│                               relay.ts (binary WS protocol, E2EE, candidate walk),
│                               session.ts (Yjs ↔ store bridge, file chunks),
│                               detect.ts, highlight.ts, identity.ts, themes.ts,
│                               use-sync.ts (presence mirror)
├── functions/api/              Cloudflare Pages Functions — the production
│                               /api/run, /api/status, /api/crypto,
│                               /api/generate, /api/council edge handlers
├── worker/                     the Cloudflare Worker relay (Durable Objects:
│                               Room, Limiter, Registry) + wrangler.toml
├── admin/                      standalone relay admin dashboard (stats, moderation)
├── scripts/                    live verification & ops scripts + dev API shim
│                               (see scripts/README.md)
├── tests/                      Vitest suite: app-core.test.ts, relay-crypto.test.ts
├── public/                     static assets (sw.js, manifest, _headers with CSP,
│                               robots, sitemap, og.png, icons, IndexNow key)
├── prisma/                     schema.prisma for the local dev database
├── mini-services/anonshare-sync/  legacy local dev helper: a small socket.io
│                               presence service on :3003 — the shipped app does
│                               not use it (the client speaks the binary relay
│                               protocol in src/lib/relay.ts instead)
└── next.config.ts              static export config + dev-only /api rewrites
```

**Where things happen:** UI entry is `src/app/page.tsx` → `src/lib/store.ts`
(state and actions) → `src/lib/session.ts` (Yjs document, chat, goal, file
encryption) → `src/lib/relay.ts` (encrypted WebSocket + relay candidates). Code
execution flows `runCode()` → `/api/run` → `functions/api/run.ts` → Wandbox.
Every layer is open source in this repository.

---

## Running locally

Two processes, two terminals (Node 20/22). The app talks to the production
Cloudflare Worker relay out of the box; pass `?relay=localhost:8787` if you run
your own relay locally:

```bash
npm install
node scripts/dev-api-shim.js    # (dev only) mirrors the edge /api/* functions on :8788
npm run dev                     # Next.js app on :3000
```

How the pieces find each other:

- The client talks to `DEFAULT_RELAY` (the Cloudflare Worker) or
  `NEXT_PUBLIC_RELAY_HOST` (`relayHost()` in `src/lib/relay.ts`). A
  `?relay=host` URL parameter overrides both — in development, pass
  `?relay=localhost:8787` to target a locally running relay instead of the
  production Worker.
- In dev, `next.config.ts` rewrites `/api/run`, `/api/status`, `/api/crypto`,
  `/api/generate` and `/api/relay/*` to the shim on `127.0.0.1:8788`, which
  mirrors the Pages function contracts. The relay-proxy allowlist mirrors
  production (the Worker, plus localhost relays). `/run` forwards to
  `RELAY_URL` and must point at a `/run`-capable endpoint — this repo no
  longer ships a local runner. The rewrites are dev-only — the production
  build is a pure static export. The shim does not mirror `/api/council`;
  that one only works against a deployed Pages project.

Relay configuration lives on the Cloudflare Worker, not in this repo's env:
set the admin secret with `cd worker && npx wrangler secret put ADMIN_PASSWORD`
(**no default — if unset, every `/admin/*` route is disabled, 503**; rotate it
if it was ever exposed). The rate-limit ceilings (`IP_PER_MIN`,
`CREATE_PER_MIN`, `AUTH_PER_MIN`, `MAX_CONNS`) are adjustable at runtime from
the admin dashboard without a redeploy.

```bash
npm test        # Vitest unit tests
npm run build   # prisma generate + next build (static export to dist/)
```

---

## Testing

**Unit tests** (`npm test`, Vitest, `tests/`):

- `relay-crypto.test.ts` — the real crypto contract: room codes are 6 chars
  from the unambiguous alphabet and collision-resistant; PBKDF2-SHA256 at
  600,000 rounds with two distinct salts; deterministic key + auth derivation;
  url-safe auth tokens; exactly the three documented TTLs.
- `app-core.test.ts` — language detection (Python/JS/C/C++/Go/Rust/HTML/
  Markdown/SQL signatures), extension ↔ language mapping, shortcut and slash
  command registries (unique keys, live features only), identity helpers
  (name sanitisation, guest handle shape, rejecting the legacy "you").
- `proxy.test.ts` — the same-origin relay proxy (functions/api/relay/[[path]].ts):
  SSRF allowlist, forwarded-header policy (cookies never reach the relay),
  per-visitor rate-limit header injection (x-client-ip / x-proxy-auth) and
  spoof-resistance, method/405/404/502 handling.

`functions/` is part of the root tsconfig, so `tsc --noEmit` and `next build`
type-check the Pages Functions too.

**Live verification scripts** (`node scripts/<name>.mjs`, Node 18+, run
against production — see `scripts/README.md` for expected green counts):

| Script | What it proves |
|---|---|
| `live-endpoint-verify.mjs` | every endpoint the client calls on the deployed Pages site (security headers, status/run/generate/crypto contracts, the same-origin relay proxy — retired VPS host refused, SSRF guard) plus the Worker relay's room/file/auth contract, admin-login and CORS posture |
| `e2e-live-sync.mjs` | the full sync protocol against the live Worker: create, two WSS peers, AES-GCM-sealed updates both ways, backlog replay, awareness, owner grant, chunk roundtrip + delete, wrong-password rejection, T_KILLED teardown |
| `verify-room-ttl.mjs` | a room survives its TTL with zero peers and is then erased (long-running) |

CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm test`, `npm run lint`,
`npm run build` (which type-checks `src/` and `functions/`),
`npm audit --audit-level=high`, and a worker `wrangler deploy --dry-run`
on Node 22 for every push to `main` and every pull request. If the build
step ever fails, the diagnostics step prints the toolchain versions and
native-binding state so the log alone explains it.

---

## Deployment

### App + functions (Cloudflare Pages)

| Setting | Value |
|---|---|
| Build command | `npm run build` |
| Output directory | `dist` |
| Node.js version | 20.x or 22.x |

`functions/api/*` deploy with the Pages project automatically. Keep the custom
domain attached to **Pages only** — a Worker route on the same hostname
outranks Pages and would serve raw JSON where the site should be.

### Relay (Cloudflare Worker)

```bash
cd worker
npx wrangler deploy          # uses worker/wrangler.toml (Durable Objects: Room, Limiter, Registry)
npx wrangler secret put ADMIN_PASSWORD   # optional; without it /admin/* is 503
```

The Worker is the only relay: it speaks the binary frame protocol the client
expects and has no code runner — `/api/run` executes on Wandbox, never on the
relay. `FALLBACK_RELAY` in `src/lib/relay.ts` is empty; set it if a second
relay is ever added. With Workers Builds, the **Deploy command must be
`npx wrangler deploy`** — a positional argument such as `upload` is parsed as
the entry-point file and fails the build.

### Optional: Workers AI binding

Attach the `AI` binding (Cloudflare Pages → Settings → Bindings → Workers
AI) to enable real LLM output in the Generative UI and the LLM council
(model `@cf/meta/llama-3.1-8b-instruct`). Without it, `/api/generate` returns
a deterministic template labelled `anonshare-template-engine` (never
presented as AI) and `/api/council` answers `configured: false` with an
explanatory notice — the UI shows "no model bound" and never fabricates
reviews.

### Operator checklist after any deploy

1. Deploy the Worker relay (`cd worker && npx wrangler deploy`) and confirm
   `curl -s https://textshare-sync.avishkarkedar.workers.dev/health`.
2. Pages redeploys automatically on push to `main`; confirm with
   `node scripts/live-endpoint-verify.mjs`.
3. Rotate `ADMIN_PASSWORD` if it was ever exposed (it was, historically, in
   this repository's history).

---

## Limits

Per room: 60 WebSocket connections, 120 messages/second, 256 KB per frame,
5 MB of room log before compaction. Per IP per minute: 300 general requests,
20 room creates, 8 failed auth attempts — all four ceilings adjustable at
runtime from the admin dashboard. Rate limits key per visitor when
`PROXY_AUTH_KEY` is set on both the Pages project and the Worker (see
`pending.md`); without it all proxied traffic shares one bucket. Encrypted
file storage: 400 chunks per file, 32 files per room. Runner limits are listed
under [The code runner](#the-code-runner).

---

## Known gaps

- No persistence beyond the TTL: rooms and their encrypted content are
  discarded after the lifetime expires past the last participant. There is no
  server-side archive and no full local backup — the live document lives in
  the open browser tabs; the service worker only caches the app shell
  (Settings still offers "Clear offline copy" for a legacy `anonshare-offline`
  IndexedDB database nothing writes to anymore).
- A Worker redeploy drops live WebSocket sockets; connected clients self-heal
  (reconnect and re-seed from their local doc). Room logs live in Durable
  Object storage and survive deploys.
- The Content Security Policy (`public/_headers`) still allows inline
  scripts: the ES module import map must be inline on static hosting and
  there is no server to mint a nonce.
- `/api/council` and `/api/generate` answer with honest fallbacks unless the
  Pages project has the Workers AI binding; the dev shim does not mirror
  `/api/council` at all.
- The app is a single page (`src/app/page.tsx`): landing and editor are one
  route with client-side view switching. The landing join box prefills from
  a `#CODE` URL hash, but the `?join=CODE` links the invite modal builds are
  not parsed on load — a recipient lands on the landing page and re-enters
  the code.
- `functions/api/index.ts` still advertises the older endpoint list (4
  endpoints, no `/api/council`); the individual functions are current.
- No accounts, no recovery: clearing local storage drops owner tokens and
  saved preferences for good.

---

## Security

Content, chat, cursors, and file chunks are AES-GCM-256 sealed in the
browser under a PBKDF2-SHA256-derived key (600,000 rounds) that never
transmits; the relays store only hashes of the auth/owner tokens and cannot
decrypt anything they carry; wrong passwords are refused at the HTTP layer;
rooms expire and purge; the runner is network-isolated with rlimit caps; the
admin surface fails closed unless `ADMIN_PASSWORD` is set; and the pages ship
a strict CSP plus HSTS, nosniff, frame-deny and referrer-free headers. The
honest caveats — metadata the relays inevitably see, endpoint compromise
scenarios, what E2EE does not protect against — are written up in
[SECURITY.md](SECURITY.md) (how to report a vulnerability),
[WHITEPAPER.md](WHITEPAPER.md) (the full threat model), and
[COMPLIANCE.md](COMPLIANCE.md) (data handling). The same threat model is
in-app via `/security` or `Ctrl`/`Cmd` `Shift` `X`. Please report
vulnerabilities privately, not as public issues.

---

## Contributing

Bug reports, feature ideas, and pull requests are welcome. See
[CONTRIBUTING.md](CONTRIBUTING.md) for the local setup, tests, and the pull
request process, and the [Code of Conduct](CODE_OF_CONDUCT.md) that applies to
all participation. Issue and pull request templates live under
[`.github/`](.github); security issues go through [SECURITY.md](SECURITY.md).
The working task list — including known issues being tracked right now — is
[pending.md](pending.md).

## Licence

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Avishkar Vishnu Kedar.
Built by [Avishkar Kedar](https://avishkark.in).

## Contact

- Email: [avishkarkedar+text@gmail.com](mailto:avishkarkedar+text@gmail.com)
- Repository: [github.com/AvishkarKedar/textshare](https://github.com/AvishkarKedar/textshare)
- Author: [github.com/AvishkarKedar](https://github.com/AvishkarKedar)
