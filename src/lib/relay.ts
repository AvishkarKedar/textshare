/**
 * anonshare relay client — speaks the production binary WebSocket protocol
 * (textshare-sync.avishkarkedar.workers.dev — the sole production relay).
 *
 * Wire protocol (first byte = frame type, rest = payload):
 *   T_UPDATE  0  document delta  (persisted & rebroadcast, AES-GCM sealed)
 *   T_AWARE   1  presence/cursor (rebroadcast only, sealed)
 *   T_SNAPSHOT 2 compacted state (replaces relay log when invited)
 *   T_SYNCED  3  backlog replay finished
 *   T_ERROR   4  error message (text)
 *   T_COMPACT 5  relay invites this cid to send a snapshot
 *   T_STATE   6  room state (JSON text: peers, ttl, canEdit, suspended…)
 *   T_KILLED  7  room closed / deleted / suspended (text reason)
 *   T_GRANT   8  owner grants edit rights to a cid
 *
 * Room lifecycle (HTTP):
 *   create: POST /room/:code?create=1&excl=1&a=<auth>&o=<owner>&ttl=<ttl>&p=<0|1>
 *   join:   GET  /room/:code?a=<auth>[&o=<owner>]  → 426 expected_websocket
 *   exists: GET  /room/:code/exists
 *
 * Crypto (zero-knowledge to the relay):
 *   key  = PBKDF2-SHA256(code:password, salt "textshare|<code>",  600k) → AES-GCM-256
 *   auth = PBKDF2-SHA256(code:password, salt "textshare-auth|<code>", 600k) → 256-bit token
 *   The relay only ever stores sha256(auth); documents are sealed with key.
 */

import * as Y from "yjs";
import { Awareness, encodeAwarenessUpdate, applyAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness.js";
import { isValidCustomCode, randomRoomCode, sanitizeCustomCode } from "./roomcode";

export const T_UPDATE = 0;
export const T_AWARE = 1;
export const T_SNAPSHOT = 2;
export const T_SYNCED = 3;
export const T_ERROR = 4;
export const T_COMPACT = 5;
export const T_STATE = 6;
export const T_KILLED = 7;
export const T_GRANT = 8;

export const PBKDF2_ROUNDS = 600_000;
export const SALT_KEY = "textshare";
export const SALT_AUTH = "textshare-auth";
export const TTLS = ["10m", "1h", "24h"] as const;

/*
 * Relay topology (updated 2026-11-27): Cloudflare-only. The Oracle VPS relay
 * (relay.avishkark.in) was decommissioned, so the Cloudflare Worker relay is
 * the sole signaling relay. FALLBACK_RELAY is intentionally empty: with no
 * second relay, relayCandidates() returns just the home relay and the client
 * never burns a failover hop on a dead host. If a second relay is ever added,
 * set FALLBACK_RELAY to its host — the candidate walk in RelayClient and the
 * self-heal paths pick it up again with no other changes.
 */
export const DEFAULT_RELAY = "textshare-sync.avishkarkedar.workers.dev";
export const FALLBACK_RELAY: string = "";

/**
 * Ordered relay candidates for this environment: the home relay first, then
 * FALLBACK_RELAY when one is configured (empty today — Cloudflare-only, so
 * this is a single-entry list). Deduplicated; a custom ?relay= override stays
 * first. Used by create/join and by the live reconnect loop in RelayClient.
 */
export function relayCandidates(home?: string): string[] {
  const first = home || relayHost();
  const list = [first];
  if (FALLBACK_RELAY && !list.includes(FALLBACK_RELAY)) list.push(FALLBACK_RELAY);
  return list;
}

/**
 * Resolve the URL for a relay REST call.
 *
 * In the BROWSER, relay REST is routed through the same-origin Pages Function
 * proxy at /api/relay/u/<host><path> (functions/api/relay/[[path]].ts), so the
 * app never makes a cross-origin REST call: it works on every origin the Pages
 * project is served from — code.avishkark.in, data.avishkark.in, *.pages.dev
 * previews, any future custom domain — without the relay having to allow-list
 * each origin for CORS (which is what broke the temporary data domain).
 *
 * WebSockets are NOT subject to CORS and always connect to the relay directly.
 * In Node (tests, tooling) the direct URL is kept, exactly as before. In
 * `next dev` the proxy is served by scripts/dev-api-shim.js (next.config.ts
 * rewrites /api/relay/* to it), so dev exercises the same code path as prod.
 */
export function restUrl(host: string, path: string): string {
  if (typeof window !== "undefined") {
    return `/api/relay/u/${host}${path}`;
  }
  const proto = host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http:" : "https:";
  return `${proto}//${host}${path}`;
}

/** Cheap liveness probe (GET /health, both relays implement it). */
export async function probeRelay(host: string, timeoutMs = 4000): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(restUrl(host, "/health"), { cache: "no-store", signal: ctrl.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

const TE = new TextEncoder();
const TD = new TextDecoder();

/* ------------------------------------------------------------- helpers */

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(s: string): Uint8Array {
  const norm = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = norm.length % 4 ? "=".repeat(4 - (norm.length % 4)) : "";
  const bin = atob(norm + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Random 32-byte url-safe token (used for owner tokens / client ids). */
export function randToken(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

/**
 * Random room code from the unambiguous alphabet (re-exported so existing
 * callers keep working; the implementation lives in ./roomcode).
 */
export function newRoomCode(): string {
  return randomRoomCode(6);
}

/* --------------------------------------------------------------- crypto */

export interface RoomKeys {
  key: CryptoKey;      // AES-GCM-256 — never leaves the browser
  auth: string;        // relay auth token (relay stores only sha256 of it)
}

export async function deriveRoomKeys(code: string, password: string): Promise<RoomKeys> {
  const base = await crypto.subtle.importKey(
    "raw", TE.encode(code + ":" + (password || "")), "PBKDF2", false, ["deriveKey", "deriveBits"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: TE.encode(`${SALT_KEY}|${code}`), iterations: PBKDF2_ROUNDS, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: TE.encode(`${SALT_AUTH}|${code}`), iterations: PBKDF2_ROUNDS, hash: "SHA-256" },
    base, 256);
  return { key, auth: b64url(new Uint8Array(bits)) };
}

async function seal(key: CryptoKey, bytes: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as unknown as BufferSource }, key, bytes as unknown as BufferSource));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv, 0);
  out.set(ct, 12);
  return out;
}

async function unseal(key: CryptoKey, bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes.length < 29) throw new Error("sealed payload too short");
  const iv = bytes.slice(0, 12);
  const ct = bytes.slice(12);
  return new Uint8Array(await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource }, key, ct as unknown as BufferSource));
}

/* ------------------------------------------------------------------ http */

async function http(host: string, path: string, init?: RequestInit): Promise<Response | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    return await fetch(restUrl(host, path), { cache: "no-store", ...init, signal: ctrl.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface RoomExistsInfo {
  exists: boolean;
  peers: number;
  hasPassword: boolean;
  auth: boolean;
  suspended: boolean;
  locked: boolean;
  /** Room exists but has no owner (failover race) — an owner client should
   *  reconnect with create=1&o=<token> to claim it. Absent on older relays. */
  ownerless?: boolean;
}

export async function roomInfo(host: string, code: string): Promise<RoomExistsInfo | null> {
  const res = await http(host, `/room/${encodeURIComponent(code)}/exists`);
  if (!res || !res.ok) return null;
  try {
    return (await res.json()) as RoomExistsInfo;
  } catch {
    return null;
  }
}

/* ------------------------------------------------- create / join outcome */

export type RoomResult =
  | { ok: true; code: string; host: string; keys: RoomKeys; owner: string; created: boolean }
  | { ok: false; reason: "network" | "busy" | "collision" | "password" | "gone" | "suspended" | "relay" | "bad" ; status?: number; detail?: string };

/**
 * Create a new room on the relay. Retries on code collisions (409).
 * The owner token is random, persisted by the caller (localStorage),
 * and never shared with peers.
 *
 * With `opts.code` (custom code) the behaviour differs on purpose:
 *   - the code is sanitized/validated locally before any network round-trip;
 *   - a 409 (taken) is FINAL — the caller is told the code is in use so the
 *     user can pick another one. Silently swapping in a random code would
 *     defeat the whole point of choosing a memorable code.
 */
export async function createRoom(
  host: string,
  opts: { password?: string; ttl?: string; code?: string },
): Promise<RoomResult> {
  const owner = randToken();
  let custom: string | null = null;
  if (opts.code !== undefined) {
    custom = sanitizeCustomCode(opts.code);
    if (!isValidCustomCode(custom)) {
      return {
        ok: false,
        reason: "bad",
        detail: `custom code must be 4–12 letters/digits (got "${opts.code.slice(0, 24)}")`,
      };
    }
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = attempt === 0 && custom ? custom : newRoomCode();
    const keys = await deriveRoomKeys(code, opts.password || "");
    const p = new URLSearchParams({
      create: "1", excl: "1", a: keys.auth, o: owner,
      ttl: TTLS.includes((opts.ttl || "1h") as (typeof TTLS)[number]) ? (opts.ttl || "1h") : "1h",
    });
    if (opts.password) p.set("p", "1");

    const res = await http(host, `/room/${code}?${p.toString()}`, { method: "POST" });
    if (!res) return { ok: false, reason: "network" };
    if (res.status === 409) {
      // A requested custom code that is taken is a user decision to make,
      // not something to paper over with a random fallback.
      if (custom) return { ok: false, reason: "collision", detail: "code taken" };
      continue; // random code collided — try another
    }
    if (res.status === 429) return { ok: false, reason: "busy" };
    if (res.status !== 426) {
      let detail = "";
      try { detail = ((await res.json()) as { error?: string }).error || ""; } catch { /* ignore */ }
      return { ok: false, reason: "relay", status: res.status, detail };
    }
    return { ok: true, code, host, keys, owner, created: true };
  }
  return { ok: false, reason: "collision" };
}

/** Join an existing room (verifies the password-derived auth token). */
export async function joinRoom(
  host: string,
  code: string,
  password: string,
  ownerToken: string | null,
): Promise<RoomResult> {
  const keys = await deriveRoomKeys(code, password);
  const p = new URLSearchParams({ a: keys.auth });
  if (ownerToken) p.set("o", ownerToken);

  const res = await http(host, `/room/${code}?${p.toString()}`);
  if (!res) return { ok: false, reason: "network" };
  if (res.status === 403) return { ok: false, reason: "password" };
  if (res.status === 404) return { ok: false, reason: "gone" };
  if (res.status === 423) return { ok: false, reason: "suspended" };
  if (res.status === 429) return { ok: false, reason: "busy" };
  if (res.status !== 426) {
    let detail = "";
    try { detail = ((await res.json()) as { error?: string }).error || ""; } catch { /* ignore */ }
    return { ok: false, reason: "relay", status: res.status, detail };
  }
  return { ok: true, code: code.toUpperCase(), host, keys, owner: ownerToken || "", created: false };
}

/* ------------------------------------------------------ failover helpers */

/**
 * Create a room, failing over to the backup relay when the home relay is
 * unreachable (or clearly 5xx-ing). Definitive answers (busy, collision,
 * 4xx) are returned as-is — only infrastructure failures move on.
 */
export async function createRoomWithFailover(
  opts: { password?: string; ttl?: string; code?: string },
): Promise<RoomResult> {
  let sawCollision = false;
  for (const host of relayCandidates()) {
    const res = await createRoom(host, opts);
    if (res.ok) return res;
    if (res.reason === "collision") sawCollision = true;
    // Only fail over on infrastructure errors. busy/collision/4xx are about
    // this client or this code, and spreading to the backup changes nothing.
    if (res.reason === "network" || (res.reason === "relay" && (res.status || 0) >= 500)) continue;
    return res;
  }
  return sawCollision
    ? { ok: false, reason: "collision" }
    : { ok: false, reason: "network" };
}

/**
 * Join a room, trying each relay candidate in order. "gone" on one relay is
 * NOT definitive — the room may live on the other one (e.g. it was created
 * or failed over there) — so it moves on; every other verdict is final.
 */
export async function joinRoomWithFailover(
  code: string,
  password: string,
  ownerToken: string | null,
): Promise<RoomResult> {
  let sawGone = false;
  for (const host of relayCandidates()) {
    const res = await joinRoom(host, code, password, ownerToken);
    if (res.ok) return res;
    if (res.reason === "gone") { sawGone = true; continue; }
    if (res.reason === "network") continue;
    return res;
  }
  return sawGone
    ? { ok: false, reason: "gone" }
    : { ok: false, reason: "network" };
}

/**
 * Room info across candidates: the first relay that actually HAS the room
 * wins; otherwise the first reachable relay (so the caller can still show
 * suspended/password details); null when every relay is unreachable.
 */
export async function roomInfoWithFailover(
  code: string,
): Promise<{ host: string; info: RoomExistsInfo } | null> {
  let reachable: { host: string; info: RoomExistsInfo } | null = null;
  for (const host of relayCandidates()) {
    const info = await roomInfo(host, code);
    if (!info) continue;
    if (info.exists) return { host, info };
    if (!reachable) reachable = { host, info };
  }
  return reachable;
}

/* --------------------------------------------------------- relay client */

export interface RoomStateFrame {
  suspended: boolean;
  suspendedByAdmin: boolean;
  locked: boolean;
  owner: boolean;
  canEdit: boolean;
  peers: number;
  ttl: number;
}

export type ConnState = "connecting" | "connected" | "synced" | "retrying" | "dead";

export interface RelayEvents {
  onConn?: (state: ConnState) => void;
  onRoom?: (frame: RoomStateFrame) => void;
  onKilled?: (reason: string) => void;
  onPeerCount?: (peers: number) => void;
  onError?: (reason: string) => void;
  /** Fired when a failover moves the live connection to a different relay. */
  onHost?: (host: string) => void;
}

export interface RelayClientOpts {
  /**
   * Self-heal config: when a healthy relay no longer has this room (VPS
   * restart wipes in-memory rooms), the reconnect carries create=1 so the
   * room springs back and the onopen doc-state push restores the content.
   * Only sessions that already proved the room real (create/join ok) pass
   * this — the auth token still gates who may resurrect a room. Owners also
   * carry create=1 when the room exists but is ownerless (a joiner's
   * self-heal re-created it first during failover): the server then promotes
   * them back to owner so delete/lock/suspend keep working.
   */
  recreate?: { ttl: string; hasPassword: boolean };
  /** Extra hosts to try when the initial one is unreachable. */
  fallbacks?: string[];
}

export class RelayClient {
  host: string;
  code: string;
  doc: Y.Doc;
  awareness: Awareness;
  key: CryptoKey;
  auth: string;
  owner: string | null;

  connState: ConnState = "connecting";
  synced = false;
  tries = 0;
  dead = false;
  lastStateAt = 0;
  private everConnected = false;

  private ws: WebSocket | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private events: RelayEvents;
  private opts: RelayClientOpts;
  private candidates: string[];

  constructor(host: string, code: string, doc: Y.Doc, key: CryptoKey, auth: string, owner: string | null, events: RelayEvents = {}, opts: RelayClientOpts = {}) {
    this.host = host;
    this.code = code;
    this.doc = doc;
    this.awareness = new Awareness(doc);
    this.key = key;
    this.auth = auth;
    this.owner = owner;
    this.events = events;
    this.opts = opts;
    // Current host first (fast resume), then the remaining candidates in
    // order — home relay before the backup Worker.
    this.candidates = [host, ...relayCandidates().filter((h) => h !== host)];

    doc.on("update", this.handleDocUpdate);
    this.awareness.on("update", this.handleAwarenessUpdate);
    window.addEventListener("beforeunload", this.handleUnload);
    window.addEventListener("pagehide", this.handleUnload);

    void this.connectSmart();
  }

  get cid(): string {
    return String(this.doc.clientID);
  }

  private url(recreate: boolean): string {
    const p = new URLSearchParams();
    p.set("a", this.auth);
    if (this.owner) p.set("o", this.owner);
    p.set("cid", this.cid);
    if (recreate) {
      // Room vanished server-side (relay restart) — bring it back with the
      // same auth gate; the servers treat create=1 on an existing room as a
      // no-op, so this is safe even in races. For an owner, create=1 on an
      // ownerless room (failover race) additionally claims ownership back.
      p.set("create", "1");
      if (this.opts.recreate?.hasPassword) p.set("p", "1");
      if (this.opts.recreate?.ttl) p.set("ttl", this.opts.recreate.ttl);
    }
    const proto = this.host.startsWith("localhost") || this.host.startsWith("127.0.0.1")
      ? "ws:" : "wss:";
    return `${proto}//${this.host}/room/${this.code}?${p.toString()}`;
  }

  connect(): void {
    void this.connectSmart();
  }

  /**
   * Failover-aware connect: check the room on the current relay first; if
   * that relay is unreachable, walk the candidates for one that answers; if
   * a healthy relay no longer has the room (and we may self-heal), reconnect
   * with create=1 so the room is resurrected and re-seeded from this doc.
   */
  private async connectSmart(): Promise<void> {
    if (this.dead) return;
    this.setConn("connecting");

    let info = await roomInfo(this.host, this.code);
    if (!info) {
      for (const next of this.candidates) {
        if (next === this.host) continue;
        const alt = await roomInfo(next, this.code);
        if (alt) {
          this.host = next;
          this.tries = 0;
          this.events.onHost?.(next);
          info = alt;
          break;
        }
      }
      if (!info) {
        // Every relay is unreachable — keep backing off.
        this.retry();
        return;
      }
    }

    const recreate = !!this.opts.recreate && (!info.exists || (!!this.owner && !!info.ownerless));
    this.openSocket(recreate);
  }

  private openSocket(recreate: boolean): void {
    if (this.dead) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url(recreate));
    } catch {
      this.retry();
      return;
    }
    this.ws = ws;
    ws.binaryType = "arraybuffer";

    ws.onopen = () => {
      this.tries = 0;
      this.everConnected = true;
      this.setConn("connected");
      // Send our current doc state (late joiners / room recovery) and presence.
      void this.send(T_UPDATE, Y.encodeStateAsUpdate(this.doc));
      void this.send(T_AWARE, encodeAwarenessUpdate(this.awareness, [this.doc.clientID]));
    };

    ws.onmessage = (ev: MessageEvent) => {
      if (typeof ev.data === "string") return;
      const buf = new Uint8Array(ev.data);
      if (!buf.length) return;
      const type = buf[0];
      const body = buf.subarray(1);
      void this.handleFrame(type, body);
    };

    ws.onclose = () => {
      this.synced = false;
      if (!this.dead) this.retry();
    };

    ws.onerror = () => {
      try { ws.close(); } catch { /* ignore */ }
    };
  }

  private async handleFrame(type: number, body: Uint8Array): Promise<void> {
    if (type === T_SYNCED) {
      this.synced = true;
      this.setConn("synced");
      return;
    }
    if (type === T_COMPACT) {
      await this.send(T_SNAPSHOT, Y.encodeStateAsUpdate(this.doc));
      return;
    }
    if (type === T_STATE) {
      try {
        const frame = JSON.parse(TD.decode(body)) as RoomStateFrame;
        this.lastStateAt = Date.now();
        this.events.onRoom?.(frame);
        this.events.onPeerCount?.(frame.peers);
      } catch { /* ignore malformed */ }
      return;
    }
    if (type === T_KILLED) {
      this.dead = true;
      this.setConn("dead");
      this.events.onKilled?.(TD.decode(body));
      return;
    }
    if (type === T_ERROR) {
      this.events.onError?.(TD.decode(body));
      return;
    }
    if (type === T_GRANT) {
      // Relay re-announces state after a grant; nothing to do locally.
      return;
    }
    if (type === T_UPDATE || type === T_AWARE) {
      let plain: Uint8Array;
      try {
        plain = await unseal(this.key, body);
      } catch {
        return; // wrong key (e.g. wrong password) — drop silently
      }
      try {
        if (type === T_UPDATE) Y.applyUpdate(this.doc, plain, this);
        else applyAwarenessUpdate(this.awareness, plain, this);
      } catch { /* ignore malformed */ }
    }
  }

  /** Send a sealed (encrypted) frame; T_STATE routing frames stay plain. */
  async send(type: number, payload: Uint8Array): Promise<boolean> {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    let body: Uint8Array;
    if (type === T_UPDATE || type === T_AWARE || type === T_SNAPSHOT) {
      try {
        body = await seal(this.key, payload);
      } catch {
        return false;
      }
    } else {
      body = payload;
    }
    const out = new Uint8Array(1 + body.length);
    out[0] = type;
    out.set(body, 1);
    try {
      ws.send(out);
      return true;
    } catch {
      return false;
    }
  }


  /** Owner-only: grant edit rights to a peer cid. */
  grantEdit(targetCid: string): void {
    void this.send(T_GRANT, TE.encode(targetCid));
  }

  /**
   * Owner/admin room control over plain HTTP (both relays implement
   * POST /room/:code/admin): delete kills every socket and purges the
   * room + its file chunks; suspend/lock/ttl update room state live.
   * The raw owner token (this.owner) hashes to the room's stored owner id.
   */
  async adminRoom(
    action: "delete" | "suspend" | "lock" | "ttl",
    value?: unknown,
  ): Promise<{ ok: boolean; status?: number; error?: string }> {
    if (!this.owner) return { ok: false, error: "not_owner" };
    const res = await http(this.host, `/room/${this.code}/admin`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: this.owner, action, value }),
    });
    if (!res) return { ok: false, error: "network" };
    if (res.ok) return { ok: true };
    let error = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body && body.error) error = body.error;
    } catch { /* ignore */ }
    return { ok: false, status: res.status, error };
  }

  private retry(): void {
    if (this.dead) return;
    this.setConn("retrying");
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.tries++;
    const delay = Math.min(15000, 600 * Math.pow(1.6, this.tries));
    this.retryTimer = setTimeout(() => void this.connectSmart(), delay);
  }

  private setConn(state: ConnState) {
    this.connState = state;
    this.events.onConn?.(state);
  }

  private handleDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this) return; // echo of a remote update — don't resend
    void this.send(T_UPDATE, update);
  };

  private handleAwarenessUpdate = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
    const mine = added.concat(updated, removed).filter((id) => id === this.doc.clientID);
    if (!mine.length) return;
    void this.send(T_AWARE, encodeAwarenessUpdate(this.awareness, mine));
  };

  private handleUnload = () => {
    try {
      removeAwarenessStates(this.awareness, [this.doc.clientID], "unload");
    } catch { /* ignore */ }
  };

  close(): void {
    this.dead = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    window.removeEventListener("beforeunload", this.handleUnload);
    window.removeEventListener("pagehide", this.handleUnload);
    this.doc.off("update", this.handleDocUpdate);
    this.awareness.off("update", this.handleAwarenessUpdate);
    try { this.ws?.close(); } catch { /* ignore */ }
    this.ws = null;
  }
}

/**
 * Resolve the relay host for the current environment. Development uses the
 * same production Worker as the deployed site (the repo no longer ships a
 * local relay); pass `?relay=localhost:8787` to target one you run yourself.
 */
export function relayHost(override?: string): string {
  if (override) return override;
  if (typeof window !== "undefined") {
    const qs = new URLSearchParams(window.location.search);
    const custom = qs.get("relay");
    if (custom) return custom;
  }
  if (process.env.NEXT_PUBLIC_RELAY_HOST) return process.env.NEXT_PUBLIC_RELAY_HOST;
  return DEFAULT_RELAY;
}

/** Owner-token persistence (never shared, per-room, local only). */
export function storeOwnerToken(code: string, token: string) {
  try { localStorage.setItem(`ts.own.${code}`, token); } catch { /* ignore */ }
}
export function loadOwnerToken(code: string): string | null {
  try { return localStorage.getItem(`ts.own.${code}`) || null; } catch { return null; }
}
export function clearOwnerToken(code: string) {
  try { localStorage.removeItem(`ts.own.${code}`); } catch { /* ignore */ }
}

export { Y, Awareness, encodeAwarenessUpdate, applyAwarenessUpdate };
export { b64urlDecode, b64url };
