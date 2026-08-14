# Views build — handoff for a fresh session

*Written 2026-08-13 by the session that ran the density/views design
round with Brian. You are planning and building the views redesign WITH
Brian — the plan is yours to make together; nothing below prescribes it.
The decided direction is `tend/docs/views.md`; the living mockup is
`tend/tmp/proposals/views.html` (open it in a browser first — the flow
is the point). Brian vetoes everything.*

## State of the world

- Installed app: **0.1.12** (`/Applications/Tend.app`; 0.1.8–0.1.11
  parked as `.bak.app` beside it). Daemon announces its build id on
  `/v1/health`; renderer refuses skew.
- Repo: `tend/` on local `main`, **nothing pushed**. Recent relevant
  commits: kit/canvas round (`e2463845`, `4c9c7b9c`), settings cleanup
  (`e9478608`), density+views mockups (`40fc7a6d`…`216c4962`).
- Dirty files in the tree that are NOT yours and NOT committable by you:
  four orphaned test-hygiene edits (`src/daemon-channel-client.test.ts`
  buildId fixtures; `examples/**/tend.view.test.tsx` + `examples/ui/
  pull-request-stack.test.tsx` tend-fire rename) plus Brian's own
  registro/board dirt and `stash@{0}` (never pop). Commit only what you
  touched, and tell agents **not to stage** — a `git add` by a helper
  once swept strangers into a commit.
- Brian's userland (the five contexts) lives in
  `~/dev/ai-sharing/brian-setup/tend`, symlinked into
  `~/.config/tend/contexts`. It is downstream of the kit: don't break
  `tend/ui`'s exported names.

## Where the code is

- Renderer shell: `tend/ui/src/App.tsx` — regions, collapse, drag,
  search, settings, reload presentation. The views work restructures its
  layout; read it whole before cutting.
- Kit (one owned file, copied into contexts): `tend/ui/src/tend-ui.tsx`
  + `tend/ui/src/styles.css`. Support modules the shell may import but
  the kit may NOT: `fold.ts`, `card-order.ts`, `canvas-preferences.ts`,
  `external-links.ts`.
- Export pins: `tend/src/context-view-surface.ts` — every kit export ⇄
  `CONTEXT_VIEW_MODULES`, ratcheted both directions. New view components
  join the pin or the suite fails.
- Authored-view host: `tend/ui/src/RegionView.tsx` (bundle fetch,
  RegionProps, dispatch, presentation-settled handshake).
- Canvas prefs: ONE localStorage doc, key `tend.canvas`
  (`canvas-preferences.ts`) — appearance, collapsed, orders; sidebar
  folder state belongs there too, pruned against live context ids.
- Attention: `attentionToneOf` in the kit — the fires rule. Reuse it;
  do not invent a second attention path.

## Laws and gotchas (violating these has burned sessions before)

1. `tend/src/daemon-sidecar.test.ts` has ONE intentionally RED test
   (SIGTERM). It belongs to another session's paused goal. **Never fix
   it, never skip it, never fold it in.** The suite baseline is
   "1 fail" and that is green.
2. Never run `bun run tauri:dev`.
3. The kit travels as one file: `tend-ui.tsx` cannot import renderer
   internals. Shared logic goes in a support module the *shell* imports,
   with the kit keeping a documented inline copy if it needs the logic.
4. Two voices: only agent-authored text is `--hand`. No handwritten
   chrome.
5. bun-test poisoning: one hung test poisons later files. Extension
   tests must not clone real workspaces.
6. Version bump ritual: `src-tauri/tauri.conf.json` + `Cargo.toml` +
   `TEND_BUILD_ID` in `src/wire-vocabulary.ts` move together —
   `src/wire-contracts.test.ts` pins them. Bump to 0.1.13 for the
   install.
7. Install ritual: `bun run tauri:build`; osascript-quit Tend; **TERM
   the surviving `tend-daemon`** (stale-daemon adoption hazard); `mv`
   old app → `Tend-0.1.12.bak.app`; `cp -R` the bundle; `open`. The
   devbox daemon reprovisions itself on version mismatch.
8. **Brian's install gate**: before any reinstall — a simplify pass,
   your own review, and a Codex CLI review
   (`codex review --commit <sha>`), all clean. No exceptions he didn't
   grant.
9. Gates: `bun test` from `tend/` (expect 1 intentional RED only),
   `cargo test` in `src-tauri/` (76+), `bun run check-types` (three
   tsconfigs), and the templates ratchet
   (`examples/contexts/templates.test.ts`) which also sweeps
   `examples/ui`. Brian's personal suite
   (`cd ~/dev/ai-sharing/brian-setup/tend && bun test`) must stay green
   too.

## When you are done

Update the memory file
(`~/.claude/projects/-Users-brianmeier-dev-michiadas/memory/`) — there
is a `tend-views-redesign` entry expecting completion notes — and leave
Brian a round of live-feedback room: the last two installs each got a
feedback round within the hour.
