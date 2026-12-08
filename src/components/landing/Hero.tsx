"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Shield, Timer, UserX, Loader2 } from "lucide-react";
import { useAnon } from "@/lib/store";
import { DemoCard } from "./DemoCard";
import { CODE_MAX, CODE_MIN, isValidCustomCode, sanitizeCustomCode } from "@/lib/roomcode";

export function Hero() {
  const openEntryCreate = useAnon((s) => s.openEntryCreate);
  const openEntryJoin = useAnon((s) => s.openEntryJoin);
  const bootError = useAnon((s) => s.bootError);
  const toggleSecurity = useAnon((s) => s.toggleSecurity);
  const toggleFaq = useAnon((s) => s.toggleFaq);
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [booting, setBooting] = useState(false);

  // Prefill from #CODE in the URL (share links / rejoin).
  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "").toUpperCase();
    if (isValidCustomCode(hash)) setCode(hash);
  }, []);

  function handleCreate() {
    setErr("");
    openEntryCreate();
  }

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    const c = sanitizeCustomCode(code);
    if (!c) {
      setErr("Enter a room code.");
      return;
    }
    // Same rule the relay enforces (worker CODE_RE): 4–12 letters/digits.
    // Custom-created rooms can be longer than the random 6-character codes.
    if (!isValidCustomCode(c)) {
      setErr(`Codes are ${CODE_MIN}–${CODE_MAX} letters and digits (A–Z, 0–9).`);
      return;
    }
    setErr("");
    setBooting(true);
    await openEntryJoin(c);
    setBooting(false);
  }

  return (
    <section className="relative w-full overflow-hidden">
      {/* hero glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/4 h-96 w-96 rounded-full opacity-20 blur-3xl anim-glow"
        style={{ background: "radial-gradient(circle, var(--anon-accent) 0%, transparent 70%)" }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute top-10 right-1/4 h-72 w-72 rounded-full opacity-10 blur-3xl anim-glow"
        style={{ background: "radial-gradient(circle, var(--anon-ok) 0%, transparent 70%)", animationDelay: "2s" }}
      />
      <div className="relative mx-auto grid max-w-7xl grid-cols-1 gap-8 px-6 pt-4 pb-10 sm:pt-6 lg:grid-cols-[1.1fr_1fr] lg:gap-12 lg:pt-8 lg:pb-12">
        {/* left: copy + actions */}
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="anon-mono text-sm anon-accent hero-caret">{'>'}</span>
              <span className="anon-mono text-sm anon-fg">anonshare</span>
            </div>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => toggleFaq()}
                className="anon-mono anon-mut hover:anon-fg px-2.5 py-2 text-xs hover:underline transition-colors cursor-pointer"
              >
                FAQ
              </button>
              <button
                type="button"
                onClick={() => toggleSecurity()}
                className="anon-mono anon-mut hover:anon-fg px-2.5 py-2 text-xs hover:underline transition-colors cursor-pointer"
              >
                Security
              </button>
            </div>
          </div>

          <h1 className="anon-sans text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
            Live coding with anyone,
            <br />
            <span className="gradient-text">in six characters.</span>
          </h1>

          <p className="max-w-xl anon-sans text-base leading-relaxed anon-mut sm:text-lg">
            Encrypted in your browser. Erased when you leave. No account, ever.
            Your room is a six-character code — or one you pick yourself.
            Share it, write together in real time, and the relay never sees
            plaintext.
          </p>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              onClick={handleCreate}
              disabled={booting}
              className="anon-mono inline-flex h-11 items-center justify-center gap-2 bg-[var(--anon-accent)] px-5 text-sm font-medium text-[var(--anon-accent-fg)] transition-transform hover:brightness-110 active:translate-y-px disabled:opacity-60"
            >
              {booting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Creating room…
                </>
              ) : (
                <>
                  Create a room <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
            <div className="anon-mono text-xs anon-mut">or press ⌘K any time</div>
          </div>

          <div className="hairline-t pt-5">
            <div className="anon-mono mb-3 text-xs uppercase tracking-wider anon-mut">
              or join with a code
            </div>
            <form onSubmit={handleJoin} className="flex items-stretch gap-2">
              <input
                value={code}
                onChange={(e) => setCode(sanitizeCustomCode(e.target.value))}
                placeholder="e.g. ABC123"
                maxLength={CODE_MAX}
                spellCheck={false}
                autoCapitalize="characters"
                autoComplete="off"
                aria-label="Room code"
                /* longer custom codes (up to 12) tighten their letter-spacing
                   so the field keeps its width on sm+ screens */
                style={{ letterSpacing: code.length > 8 ? "0.1em" : code.length > 6 ? "0.18em" : "0.3em" }}
                className="anon-mono h-12 min-w-0 flex-1 bg-[var(--anon-panel)] px-3 text-center text-lg uppercase hairline outline-none focus:border-[var(--anon-accent)] sm:w-52 sm:flex-none"
              />
              <button
                type="submit"
                aria-label="Join room"
                className="anon-mono inline-flex h-12 w-12 items-center justify-center bg-[var(--anon-raise)] hairline transition-colors hover:border-[var(--anon-mut)] hover:bg-[var(--anon-panel)]"
              >
                <ArrowRight className="h-5 w-5" />
              </button>
            </form>
            {err && (
              <p role="alert" className="anon-mono mt-2 anim-shake text-xs" style={{ color: "var(--anon-danger)" }}>
                {err}
              </p>
            )}
            {!err && bootError && (
              <p role="alert" className="anon-mono mt-2 anim-shake text-xs" style={{ color: "var(--anon-danger)" }}>
                {bootError}
              </p>
            )}
          </div>

          <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 anon-mono text-xs anon-mut">
            <span className="inline-flex items-center gap-2">
              <Shield className="h-3.5 w-3.5" style={{ color: "var(--anon-ok)" }} /> E2E encrypted
            </span>
            <span className="inline-flex items-center gap-2">
              <Timer className="h-3.5 w-3.5" style={{ color: "var(--anon-warn)" }} /> Erased on the way out
            </span>
            <span className="inline-flex items-center gap-2">
              <UserX className="h-3.5 w-3.5" style={{ color: "var(--anon-accent)" }} /> No account ever
            </span>
          </div>
        </div>

        {/* right: animated demo card — enters once, no perpetual motion.
            CSS twin of the old framer-motion entrance (globals.css). */}
        <div className="anim-hero-in relative lg:self-center">
          <DemoCard />
        </div>
      </div>
    </section>
  );
}
