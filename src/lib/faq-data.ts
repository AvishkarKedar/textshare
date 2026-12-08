/**
 * FAQ content — the single source of truth for FAQ data.
 *
 * Split out of palette/FaqModal on purpose: the landing FAQ section imports
 * FAQ_DATA, and keeping the data in the modal dragged framer-motion into the
 * first-paint bundle. This module stays dependency-free.
 */

import { COMPILER_ENABLED } from "@/lib/flags";

export interface FaqItem {
  id: string;
  category: "security" | "rooms" | "runner" | "account" | "general";
  q: string;
  a: string;
}

const ALL_FAQ_DATA: FaqItem[] = [
  /* ------------------------------ security ------------------------------ */
  {
    id: "e2e",
    category: "security",
    q: "Is it really end-to-end encrypted?",
    a: "Yes. The 6-character room code (plus optional room password) runs through PBKDF2-SHA256 at 600,000 rounds with two independent salts. One salt derives your AES-GCM-256 encryption key, which strictly never leaves your browser; the other derives an authentication token, of which the relay only ever stores the SHA-256 hash. Every document update, chat message, and file chunk is sealed with that key before it touches the network — the relay forwards opaque ciphertext and cannot read anything you write.",
  },
  {
    id: "relay-sees",
    category: "security",
    q: "What exactly does the server operator see?",
    a: "The relay sees: your IP address (used for rate limiting), the room code, connection timestamps, the size of encrypted blobs, and SHA-256(auth) for verification. It never sees your encryption key, your room password, the plaintext of any file, chat, or document. If the operator dumped the entire database, they would hold only ciphertext that would take billions of years to brute-force through PBKDF2 at 600k rounds.",
  },
  {
    id: "admin",
    category: "security",
    q: "Can server administrators decrypt or read room contents?",
    a: "No. Administrators can only see encrypted ciphertext blobs and can moderate abusive rooms (suspend or delete them), but cannot read any code, text, or files because the AES decryption key is never transmitted to any server. Administration uses a separate, rate-limited control surface — moderation rights are not decryption rights.",
  },
  {
    id: "password-strength",
    category: "security",
    q: "How strong should my room password be?",
    a: "A room with no password is protected by the 6-character code alone — 31 possible characters, roughly a 1-in-887-million guess, plus the code is unguessable (randomly generated, not word-based). Adding a password multiplies the search space enormously. For sensitive sessions, use a long passphrase (4+ random words); a short password like \"abc123\" adds little. Every wrong password attempt is limited to 8 per minute per IP to slow brute-forcing.",
  },

  /* -------------------------------- rooms ------------------------------- */
  {
    id: "ttl",
    category: "rooms",
    q: "What happens when everyone leaves a room?",
    a: "The relay tracks the last active timestamp. Once no one has been connected for the room's TTL — 10 minutes, 1 hour, or 24 hours, whichever the creator chose — the entire room (code, chat, files, history, and snapshots) is permanently erased from memory and disk. There is no recovery, no backup, no archive.",
  },
  {
    id: "owner",
    category: "rooms",
    q: "Can the room creator lock or delete the room?",
    a: "Yes. The creator holds a random 256-bit owner token (stored only in their browser) that grants lock, suspend, delete, and TTL-modification privileges. Locking makes the room read-only for everyone else; deleting purges the room for all participants instantly. If you lose the owner token there is no recovery — but the TTL still applies and the room will still erase itself.",
  },
  {
    id: "sharing-code",
    category: "rooms",
    q: "Is sharing the room code the same as sharing a password?",
    a: "Effectively, yes — anyone with the code (and password, if set) can join, read, and write. That is by design: the code IS the capability. Only share it over a channel you trust (an encrypted messenger, in person, or a known-good direct link). The invite link embeds the code, so treat links with the same care.",
  },
  {
    id: "rejoin",
    category: "rooms",
    q: "Can I rejoin a room after closing my tab?",
    a: "Yes, as long as the room's TTL hasn't expired and the room still has at least one connected peer or is within its grace window. Re-enter the same code (and password) from the landing page. Your encryption keys are re-derived locally from the code, so the full document history replays to you. If the relay itself went down, clients reconnect automatically and can fail over to a backup relay — the room re-creates itself from the first peer to return, and ownership is re-claimed automatically by the original owner. After the TTL passes, the room is gone for everyone, permanently.",
  },

  /* ------------------------------- runner ------------------------------- */
  {
    id: "runner",
    category: "runner",
    q: "How does the live code runner work, and is it sandboxed?",
    a: "Code executes on the operator's self-hosted relay inside a Bubblewrap-hardened Linux namespace: no network access, a 256 MB memory cap (VA-hungry runtimes like Node, Go, and the JVM get higher data-segment caps so they can start at all), an 8-second wall-clock timeout (6-second CPU cap, 12 for compiles), read-only root filesystem, and a tmpfs scratchpad destroyed after each run. Four runs execute in parallel with a 25-deep queue; beyond that you get an honest \"server busy\" instead of a hang. Eight languages run natively — JavaScript, Python, C, C++, Java, Rust, Go, and Bash. No third-party execution API is involved at any point.",
  },
  {
    id: "stdin",
    category: "runner",
    q: "How do I give my program input values (stdin)?",
    a: "Click Run (or press ⌘↵) — the terminal drawer opens below the editor with an INPUT box. Put one value per line (e.g. 3, then 4) and press Run; everything in the box is piped to your program's stdin. Python's input() reads one line per call, C's scanf reads space- or newline-separated values, C++'s cin reads one token at a time, and Java's Scanner behaves the same. The status bar shows an \"in: N\" indicator whenever input is ready.",
  },
  {
    id: "packages",
    category: "runner",
    q: "Which Python libraries are available on the runner?",
    a: "The full Python 3 standard library (math, json, sqlite3, re, datetime, random, …) plus a pre-bundled set: numpy, pandas, sympy, matplotlib (Agg backend), requests, BeautifulSoup (bs4), and pillow. The sandbox has no network access, so pip cannot install at run time — the bundle is built when the relay boots and is configurable by the operator (PY_BOOTSTRAP_PACKAGES). C/C++ compile with gcc/g++ 13 linking math and pthreads; Java ships its standard library.",
  },
  {
    id: "secrets",
    category: "runner",
    q: "Should I paste secrets or credentials into the runner?",
    a: "No. Even though the transport is end-to-end encrypted and the sandbox is hardened, pasted code exists in browser memory, may appear in local snapshots/history, and runs on infrastructure you don't control. Treat the runner like any shared machine: fine for algorithms and homework, wrong for API keys and private keys.",
  },

  /* ------------------------------- account ------------------------------ */
  {
    id: "account",
    category: "account",
    q: "Do I need an account, email, or cookies to use this?",
    a: "Never. There is no sign-up, no email, no tracking cookies, and no analytics. A random 256-bit owner token is kept in your browser's localStorage purely to remember your moderation rights for rooms you created — clear your browser storage and even that disappears. Preferences (theme, display name, font size) also live only in your browser.",
  },
  {
    id: "identity",
    category: "account",
    q: "Why does the room ask for my name? What do others see?",
    a: "A name is the only way collaborators can tell who is typing, who sent each chat message, and who made which edit — without it, everyone would show up as an anonymous blob. The field is optional: leave it empty and you get a random handle like “raven-otter-42” instead. Whatever you pick is stored only in your own browser, travels inside the end-to-end-encrypted awareness channel (the relay sees ciphertext, not your name), and never leaves the room — the same encrypted channel that carries your color, cursor, typing state, and live selection highlight. Change it any time in Settings → Identity; the update applies live.",
  },
  {
    id: "who",
    category: "account",
    q: "Who built this and why is it free?",
    a: "anonshare is an MIT-licensed open-source project. The full stack — client, relay, sandbox, and admin tools — is in the public repository, so anyone can audit the crypto or self-host the entire service. The hosted instance exists to make the zero-friction experience available out of the box.",
  },

  /* ------------------------------- general ------------------------------ */
  {
    id: "limits",
    category: "general",
    q: "What are the rate limits and room capacity?",
    a: "On the primary (self-hosted) relay: 600 requests/minute per IP, 60 room creations/minute per IP, up to 120 concurrent collaborators per room, and 24 simultaneous WebSocket connections per IP. If traffic fails over to the backup relay on Cloudflare Workers, the caps tighten to 300 requests/minute, 20 creates/minute, and 60 peers per room — new joins beyond a cap receive a 429. These limits exist to keep the free service abuse-resistant, not to meter you.",
  },
  {
    id: "p2p",
    category: "general",
    q: "How does real-time collaboration actually sync?",
    a: "Edits sync over a binary WebSocket protocol using CRDTs (Yjs) inside an end-to-end-encrypted envelope, so concurrent edits from many peers converge deterministically without a central authority. Presence, display names, cursors, typing indicators, live selection highlights, and chat ride the same encrypted channel. The relay is a dumb, blind forwarder of sealed bytes — and if it goes down, the client reconnects automatically (including failover to a backup relay) with your document intact in-browser.",
  },
  {
    id: "browser-support",
    category: "general",
    q: "Which browsers work best?",
    a: "Any modern browser with WebCrypto (Chrome, Edge, Firefox, Safari — including mobile Safari and Chrome on Android). The encryption and cursor sync all run on standard web APIs with no plugins. For best results on desktop, keep the browser updated; on mobile, the layout is touch-optimized and the symbol-key bar collapses with one tap when you want the full editor height.",
  },
  {
    id: "selfhost",
    category: "general",
    q: "Can I self-host it?",
    a: "Yes — everything is open source. The relay (Node.js) and the static client are both in the repository with deployment guides. Room keys are derived locally from your code, so even a relay you don't trust cannot read your content; the README walks through the full setup.",
  },
];

export const CATEGORIES = [
  { id: "all", label: "All" },
  { id: "security", label: "Security" },
  { id: "rooms", label: "Rooms" },
  { id: "runner", label: "Runner", compiler: true },
  { id: "account", label: "No account" },
  { id: "general", label: "General" },
].filter((c) => COMPILER_ENABLED || !c.compiler);

/* Runner questions are hidden while COMPILER_ENABLED is false. */
export const FAQ_DATA: FaqItem[] = ALL_FAQ_DATA.filter(
  (item) => COMPILER_ENABLED || item.category !== "runner",
);
