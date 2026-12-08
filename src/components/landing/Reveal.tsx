"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

/**
 * Scroll-triggered reveal for landing sections — a subtle rise + fade-in
 * micro-animation.
 *
 * Zero-dependency (no framer-motion): an IntersectionObserver toggles a CSS
 * class, the animation itself lives in globals.css (.reveal / .reveal-in).
 * This keeps framer-motion out of the landing's initial bundle — the whole
 * library is loaded only for editor/modal use.
 *
 * SSR/hydration safety: the FIRST render (server + client) always emits the
 * plain children with no animation classes — identical markup on both sides
 * — so React can always hydrate. The hidden/animated state only applies
 * after mount, and only when JS is available. prefers-reduced-motion users
 * (and the global reduced-motion CSS block) see plain, visible content.
 */
export function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  /** seconds — stagger between sibling reveals */
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!mounted) return;
    const el = ref.current;
    if (!el) return;
    // Ancient browsers without IO: reveal immediately, never hide content.
    if (typeof IntersectionObserver === "undefined") {
      el.classList.add("reveal-in");
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("reveal-in");
            io.unobserve(e.target); // once: reveal, then stop watching
          }
        }
      },
      { rootMargin: "-60px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [mounted]);

  if (!mounted) return <>{children}</>;
  return (
    <div ref={ref} className={`reveal ${className}`} style={delay ? { transitionDelay: `${delay}s` } : undefined}>
      {children}
    </div>
  );
}
