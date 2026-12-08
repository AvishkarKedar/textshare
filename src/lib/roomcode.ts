/**
 * Room-code rules — the single client-side source of truth.
 *
 * The relay accepts any 4–12 character uppercase alphanumeric code
 * (worker CODE_RE: /^[A-Z0-9]{4,12}$/). This module mirrors that exactly so
 * create-with-custom-code and join validate identically client- and
 * server-side:
 *
 *   - random codes draw from an UNAMBIGUOUS alphabet (no I/L/O/0/1) so
 *     they are safe to read out loud or retype from a screen.
 *   - custom codes may use the FULL A–Z 0–9 range (what the relay allows),
 *     they are just normalized (uppercased, non-alphanumerics stripped)
 *     before submission.
 *
 * Kept dependency-free and side-effect-free so it is unit-testable in Node.
 */

/** Unambiguous alphabet for RANDOM codes (no I, L, O, 0, 1). */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** Relay limits (worker CODE_RE) — keep in sync with worker/src/index.js. */
export const CODE_MIN = 4;
export const CODE_MAX = 12;

/** Full pattern the relay accepts, including ambiguous characters. */
const CODE_RE = new RegExp(`^[A-Z0-9]{${CODE_MIN},${CODE_MAX}}$`);

/**
 * Normalize a user-typed room code: uppercase, drop everything that is not
 * A–Z/0–9, cap at the relay's 12-character limit. Always returns a string
 * safe to put in a URL path segment.
 */
export function sanitizeCustomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, CODE_MAX);
}

/** True when a (already sanitized) code is acceptable to the relay. */
export function isValidCustomCode(code: string): boolean {
  return CODE_RE.test(code);
}

/**
 * Cryptographically random room code from the unambiguous alphabet.
 * Rejection sampling avoids the modulo bias a naive `b % 31` would have
 * (256 is not a multiple of 31 — low bytes would come up ~3% more often).
 */
export function randomRoomCode(len = 6): string {
  const out: string[] = [];
  // Largest multiple of the alphabet length that fits in a byte — bytes
  // at or above it are discarded and redrawn.
  const limit = Math.floor(256 / CODE_ALPHABET.length) * CODE_ALPHABET.length;
  while (out.length < len) {
    const bytes = crypto.getRandomValues(new Uint8Array(len * 2));
    for (let i = 0; i < bytes.length && out.length < len; i++) {
      if (bytes[i] < limit) out.push(CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]);
    }
  }
  return out.join("");
}
