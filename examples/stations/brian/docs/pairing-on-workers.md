# Proposal — pairing on Workers

> **Superseded in part, 2026-09-10 (DK-07).** The local pairing preview station and the
> shipped pairing example view were deleted: there is one desk and it is the Worker's,
> `stations/workers/desk/worker-desk.tsx` exporting `WorkerDesk`; the shipped example kept only
> its backend half and is `examples/stations/files`. Wherever the text below speaks of the preview
> station, or of the shared desk under the name this proposal first gave it, it is history — the
> plan by which the desk became shared, not the tree as it stands. The supporting types and
> backend are now `lib/desk-types.ts` and `lib/desk-backend.ts`; the desk's own siblings are
> `stations/workers/desk/desk-answers.ts`, `stations/workers/desk/desk-transport.ts`,
> `stations/workers/desk/desk-attachment.ts`, `stations/workers/desk/desk-file-tree.tsx`,
> `stations/workers/desk/desk-file-door.tsx` and `stations/workers/desk/desk-standing.ts`. See
> [the current integration](desk-upgrade-2026-09-11.md). *(2026-09-23: the body itself no longer
> spells the deleted paths — DK-07's last criterion as written; this banner is the record.)*

Written 2026-09-09 against this snapshot, after the pairing desk redesign
(the shipped pairing example, PR to follow). The goal Brian named: the
pairing desk — a session's files and a real editor beside its board and chat
— should be where the work is, on Workers, not only in a separate local
`Pairing` station. Nothing here adds a Tend verb or a core code path; every
piece is authored station code under the §9 deal.

## What a Worker's desk is

Open a Worker (row click, ▣ beside, or ⌘-click for a new tab — one destination
in three placements since DK-05; the **Pair** verb this document proposed is
deleted) and the desk shows, for that one session:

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
**Work** on `dev-example` over SSH. The file backend runs inside the station,
so it reads the files on the Worker's machine — which is exactly right — but
the helper it uses (`file-authoring/rooted-read.ts`, Bun FFI `openat` /
`readdir` without following links) is verified on **Darwin arm64 only** and
refuses everything else. Tend's own source-tree enumeration has the same
guard (`station-source-filesystem.ts`). So:

| Profile | Worker machine | Pairing desk today | After slice A |
| --- | --- | --- | --- |
| Personal | Mac (local) | works with the helper as it is | works |
| Work | dev-example (Linux x64) | refused: "Linux is not yet verified" | works |

**Slice A — verify Linux x64** (shared with backlog CB-02, foundation slice):
compile and run `tooling/verification/station-source-dirent.c` on Linux x64,
record the `dirent` layout and the fixed-arity `openat` ABI, then enable the
verified (platform, arch) pair in both the daemon's enumeration and the
copy-owned `rooted-read.ts`, keeping the macOS path byte-for-byte unchanged.
Tend's CI box is Linux x64, so this is provable in the repository; `linux-arm64`
stays refused until its own tool run is recorded. This unblocks ~180 daemon
tests that fail on Linux for the same reason, and CB-02's devbox proofs.

## What changes in this setup

All under `examples/stations/brian/`, copy-owned, no Tend core change:

| File | Change |
| --- | --- |
| `lib/desk-backend.ts` (new) | The preview station's `backend.ts` moved to the shared lib and made root-agnostic: `createDeskBackend(tend, { rootFor(sessionId, ctx) => { name, label, absolutePath } \| null, typescriptFor(root) })`. Authority becomes: the session is on this station's board and its machine is this station's machine (not `'local'` literally). The Darwin guard becomes "verified platforms" (slice A). |
| the shared desk module (new; today `stations/workers/desk/worker-desk.tsx`) | The desk half of the redesigned shipped pairing view (header · files path bar · tree · editor · cue row · chat-side Ask/Edit card), parameterised by the draw's per-session `files` entry. Region rows stay each station's own. |
| `stations/workers/desk-actions.ts` | Five actions: `filesList`, `filesRead`, `filesSave`, `filesComplete` (`access: "user"`) and `filesReveal` (`access: "station"` — an agent may cue only its own session). *(Amended 2026-09-21: four more user-only actions — `filesStatus` (git's branch, head and changes, polled by the desk while it looks), `filesIndex` (every path under the root, for ⌘P to find a file from anywhere), `filesGrep` and `filesSymbols` (the door's Content and Symbols sections) — see the Workers README.)* `rootFor` answers from the roster: the slot's `workspace` path; `null` for foreign or pending Workers. |
| `stations/workers/controller.ts` · `view-model.ts` | The projection gains `files: Record<sessionId, { root, label, lsp }>` and `reveal: Record<sessionId, DeskReveal>` (from the backend), so the desk and the row chip read plain draw facts. |
| `stations/workers/tend.view.tsx` | `export function Desk` (composes `lib/worker-desk.tsx` with `Conversation` / `Boards`); the row gains a `reveal · file · lines` chip when its Worker has cued. *(Amended 2026-09-10, DK-05: the **Pair** verb this row proposed is deleted, and row click opens the desk rather than the session — one destination in three placements.)* |
| `stations/workers/board-guidance.ts` | The prepared Pi skill tells a Worker about `filesReveal` (point, never open) and the `[tend file]` block it will receive. |
| the local preview station (deleted since, DK-07) | Stays as the local, profile-independent preview; its `backend.ts` becomes a thin wrapper over `lib/desk-backend.ts` with the static roots, and its view takes the redesigned desk from the shared module. |
| `lib/profile-workers.ts` or the Work profile | Where the TypeScript server lives per machine: `typescript: { executable, args, tsserverPath }` resolved against the workspace (`<workspace>/node_modules/typescript/lib/tsserver.js` when present, else off with the reason). |

What does **not** change: the roster, delegation, cleanup, the `delegate`
tool, the PR lanes. A Worker with no workspace yet simply has no Files.

### Built (2026-09-09), row by row

- **`lib/desk-backend.ts`** — Built as proposed, with three differences.
  `rootFor` may answer a list as well as one root (the preview's static roots:
  the first is the session's own, the rest its tree may switch to; Workers
  answer one or `null`) and may throw a refusal in its own words — the
  Workers owner says *foreign workspace*, the backend itself says *This
  Worker has no workspace yet* for `null`. The backend draws nothing: the
  owner folds `filesEntry(root)` and `reveals(sessions)` into its own draw
  and is told through `cued` when a cue changes, because the Workers draw is
  the roster's projection, not a `{ roots, lsp, reveal }` of its own. The
  machine is the canonical execution identity supplied by hosting in
  `StationProps.machine`, never the authored SSH alias. `filesReveal`
  accepts an omitted `root` (the caller's own), so a Worker need not know its
  slot. The platform guard no longer throws at construction (that would take
  the whole Workers station down on an unverified platform): file actions
  refuse through the helper, and completion is decided per root — off with
  the owner's reason, off with `UNPROVEN_PROCESS_GROUP` on Linux, on only
  where every proof stands. The helpers are Brian's copy in
  `lib/file-authoring/` (in step with `examples/file-authoring`),
  stored as real files shared by both stations, and the shapes moved
  to `lib/desk-types.ts` (the preview station's `types.ts` re-exported them):
  `lib` may not import `../` — the examples type-check walks each station's
  `lib` link as its own path.
- **`stations/workers/desk/worker-desk.tsx`** (proposed as a `lib` module under the desk's first name) — Built as proposed (`WorkerDesk`, the
  shipped desk under `chrome="host"`), parameterised by `files[sessionId]`
  and `reveal[sessionId]`, plus two optional props the table did not name:
  `roots` (several to switch between, for the preview) and `crumb` (the line
  under the name: `Worker · machine · repo · branch` on Workers, `Pairing ·
  machine` by default). A session without a `files` entry shows *No workspace
  to pair on* in the Files region with the board and the chat still standing.
  The decode helpers, `fileBlockOf`, `usePhone`, `titleOf` and `cueChip` are
  exported for the region rows each station keeps.
- **`stations/workers/desk-actions.ts`** (wired in `station.ts`) — Built as proposed: the five actions,
  `rootFor` off the roster's entries (`workerRoot`: isolated → its clone,
  shared → `workspace.cwd`, foreign → refused, unrostered → `null`), every
  draw through `publish` so it carries the facts, one backend per Tend
  handle. Station id, machine and every existing action untouched.
- **`controller.ts` · `view-model.ts`** — The draw type (`WorkersDraw`) and
  the fold (`withDeskFacts`, `workerRoot`, `isForeign`) landed in
  `controller.ts`; the cue reaches the rows through `view-model-rows.ts`
  (`WorkerRow.cue`, `topRowsOf(…, reveal)`) rather than `view-model.ts`,
  because the rows are where a chip is decided and the branch grouping reads
  `chips[1]` — a cue chip in `chips` would have read as a branch.
- **`stations/workers/tend.view.tsx`** — Built as proposed: `export function
  Desk`, the **Pair** hover verb (`stage.open(id, "beside")`), the
  `reveal · file · lines` chip; row press still opens the session. One
  change beyond the proposal, in `profile-visibility.ts`: the navigation rows
  (sidebar, ⌘K) now target the Worker's **desk** rather than its session, the
  way the pairing example's do. The shell titles a desk tab only from a row
  targeting that desk, so with session targets a desk opened by **Pair** was
  labelled with its key — the session id. Landing on the desk loses nothing
  (it composes the conversation), and it is where the proposal says a Worker
  is opened; the alternative, a shell-side title fallback, is a core change.
- **`stations/workers/board-guidance.ts`** — One paragraph, as proposed.
- **The preview station** (deleted since, DK-07) — As proposed: `backend.ts` a thin wrapper with
  the static roots and this Mac as the machine, `tend.view.tsx` its own
  region over the shared desk. One behaviour change on Linux only: a
  configured TypeScript no longer refuses the whole station there; the files
  serve and completion is off with the reason.
- **`lib/profile-workers.ts` / the profiles** — `workflow-profile.ts` gained
  `execution.typescript` (`{ executable, args }`: the Mac's installed server
  by absolute path; `typescript-language-server` on the devbox's PATH) and
  `profile-workers.ts` `workspaceTypeScript(profile, root)`, which resolves
  `<workspace>/node_modules/typescript/lib/tsserver.js` and is off with the
  reason when the server or the tsserver is missing.
- **Tests and harness** — `lib/desk-backend.test.ts`,
  the shared desk's own test (the shipped desk tests carried, plus the
  per-session facts), `stations/workers/tend.view.test.tsx`,
  `stations/workers/tend.station.test.ts` (the five actions through
  `tend/testing`), over a copy-owned `testing/test-dom.ts`. Harness state
  `desk-workers` (+dark) with `layout=x1workers`, the view built as
  `fixture-views/brian-workers.js`; shot at 1440 light/dark and 390.

## What a Worker says about itself (WK-01)

A Workers row has two facets: the dot and the word are the process (`life`:
working, settled, needs you, resting…), and the plate it stands under is what
it means to Brian (`work`: **Needs you · Working · Done · Idle**, decided by
`workOf` in `view-model-rows.ts` — an ask or a failed launch needs him,
anything running is working, a lane nobody has spoken to for `IDLE_DAYS` = 5
is idle, a returned or assistant-closed lane is done). Its second line is
the agent's own words, never Tend's (D3), in this order: the **hand** (the
`setStatus` line under the `hand` key), else the **question** it is asking,
else the first sentence of its **report**. While the Worker's own conversation
asks, the question outranks the hand and prints in ink, and the answer stands
at that line's right end in the ask's own shape (R10, ui-smells 2026-09-13):
a select's options as quiet presses (three at most, else two and the desk),
`✓ Allow · ✕ Deny` for a permission, a reply field for free text — ⏎ sends,
⇧⏎ adds a line, Esc clears. The answer rides the station's `answer` action,
which is `sessions.respond`, the same verb the desk's cards and composer use;
the glance carries the ask's `requestId`, `kind` and `options` beside
`question` so the row answers the very request the desk would. A needs row
without a dialog (`done · your call`, an instruction the agent has not read)
leads with **Answer**, which opens the desk; the row's own click still does.
On the phone, which has no second line, the question stands where the state
word did and the tap opens the desk. The hand is the one line the agent
controls at every moment, so a Worker should keep it current: at the end of
every turn, set a one-line *what I'm doing* while work is in flight ("reviewing
PR #3457 · 2 findings so far") and *what I did* when it comes to rest
("upgraded Bun to 1.4.2; two lockfile diffs attached"), replacing the previous
line rather than appending — the row prints one sentence and the desk header
the same one. A name freezes the first goal ("Inspect Inngest Production
Trace" was reviewing PR #3457 an hour later); the hand is where the current
one lives. *Today the `hand` key is written by extensions (`ctx.ui.setStatus`),
not by the model — an agent-callable way to set it (an action or a pi tool) is
a follow-up; until it lands, the question and the report carry the line.*

## Adoption steps for Brian's live setup

1. Land Tend PRs in this order: #51 (view sheet), #52 (harness), the pairing
   desk redesign (example), then slice A (Linux) for Work.
2. Port, in this order: the real `lib/file-authoring/` directory with all three
   helpers (`rooted-read.ts`, `file-reference.ts`, `typescript-completion.ts`),
   replacing any prior symlink, then `lib/desk-types.ts` (with the preview
   station's `types.ts` re-export and its `lib` link), `lib/desk-backend.ts`,
   the shared desk module, then `lib/workflow-profile.ts` and
   `lib/profile-workers.ts`.
3. Apply the `stations/workers` diff: `controller.ts`, `view-model-rows.ts`,
   `profile-visibility.ts` (the scope keeps the draw's extra facts),
   `station.ts`, `tend.view.tsx`, `board-guidance.ts`, `README.md`; then
   the preview station's `backend.ts`, `station.ts`, `tend.view.tsx`, `README.md`.
   The tests (`lib/*.test.*`, `stations/workers/*.test.*`, `lib/test-dom.ts`)
   run in the Tend repository and need not be ported.
4. Reload Workers. Personal Workers pair immediately; Work Workers pair once
   the devbox runs a Tend with slice A and `typescript-language-server` is on
   its PATH (completion is off, with the reason, when it is not).

## Verification plan

- Unit: `lib/desk-backend.test.ts` (root resolution per slot, foreign →
  null, machine mismatch refused, revision conflict) and the desk tests
  carried from the shipped pairing view's test.
- Harness: `visual.html?state=desk-workers&layout=x1workers` renders a
  Worker's desk from fixtures, light/dark, 1440 / 1180 / 390 (built:
  1440 light/dark and 390).
- Acceptance (isolated daemon, Linux): spawn a Worker with a managed clone,
  list/read/save through `actions.workers.files*`, cue through `filesReveal`
  with the Worker's token, and refuse the user's token on `filesReveal` and a
  foreign session's id on `filesRead`.

## The other new features, mapped onto this setup

| Tend change | Where it lands for you |
| --- | --- |
| Subagent card facts (effort chip, the needs-you question on the wire) | Core (daemon projection + kit); Workers rows pick it up with no change. |
| Ledger fix groups (session surface, kit rows/menus, shell, chat links, view styles, validation, sealed line) | Core; nothing to port. Each PR says so in its scope block. |
| Redesigned pairing desk | Port into the preview station now; becomes the shared desk module with this proposal (today `stations/workers/desk/worker-desk.tsx`). |
| CB-02 worker-created stations (`tend.stations.load`) | A later Workers action (`createContext`) once the Linux slice lands; separate proposal. |
| Delivery-workflow / delivery-coordinator examples | Reference only; Workers already owns delegation. |
