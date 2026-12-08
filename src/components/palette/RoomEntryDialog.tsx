"use client";

/**
 * Room entry dialog — the real create/join flow.
 *
 * create: optional custom code + optional password + TTL → PBKDF2 (600k
 * rounds) → AES-GCM key + relay auth token → room reserved on the relay
 * (POST /room/:code?create=1). A taken custom code is reported back to the
 * user instead of being silently swapped for a random one.
 * join: password (if the room has one) → same derivation → verified by the
 * relay (403 on mismatch). Wrong passwords fail with a real server check.
 */

import { useEffect, useRef, useState } from "react";
import { Loader2, X, Lock, Timer, Shield, User, Tag, Dices, Check, AlertTriangle } from "lucide-react";
import { useAnon } from "@/lib/store";
import { PBKDF2_ROUNDS, roomInfoWithFailover } from "@/lib/relay";
import { NAME_MAX } from "@/lib/identity";
import { CODE_MAX, isValidCustomCode, randomRoomCode } from "@/lib/roomcode";

export function RoomEntryDialog() {
  const s = useAnon();
  const open = s.entryMode !== null;
  const mode = s.entryMode;

  // Debounced availability check for the custom code. Purely advisory: the
  // relay remains the authority (a room can expire or appear between the
  // check and submit, and submit still gets a definitive 409).
  const [check, setCheck] = useState<"idle" | "checking" | "taken" | "free">("idle");
  const checkSeq = useRef(0);
  const code = s.entryCustomCode;
  useEffect(() => {
    if (mode !== "create" || !code) { setCheck("idle"); return; }
    if (!isValidCustomCode(code)) { setCheck("idle"); return; }
    setCheck("checking");
    const seq = ++checkSeq.current;
    const t = setTimeout(async () => {
      const found = await roomInfoWithFailover(code);
      if (seq !== checkSeq.current) return; // a newer edit superseded this check
      // Relay unreachable → stay silent; the definitive verdict comes on submit.
      setCheck(!found ? "idle" : found.info.exists ? "taken" : "free");
    }, 400);
    return () => clearTimeout(t);
  }, [code, mode]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !s.booting) s.closeEntry();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, s.booting, s]);

  if (!open || !mode) return null;

  const isCreate = mode === "create";
  // Name-required validation failure: an empty room-name field plus a pending
  // error means the error belongs to the name field (the relay is never
  // contacted until the name passes) — render it inline under the field
  // instead of at the dialog bottom where it is easy to miss. Relay/transport
  // errors (name already typed) stay at the bottom, next to the submit button.
  const nameError =
    isCreate && !s.booting && s.bootError !== "" && !s.entryRoomName.trim();
  // Joining a code-only room (no password)? Then the only question left is
  // the visitor's name — the password field is hidden for those rooms.
  const joinNeedsPassword = !isCreate && !!s.entryInfo?.hasPassword;

  return (
    <div
      className="fixed inset-0 z-[80] flex justify-center overflow-y-auto bg-black/70 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      role="dialog"
      aria-modal="true"
      aria-label={isCreate ? "Create encrypted room" : "Join encrypted room"}
      onClick={(e) => {
        if (e.target === e.currentTarget && !s.booting) s.closeEntry();
      }}
    >
      {/* my-auto centers when it fits and scrolls from the top when the
          mobile virtual keyboard shrinks the viewport — the submit button
          must never sit under the keyboard. */}
      <div
        className="my-auto w-full max-w-sm hairline bg-[var(--anon-panel)] shadow-2xl"
        style={{ maxHeight: "calc(100dvh - 2rem)", overflowY: "auto" }}
      >
        {/* header */}
        <div className="flex h-10 items-center justify-between hairline-b px-3">
          <div className="anon-mono inline-flex items-center gap-1.5 text-xs anon-fg">
            <Shield className="h-3.5 w-3.5 anon-ok" />
            {isCreate ? "new encrypted room" : `join room ${s.entryCode}`}
          </div>
          <button
            onClick={() => !s.booting && s.closeEntry()}
            className="anon-mut hover:anon-fg"
            aria-label="Close"
            disabled={s.booting}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* join info line */}
        {!isCreate && s.entryInfo && (
          <div className="anon-mono flex items-center gap-2 hairline-b bg-[var(--anon-raise)] px-3 py-1.5 text-[10px] anon-mut">
            <span className="inline-flex h-1.5 w-1.5 rounded-full" style={{ background: "var(--anon-ok)" }} />
            live · {s.entryInfo.peers} peer{s.entryInfo.peers === 1 ? "" : "s"} online
            {s.entryInfo.locked && <span className="anon-warn">· locked</span>}
          </div>
        )}

        <form
          className="flex flex-col gap-3 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void s.submitEntry();
          }}
        >
          {/* room name — required on create. The title lands in every peer's
              header and in recent rooms; an unnamed room reads like a bug. */}
          {isCreate && (
            <label className="flex flex-col gap-1.5">
              <span className="anon-mono inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider anon-dim">
                <Tag className="h-3 w-3" />
                room name (required)
              </span>
              <input
                type="text"
                value={s.entryRoomName}
                onChange={(e) => s.setEntryRoomName(e.target.value)}
                placeholder="e.g. algorithm review · sprint demo · homework help"
                maxLength={60}
                autoComplete="off"
                autoCapitalize="sentences"
                spellCheck={false}
                disabled={s.booting}
                autoFocus
                aria-required="true"
                aria-invalid={nameError ? true : undefined}
                enterKeyHint="go"
                className="anon-mono h-10 bg-[var(--anon-bg)] hairline px-3 text-sm outline-none focus:border-[var(--anon-accent)] disabled:opacity-50"
              />
              <span className="anon-mono text-[9.5px] anon-dim">
                everyone in the room sees this name in the header — it syncs to peers
              </span>
              {nameError && (
                <p
                  role="alert"
                  className="anon-mono anim-shake text-[11px] px-2 py-1.5 hairline"
                  style={{ color: "var(--anon-danger)", background: "var(--anon-raise)" }}
                >
                  {s.bootError}
                </p>
              )}
            </label>
          )}

          {/* custom room code — optional. Empty = random 6-character code
             (the default). Typing one reserves it for this room; friends can
             then type a memorable word instead of transcribing randomness. */}
          {isCreate && (
            <label className="flex flex-col gap-1.5">
              <span className="anon-mono inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider anon-dim">
                <Tag className="h-3 w-3" />
                room code (optional)
              </span>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={s.entryCustomCode}
                  onChange={(e) => s.setEntryCustomCode(e.target.value)}
                  placeholder="random"
                  maxLength={CODE_MAX}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  inputMode="text"
                  disabled={s.booting}
                  aria-label="Custom room code"
                  aria-invalid={check === "taken" ? true : undefined}
                  className="anon-mono h-10 min-w-0 flex-1 bg-[var(--anon-bg)] hairline px-3 text-sm uppercase tracking-wider outline-none focus:border-[var(--anon-accent)] disabled:opacity-50"
                  style={
                    check === "taken"
                      ? { borderColor: "var(--anon-danger)" }
                      : check === "free"
                        ? { borderColor: "var(--anon-ok)" }
                        : undefined
                  }
                />
                <button
                  type="button"
                  onClick={() => {
                    s.setEntryCustomCode(randomRoomCode(6));
                  }}
                  disabled={s.booting}
                  title="Use a random code"
                  aria-label="Generate a random code"
                  className="anon-mono hairline inline-flex h-10 w-10 shrink-0 items-center justify-center bg-[var(--anon-raise)] text-xs anon-mut transition-colors hover:anon-fg hover:border-[var(--anon-mut)] disabled:opacity-50"
                >
                  <Dices className="h-4 w-4" />
                </button>
              </div>
              {/* live feedback: length check first, then relay availability */}
              {code !== "" && !isValidCustomCode(code) ? (
                <span className="anon-mono text-[9.5px]" style={{ color: "var(--anon-warn)" }}>
                  4–12 letters or digits (A–Z, 0–9) — {code.length < 4 ? `add ${4 - code.length} more` : `${code.length - CODE_MAX} over`}
                </span>
              ) : check === "taken" ? (
                <span
                  role="status"
                  className="anon-mono inline-flex items-center gap-1 text-[9.5px]"
                  style={{ color: "var(--anon-danger)" }}
                >
                  <AlertTriangle className="h-3 w-3" /> {code} is already in use — pick another
                </span>
              ) : check === "free" ? (
                <span
                  role="status"
                  className="anon-mono inline-flex items-center gap-1 text-[9.5px]"
                  style={{ color: "var(--anon-ok)" }}
                >
                  <Check className="h-3 w-3" /> {code} is free
                </span>
              ) : check === "checking" ? (
                <span className="anon-mono inline-flex items-center gap-1 text-[9.5px] anon-dim">
                  <Loader2 className="h-3 w-3 animate-spin" /> checking {code}…
                </span>
              ) : (
                <span className="anon-mono text-[9.5px] anon-dim">
                  leave empty for a random 6-character code
                </span>
              )}
            </label>
          )}

          {/* your name — the one field that makes “who is typing / who did
              what” readable. Optional: blank still gets a guest handle. */}
          <label className="flex flex-col gap-1.5">
            <span className="anon-mono inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider anon-dim">
              <User className="h-3 w-3" />
              your name (optional)
            </span>
            <input
              type="text"
              value={s.entryName}
              onChange={(e) => s.setEntryName(e.target.value)}
              placeholder="shown in chat, cursors & typing"
              maxLength={NAME_MAX}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              disabled={s.booting}
              className="anon-mono h-10 bg-[var(--anon-bg)] hairline px-3 text-sm outline-none focus:border-[var(--anon-accent)] disabled:opacity-50"
            />
            <span className="anon-mono text-[9.5px] anon-dim">
              leave empty and you'll get a random handle like “raven-otter-42”
            </span>
          </label>

          {/* password */}
          {(isCreate || joinNeedsPassword) && (
            <label className="flex flex-col gap-1.5">
              <span className="anon-mono inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider anon-dim">
                <Lock className="h-3 w-3" />
                {isCreate ? "room password (optional)" : "room password"}
              </span>
              <input
                type="password"
                value={s.entryPassword}
                onChange={(e) => s.setEntryPassword(e.target.value)}
                placeholder={isCreate ? "leave empty for code-only access" : "required for this room"}
                autoComplete="off"
                disabled={s.booting}
                className="anon-mono h-10 bg-[var(--anon-bg)] hairline px-3 text-sm outline-none focus:border-[var(--anon-accent)] disabled:opacity-50"
              />
              <span className="anon-mono text-[9.5px] anon-dim">
                {isCreate
                  ? "the password never leaves this browser — the relay can't see it"
                  : "the key is derived locally and verified by the relay"}
              </span>
            </label>
          )}

          {/* TTL (create only) */}
          {isCreate && (
            <label className="flex flex-col gap-1.5">
              <span className="anon-mono inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider anon-dim">
                <Timer className="h-3 w-3" />
                auto-erase after
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(["10m", "1h", "24h"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => s.setEntryTtl(t)}
                    disabled={s.booting}
                    className={`anon-mono h-9 hairline text-xs transition-colors ${
                      s.entryTtl === t
                        ? "bg-[var(--anon-accent)] text-[var(--anon-accent-fg)]"
                        : "bg-[var(--anon-bg)] anon-mut hover:anon-fg hover:border-[var(--anon-mut)]"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <span className="anon-mono text-[9.5px] anon-dim">
                the room erases {s.entryTtl === "10m" ? "10 minutes" : s.entryTtl === "1h" ? "1 hour" : "24 hours"} after the last person leaves
              </span>
            </label>
          )}

          {/* error — join/relay failures land here; create-mode name errors
              render inline under the room-name field above instead */}
          {s.bootError && !nameError && (
            <p role="alert" className="anon-mono anim-shake text-[11px] px-2 py-1.5 hairline" style={{ color: "var(--anon-danger)", background: "var(--anon-raise)" }}>
              {s.bootError}
            </p>
          )}

          {/* submit */}
          <button
            type="submit"
            disabled={s.booting}
            className="anon-mono inline-flex h-10 items-center justify-center gap-2 bg-[var(--anon-accent)] px-4 text-sm font-medium text-[var(--anon-accent-fg)] transition-transform hover:brightness-110 active:translate-y-px disabled:opacity-60"
          >
            {s.booting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {isCreate ? "creating room…" : "joining room…"}
              </>
            ) : isCreate ? (
              "create room →"
            ) : (
              "join room →"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
