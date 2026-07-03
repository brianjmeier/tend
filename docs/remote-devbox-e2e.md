# Remote Devbox E2E Smoke

This is the reproducible smoke run for proving the local Contexts app against a
real remote Pi runtime on the devbox. It is manual by design: the harness
generates a run sheet and validates the operator config, but the pass/fail proof
comes from screenshots, terminal output, remote commands, and the app state seen
on the actual devbox.

## Scope

The smoke covers the prod-readiness workstream 3 path:

- board load from remote Pi context state
- manual Working Context start on a selected branch
- enter, detach, and reattach without killing the Pi session (Pi runs inside a
  tmux/zellij session, so a dropped connection or app restart leaves it running)
- drag/drop local file upload into the remote workspace and sending refs
- remote workspace file list, file preview, and diff preview

## Inputs

Set these before generating a run sheet:

```bash
export TEND_SMOKE_TARGET=dev-brian
export TEND_SMOKE_REMOTE_STATE_DIR='~/.pi/tend'
export TEND_SMOKE_REPO_URL='git@github.com:OWNER/REPO.git'
export TEND_SMOKE_BRANCH=main
export TEND_SMOKE_LOCAL_FILE=/absolute/path/to/a/small-test-file.txt
```

`dev-brian` is the current SSH alias on Brian's machine. Replace it if the
devbox host changes.

## Generate The Run Sheet

```bash
node scripts/smoke-remote-devbox.mjs --strict --write
```

The default evidence directory is under `/tmp/tend-remote-devbox-e2e/`.
Use `--evidence-dir <path>` to choose a stable location, and use `--json` when a
future automation wants the structured checklist.

Set the board/terminal transport with the in-app profile selector: click
`+ Add remote…`, pick a host from `~/.ssh/config` or enter the ssh target (e.g.
`dev-brian`) and remote state dir (`~/.pi/tend`) manually, optionally tick
"Use zellij for sessions" (default tmux), then Save. Selecting the profile runs
a connection probe and the status pill shows the result. It persists across
reloads and local is the default.

The remaining knobs without an in-app UI (working repo URL, review base ref) are
still set in the Tauri devtools console for now — paste before pressing Refresh:

```js
window.TEND_WORKING_REPO_URL = "git@github.com:OWNER/REPO.git";
window.TEND_REVIEW_BASE_REF = "origin/main";
```

## Connection Prerun

Before opening the app, prove non-interactive SSH can see the same Contexts CLI
that Tauri will use:

```bash
ssh dev-brian 'export PATH="$HOME/.local/bin:$PATH"; command -v contexts && PI_TEND_HOME="$HOME/.pi/tend" contexts board --json'
```

On June 17, 2026 this returned board JSON with three contexts and three sessions.

## Evidence Checklist

### Board Load

- The local app starts with `npm run app:dev`.
- After injecting the remote transport snippet and pressing Refresh, the board
  shows contexts and sessions from the devbox.
- Evidence: screenshot or agent-browser snapshot, plus remote
  `PATH="$HOME/.local/bin:$PATH" PI_TEND_HOME=~/.pi/tend contexts board
  --json` output with matching context/session counts.

### Working Context Start

- The New Run branch is set to the intended branch, usually `main`.
- Clicking Start creates or reuses a Working Context session and focuses it.
- Evidence: focused-session UI shows Working Context, selected branch, and a
  remote workspace path that exists on the devbox.
- Evidence: `git -C <session.workspacePath> remote get-url origin` matches
  `TEND_SMOKE_REPO_URL`.

### Detach And Reattach

- Terminal attach produces output (Pi running inside the remote tmux/zellij
  session).
- Back to board returns to the board while the session card remains visible.
- Reopening the same session reattaches to the same mux session and shows
  scrollback / live output, proving detach did not close the Pi process.
- Stronger durability check: with a session attached, drop the connection
  (e.g. `ssh dev-brian 'pkill -f "ssh.*ControlMaster"'` or toggle wifi), reopen,
  and confirm the same Pi process is still there — `ssh dev-brian 'tmux ls'` (or
  `zellij list-sessions`) lists the session.

### Upload And Send Refs

- Drag a small local test file onto the focused session.
- The upload tray shows an inert workspace-relative path under `uploads/`.
- Send refs writes that relative file reference into the Pi session terminal.
- Evidence: remote workspace contains the uploaded file and the terminal
  transcript includes the reference.

### Remote Files And Diff Preview

- Workspace Files refresh lists remote workspace files.
- Opening a text file shows File Preview content and byte metadata.
- Changes refresh shows file totals and a diff hash for the remote workspace.
- Evidence: screenshot or snapshot of both panels, plus remote `git status
  --short` or `git diff --stat HEAD`.

### Connection Reuse

- Selecting the remote profile shows a connected status pill (the probe).
- A bad host key / auth / unreachable host shows a clear reason instead of a
  generic failure.
- Subsequent actions (board poll, file reads, terminal) reuse one ssh master:
  `ssh dev-brian 'ls ${TMPDIR:-/tmp}/pi-contexts-ssh/'` shows a single control
  socket, and only the first action prompts for auth.

## What This Does Not Prove Without The Devbox

- SSH auth, host aliases, ProxyCommand behavior, and remote shell profile
  assumptions.
- Actual remote Pi runtime version and global `contexts` command availability.
- That tmux/zellij is installed on the devbox and that session durability holds
  across real laptop sleep / network drops.
- Remote filesystem permissions and workspace cleanup behavior.
