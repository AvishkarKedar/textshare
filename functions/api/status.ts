// Cloudflare Pages Function: /api/status
// Probes the production relay — the Cloudflare Worker
// (textshare-sync.avishkarkedar.workers.dev), the sole relay since the VPS
// relay was decommissioned (2026-11) — and reports LIVE data. No hardcoded
// uptime, no fake "operational": the relay is actually probed on every request.
//
// The Worker implements /health only (no /health/stats), so the live room /
// peer / chunk counters are reported as UNAVAILABLE rather than fake zeros:
// `relay.statsAvailable: false` tells the status modal to render "n/a". If a
// relay ever exposes /health/stats with a numeric uptime, the counters light
// up automatically.

interface RelayHealth {
  ok?: boolean;
  service?: string;
  version?: number;
  runtime?: string;
  sandbox?: string;
}

interface RelayStats {
  ok?: boolean;
  uptime?: number;
  activeRooms?: number;
  connectedPeers?: number;
  storedFileChunks?: number;
}

const RELAY_HOST = "textshare-sync.avishkarkedar.workers.dev";

// Limits the Worker relay actually enforces (worker/src/index.js): MAX_CONNS
// sockets per room, Limiter Durable Object per-minute ceilings, file chunks.
const MAX_CONNS_PER_ROOM = 60;
const IP_PER_MIN = 300;
const CREATE_PER_MIN = 20;
const AUTH_PER_MIN = 8;
const MAX_FILE_CHUNKS = 400;

function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

async function probe(host: string): Promise<{ health: RelayHealth | null; stats: RelayStats | null; latencyMs: number }> {
  const start = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const healthRes = await fetch(`https://${host}/health`, { cache: "no-store", signal: ctrl.signal });
    const health = await healthRes.json().catch(() => null);

    // /health/stats is optional. A relay without it answers 404
    // {"error":"not_found"}; anything lacking a numeric uptime is "no stats",
    // never "zero rooms".
    let stats: RelayStats | null = null;
    try {
      const statsRes = await fetch(`https://${host}/health/stats`, { cache: "no-store", signal: ctrl.signal });
      if (statsRes.ok) {
        const s = await statsRes.json().catch(() => null);
        if (s && typeof s.uptime === "number") stats = s;
      }
    } catch {
      /* stats are optional — health alone decides operational/unreachable */
    }
    return { health, stats, latencyMs: Date.now() - start };
  } catch {
    return { health: null, stats: null, latencyMs: Date.now() - start };
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequestGet(): Promise<Response> {
  // NOTE: the local result variable must NOT be named `probe` — a same-named
  // let binding shadows the probe() function and throws a TDZ ReferenceError
  // at runtime (compiles fine, crashes on Cloudflare with error 1101).
  const probeRes = await probe(RELAY_HOST);

  const online = !!probeRes.health?.ok;
  const stats = probeRes.stats;
  const statsAvailable = stats !== null;

  return Response.json(
    {
      ok: true,
      service: "anonshare",
      version: "5.6.0",
      environment: "production",
      timestamp: new Date().toISOString(),
      relay: {
        host: RELAY_HOST,
        fallback: null,
        status: online ? "operational" : "unreachable",
        probed: true,
        latencyMs: probeRes.latencyMs,
        runtime: probeRes.health?.runtime || "unknown",
        websocketPath: "/room/<CODE>",
        statsAvailable,
        uptime: stats?.uptime ?? 0,
        uptimeHuman: statsAvailable ? formatDuration((stats?.uptime ?? 0) * 1000) : "unknown",
        // Per-field honesty: the Worker reports uptime + activeRooms; it does
        // not track peers or chunks centrally, so those stay null and the UI
        // renders "n/a" — never a fake zero.
        activeRooms: typeof stats?.activeRooms === "number" ? stats.activeRooms : null,
        connectedPeers: typeof stats?.connectedPeers === "number" ? stats.connectedPeers : null,
        storedFileChunks: typeof stats?.storedFileChunks === "number" ? stats.storedFileChunks : null,
        memory: null,
        runnerConcurrency: null,
      },
      crypto: {
        algorithm: "PBKDF2-SHA-256",
        iterations: 600_000,
        cipher: "AES-GCM-256",
        salts: 2,
        authStorage: "SHA-256(auth) only",
      },
      rooms: {
        maxConnections: MAX_CONNS_PER_ROOM,
        ttlOptions: ["10m", "1h", "24h"],
        activeNow: typeof stats?.activeRooms === "number" ? stats.activeRooms : 0,
      },
      runner: {
        // The relay executes nothing. Code execution (UI currently hidden
        // behind COMPILER_ENABLED) is delegated by the Pages Function
        // /api/run to wandbox.org; the relay never runs user code.
        languages: 9,
        supported: ["python", "javascript", "typescript", "c", "cpp", "java", "rust", "go", "bash"],
        sandbox: "none on relay — external executor (wandbox.org) via /api/run",
        note: "no code runs on the relay; execution is delegated to wandbox.org by /api/run",
      },
      sync: {
        service: "anonshare-sync",
        transport: "websocket (binary frames, AES-GCM sealed)",
        features: ["presence", "cursors", "edits", "chat", "file chunks", "typing indicators"],
      },
      limits: {
        ipPerMin: IP_PER_MIN,
        createPerMin: CREATE_PER_MIN,
        authAttemptsPerMin: AUTH_PER_MIN,
        maxFileChunks: MAX_FILE_CHUNKS,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
