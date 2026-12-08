"use client";

import { useState, useMemo } from "react";
import { useAnon } from "@/lib/store";
import {
  HelpCircle,
  X,
  ChevronDown,
  Search,
  Shield,
  Copy,
  Check,
  ExternalLink,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { CATEGORIES, FAQ_DATA } from "@/lib/faq-data";
import { toast } from "sonner";

export function FaqModal() {
  const open = useAnon((s) => s.faqOpen);
  const toggleFaq = useAnon((s) => s.toggleFaq);
  const toggleSecurity = useAnon((s) => s.toggleSecurity);

  const [query, setQuery] = useState("");
  const [selectedCat, setSelectedCat] = useState("all");
  const [expandedId, setExpandedId] = useState<string | null>("e2e");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return FAQ_DATA.filter((item) => {
      const matchCat = selectedCat === "all" || item.category === selectedCat;
      const qLower = query.toLowerCase().trim();
      if (!qLower) return matchCat;
      const matchSearch =
        item.q.toLowerCase().includes(qLower) ||
        item.a.toLowerCase().includes(qLower);
      return matchCat && matchSearch;
    });
  }, [query, selectedCat]);

  const copyAnswer = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    toast.success("Answer copied to clipboard");
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Frequently Asked Questions"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      onClick={() => toggleFaq()}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: 0.15 }}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-2xl flex-col hairline anon-panel anon-fg shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 hairline-b anon-raise">
          <div className="flex items-center gap-2.5">
            <HelpCircle className="h-5 w-5 anon-accent" />
            <div>
              <h2 className="anon-sans text-base font-semibold">
                Frequently asked questions
              </h2>
              <p className="anon-mono text-[11px] anon-mut">
                {FAQ_DATA.length} honest answers — encryption, privacy, rooms, and TTL.
              </p>
            </div>
          </div>
          <button
            onClick={() => toggleFaq()}
            className="anon-mut hover:anon-fg p-1.5 hairline hover:bg-[var(--anon-raise)] transition-colors"
            title="Close (Esc)"
            aria-label="Close FAQ"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search & Category Filter */}
        <div className="anon-raise space-y-3 p-4 hairline-b">
          <div className="relative">
            <Search className="anon-dim absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search (encryption, password, timeout, admin…)"
              className="anon-mono anon-fg w-full py-2 pl-9 pr-8 text-xs hairline bg-[var(--anon-panel)] focus:outline-none focus:border-[var(--anon-accent)]"
              autoFocus
              aria-label="Search FAQ"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                className="anon-dim hover:anon-fg absolute right-2.5 top-1/2 -translate-y-1/2 text-xs"
                aria-label="Clear search"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCat(cat.id)}
                className={`anon-mono hairline px-2.5 py-1 text-[11px] transition-colors ${
                  selectedCat === cat.id
                    ? "bg-[var(--anon-accent)] text-[var(--anon-accent-fg)] border-[var(--anon-accent)]"
                    : "anon-mut hover:anon-fg bg-[var(--anon-panel)] hover:border-[var(--anon-line2)]"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Questions Accordion List */}
        <div className="anon-scroll flex-1 space-y-2 overflow-y-auto p-4">
          {filtered.length === 0 ? (
            <div className="py-12 text-center">
              <p className="anon-mono anon-dim text-xs">No matching questions found.</p>
              <button
                onClick={() => { setQuery(""); setSelectedCat("all"); }}
                className="anon-accent hover:anon-fg anon-mono mt-2 text-xs hover:underline"
              >
                Reset filters
              </button>
            </div>
          ) : (
            filtered.map((item) => {
              const isOpen = expandedId === item.id;
              const isCopied = copiedId === item.id;
              return (
                <div
                  key={item.id}
                  className="hairline anon-raise transition-colors hover:border-[var(--anon-line2)]"
                >
                  <button
                    onClick={() => setExpandedId(isOpen ? null : item.id)}
                    className="flex w-full items-center justify-between p-3.5 text-left"
                    aria-expanded={isOpen}
                  >
                    <span className="anon-sans anon-fg pr-3 text-xs font-medium sm:text-sm">
                      {item.q}
                    </span>
                    <ChevronDown
                      className={`anon-mut h-4 w-4 flex-none transition-transform duration-200 ${
                        isOpen ? "anon-accent rotate-180" : ""
                      }`}
                    />
                  </button>

                  <AnimatePresence>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.15 }}
                        className="overflow-hidden px-3.5 pb-3.5 pt-1"
                      >
                        <p className="anon-sans anon-mut max-w-xl text-xs leading-relaxed">
                          {item.a}
                        </p>
                        <div className="anon-mut mt-3 flex items-center justify-between pt-2.5 hairline-t">
                          <span className="anon-accent anon-mono text-[10px] uppercase tracking-wider">
                            {item.category}
                          </span>
                          <button
                            onClick={() => copyAnswer(item.id, `${item.q}\n\n${item.a}`)}
                            className="anon-mut hover:anon-fg anon-mono inline-flex items-center gap-1 text-[10px] transition-colors"
                            title="Copy question and answer"
                          >
                            {isCopied ? (
                              <>
                                <Check className="h-3 w-3" style={{ color: "var(--anon-ok)" }} /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" /> Copy answer
                              </>
                            )}
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })
          )}
        </div>

        {/* Footer info bar */}
        <div className="anon-mut flex items-center justify-between px-5 py-3 hairline-t anon-raise">
          <div className="flex items-center gap-1.5 text-xs">
            <Shield className="h-3.5 w-3.5" style={{ color: "var(--anon-ok)" }} />
            <span className="anon-mono text-[11px]">Zero tracking · AES-GCM-256 · PBKDF2 600k</span>
          </div>
          <button
            onClick={() => {
              toggleFaq();
              setTimeout(() => toggleSecurity(), 150);
            }}
            className="anon-accent hover:anon-fg anon-mono inline-flex items-center gap-1 text-[11px] hover:underline"
          >
            Threat model write-up <ExternalLink className="h-3 w-3" />
          </button>
        </div>
      </motion.div>
    </div>
  );
}
