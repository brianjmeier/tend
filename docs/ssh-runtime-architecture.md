# SSH Runtime Architecture

How the Contexts app decides *where* a command runs and *how* a session stays
alive. This supersedes the v0.1 model (per-handler `if ssh_target` branches +
duplicated ssh helpers, and the Browser Bridge SSH port tunnels).

## Two orthogonal axes

A command is the composition of two independent choices, each injected once:

```
Runtime = Transport  ×  Mux

Transport   Local                       Ssh(master)
            run the binary directly     run it over a multiplexed ssh master

Mux         Tmux (default)              Zellij (opt-in, per profile)
            host the Pi process in a durable multiplexer session
```

- **Transport** (`src-tauri/src/tend_transport.rs`) — `Profile` is resolved
  once from the request (`resolve_profile`); a `Transport` (`LocalTransport` /
  `SshTransport`) turns a transport-agnostic `ExecSpec` into the concrete
  `ExecPlan` to spawn. Handlers depend on the trait, never on `if ssh`.
- **Mux** (`src-tauri/src/tend_mux.rs`) — a `Mux` (`Tmux` / `Zellij`) builds
  the create/attach/probe/kill commands for a durable session. The terminal uses
  `attach_or_create` (tmux `new-session -A`): attach if the session exists, else
  create it running Pi and attach — durable reattach and first-start in one
  idempotent command.

Entering a remote session is therefore just
`SshTransport.plan( Tmux.attach_or_create(name, cwd, "pi", args) )`. No site
re-derives transport or mux.

## Single connection, multiplexed

Every ssh invocation to a target carries `-o ControlPath=<app socket>
-o ControlMaster=auto -o ControlPersist=60`, plus keepalive
(`ServerAliveInterval`/`ServerAliveCountMax`) and `ConnectTimeout`. So the first
command opens one authenticated master and the board poll, file reads, uploads,
and the long-lived interactive terminal all ride it — no re-auth per command.

Selecting a remote profile runs a fail-fast probe (`ssh … target true`,
`contexts_ssh_connect`); its stderr is mapped by `classify_ssh_error` to a clear
reason (host key changed, auth failed, unreachable) shown in the status pill,
and a successful probe leaves the master warm for the board load.

> autossh is not used: it only ever supervised the removed port tunnels;
> connection liveness is now `ControlPersist` + `ServerAliveInterval`, and the
> app re-probes on the next action.

### One-shot reconnect (bounded, in Rust)

A multiplexed master can die between actions — a network drop, a closed lid, a
slept laptop. The next one-shot then fails not with an auth/connect error but a
*transport* error (`mux_client_request_session: session open refused`, a broken
pipe, a reset, a stale control socket). `classify_ssh_error` maps those to a new
code **`SSH_DISCONNECTED`** ("Remote connection lost."), and one-shot exec paths
wrap the command in `run_recovered` (`tend_transport.rs`):

1. Run the command once.
2. On failure, classify the stderr. If the transport is remote **and** the code
   is *reconnectable* (`is_reconnectable`), attempt recovery — otherwise hand the
   failure straight back under the caller's own code (no regression for local or
   business errors).
3. Recovery is exactly: `ssh -O exit` (best-effort teardown of the stale socket)
   → the connectivity probe (`ssh … target true`, re-establishes the master,
   bounded by `ConnectTimeout`) → **one** retry of the original command.
4. If the probe fails, or the retry still drops, the classified `SSH_*` code
   (with the original failing stderr preserved) is returned so the renderer can
   surface a reconnecting state.

The **reconnectable set** is `SSH_DISCONNECTED`, `SSH_UNREACHABLE`, and
`SSH_CONNECT_FAILED`. Auth/host-key/unknown-host errors (`SSH_AUTH`,
`SSH_HOST_KEY`, `SSH_UNKNOWN_HOST`) are **never** auto-retried: a retry can't fix
them and hammering the host is harmful. The retry budget is exactly one — no
loops, no backoff — so a genuinely-down host fails fast.

Wired at the two one-shot call sites: the remote board load
(`load_remote_context_board_state`, `tend_state.rs`) and the shared
`tend`-JSON runner behind session move / monitor runtime
(`run_tend_json_command`, `tend_workspace.rs`).

The **interactive terminal path is unchanged**: it does not use this wrapper. Its
resilience is the mux (tmux/zellij) survivability plus attach/reattach described
below — Pi keeps running on the host across a dropped connection, and reopening
the terminal reattaches. Reconnect there is "reattach", not "retry the command".

The renderer is expected to surface **`SSH_DISCONNECTED`** as a reconnecting
state (a frontend agent wires that separately); the frontend mirrors the same
reconnectable set of code strings.

## Durable sessions via a multiplexer

The v0.1 remote terminal ran `ssh -tt … pi …`, tying Pi's lifetime to the SSH
connection: a sleep/blip/closed lid sent SIGHUP and Pi died, making
"detach/reattach" a fiction. Now Pi runs **inside** tmux/zellij on the host;
the connection only *attaches*. Dropping it leaves Pi running; reopening
reattaches. Local sessions use a mux too, so they survive an app restart. The
mux is chosen per profile (it depends on what the devbox has installed) — tmux
by default, zellij opt-in from the Add-SSH modal.

## Security boundary (unchanged, now centralized)

- ssh targets must be a plain host / `user@host` (no leading `-`, no newlines).
- `sshOptions` are allowlisted to a fixed set
  (`ConnectTimeout`/`ServerAlive*`/`ExitOnForwardFailure`/`StrictHostKeyChecking`);
  arbitrary options (e.g. `ProxyCommand`) are rejected.
- state/workspace paths reject parent traversal; remote file reads keep their
  `test ! -L` symlink guards and no-clobber checks inside the shell snippet.
- All of the above lived in six near-identical per-module copies in v0.1; they
  now live once, in `contexts_transport`. The board's `sshOptions` reader used to
  only see the flat shape — going through one resolver fixed that.

## Session lifecycle

The `Mux` trait is exactly the two operations the terminal needs:

- **open / reopen** — `attach_or_create`: attaching a terminal reattaches to the
  durable session (or starts it the first time).
- **close** — `kill`: the close button is *true teardown* — it kills the mux
  session so Pi actually stops. Detach ("Back to board") drops only the PTY and
  leaves the session running. Close is best-effort over the same transport, so a
  closed session is reclaimed even if the connection is already down.

## Tradeoffs / follow-ups

- zellij has no atomic attach-or-create-with-command, so its `attach_or_create`
  composes `attach --create-background` + `run`; assumes a modern zellij
  (>= 0.40). tmux is the trodden path.
