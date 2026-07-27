# Local test plan — daemon homes + boards (operator: Brian)

2026-07-25. Everything here runs on the Mac only; the devbox stays off. The
companion `devbox-test-plan.md` covers the remote half later. Work under test:
daemon homes phases 1–4+6 (`2460d49b…acbabd98`) and boards steps 1–3
(`c3c1483b…5a5fecb0`), all on local main, unpushed.

Conventions: every numbered item is a checkbox; ☐ expected result in italics.
If anything diverges, note the state name / step number — everything here is
reproducible.

## 0. Build + install the current app (required first)

The installed Tend.app predates ALL of this work.

1. ☐ `cd tend && bun run tauri:build` — note this now also cross-compiles two
   Linux daemons (first run downloads bun targets; needs network, adds a few
   minutes). *Build succeeds; `src-tauri/resources/` gains two
   `tend-daemon-*-linux-gnu` binaries.*
2. ☐ Install via the usual binary swap + `codesign --force --deep --sign -`
   (recipe in memory `tend-install-flow-and-ui-gotchas`), relaunch.
   *App opens; your existing contexts and sessions are untouched (zero remote
   homes configured ⇒ behavior is contractually byte-identical).*

## 1. Ten-minute regression smoke

3. ☐ Canvas loads; existing contexts render; session terminals open, type,
   resize; rename / move / archive still work. *No visual or behavioral drift.*
4. ☐ Settings: theme segmented toggle, both path fields autocomplete, Save.
   *Unchanged from before.*
5. ☐ Settings now shows a **Remote homes** section. Add a junk host
   (`dev box!!`) → *inline validation error, not saved.* Add `example-nope`
   (validly-shaped, nonexistent) and Save → *home appears with a status dot
   that goes unreachable; the app stays fully usable — a dead remote NEVER
   drags local down.* Remove it and Save. *Section empties; no residue
   (`ls "$HOME/Library/Application Support/"*tend*/homes/` — socket file for
   the removed host may linger as a dead file; harmless, note if present).*

## 2. Boards in the visual harness (no agents, 15 min)

`bun run dev`, then open `http://localhost:5173/visual.html?state=<name>`.
Check each in light AND dark (append `-dark` where the state exists):

6. ☐ `boards` / `boards-dark` — open the "Board vocabulary" session's
   artifacts; walk all seven documents. *Each landing vignette reproduced:
   diff (weighted 3:2 pin/notes row), plan (hand ticks, brick strike hugging
   the crossed text), review, infra, schema, mixed-voice, fleet board (two PR
   groups side by side, live chips with RUNNING / NEEDS YOU stamps, one dashed
   "gone" ghost, hand annotations).* Compare against `site/index.html` §03 —
   the vignettes are the acceptance set.
7. ☐ `boards-chips` — *call chip pulsing brick beside NEEDS YOU; quiet mono
   chip on the second session; no chip on the board-less third. Pulse stops
   under System Settings → Accessibility → Reduce Motion.*
8. ☐ `context-boards` — *board chip on the PR Medics context header (call
   state) and a quiet one on Release Crew; opening renders "Context board /
   Board · PR Medics" with live session-refs, group, ask buttons; while the
   surface is open the chip's call state is suppressed.*
9. ☐ `homes` — *remote-home contexts carry the host badge; the unreachable
   home shows retained contexts behind the hand-voice `unreachable` stamp
   with actions disabled.*

## 3. Session boards live, with a pi agent (the handwriting API end-to-end)

10. ☐ In the installed app, start any pi session and ask the agent to call its
    `board_update` tool, e.g.: "Use board_update to put a note ('trying the
    board'), a two-item plan (one done, one open), and an ask ('does this look
    right?') with one action on your board."
    *Session row grows the quiet `board` chip within a snapshot tick.*
11. ☐ Don't open anything: *chip flips to the brick call state (the ask).* Now
    open the session's terminal window: *call quiets — you're engaged.* Close
    it: *call returns.* Open the board via the chip: *artifact surface opens
    pre-selected to the board (no chooser), hand-voice note + plan, ask with
    its button.*
12. ☐ Click the ask's action button. *Button dispatches; the agent's stdin
    receives the `[Tend artifact interaction]` line (ask the agent what it
    got).* Have the agent update the board (tick the plan item): *board
    refreshes on revision bump; chip stays quiet while you're viewing.*

## 4. Context board + codex locally (devbox rehearsal, scoped)

Rehearses the devbox test with your LOCAL codex and a scratch clone — **never
your working repo**. That constraint is not a nicety: the context starts an
agent with a real subscription in whatever directory you point it at.

Most of what this section used to prove is now proven without you, against the
container in `devbox-container.md`: the context loading on a remote daemon, its
board carrying a live `session-ref`, the ask archiving sessions, the board
returning to its placeholder. **What is left here is the part a container cannot
have** — a real codex on your subscription, and your eyes on the canvas.

13. ☐ `git clone git@github.com:brianjmeier/michiadas.git /tmp/tend-smoke-michiadas`
14. ☐ Copy `examples/contexts/codex-smoke/` → `~/.config/tend/contexts/` and
    point its repo param at `/tmp/tend-smoke-michiadas` (README in the context
    shows the one line). *Context appears on the canvas with its board chip —
    the context authored a board from `setBoard` with zero sessions yet.*
15. ☐ Run its "Start codex session" action. *Terminal opens running codex in
    the scratch clone on your Codex subscription; the context board now shows
    a live session-ref for it (RUNNING stamp), clicking the ref opens the
    session window.*
16. ☐ Give codex a trivial task ("summarize README"). *Works; nothing outside
    /tmp/tend-smoke-michiadas is touched.*
17. ☐ Use the board's ask action ("all good — wrap up"). *Smoke sessions
    archive; refs on the board ghost to "archived".*
18. ☐ Cleanup: remove the context folder from `~/.config/tend/contexts/` and
    delete `/tmp/tend-smoke-michiadas`.

Steps 14, 15 and 17 are the ones worth your attention — they are the **rendering**
of things already verified as data. If the board chip, the RUNNING stamp or the
ghosting look wrong, that is new information; if the archive simply works, the
container already said so.

## 5. Daemon homes against a real remote

Two ways, and they cover different things. **Prefer the container**: it is a
real Linux host with a real sshd, it is unkind on purpose, and its outage is
scriptable. The `ssh localhost` variant survives only for what the container
cannot be — your own Mac, reached over macOS's sshd.

### 5a. The container (preferred, ~10 min, repeatable)

Full instructions in `devbox-container.md`; the short form:

19. ☐ `./scripts/devbox-container.sh up` then `./scripts/devbox-provision.sh provision`.
    *All seven stages report ok, ending in `verify-health ok {"status":"ready"}`.
    From a destroyed image the whole thing — build, provision, kit, checklist —
    is about a minute.*
20. ☐ Settings → Remote homes → add `tend-devbox-local`. *Status dot goes
    connected; the canvas merges the home's contexts.* This is the step the
    headless driver cannot do for you, and the reason to run this at all.
21. ☐ Install the kit against it (the `TEND_DEVBOX_*` invocation in
    `devbox-container.md`) and start a session from the context region.
    *Terminal attaches over ssh into the container's zellij; the session's
    agent status appears on its card, written by the session itself through
    the capability the home's daemon minted.*
22. ☐ Outage drill: `./scripts/devbox-container.sh pause`. *Within ~30s the home
    goes unreachable; its contexts stay rendered behind the `unreachable`
    stamp, actions disabled, terminal attach shows the failure copy; the local
    home is unaffected.* Then `unpause`: *the home self-recovers, the daemon is
    the same instance, the session is still alive with its status intact.*
23. ☐ Teardown with the scope check, which is the real assertion:
    `devbox-scope-check.sh capture` → `devbox-uninstall.sh` → `verify`.
    *`Uninstall PASS`, and `PASS: every protected path and every
    default-namespace session is untouched` — six live decoy sessions and every
    protected byte survived.*

Three traps, each of which cost a day when it was not written down: the image
pins **zellij 0.44.3** and an older one fails every session creation with
zellij's usage text; packing the repo from macOS needs `COPYFILE_DISABLE=1` or
AppleDouble files are collected as tests; and the emulated CPU has no AVX, so
Bun warns on every daemon start.

### 5b. `ssh localhost` (the Mac-to-Mac variant, ~30 min)

Only worth running for what 5a cannot be: macOS's own sshd, and a home whose
filesystem is APFS. Needs System Settings → Sharing → **Remote Login ON** (off
after). Both daemons share one zellij namespace on a single machine — unique to
this rehearsal, and fine.

24. ☐ `ssh localhost true` works non-interactively (key auth). Then
    `mkdir -p ~/.tend/contexts` and start a second daemon:
    `bun run src/daemon-sidecar.ts --socket-path ~/.tend/tend.sock
    --contexts-directory ~/.tend/contexts --repository-path "$HOME"
    --registry-path ~/.tend/session-registry.json` (leave it running).
25. ☐ Settings → Remote homes → add `localhost`, Save. *Status dot connected;
    the canvas merges the second daemon's context list.* Drop a copy of
    codex-smoke into `~/.tend/contexts/` pointed at `/tmp/tend-smoke-michiadas`
    and start its session. *Terminal attaches THROUGH ssh — the full remote
    terminal path.*
26. ☐ Self-heal drill: with the tunnel alive, kill ONLY the daemon. *The ensure
    loop issues the lock-guarded start-daemon over ssh and it comes back
    without you touching anything.*
27. ☐ Cleanup: remove `localhost` from Remote homes, stop the daemon, remove
    `~/.tend`, Remote Login OFF.

## 6. What no local run can cover (devbox-only)

Shorter than it was. The container now covers provisioning against real Linux,
`detect-arch` and `push-binary` against a real x86_64 box, the uninstaller
against real pre-existing state, and an outage the daemon recovers from.

What is genuinely left for `dev-brian`:

- **codex on the devbox** — its auth is a personal subscription and the kit
  never copies credentials, so the container runs a stub instead.
- **Cross-machine latency**, and one sleep/wake over the gcloud IAP
  `ProxyCommand` at its real RTT. The ensure loop's grace windows are tuned
  against that, not against a loopback socket, and `docker pause` cannot
  reproduce a proxy process restarting.
- **The box's own facts** — its sshd version and config, its zellij version,
  whether ~30 real sessions behave like six. The zellij version is exactly this
  class and it bit inside a day.

Findings → tell Claude the step numbers; anything reproducible in the harness
gets fixed against the same state names.
