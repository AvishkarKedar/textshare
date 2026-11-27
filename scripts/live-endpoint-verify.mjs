#!/usr/bin/env node
/**
 * Live endpoint verification against production — Cloudflare-only stack:
 *   - code.avishkarkedar.com (Pages site + /api/* Functions; code.avishkark.in 301s here)
 *   - textshare-sync.avishkarkedar.workers.dev (the sole relay — Cloudflare Worker)
 *
 * Checks every endpoint the client actually calls, the security headers, the
 * same-origin relay proxy's SSRF allowlist (the decommissioned VPS host MUST
 * be refused), and the relay's room/file/auth contract.
 *
 * Usage: node scripts/live-endpoint-verify.mjs
 *        PAGES=https://<pages-origin> node scripts/live-endpoint-verify.mjs   (override site)
 */
const PAGES = process.env.PAGES || "https://code.avishkarkedar.com";
const RELAY_HOST = "textshare-sync.avishkarkedar.workers.dev";
const RELAY = `https://${RELAY_HOST}`;
const RETIRED_HOST = "relay.avishkark.in"; // decommissioned 2026-11 — must be refused by the proxy

let pass = 0, fail = 0;
const out = [];
function check(name, cond, detail = "") {
  if (cond) { pass++; out.push(`  ✓ ${name}`); }
  else { fail++; out.push(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}

async function j(url, init) {
  try {
    const t0 = Date.now();
    const res = await fetch(url, init);
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, headers: res.headers, json, text, ms: Date.now() - t0 };
  } catch (e) {
    return { status: 0, headers: null, json: null, text: String(e), ms: 0 };
  }
}

async function main() {
  console.log(`\n=== LIVE endpoint verification (Cloudflare-only) ${new Date().toISOString()} ===`);
  console.log(`    pages=${PAGES}\n    relay=${RELAY}\n`);

  /* ---- Pages site ---- */
  let r = await j(`${PAGES}/`);
  check("GET / (site) → 200 HTML", r.status === 200 && /<html|<!doctype/i.test(r.text));
  check("site has CSP header (via _headers)", (r.headers?.get("content-security-policy") || "").length > 20);
  check("site has HSTS", !!r.headers?.get("strict-transport-security"));
  check("site has nosniff", r.headers?.get("x-content-type-options") === "nosniff");

  r = await j(`${PAGES}/api`);
  check("GET /api → endpoint index", r.status === 200 && r.json?.ok === true && Array.isArray(r.json?.endpoints));

  r = await j(`${PAGES}/api/status`);
  check("GET /api/status → 200, actually probes relay", r.status === 200 && r.json?.relay?.probed === true);
  check("/api/status targets the Worker relay", r.json?.relay?.host === RELAY_HOST, `got ${r.json?.relay?.host}`);
  check("/api/status has no fallback (single relay)", r.json?.relay?.fallback === null || r.json?.relay?.fallback === undefined);
  check("/api/status relay status honest", ["operational", "unreachable"].includes(r.json?.relay?.status), `got ${r.json?.relay?.status}`);
  check("/api/status statsAvailable is an explicit boolean", typeof r.json?.relay?.statsAvailable === "boolean");
  check("/api/status reports Worker caps (60 peers, 300/min, 20/min)",
    r.json?.rooms?.maxConnections === 60 && r.json?.limits?.ipPerMin === 300 && r.json?.limits?.createPerMin === 20);
  check("/api/status runner block is honest (no relay-side sandbox claim)",
    typeof r.json?.runner?.note === "string" && !/self-hosted relay|bubblewrap namespace/i.test(r.json?.runner?.note || ""));

  r = await j(`${PAGES}/api/run`);
  check("GET /api/run → language list", r.status === 200 && Array.isArray(r.json?.languages) && r.json?.languages.length >= 8);

  r = await j(`${PAGES}/api/run`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ language: "python", code: "print(6*7)" }) });
  check("POST /api/run → real execution (python)", r.status === 200 && r.json?.ok === true && (r.json?.stdout || "").includes("42"), `status ${r.status}`);

  r = await j(`${PAGES}/api/run`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ language: "cobol", code: "x" }) });
  check("POST /api/run rejects unsupported language (400)", r.status === 400 && r.json?.error === "language_not_supported", `got ${r.status} ${r.json?.error}`);

  r = await j(`${PAGES}/api/run`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ language: "python", code: { obj: true } }) });
  check("POST /api/run rejects non-string code (400)", r.status === 400, `got ${r.status}`);

  r = await j(`${PAGES}/api/run`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "garbage{" });
  check("POST /api/run rejects malformed JSON (400)", r.status === 400, `got ${r.status}`);

  r = await j(`${PAGES}/api/generate`);
  check("GET /api/generate → honest model descriptor", r.status === 200 && typeof r.json?.model === "string");

  r = await j(`${PAGES}/api/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: 'a <b>bold</b> card <img src=x onerror="alert(1)">' }) });
  const html = r.json?.html || "";
  check("POST /api/generate → 200 with HTML", r.status === 200 && html.includes("<!doctype html"));
  check("POST /api/generate escapes prompt (no raw <img>)", !html.includes("<img src=x"), "XSS leaked into template!");

  r = await j(`${PAGES}/api/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: "x".repeat(600) }) });
  check("POST /api/generate rejects >500 char prompt (413)", r.status === 413, `got ${r.status}`);

  r = await j(`${PAGES}/api/crypto`);
  check("GET /api/crypto → descriptor", r.status === 200 && r.json?.algorithm === "PBKDF2-SHA-256");

  r = await j(`${PAGES}/api/crypto`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: "ABC123", password: "pw" }) });
  check("POST /api/crypto → real derivation", r.status === 200 && r.json?.ok === true && r.json?.relayStored?.sha256OfAuth?.length === 64);

  r = await j(`${PAGES}/api/crypto`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: "BAD CODE!", password: "pw" }) });
  check("POST /api/crypto rejects invalid code (400)", r.status === 400, `got ${r.status}`);

  r = await j(`${PAGES}/api/nonexistent`);
  check("unknown /api route → 404 (no leak)", r.status === 404, `got ${r.status}`);

  /* ---- Same-origin relay proxy (functions/api/relay/[[path]].ts) ---- */
  r = await j(`${PAGES}/api/relay/u/${RELAY_HOST}/health`);
  check("proxy → Worker /health forwarded (200)", r.status === 200 && r.json?.ok === true && r.json?.runtime === "cloudflare-worker", `got ${r.status}`);

  r = await j(`${PAGES}/api/relay/u/${RETIRED_HOST}/health`);
  check(`proxy REFUSES retired VPS host (${RETIRED_HOST}) → 403 relay_not_allowed`, r.status === 403 && r.json?.error === "relay_not_allowed", `got ${r.status} ${r.json?.error ?? ""}`);

  r = await j(`${PAGES}/api/relay/u/example.com/health`);
  check("proxy refuses arbitrary host (SSRF guard) → 403", r.status === 403 && r.json?.error === "relay_not_allowed", `got ${r.status}`);

  r = await j(`${PAGES}/api/relay/u/${RELAY_HOST}/health`, { method: "PATCH" });
  check("proxy refuses non-allowed method → 405", r.status === 405, `got ${r.status}`);

  /* ---- Worker relay (direct) ---- */
  r = await j(`${RELAY}/health`);
  check("relay /health → 200", r.status === 200 && r.json?.ok === true && r.json?.runtime === "cloudflare-worker");
  r = await j(`${RELAY}/health/stats`);
  check("relay /health/stats → 200 with uptime, or honest 404 (stats optional)",
    (r.status === 200 && typeof r.json?.uptime === "number") || r.status === 404, `got ${r.status}`);

  const code = "LIVE" + Math.floor(Math.random() * 900 + 100);
  r = await j(`${RELAY}/room/${code}?create=1&excl=1&a=liveauth&o=liveowner&ttl=10m`);
  check("relay room create preflight → 426", r.status === 426 && r.json?.ok === true, `got ${r.status} ${r.text.slice(0, 60)}`);

  r = await j(`${RELAY}/room/${code}/exists`);
  check("relay room exists → true", r.json?.exists === true && r.json?.auth === true);

  r = await j(`${RELAY}/room/${code}?a=wrong`);
  check("relay join wrong auth → 403", r.status === 403, `got ${r.status}`);

  r = await j(`${RELAY}/room/${code}?a=liveauth`);
  check("relay join correct auth → 426", r.status === 426, `got ${r.status}`);

  r = await j(`${RELAY}/room/${code}/files/livef1/chunk/0`, { method: "PUT", headers: { Authorization: "Bearer liveauth", "Content-Type": "application/octet-stream" }, body: "chunkdata" });
  check("relay file chunk PUT → 200", r.status === 200, `got ${r.status} ${r.text.slice(0, 60)}`);
  r = await j(`${RELAY}/room/${code}/files/livef1/chunk/0`, { headers: { Authorization: "Bearer liveauth" } });
  check("relay file chunk roundtrip (PUT→GET)", r.status === 200 && r.text === "chunkdata", `got ${r.status}`);

  r = await j(`${RELAY}/room/${code}/files/livef1`, { method: "DELETE", headers: { Authorization: "Bearer liveauth" } });
  check("relay file DELETE → 200", r.status === 200, `got ${r.status}`);

  r = await j(`${RELAY}/admin/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "definitely-not-the-password-" + Date.now() }) });
  check("relay admin login rejects a wrong password (no 200)", r.status !== 200, `got ${r.status}`);

  r = await j(`${RELAY}/health`, { headers: { Origin: "https://evil.example.org" } });
  const acao = r.headers?.get("access-control-allow-origin");
  check("relay CORS never grants wildcard to an unknown origin", acao !== "*", `ACAO: ${acao}`);

  console.log(out.join("\n"));
  console.log(`\n=== ${pass} passed, ${fail} flagged/failed ===\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => { console.error("verification crashed:", e); process.exit(2); });
