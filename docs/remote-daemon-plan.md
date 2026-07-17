# Remote daemon residency ("daemon homes")

**Status: direction locked 2026-07-17 — Brian chose full remote residency over
tool-call forwarding.** The forwarding option (bridge the agent-capability
socket back to a local daemon) was rejected as not enough connectivity.

**Progress 2026-07-17:** all four decisions approved as recommended (direct
per-home bridges, ssh-ensure supervision, local daemon mandatory, `~/.tend/`
state root). Phases 1–4 implemented and committed (`2460d49b` homes model +
tunnels + federated canvas, `e8a1aa48` terminals over ssh, `980320a9`
provisioning + self-heal + settings UI, `69b362aa` offline polish). Detailed
briefs live in `remote-daemon-briefs.md` (incl. phase 6, a quality pass).
Phase 5 awaits live verification against dev-brian (box must be started).

## The promise

A context can live entirely on a remote machine: its daemon, registry,
sessions, Zellij panes, agent capability, journal, and boards all run there.
The laptop is a *viewer*. Close the lid and everything keeps running; reopen
it and the UI catches up. No relay hacks, no split-brain between where the
agent works and where Tend's state lives.

This retires the current `sessionExecution kind:"ssh"` model, where the daemon
stays local and only the session program travels — the design that strips
agent capability from remote programs and forced pr-medics into the
`@tend-status` stdout-marker relay.

## What exists today (verified 2026-07-17)

| Seam | Today | File |
| --- | --- | --- |
| UI ↔ daemon | Rust shell bridges webview HTTP to one unix socket (path-allowlisted) | `src-tauri/src/uds.rs` |
| Daemon lifecycle | Shell health-probes the socket (`protocol_version` + `daemon_instance_id`), respawns sidecar with 4 flags on failure, startup grace window | `src-tauri/src/daemon.rs`, `src/daemon-sidecar.ts` |
| Daemon state | `--registry-path`, `--contexts-directory` — all machine-local | `src/daemon-sidecar.ts` |
| Terminals | Shell owns PTYs running local `zellij attach`, `ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-{uid}` | `src-tauri/src/attachment.rs` |
| Agent capability | `TEND_AGENT_CAPABILITY_FILE` → `{socketPath, token}` → Bearer over the daemon's own socket | `src/agent-bridge.ts` |
| Distribution | `scripts/build-sidecar.ts` compiles a Bun single-file binary per target | `src-tauri/binaries/` |
| Prior art | Old vanilla-era `tend_provision.rs` pushed a CLI to remotes via base64-over-ssh with a node-version gate (removed with that generation, pattern proven on dev-brian) | git history |

Key observation: **every seam already speaks "a socket path" or "a command to
spawn"**. Nothing in the daemon knows or cares what machine it is on. Remote
residency is a shell/UI federation feature, not a daemon rewrite.

## Target architecture

Introduce **daemon homes**. A home is one daemon the shell is connected to:

- `local` — today's sidecar, unchanged, always present (default home).
- `ssh:<host>` — a daemon running on an SSH host from the user's config,
  reached through a forwarded unix socket.

The shell holds one bridge per home. The daemon codebase stays strictly
single-machine — no daemon-to-daemon protocol, no proxying. Federation lives
in the shell (N sockets) and the UI (merged canvas, home affiliation on each
context).

### Per-seam changes

1. **Transport.** For a remote home the shell maintains
   `autossh -N -L /tmp/tend-home-<host>.sock:<remote>/tend.sock <host>`
   and points a second `uds.rs` bridge at the local end. OpenSSH forwards
   unix sockets natively; `StreamLocalBindUnlink yes` handles stale socket
   files. The bridge code itself does not change.

2. **Lifecycle.** Extend the `daemon.rs` ensure loop per home: probe the
   forwarded socket exactly as today; on failure, distinguish *tunnel down*
   (restart autossh) from *daemon down* (one-shot
   `ssh <host> 'setsid ~/.local/bin/tend-daemon --socket-path … >log 2>&1 &'`
   guarded by the existing `<socket>.lock` pid convention). Same
   `STARTUP_GRACE`, same health-identity check.

3. **Distribution.** `build-sidecar.ts` gains `--target bun-linux-x64`
   (and arm64). A "Set up remote daemon" action pushes the binary +
   creates `~/.tend/{contexts,registry}` — the old `tend_provision.rs`
   base64-pipe recipe, resurrected for the new binary.
   `/v1/health`'s `protocol_version` is the compatibility gate; on mismatch
   the shell re-pushes the binary and restarts the remote daemon.

4. **Terminals.** `attachment.rs` keys the PTY command on the session's home:
   local homes run `zellij attach` as today; remote homes run
   `ssh -t <host> env ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid> zellij attach …`.
   The Zellij session itself is native to the remote — it survives the laptop
   because nothing about it ever lived locally.

5. **Agent capability.** Nothing to build — on a remote home the daemon and
   the agent share a machine, so the existing capability file just works.
   Remote agents get the *full* agent API: set-status, artifacts, boards,
   attention. This resolves agent-boards-plan decision #3 ("remote authoring")
   for remote homes: no relay, no forwarding — the question dissolves.

6. **UI model.** `CanvasContext` gains a home affiliation (supersedes the
   cosmetic `execution: {kind:"ssh"}` badge from the convergence pass — same
   visual slot, now load-bearing). Tunnel down ⇒ the home's contexts get an
   `unreachable` stamp (hand-voice, like `needs you`); sessions are *not*
   assumed dead. On reconnect the shell resubscribes the canvas stream and the
   UI reconciles. Context Builder for a remote home runs *on that home* (it
   writes into that daemon's contexts directory).

### What laptop-sleep looks like when this ships

Agent works on the devbox under a devbox-native daemon. Lid closes: autossh
dies, UI is gone — daemon, Zellij, journal, boards all keep going. Lid opens:
ensure-loop re-establishes the tunnel, probes health, resubscribes; the board
shows everything that happened while you were away, including attention calls
raised in the interim.

## Phases

1. **Daemon-home model + remote connect.** Home registry in settings; second
   bridge; ensure-loop over a *manually* started remote daemon (bun run from a
   checkout on dev-brian). Proves transport + reconnect + UI merge.
2. **Terminals over ssh.** `attachment.rs` home-keyed spawn. Proves the full
   interactive loop (type into a remote pane from the app).
3. **Provisioning + supervision.** Cross-compiled binary push, "Set up remote
   daemon" flow, version-mismatch re-push, daemon-down respawn over ssh.
4. **Offline polish.** Unreachable stamps, reconnect reconciliation,
   attention-while-away surfacing.
5. **Retire `kind:"ssh"`.** Migrate pr-medics to be a plain context on the
   devbox home (delete the relay); deprecate `sessionExecution` ssh in the
   context-builder prompt.

## Decisions for Brian

1. **Hub vs direct.** Recommended: shell connects to each home directly
   (N bridges). Alternative — local daemon proxies remotes — keeps one socket
   but drags federation into the daemon and makes the local daemon a single
   point of failure for exactly the machine you want to be able to close.
2. **Supervision on the remote.** Recommended: ssh-ensure (shell respawns via
   one-shot ssh, reusing today's lock/grace logic). Alternative: systemd user
   unit — more robust to remote reboots, but adds a provisioning surface;
   fine as a later hardening step.
3. **Is the local daemon still mandatory?** Recommended: yes — it stays the
   default home and the zero-config path. Remote-only Tend is not a goal.
4. **State root on the remote.** Recommended: `~/.tend/` (contexts, registry,
   socket, logs) — one obvious directory to back up or wipe.
