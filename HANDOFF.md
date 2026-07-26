# Tend handoff — 2026-07-26

Session ended after the live board test went green end-to-end. Working tree
clean at `cc3b8e4a`; installed `/Applications/Tend.app` matches HEAD (latest
backup: `Tend.app.bak-20260726-1300`). Gates at close: **595 bun / 87 cargo /
0 fail**, typechecks clean. Run everything from `tend/`, never the repo root.

Previous handoff (2026-07-17, daemon homes) is superseded; its only open item
— the devbox-gated phase 5 — is queue item 8 below, and the rest lives in
`git log HANDOFF.md` and memory.

Load memories `tend-companion-primitives`, `tend-context-ui-decisions`,
`tend-zellij-input-gotcha`, `tend-board-api` before starting.

## The ordered queue

Work top to bottom unless Brian reorders.

### 1. Board sidebar in the session window  ← NEXT (task #11)

Brian: "if the agent writes on the board, the board should slide from the side
of the maximized window so I can see it directly without having to switch...
a sidebar attached to the window of the agent instead of having a general
board."

Design calls already made with him (do not re-ask):
- **Reveal on write**: a board revision bump while the window is open slides
  the sidebar in. Dismissing keeps it closed **until the next write**.
- **Both window states, width permitting**: maximized always; floating only
  when wide enough for terminal + board, else a board toggle in the titlebar
  pulses instead of auto-revealing.
- **Same renderer, same rails**: ArtifactRenderer + the session-artifact
  interaction dispatch (now reliable — see gotchas). No second board
  implementation. Third mount point; the canvas chip and artifact surface stay.

Implementation notes: SessionAttachmentWindow/AttachmentWindowManager get the
board column (grid `minmax(0,1fr) auto`); the board document fetch +
(sessionId, revision) cache already exist in App for the artifact surface —
thread, don't duplicate; window-open suppression already covers engagement;
the terminal must re-fit on sidebar open/close; motion uses existing tokens
and honors reduced-motion. Strat: Opus builds structure/wiring, Fable does the
motion/design pass + harness captures (light AND dark) for Brian's sign-off —
he has rejected an unseen design on this exact surface once already.

### 2. P1 — context tool injection (task #9)

`docs/context-tools-and-companions.md` slice 1. Add
`GET /v1/agent/contexts/:id/commands` (capability-authed discovery; the invoke
route exists at daemon-host.ts ~326; caller session identity already threaded)
+ one uds allowlist line + the pi profile registering discovered commands as
tools at session start. Smallest slice; unlocks user preset kits as plain
context commands.

### 3. P2 — toolkit.companion (task #10)

Slice 2 of the same doc. Persistence = conversation persistence (spawn per
consult, resume one session file — the warm-cache trick from Brian's
`~/.pi/agent/extensions/permission-bash.ts`, the reference implementation).
Blocking `consult()` + fire-and-forget `dispatch()` on one serial queue
(Brian: "both, author's choice"); bounded transcript 20k chars / 60 entries;
runner/model per context; companion capability scoped to the parent session;
home-routed; cleanup on archive; invisible in the UI until a consult fails
(Brian's call). Fold the structured interaction-delivery rail in here — see
known-ugly below.

### 4. Board Agent pattern package

Base prompt + skills + an example context wiring a per-session board companion
(only the companion holds native board tools — convention, never enforced).
Watcher pattern documented for cross-session awareness.

### 5. Context Builder guidance

Teach Context Builder the pattern using the shipped skills. It guides; it
never improvises base prompts. Content work, deliberately last of this arc.

### 6. F5 — arrival intake (task #7)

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
`0d806f77` pane-addressed input delivery → `cc3b8e4a` third-pass findings.
