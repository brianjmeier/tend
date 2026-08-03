# Map: fresh canvas — demolition before the five verbs

Label: wayfinder:map
Charted: 2026-08-02, from Brian's "go, delete all four".

## Destination

The tree is bedrock plus `tend/ui`: everything the five-verb rebuild
replaces is gone, gates are green after every slice, and a fresh session can
build the SDK from `docs/five-verbs.md` and the clean tree alone. Tend gets
*smaller* at every commit.

## Notes

- **The law is `docs/five-verbs.md`.** Read it before claiming any ticket.
  Demolition never adds surface; where a seam needs a shim to stay green,
  the shim is minimal, marked `// fresh-canvas shim`, and listed in the
  ticket's Answer.
- **Operating model unchanged:** one Opus subagent per ticket, Fable
  orchestrates + reviews, Brian vetoes. Claim (`Status: claimed`) → delete
  to green → commit → resolve (`## Answer` + Decisions-so-far entry here).
- Worktree `/Users/brianmeier/dev/tend-wt-canvas/tend`, branch
  **`claude/fresh-canvas`** (checkpoint: `claude/two-props-daily-driver` @
  `da96f33b` — never touch it, never push anything).
- **Order is 01 → 06, strictly sequential** — the slices overlap in
  runtime.ts and the renderer; parallel demolition would collide.
- Gates per slice: `bun test` from worktree root (judge by **0 fail**; the
  passing count *drops* as tests of deleted code leave with it — deleting
  those tests is part of the slice, updating pins that merely mention deleted
  surface is too), `bun run check-types`; Rust-touching slices add
  `bun run build:sidecar && bun run build` and `cargo test` from
  `src-tauri/`. Conventional hand-voice commits ending
  `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.
- **Never touch `~/.config/tend/`** — the installed 0.1.7 app keeps running
  Brian's daily driver from the frozen checkpoint; repo demolition must not
  reach his machine. No installs during demolition.
- Each Answer reports the size delta (`git diff --shortstat` vs the slice's
  parent) so the map shows Tend shrinking.

## Tickets

- [01 — Delete remote daemon homes](issues/01-delete-remote-homes.md) — resolved
- [07 — Demolish everything but the UI](issues/07-demolish-everything-but-the-ui.md)
  — resolved. **Supersedes 02–06** (Brian: demolishing in pieces was
  unnecessarily slow). Tickets 02–06 stand only as scope notes folded into 07;
  their files are marked superseded and stay for the record.

## Decisions so far

- (chartered) Brian, 2026-08-02: delete all four contested subsystems —
  remote homes, companions, board, intake — plus the authoring layer;
  bedrock and `tend/ui` survive; rebuild happens in a fresh session from
  `docs/five-verbs.md`.
- (chartered) Brian, 2026-08-02, second breath: "also, delete old historical
  docs that might confuse us in the future" — ticket 06 carries the purge
  (plans/briefs/audits/handoffs/completed maps go; git is the archive; a
  surviving doc must describe the tree as it stands or the five-verbs law).
- Brian, 2026-08-02, on ticket 01 mid-cut: remote daemon capability is "something
  we need and we will re add as we continue, but is ok to delete for now" —
  proceed with the deletion; the re-add debt is recorded in
  `docs/five-verbs.md` (Deleted section). Session-level SSH execution stays
  bedrock either way.
- 01 resolved, 2026-08-02: homes are gone end to end (−8,021 lines, 898 bun /
  67 cargo, 0 fail, no shims). The knife's edge held where the ticket said it
  would — *session* SSH execution and its `over ssh` badge are bedrock and
  stayed — but the remote-host arm of attachments turned out to be a home
  feature wearing a PTY (it validated its host against `has_remote_home`) and
  went. The whole `scripts/devbox-*` kit went too: every file in it existed to
  provision or reach a home. Docs presenting homes as current are deleted;
  past-tense records that merely mention them (`HANDOFF.md`,
  `local-test-findings-2026-07-25.md`, `agent-boards-plan.md`,
  `context-tools-and-companions.md`, the example READMEs) now carry dangling
  references and are flagged for 06.

- 07 resolved, 2026-08-02: the tree is bedrock plus the UI (−64,450 lines this
  slice, −72,683 across the whole demolition; 554 tracked files → 144; 332 bun /
  67 cargo / 0 fail). `ui/` and `src-tauri/` stand whole — not one Rust line
  changed, and the only ui edit was a single test that drove the renderer with
  the board compiler it was losing. `src/` is four files: the stub sidecar
  (131 lines, 110 of them code) plus three that survive as `ui/`'s and Rust's
  own dependencies rather than as shims — `wire-vocabulary.ts`,
  `context-view-surface.ts`, `build-identity-cases.json`. The stub was verified
  by pushing the compiled binary's literal bytes through the renderer's real
  decoder, not by inspection. Two things to carry forward: the law's Bedrock
  list still names `scripts/install-context-types.ts`, which was deleted because
  its whole input is gone; and the bun-side ratchet that kept Effect out of
  `wire-vocabulary.ts` left with `src/**`'s tests, so nothing now stops an import
  landing there — the Rust mirror still pins the build id and the status table.
  `prototypes/` is the one purge item left standing: it is untracked, so git is
  not its archive and deleting it would be irreversible.

## Out of scope

- Building any part of the new SDK (fresh session, after 06).
- Installs / version bumps (0.1.7 stays on the machine untouched).
- The site (`tend/site`) beyond ticket 06's truth notes — it deploys only
  when Brian pushes.
