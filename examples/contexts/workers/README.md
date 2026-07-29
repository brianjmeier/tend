# Workers context

Workers is an optional Tend context. Its **Start worker** action creates a
caller-identified session, clones the configured repository into a dedicated
workspace, and launches the selected harness there. The included harness
adapter starts Pi, but the context and workspace provisioner do not depend on
Pi.

## Install explicitly

Tend does not install this example automatically. To opt in, create a `workers`
child in your configured contexts directory (normally
`~/.config/tend/contexts`) and copy these runtime files into it:

- `tend.context.ts`
- `worker-context.ts`
- `worker-session.ts`
- `worker-workspaces.ts`
- `pi-program-adapter.ts`

Keep the same filenames and directory structure. The `*.test.ts` files are
development tests for this repository and are not needed in the installed
context.

The Pi adapter also imports the personal Tend profile. Copy these files into
`~/.config/tend/profiles/pi-personal-subscription/`:

- `examples/profiles/pi-personal-subscription/profile.ts`
- `examples/profiles/pi-personal-subscription/pi-extension.ts`
- `examples/profiles/pi-personal-subscription/tend-paper.json`
- `examples/profiles/pi-personal-subscription/tend-paper-dark.json`
- `examples/profiles/pi-personal-subscription/wire-client.ts`

Pi launched by Tend keeps the user's normally discovered extensions and adds
the Tend extension and light/dark paper themes explicitly from that Tend-owned
directory. The extension selects the appearance saved by the Tend app; both
themes remove tool-call background fills without replacing the user's global
Pi theme setting. Pi launched outside Tend is unchanged.

The example requires `git` and, for the included adapter, `pi` on the daemon's
`PATH`.

## Workspace behavior

Each start provisions a unique directory beneath the workers state directory
Tend hands the entry file (`tend.stateDirectory("workers")` —
`<state root>/workers`, e.g.
`~/Library/Application Support/dev.michiadas.tend/state/workers` on a local
macOS daemon):

```text
<state root>/workers/workspaces/<random>
```

Provisioning skips automatic Git LFS downloads and uses a shell-free invocation
equivalent to:

```text
GIT_LFS_SKIP_SMUDGE=1 git clone --depth 1 --no-local --no-tags <repositoryPath> <workspace>
```

The clone therefore contains the configured repository's committed `HEAD`
only. Uncommitted changes, including untracked files, are not copied into a
worker workspace. Git LFS pointer files remain available even when their remote
objects cannot be downloaded; a worker can fetch the content explicitly later.

An atomically replaced, schema-versioned `manifest.json` in the workers root is
keyed by Tend session ID. It records the repository, workspace path, and the
current `preparing`, `ready`, or `failed` state.

Worker workspaces are never deleted automatically, including after a clone
failure or session archive. Inspect and clean them up manually when they are no
longer useful.

## Pi session isolation

The included Pi adapter keeps each worker's conversation history beneath the
same state directory:

```text
<state root>/workers/sessions/id-<encoded-session-id>
```

It passes that directory to Pi with `--session-dir`, so a new worker cannot
resume another Tend or Pi session and no Pi history is written into the worker's
git clone.

## Archive limitation

Tend's current program-close adapter is daemon-wide; the session registry does
not yet preserve the per-session harness adapter identity needed to route an
archive request back to the exact adapter that launched that worker. This
example therefore provides workspace provisioning and launch only. Complete
per-session archive semantics remain intentionally unresolved rather than
assuming every worker is Pi.
