# Live verification scripts

Run against production from the repo root (`node scripts/<name>.mjs`).
No dependencies beyond Node 18+ (the `ws` package ships in devDependencies).

Production is Cloudflare-only since 2026-11: the site + API live on Cloudflare
Pages (`code.avishkarkedar.com`, with `code.avishkark.in` redirecting there) and
the sole signaling relay is the Cloudflare Worker
`textshare-sync.avishkarkedar.workers.dev`.

| Script | What it proves |
| --- | --- |
| `live-endpoint-verify.mjs` | Every endpoint the client calls on the deployed Pages site: security headers, `/api` index, `/api/status` (Worker-only, honest `statsAvailable`), `/api/run` real execution + input validation, `/api/generate` escaping + size cap, `/api/crypto`, the same-origin relay proxy — including that the **retired VPS host is refused (403)** and arbitrary hosts are blocked (SSRF guard) — and the Worker relay's room/file/auth contract plus admin-login and CORS posture. |
| `e2e-live-sync.mjs` | Full sync protocol against the live Worker: room create, 2 WebSocket peers, E2EE (AES-GCM sealed) updates both directions, backlog replay for late joiners, awareness relay, WebRTC P2P signaling routing, owner grant-edit, file chunk roundtrip + DELETE, wrong-password rejection, owner delete + T_KILLED broadcast. `RELAY=https://<origin>` overrides the target. |
| `verify-room-ttl.mjs` | A room survives its full TTL with zero peers, then is actually erased (no leak). Long-running: polls for ~10 minutes against the shortest TTL. |
| `dev-api-shim.js` | Not a test — the local dev mirror of the Pages Functions (`127.0.0.1:8788`), started alongside `next dev`. Its relay allowlist mirrors the production proxy: localhost relays + the Worker only. |

## Expected results on a healthy stack

- `live-endpoint-verify.mjs`: **0 flagged/failed** (exit code 0)
- `e2e-live-sync.mjs`: **10/10**
- `verify-room-ttl.mjs`: both rooms behave (one expires at TTL, the 24h one survives the window)

The VPS-era diagnostics (`relay-version-discriminator.mjs`, `runner-matrix.mjs`)
were removed together with the VPS relay: they probed VPS-only behaviour
(leaked-password auth on the VPS, bwrap runner matrix).
