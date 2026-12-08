import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { onRequest } from "../functions/api/relay/[[path]].ts";

/**
 * Unit tests for the same-origin relay proxy (functions/api/relay/[[path]].ts).
 * These cover the security-critical contract: the SSRF allowlist, the
 * forwarded-header policy, and the per-visitor rate-limit header injection
 * (x-client-ip / x-proxy-auth) — including that a client can never spoof them.
 */

const WORKER = "textshare-sync.avishkarkedar.workers.dev";
const RETIRED = "relay.avishkark.in";

type Ctx = Parameters<typeof onRequest>[0];

function makeCtx(opts: {
  params?: string[];
  method?: string;
  headers?: Record<string, string>;
  env?: Record<string, string>;
  body?: string;
  url?: string;
} = {}): Ctx {
  const method = opts.method ?? "GET";
  const url =
    opts.url ?? `https://code.avishkarkedar.com/api/relay/u/${WORKER}/room/ABC123/exists`;
  const req = new Request(url, {
    method,
    headers: opts.headers,
    body: method === "GET" || method === "HEAD" || !opts.body ? undefined : opts.body,
  });
  return {
    request: req,
    params: { path: opts.params ?? ["u", WORKER, "room", "ABC123", "exists"] },
    env: opts.env,
  } as Ctx;
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () => new Response('{"exists":true}', { status: 200, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("relay proxy: host allowlist (SSRF guard)", () => {
  it("forwards to the allowed Worker with method, path and query", async () => {
    const res = await onRequest(
      makeCtx({
        params: ["u", WORKER, "room", "ABC123"],
        url: "https://code.avishkarkedar.com/api/relay/u/" + WORKER + "/room/ABC123?create=1&ttl=10m",
        method: "POST",
        body: "",
      }),
    );
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0];
    expect(calledUrl).toBe(`https://${WORKER}/room/ABC123?create=1&ttl=10m`);
    expect(init.method).toBe("POST");
  });

  it("refuses the retired VPS host before any network I/O", async () => {
    const res = await onRequest(makeCtx({ params: ["u", RETIRED, "health"] }));
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("relay_not_allowed");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses an arbitrary host before any network I/O", async () => {
    const res = await onRequest(makeCtx({ params: ["u", "example.com", "health"] }));
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("404s when the path is not a /u/<host>/… proxy path", async () => {
    const res = await onRequest(makeCtx({ params: ["x", WORKER, "health"] }));
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("relay proxy: forwarded headers", () => {
  it("forwards only the allowlisted relay headers", async () => {
    await onRequest(
      makeCtx({
        headers: {
          "content-type": "application/json",
          authorization: "Bearer room-token",
          cookie: "session=hijack-attempt",
          "x-room-auth": "room-token",
        },
      }),
    );
    const init = fetchMock.mock.calls[0][1];
    expect(init.headers.get("authorization")).toBe("Bearer room-token");
    expect(init.headers.get("x-room-auth")).toBe("room-token");
    expect(init.headers.get("cookie")).toBeNull(); // cookies never reach the relay
  });

  it("forwards the real client IP (per-visitor rate limiting)", async () => {
    await onRequest(
      makeCtx({
        headers: { "CF-Connecting-IP": "203.0.113.9" },
        env: { PROXY_AUTH_KEY: "s3cret" },
      }),
    );
    const init = fetchMock.mock.calls[0][1];
    expect(init.headers.get("x-client-ip")).toBe("203.0.113.9");
    expect(init.headers.get("x-proxy-auth")).toBe("s3cret");
  });

  it("never forwards a client-supplied x-client-ip or x-proxy-auth (spoofing)", async () => {
    await onRequest(
      makeCtx({
        headers: {
          "CF-Connecting-IP": "203.0.113.9",
          "x-client-ip": "1.2.3.4",
          "x-proxy-auth": "attacker-value",
        },
        env: { PROXY_AUTH_KEY: "s3cret" },
      }),
    );
    const init = fetchMock.mock.calls[0][1];
    // the values the relay sees are exactly this function's own:
    expect(init.headers.get("x-client-ip")).toBe("203.0.113.9");
    expect(init.headers.get("x-proxy-auth")).toBe("s3cret");
  });

  it("omits x-proxy-auth when the shared key is not configured", async () => {
    await onRequest(makeCtx({ headers: { "CF-Connecting-IP": "203.0.113.9" } }));
    const init = fetchMock.mock.calls[0][1];
    expect(init.headers.get("x-client-ip")).toBe("203.0.113.9");
    expect(init.headers.get("x-proxy-auth")).toBeNull();
  });
});

describe("relay proxy: methods and errors", () => {
  it("answers OPTIONS with 204 (no upstream call)", async () => {
    const res = await onRequest(makeCtx({ method: "OPTIONS" }));
    expect(res.status).toBe(204);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects non-allowed methods with 405", async () => {
    const res = await onRequest(makeCtx({ method: "PATCH" }));
    expect(res.status).toBe(405);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps an upstream network failure to a generic 502", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    const res = await onRequest(makeCtx({}));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe("relay_unreachable");
  });

  it("passes the upstream status and content-type through untouched", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('{"error":"no_room"}', { status: 404, headers: { "content-type": "application/json" } }),
    );
    const res = await onRequest(makeCtx({}));
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
