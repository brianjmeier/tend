# Devbox test plan — remote daemon homes + board API

Live-test the remote-daemon residency and the board API on Brian's devbox (ssh
alias `dev-brian`) under a strict, reversible scope contract. The kit is three
files plus one example context:

- `examples/contexts/codex-smoke/` — the tiny test context (copied to the home)
- `scripts/devbox-test-setup.sh` — provisions the test clone, codex, the context
- `scripts/devbox-uninstall.sh` — the off switch
- this plan

## The scope contract (law)

Everything Tend adds on the devbox lives in exactly three places:

1. `~/.tend/` (state root: `bin/`, `contexts/`, `state/`, logs, socket, lock,
   registry — INCLUDING the test repo clone at `~/.tend/state/codex-smoke/repo`
   (the context's own state directory) and any codex binary at
   `~/.tend/bin/codex`),
2. the zellij namespace `/tmp/tend-zellij-$(id -u)` (sessions created by the
   tend daemon only),
3. at most one running daemon process (started from `~/.tend/bin/tend-daemon`)
   plus its zellij session processes.

NEVER touched: `~/beehive` (Theo clone), `~/.pi` (old-generation tend state),
`~/.local/bin` (pre-existing zellij + old CLIs — we USE zellij from there, never
modify), the default zellij namespace (~30 live sessions exist), dotfiles,
`~/.codex` (see codex auth below).

Test sessions use Brian's CODEX SUBSCRIPTION ONLY (codex CLI as the session
program) and operate ONLY on the michiadas test clone inside
`~/.tend/state/codex-smoke/repo`. Nothing may touch the Theo monorepo.

`~/.codex` is the one operator-owned exception: codex auth is created by Brian
(not the kit) and is deliberately OUTSIDE the uninstaller's scope. If Brian
creates it for the test, he removes it himself (`ssh dev-brian 'rm -rf ~/.codex'`).

## Runbook

1. **Start the box.** `gcloud auth login` (if needed) → start the instance →
   confirm `ssh dev-brian true` works.
2. **App provisioning.** In Tend → Settings → Remote homes: add `dev-brian`,
   then click **Set up**. This creates `~/.tend/{bin,contexts}`, pushes
   `tend-daemon`, starts it lock-guarded, and forwards the socket. Wait for the
   home's status dot to go healthy.
3. **Kit setup.** From `tend/`: `./scripts/devbox-test-setup.sh`
   (preflight → clone → codex → auth check → context install → report).
   Handle the codex-auth instruction it prints if `~/.codex/auth.json` is
   absent.
4. **Test checklist** (below).
5. **Uninstall.** `./scripts/devbox-uninstall.sh`, then do the one printed
   local-side step (remove `dev-brian` from Settings, or kill the `ssh -N`
   tunnel + delete its forwarded socket if the app is closed).

## Test checklist

- [ ] **Home joins.** After Set up, `dev-brian` shows healthy in Settings and
      its region renders on the canvas.
- [ ] **Context appears.** `codex-smoke` shows on the canvas as a context region
      (status *"ready — codex on the test clone"*).
- [ ] **Start a session.** The context's **Start codex session** action creates
      a session; its terminal attaches over ssh and `codex` runs with cwd
      `~/.tend/state/codex-smoke/repo` (verify the prompt/repo is the test
      clone, not Theo).
- [ ] **Board chip + live refs.** The context region shows a board chip; opening
      the board shows the handwritten note, the *"codex sessions"* group with a
      live `session-ref` for the running session, and the *"done smoke-testing
      the home?"* ask. Starting a second session adds a second live ref.
- [ ] **Ask archives sessions.** Answering the ask's *"all good — wrap up"*
      action (or the presentation button) archives the smoke sessions; the board
      group empties back to its placeholder note.
- [ ] **Lid-close / reopen reconciles.** Close the laptop lid (or the app
      window) with a session running, reopen: the home reconnects, the daemon
      and sessions survived, and any attention that arose while away surfaces.
- [ ] **Uninstall verifies.** `./scripts/devbox-uninstall.sh` ends with
      `Uninstall PASS` — `~/.tend` gone, `/tmp/tend-zellij-$(id -u)` gone, no
      verified `tend-daemon` pids remain.

## What the kit writes / deletes on the devbox (exhaustive)

**Setup writes** (all inside the scope contract):

- `~/.tend/state/codex-smoke/repo` — the test clone (created only if absent —
  a pre-seam clone at `~/.tend/test/michiadas` is moved, never re-cloned; never
  pulled/reset)
- `~/.tend/bin/codex` — only if codex is neither on the login PATH nor already
  installed
- `~/.tend/contexts/codex-smoke/` — the context files
- `~/.tend/setup-manifest.txt` — one absolute path per file the kit created

Provisioning (the app, not this kit) additionally owns `~/.tend/bin/tend-daemon`,
`~/.tend/tend.sock`, `~/.tend/tend.sock.lock`, `~/.tend/daemon.log`,
`~/.tend/session-registry.json`, and the `/tmp/tend-zellij-$(id -u)` namespace.

**Uninstall deletes** (remote-side only, exactly two literal paths after a
verified daemon kill and a tend-namespace zellij kill):

- `rm -rf ~/.tend`
- `rm -rf /tmp/tend-zellij-$(id -u)`

It does NOT touch `~/.codex`, `~/.pi`, `~/.local/bin`, `~/beehive`, dotfiles, or
the default zellij namespace, and it PRINTS (does not perform) the local-side
tunnel/socket removal.

## The standing guarantee

A future fresh-start of the devbox makes all of this moot — the box is
disposable. Until then, `scripts/devbox-uninstall.sh` is the guarantee that the
test leaves nothing behind: it is path-anchored, verifies removal, and exits
nonzero if anything the kit or provisioning created survives.
