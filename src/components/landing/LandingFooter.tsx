"use client";

import { Github, Shield, FileText } from "lucide-react";
import { useAnon } from "@/lib/store";
import { toast } from "sonner";

export function LandingFooter() {
  const toggleSecurity = useAnon((s) => s.toggleSecurity);
  const togglePrivacy = useAnon((s) => s.togglePrivacy);
  const toggleTerms = useAnon((s) => s.toggleTerms);
  const toggleStatus = useAnon((s) => s.toggleStatus);
  const toggleShortcuts = useAnon((s) => s.toggleShortcuts);
  const toggleFaq = useAnon((s) => s.toggleFaq);

  const scrollToFaq = () => {
    const el = document.getElementById("faq");
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
    } else {
      toggleFaq();
    }
  };

  return (
    <footer className="mt-auto hairline-t anon-raise">
      {/* mobile: brand block spans the width, help/legal share one row
          (a 3-column single stack leaves the right half of every row
          empty on phones); sm+ keeps the classic 3-column footer */}
      <div className="mx-auto max-w-7xl px-6 py-8 sm:py-10">
        <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 sm:gap-10">
          <div className="col-span-full sm:col-span-1">
            <div className="anon-mono mb-3 text-sm anon-fg">
              <span className="anon-accent">{'>'}</span> anonshare
            </div>
            <p className="anon-sans text-xs leading-relaxed anon-mut">
              A live, end-to-end-encrypted collaborative scratchpad. MIT
              licensed.
            </p>
            <a
              href="https://github.com/AvishkarKedar/textshare"
              target="_blank"
              rel="noopener noreferrer"
              className="anon-mono mt-3 inline-flex items-center gap-1 text-xs anon-mut hover:anon-accent"
            >
              <Github className="h-3.5 w-3.5" /> github
            </a>
          </div>

          <div>
            <div className="anon-mono mb-3 text-xs uppercase tracking-wider anon-mut">
              help
            </div>
            <ul className="space-y-2 anon-sans text-sm anon-mut">
              {/* py-2 + space-y-2 puts each link's tap center 44px apart on touch */}
              <li><button onClick={() => toggleFaq()} className="hover:anon-fg py-2 text-left cursor-pointer">FAQ</button></li>
              <li><button onClick={() => toggleShortcuts()} className="hover:anon-fg py-2 text-left cursor-pointer">Keyboard shortcuts</button></li>
              <li><button onClick={() => toast("Slash commands in editor", { description: "Type / in any line: /clear /history /crypto /faq /export …" })} className="hover:anon-fg py-2 text-left cursor-pointer">Slash commands</button></li>
              <li><button onClick={() => toggleStatus()} className="hover:anon-fg py-2 text-left cursor-pointer">System status</button></li>
            </ul>
          </div>

          <div>
            <div className="anon-mono mb-3 text-xs uppercase tracking-wider anon-mut">
              legal
            </div>
            <ul className="space-y-2 anon-sans text-sm anon-mut">
              {/* py-2 + space-y-2 puts each link's tap center 44px apart on touch.
                  items-start + pt-0.5 on the icon keeps it aligned with the
                  FIRST line when a long label wraps on narrow screens. */}
              <li><button onClick={() => toggleSecurity()} className="hover:anon-fg inline-flex items-start gap-1.5 py-2 text-left cursor-pointer"><Shield className="mt-[3px] h-3 w-3 flex-none" /> Security &amp; Threat Model</button></li>
              <li><button onClick={() => togglePrivacy()} className="hover:anon-fg inline-flex items-start gap-1.5 py-2 text-left cursor-pointer"><FileText className="mt-[3px] h-3 w-3 flex-none" /> Privacy Policy</button></li>
              <li><button onClick={() => toggleTerms()} className="hover:anon-fg inline-flex items-start gap-1.5 py-2 text-left cursor-pointer"><FileText className="mt-[3px] h-3 w-3 flex-none" /> Terms of Service</button></li>
            </ul>
          </div>
        </div>

        <div className="hairline-t mt-6 flex flex-col items-start justify-between gap-2 pt-5 sm:mt-8 sm:flex-row sm:items-center sm:pt-6">
          <p className="anon-mono text-[11px] anon-mut">
            © {new Date().getFullYear()} anonshare · MIT · built by <a href="https://avishkarkedar.com" target="_blank" rel="noopener" className="anon-accent hover:underline">Avishkar Kedar</a>
          </p>
          <p className="anon-mono text-[11px] anon-mut">
            <a href="mailto:avishkarkedar+text@gmail.com" className="hover:anon-fg">avishkarkedar+text@gmail.com</a>
          </p>
        </div>
      </div>
    </footer>
  );
}
