"use client";

import { useEffect } from "react";
import dynamic from "next/dynamic";
import { useAnon } from "@/lib/store";
import { COMPILER_ENABLED } from "@/lib/flags";
import { useSync } from "@/lib/use-sync";
import { Landing } from "@/components/landing/Landing";
import { RoomEntryDialog } from "@/components/palette/RoomEntryDialog";

/**
 * Route-less SPA root: landing view ↔ editor shell, plus every global
 * overlay.
 *
 * PERFORMANCE NOTES
 *
 * 1. Store access: this component subscribes ONLY to `view`. It used to
 *    call `useAnon()` bare, which re-rendered the root — and therefore the
 *    entire overlay tree — on EVERY store write: every incoming awareness
 *    frame (peer cursors, typing), every chat message, every notification.
 *    Handlers now read fresh state via `useAnon.getState()` at event time,
 *    which is both cheaper and always current.
 *
 * 2. Code splitting: every framer-motion-dependent overlay (and the editor
 *    shell itself) is loaded with next/dynamic. They all render `null` until
 *    opened, so `loading: () => null` is their exact pre-mount appearance —
 *    the split is invisible. The landing path imports no framer-motion at
 *    all (see landing/Reveal.tsx), which keeps the biggest vendor library
 *    out of the first-paint bundle.
 *
 * 3. Warm-up: on idle (or 1.8s at the latest) the chunks that are very
 *    likely to be needed next (editor shell + the common overlays) are
 *    prefetched, so entering a room or pressing ⌘K never waits on a network
 *    fetch.
 */

const loading = () => null;

const AppShell = dynamic(() => import("@/components/editor/AppShell").then((m) => ({ default: m.AppShell })), {
  ssr: false,
  loading: () => <div style={{ height: "100dvh", background: "var(--anon-bg)" }} />,
});
const TeamworkPanel = dynamic(() => import("@/components/palette/TeamworkPanel").then((m) => ({ default: m.TeamworkPanel })), { ssr: false, loading });
const LearnPanel = dynamic(() => import("@/components/palette/LearnPanel").then((m) => ({ default: m.LearnPanel })), { ssr: false, loading });
const CouncilModal = dynamic(() => import("@/components/palette/CouncilModal").then((m) => ({ default: m.CouncilModal })), { ssr: false, loading });
const CommandPalette = dynamic(() => import("@/components/palette/CommandPalette").then((m) => ({ default: m.CommandPalette })), { ssr: false, loading });
const ShortcutsOverlay = dynamic(() => import("@/components/palette/ShortcutsOverlay").then((m) => ({ default: m.ShortcutsOverlay })), { ssr: false, loading });
const InviteModal = dynamic(() => import("@/components/palette/InviteModal").then((m) => ({ default: m.InviteModal })), { ssr: false, loading });
const SettingsPanel = dynamic(() => import("@/components/palette/SettingsPanel").then((m) => ({ default: m.SettingsPanel })), { ssr: false, loading });
const HistoryDrawer = dynamic(() => import("@/components/palette/HistoryDrawer").then((m) => ({ default: m.HistoryDrawer })), { ssr: false, loading });
const NotificationsPanel = dynamic(() => import("@/components/palette/NotificationsPanel").then((m) => ({ default: m.NotificationsPanel })), { ssr: false, loading });
const GenerativeModal = dynamic(() => import("@/components/palette/GenerativeModal").then((m) => ({ default: m.GenerativeModal })), { ssr: false, loading });
const BrowserDrawer = dynamic(() => import("@/components/palette/BrowserDrawer").then((m) => ({ default: m.BrowserDrawer })), { ssr: false, loading });
const CryptoModal = dynamic(() => import("@/components/palette/CryptoModal").then((m) => ({ default: m.CryptoModal })), { ssr: false, loading });
const OnboardingTour = dynamic(() => import("@/components/palette/OnboardingTour").then((m) => ({ default: m.OnboardingTour })), { ssr: false, loading });
const FilesDrawer = dynamic(() => import("@/components/palette/FilesDrawer").then((m) => ({ default: m.FilesDrawer })), { ssr: false, loading });
const StatusModal = dynamic(() => import("@/components/palette/StatusModal").then((m) => ({ default: m.StatusModal })), { ssr: false, loading });
const SecurityModal = dynamic(() => import("@/components/palette/SecurityModal").then((m) => ({ default: m.SecurityModal })), { ssr: false, loading });
const PrivacyTermsModals = dynamic(() => import("@/components/palette/PrivacyTermsModals").then((m) => ({ default: m.PrivacyTermsModals })), { ssr: false, loading });
const FaqModal = dynamic(() => import("@/components/palette/FaqModal").then((m) => ({ default: m.FaqModal })), { ssr: false, loading });

export default function Home() {
  // The ONLY state the root subscribes to (see note 1 above).
  const view = useAnon((s) => s.view);
  // mirrors presence (name/color) into the live relay session when in a room
  useSync();

  // global keyboard shortcuts — state is read fresh at event time
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const store = useAnon.getState();
      const mod = e.metaKey || e.ctrlKey;
      const target = e.target as HTMLElement;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      // ⌘K — always (even while typing)
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        store.togglePalette();
        return;
      }
      // ? — shortcuts overlay (only when not typing)
      if (e.key === "?" && !isTyping && !mod) {
        e.preventDefault();
        store.toggleShortcuts();
        return;
      }
      // esc — close any open overlay
      if (e.key === "Escape") {
        if (store.entryMode && !store.booting) { store.closeEntry(); return; }
        if (store.tourOpen) { store.dismissTour(); return; }
        if (store.slashOpen) { store.setSlashOpen(false); return; }
        if (store.paletteOpen) { store.togglePalette(); return; }
        if (store.shortcutsOpen) { store.toggleShortcuts(); return; }
        if (store.inviteOpen) { store.toggleInvite(); return; }
        if (store.settingsOpen) { store.toggleSettings(); return; }
        if (store.historyOpen) { store.toggleHistory(); return; }
        if (store.notificationsOpen) { store.toggleNotifications(); return; }
        if (store.generativeOpen) { store.toggleGenerative(); return; }
        if (store.browserOpen) { store.toggleBrowser(); return; }
        if (store.cryptoOpen) { store.toggleCrypto(); return; }
        if (store.filesOpen) { store.toggleFiles(); return; }
        if (store.statusOpen) { store.toggleStatus(); return; }
        if (store.securityOpen) { store.toggleSecurity(); return; }
        if (store.faqOpen) { store.toggleFaq(); return; }
        return;
      }

      if (store.view !== "editor" || isTyping) return;

      if (mod && e.key === "j") {
        e.preventDefault();
        store.toggleChat();
      } else if (mod && e.key === "b") {
        e.preventDefault();
        store.toggleFiles();
      } else if (mod && e.key === ",") {
        e.preventDefault();
        store.toggleSettings();
      } else if (mod && e.key === "i") {
        e.preventDefault();
        store.toggleInvite();
      } else if (mod && e.key === ".") {
        e.preventDefault();
        store.toggleZen();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        store.toggleHistory();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        store.toggleMdPreview();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        store.startTour();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        store.toggleSyntaxHighlight();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "y") {
        e.preventDefault();
        store.toggleStatus();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "x") {
        e.preventDefault();
        store.toggleSecurity();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        store.toggleFaq();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "g") {
        e.preventDefault();
        store.toggleGenerative();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        store.toggleBrowser();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        store.exportProjectZip();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        store.toggleCrypto();
      } else if (mod && e.key === "Enter") {
        if (COMPILER_ENABLED) {
          e.preventDefault();
          store.runCode();
        }
      } else if (mod && e.key === "\\") {
        if (COMPILER_ENABLED) {
          e.preventDefault();
          store.toggleTerminal();
        }
      } else if (mod && e.key === "n") {
        e.preventDefault();
        store.toggleNotifications();
      } else if (mod && e.key === "f") {
        e.preventDefault();
        store.toggleFind();
      } else if (mod && e.altKey && (e.key === "f" || e.key === "F")) {
        e.preventDefault();
        store.toggleFind();
      } else if (mod && e.key === "h" && !e.shiftKey) {
        // ⌘H handled by FindBar when open, skip here
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // first-run tip toast + auto-start tour
  useEffect(() => {
    if (view === "editor" && typeof window !== "undefined") {
      const store = useAnon.getState();
      const seenTour = localStorage.getItem("anonshare.tour.seen");
      const seenTip = localStorage.getItem("anonshare.tip.cmdk");
      if (!seenTour && !store.tourDismissed) {
        setTimeout(() => store.startTour(), 800);
        localStorage.setItem("anonshare.tour.seen", "1");
      }
      if (!seenTip) {
        import("sonner").then(({ toast }) => {
          toast("Press ⌘K to open the command palette", {
            description: "Type / in the editor for slash commands. ⌘⇧O restarts the tour.",
            duration: 6000,
          });
        });
        localStorage.setItem("anonshare.tip.cmdk", "1");
      }
    }
  }, [view]);

  // idle warm-up (see note 3 above): the browser fetches the chunks that
  // follow the landing view 99% of the time, off the critical path.
  useEffect(() => {
    const warm = () => {
      void import("@/components/editor/AppShell");
      void import("@/components/palette/CommandPalette");
      void import("@/components/palette/InviteModal");
      void import("@/components/palette/SettingsPanel");
      void import("@/components/palette/HistoryDrawer");
      void import("@/components/palette/NotificationsPanel");
      void import("@/components/palette/FilesDrawer");
    };
    // Feature-detect at runtime (Safari < 12.1 etc.), and keep the two handle
    // types separate so the DOM/Node setTimeout overloads don't fight TS.
    let idleHandle: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (typeof window.requestIdleCallback === "function") {
      idleHandle = window.requestIdleCallback(warm, { timeout: 2500 });
    } else {
      timer = setTimeout(warm, 1800);
    }
    return () => {
      if (idleHandle !== undefined) window.cancelIdleCallback(idleHandle);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);

  return (
    <>
      {view === "landing" ? <Landing /> : <AppShell />}

      {/* app-wide overlays — mounted at root so they float above everything.
          RoomEntryDialog stays static: it must appear the instant someone
          clicks "create room" (it is also tiny and framer-free). */}
      <RoomEntryDialog />
      <TeamworkPanel />
      {COMPILER_ENABLED && <LearnPanel />}
      <CouncilModal />
      <CommandPalette />
      <ShortcutsOverlay />
      <InviteModal />
      <SettingsPanel />
      <HistoryDrawer />
      <NotificationsPanel />
      <GenerativeModal />
      <BrowserDrawer />
      <CryptoModal />
      <OnboardingTour />
      <FilesDrawer />
      <StatusModal />
      <SecurityModal />
      <PrivacyTermsModals />
      <FaqModal />
    </>
  );
}
