# Tend handoff — 2026-07-26

Updated after the board-sidebar arc. `/Applications/Tend.app` is installed at
HEAD (backup `Tend.app.bak-20260726-1711`) and running. Gates at close:
**598 bun / 87 cargo / 0 fail**, typechecks clean. Run everything from
`tend/`, never the repo root.

**Start the next session as an orchestrator (Brian, 2026-07-26).** The rest of
this queue is meant to be spread across subagents so it can move at once —
Brian's call, and he wants that orchestration to begin in a *fresh* session
rather than trailing the end of the implementation one. Subagents are
authorized for it; the session default of no-subagents is lifted for this
work. Per `fable-opus-implementer-strat`: Opus implements, Fable reviews and
consults on the hard design calls. Give independent workstreams their own git
worktree and integrate as they land.

Sensible first fan-out, all three independent enough to run at once (the
middle two both touch `src/runtime.ts`, so keep them in separate worktrees and
expect to merge by hand):

1. **P1 pi glue** — `examples/profiles/pi-personal-subscription/`. The daemon
   half is shipped; see item 2 below for the one wrinkle.
2. **F5 arrival intake** — queue item 6 below.
3. **P2 `toolkit.companion`** — queue item 3 below. The largest of the three;
   `~/.pi/agent/extensions/permission-bash.ts` is the reference implementation
   to crib from.

Previous handoff (2026-07-17, daemon homes) is superseded; its only open item
— the devbox-gated phase 5 — is queue item 8 below, and the rest lives in
`git log HANDOFF.md` and memory.

Load memories `tend-companion-primitives`, `tend-context-ui-decisions`,
`tend-zellij-input-gotcha`, `tend-board-api` before starting.

## The ordered queue

Work top to bottom unless Brian reorders.

### 1. Board sidebar in the session window  — DONE

Shipped `c6198829` (column + reveal rule), `028fe7fe` (resizable splitter),
`b19b2c35` (folded the session's artifacts in; the Session Artifacts window is
retired). **SIGNED OFF by Brian 2026-07-26** — he reviewed all nine captures
(`docs/ui-audit-2026-07-26-board-sidebar/`, light and dark) and the installed
app, and said "all this and the images look good". The design is settled; do
not reopen it. The two items still listed under "Open for Brian" in that
README (the ~16px overhang where a wide generic artifact meets a narrow
column, and width persisting for the session only) were not objected to —
treat them as accepted, not as blockers.

Reveal rule, Brian's call, do not relitigate: a window that *arrives* onto
already-written work reveals only when the board is calling (unanswered
`ask`); any write while the window is open reveals; dismissing holds until the
next write.

### 2. P1 — context tool injection (task #9)  ← NEXT, half done

`docs/context-tools-and-companions.md` slice 1. **Daemon half shipped**
(`f100bf42`): `GET /v1/agent/contexts/:id/commands`, capability-authed, scoped
to the caller's own context, `runtime.listContextCommands`, covered in
`src/daemon.test.ts`. No uds allowlist line was needed — agent routes never
pass through the shell's allowlist.

**Remaining: the pi glue.** `examples/profiles/pi-personal-subscription/` —
add `listContextCommands` to `wire-client.ts` and register each discovered
command as a tool at session start in `pi-extension.ts`. The one wrinkle: the
extension does not know its own context id, so it must read it from
`tend_inspect`'s snapshot first (or the route gains a caller-implicit form —
author's call). Watch `pi-extension.test.ts` and the `board-parity.test.ts`
ratchet.

### 3. P2 — toolkit.companion (task #10)

Slice 2 of the same doc, unstarted. Persistence = conversation persistence
(spawn per consult, resume one session file — the warm-cache trick from
Brian's `~/.pi/agent/extensions/permission-bash.ts`, the reference
implementation). Blocking `consult()` + fire-and-forget `dispatch()` on one
serial queue (Brian: "both, author's choice"); bounded transcript 20k chars /
60 entries; runner/model per context; companion capability scoped to the
parent session; home-routed; cleanup on archive; invisible in the UI until a
consult fails (Brian's call). Fold the structured interaction-delivery rail in
here — see known-ugly below.

### 4. Board Agent pattern package

Base prompt + skills + an example context wiring a per-session board companion
(only the companion holds native board tools — convention, never enforced).
Watcher pattern documented for cross-session awareness.

### 5. Context Builder guidance

Teach Context Builder the pattern using the shipped skills. It guides; it
never improvises base prompts. Content work, deliberately last of this arc.

### 6. F5 — arrival intake (task #7) — Brian asked for this alongside P1/P2

`docs/context-ui-proposal.md` P3, decisions closed in §8: hook before commit
(a context MAY refuse an arrival), floating intake panel BEFORE the move
(cancel = nothing happened anywhere), per-move ephemeral answers. Brian
sequences this against the queue above whenever he wants it.

### 7. Remaining local test plan

`docs/local-test-plan.md` §4 (codex rehearsal on a scratch clone — never the
working repo) and §5 (fake-remote drill via ssh localhost, optional). §§0–3
are done across three passes; findings and fixes are
`docs/local-test-findings-2026-07-25.md` (F1–F18, all closed).

### 8. Devbox arc (gated on Brian: `gcloud auth login` + start dev-brian)

`docs/devbox-test-plan.md` runbook → daemon-homes phase 5 (retire
`kind:"ssh"`, migrate pr-medics off the `@tend-status` relay, deprecate it in
the context-builder prompt) → board step 4 (pr-medics fleet board via
board_update). The scope contract in the plan is binding; the uninstaller is
the off switch.

### 9. Simplification phase (task #13)

Brian 2026-07-26: run Fable + Opus subagents over `/simplify` and the
`improve-codebase-architecture` skill — **the agents pick the modules and
seams, not Brian and not the lead.** He authorized subagents explicitly for
this phase. Run it once the feature arc above is at rest.

## Known-ugly, deliberate

- Interactions arrive in the transcript as a raw `[Tend artifact interaction]
  {…}` line typed into the composer. Delivery is now RELIABLE
  (pane-addressed) but the presentation is a hack; the structured rail belongs
  to P2 — don't build it twice.
- An action with no label and no authoring button renders nowhere (documented
  in the context-ui-proposal amendments; add a dev-mode warning if it bites).
- Live-config drift: `~/.config/tend/{contexts,profiles}` are copies of
  `examples/` and drifted twice this session (bit the Workers migration AND
  the pi board test). Synced as of now. Decide eventually: symlinks, or a
  deliberate copy-step in the docs.

## Gotchas that cost real time this session (memories exist for all)

- **zellij silently drops unaddressed input on unwatched sessions** (exit 0!).
  `sendInput` is pane-addressed now (`0d806f77`); never trust an unaddressed
  write. `list-panes` works detached.
- `zellij attach <id> options --mouse-mode <ANY value>` disables mouse
  reporting (0.44.3). No attach-time flag = reporting on = wheel scrolls the
  transcript. A layout-file `mouse_mode` never reaches attach clients.
  Selection is Option+drag (macOptionClickForcesSelection), then Cmd+C.
- The daemon outlives the GUI and the shell adopts any protocol-v1 daemon:
  TERM the old daemon at every install or new routes are silently missing.
  Install = full-bundle swap (`bun run tauri:build` → mv old to .bak →
  cp -R bundle → codesign --verify).
- Full `bun test` normally runs ~7s; a 30-minute run with stray failures is a
  poisoned run (contention) — re-run before believing it.
- The pi profile carries a structural copy of the board compiler (profiles
  can't import the tend package); `board-parity.test.ts` is the ratchet that
  keeps the copies identical.

## Commit trail this session (local main, nothing pushed)

`cf0272d7` wheel-scroll fix → `3fe9eae9` UI batch (edge resize, settings
rework, canvas polish) → `dfbbaa72` findings + context-UI design docs →
`7f026f91` slice 1 (action payloads + presentation components) → `b49c635a`
agent-drawn CTAs → `d838f9c3` board authoring validation + interactive plans →
`0485adc4` + `043cc20e` companion-primitives design + closed decisions →
`0d806f77` pane-addressed input delivery → `cc3b8e4a` third-pass findings →
`c6198829` board sidebar → `028fe7fe` resizable splitter → `b19b2c35` artifacts
folded in / artifacts window retired → `f100bf42` context-command discovery.
