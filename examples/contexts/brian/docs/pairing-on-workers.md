# Proposal — pairing on Workers

Written 2026-09-09 against this snapshot, after the pairing desk redesign
(Tend `examples/contexts/pairing`, PR to follow). The goal Brian named: the
pairing desk — a session's files and a real editor beside its board and chat
— should be where the work is, on Workers, not only in a separate local
`Pairing` context. Nothing here adds a Tend verb or a core code path; every
piece is authored context code under the §9 deal.

## What a Worker's desk is

Open a Worker (row click, *Open beside*, or a new **Pair** verb) and the desk
shows, for that one session:

- **Files** — the tree of the Worker's own workspace (its isolated clone, or
  the shared checkout it joined), the kit `FileEditor` over it with saves at
  the expected revision, and TypeScript completion from a language server
  running on the Worker's machine against that workspace.
- **Board** — the session's whiteboard, as today.
- **Chat** — the session's conversation, with the human's selected lines
  riding the next message as the `[tend file]` block (Ask / Edit).
- **The agent's cue** — a Worker that calls `filesReveal` points the human at
  a file and lines; the desk shows it as a row with *Reveal*, never a jump.

The root is the Worker's workspace, not a configured list: the roster already
records `workspace.cwd` (shared) or the managed clone path (isolated) per
slot, so the desk needs no new configuration. A Worker in a *foreign*
workspace (dragged in from elsewhere) has no root and the desk says so.

## Machine truth first

Workers execute where the profile says: **Personal** on the Mac (`local`),
**Work** on `dev-example` over SSH. The file backend runs inside the context,
so it reads the files on the Worker's machine — which is exactly right — but
the helper it uses (`file-authoring/rooted-read.ts`, Bun FFI `openat` /
`readdir` without following links) is verified on **Darwin arm64 only** and
refuses everything else. Tend's own source-tree enumeration has the same
guard (`context-source-filesystem.ts`). So:

| Profile | Worker machine | Pairing desk today | After slice A |
| --- | --- | --- | --- |
| Personal | Mac (local) | works with the helper as it is | works |
| Work | dev-example (Linux x64) | refused: "Linux is not yet verified" | works |

**Slice A — verify Linux x64** (shared with backlog CB-02, foundation slice):
compile and run `tooling/verification/context-source-dirent.c` on Linux x64,
record the `dirent` layout and the fixed-arity `openat` ABI, then enable the
verified (platform, arch) pair in both the daemon's enumeration and the
copy-owned `rooted-read.ts`, keeping the macOS path byte-for-byte unchanged.
Tend's CI box is Linux x64, so this is provable in the repository; `linux-arm64`
stays refused until its own tool run is recorded. This unblocks ~180 daemon
tests that fail on Linux for the same reason, and CB-02's devbox proofs.

## What changes in this setup

All under `examples/contexts/brian/`, copy-owned, no Tend core change:

| File | Change |
| --- | --- |
| `lib/pairing-backend.ts` (new) | `contexts/pairing/backend.ts` moved to the shared lib and made root-agnostic: `createPairingBackend(tend, { rootFor(sessionId, ctx) => { name, label, absolutePath } \| null, typescriptFor(root) })`. Authority becomes: the session is on this context's board and its machine is this context's machine (not `'local'` literally). The Darwin guard becomes "verified platforms" (slice A). |
| `lib/pairing-desk.tsx` (new) | The desk half of the redesigned `examples/contexts/pairing/tend.view.tsx` (header · files path bar · tree · editor · cue row · chat-side Ask/Edit card), parameterised by the draw's per-session `files` entry. Region rows stay each context's own. |
| `contexts/workers/context.ts` | Five actions: `filesList`, `filesRead`, `filesSave`, `filesComplete` (`access: "user"`) and `filesReveal` (`access: "context"` — an agent may cue only its own session). `rootFor` answers from the roster: the slot's `workspace` path; `null` for foreign or pending Workers. |
| `contexts/workers/controller.ts` · `view-model.ts` | The projection gains `files: Record<sessionId, { root, label, lsp }>` and `reveal: Record<sessionId, PairingReveal>` (from the backend), so the desk and the row chip read plain draw facts. |
| `contexts/workers/tend.view.tsx` | `export function Desk` (composes `lib/pairing-desk.tsx` with `Conversation` / `Boards`); the row gains a **Pair** hover verb and a `reveal · file · lines` chip when its Worker has cued; row click keeps opening the session as today. |
| `contexts/workers/board-guidance.ts` | The prepared Pi skill tells a Worker about `filesReveal` (point, never open) and the `[tend file]` block it will receive. |
| `contexts/pairing/*` | Stays as the local, profile-independent preview; its `backend.ts` becomes a thin wrapper over `lib/pairing-backend.ts` with the static roots, and its view takes the redesigned desk from `lib/pairing-desk.tsx`. |
| `lib/profile-workers.ts` or the Work profile | Where the TypeScript server lives per machine: `typescript: { executable, args, tsserverPath }` resolved against the workspace (`<workspace>/node_modules/typescript/lib/tsserver.js` when present, else off with the reason). |

What does **not** change: the roster, delegation, cleanup, the `delegate`
tool, the PR lanes. A Worker with no workspace yet simply has no Files.

## Adoption steps for Brian's live setup

1. Land Tend PRs in this order: #51 (view sheet), #52 (harness), the pairing
   desk redesign (example), then slice A (Linux) for Work.
2. Copy `lib/pairing-backend.ts` and `lib/pairing-desk.tsx` beside your `lib/`.
3. Apply the `contexts/workers` diff from the follow-up PR (it is confined to
   the files named above; `context.ts` gains actions only).
4. Reload Workers. Personal Workers pair immediately; Work Workers pair once
   the devbox runs a Tend with slice A and `typescript-language-server` is on
   its PATH (completion is off, with the reason, when it is not).

## Verification plan

- Unit: `lib/pairing-backend.test.ts` (root resolution per slot, foreign →
  null, machine mismatch refused, revision conflict) and the desk tests
  carried from `examples/contexts/pairing/tend.view.test.tsx`.
- Harness: `visual.html?state=desk-workers&layout=x1files` renders a Worker's
  desk from fixtures, light/dark, 1440 / 1180 / 390.
- Acceptance (isolated daemon, Linux): spawn a Worker with a managed clone,
  list/read/save through `actions.workers.files*`, cue through `filesReveal`
  with the Worker's token, and refuse the user's token on `filesReveal` and a
  foreign session's id on `filesRead`.

## The other new features, mapped onto this setup

| Tend change | Where it lands for you |
| --- | --- |
| Subagent card facts (effort chip, the needs-you question on the wire) | Core (daemon projection + kit); Workers rows pick it up with no change. |
| Ledger fix groups (session surface, kit rows/menus, shell, chat links, view styles, validation, sealed line) | Core; nothing to port. Each PR says so in its scope block. |
| Redesigned pairing desk | Port into `contexts/pairing` now; becomes `lib/pairing-desk.tsx` with this proposal. |
| CB-02 worker-created contexts (`tend.contexts.load`) | A later Workers action (`createContext`) once the Linux slice lands; separate proposal. |
| Delivery-workflow / delivery-coordinator examples | Reference only; Workers already owns delegation. |
