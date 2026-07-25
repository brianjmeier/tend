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

Rehearses the exact devbox test with your LOCAL codex (0.144.4) and a scratch
clone — never your working repo.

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

## 5. Daemon homes with a fake remote (optional, ~30 min, the deep one)

Federation over a real ssh tunnel without a devbox: the "remote" is your own
Mac via `ssh localhost`. Needs System Settings → Sharing → **Remote Login ON**
(turn it off after).

19. ☐ Ensure `ssh localhost true` works non-interactively (key auth).
20. ☐ Create the fake remote home root — same layout the devbox will use:
    `mkdir -p ~/.tend/contexts` then start a second daemon:
    `bun run src/daemon-sidecar.ts --socket-path ~/.tend/tend.sock
    --contexts-directory ~/.tend/contexts --repository-path "$HOME"
    --registry-path ~/.tend/session-registry.json` (leave it running).
21. ☐ Settings → Remote homes → add `localhost`, Save. *Status dot goes
    connected (tunnel up, probe joined). The canvas merges the second
    daemon's (empty) context list; local contexts unchanged.*
22. ☐ Drop a copy of codex-smoke into `~/.tend/contexts/` (repo param
    `/tmp/tend-smoke-michiadas`). *Context appears on the canvas carrying the
    `localhost` home badge.* Start its codex session: *terminal attaches
    THROUGH ssh (`ssh -t localhost … zellij attach`) — the full remote
    terminal path. Caveat: both daemons share one zellij namespace on a
    single machine; that's unique to this rehearsal, fine.*
23. ☐ Offline drill: Ctrl-C the second daemon. *Within ~30s the home goes
    unreachable; its contexts stay rendered behind the `unreachable` stamp,
    actions disabled, terminal attach shows the failure copy; local home
    unaffected.* Restart the daemon command: *home self-recovers (visibility-
    gated re-ensure); if a session flipped to requires-attention while down
    you'd get the "while you were away" note.*
24. ☐ Self-heal drill: with the tunnel alive, kill ONLY the daemon again and
    wait: *the shell's ensure loop issues the lock-guarded start-daemon over
    ssh — the daemon comes back without you touching anything.*
25. ☐ Cleanup: remove `localhost` from Remote homes (kills the tunnel), stop
    the daemon if still running, `rm -r ~/.tend`, Remote Login OFF.

## 6. What this plan cannot cover (devbox-only, later)

Provisioning's push-binary/detect-arch against real Linux, codex on the
devbox, cross-machine latency, lid-close-with-real-remote, and the uninstaller
— all in `devbox-test-plan.md` once you've run `gcloud auth login` and started
dev-brian.

Findings → tell Claude the step numbers; anything reproducible in the harness
gets fixed against the same state names.
