# Devbox cutover: Beehive to native Tend

Status: implemented, installed, accepted through the production macOS app, and
shut down cleanly. Nine conversations are migrated, the native Shell/history
paths are verified, and the disposable workflow and delegation replays are
green.

This is a replacement, not an integration. Beehive is read exactly once as
migration input. After cutover, no Tend station imports Beehive code, reads
Beehive state, or understands hives, combs, nests, or Beehive's Zellij
sessions.

## Target state

Brian keeps his existing Pi runtime and devbox. Tend becomes the visible
orchestrator around it:

- **Workers** admits at most ten delegated workers at once. Each worker owns a
  private, Tend-managed shallow clone and runs Pi with the `tend` workflow
  profile inside the repository's Nix development shell.
- **Planner**, **PR Babysitters**, and **PR Reviewers** are native Tend
  stations on the same devbox and private Tend Zellij universe. They reuse
  Brian's existing Pi skills instead of duplicating issue, review, or
  maintenance integrations in Tend.
- **Shells** opens an ordinary devbox login shell and never installs or changes
  the user's terminal configuration.
- Pi's `native` workflow profile remains the default and retains Pi subagents.
  `tend` changes delegation only; model selection, tools, skills, credentials,
  and the permission layer remain Brian's normal Pi setup.

Tend owns new workspaces below the user's state directory. Beehive-owned
directories are never modified or deleted.

## Conversation cutover

The current Beehive catalog contains nine conversations: one in `ai-sharing`
and eight in the Theo monorepo. Pi persists conversation history separately
from terminal processes, keyed by working directory. Pi also supports
`--fork <session-id>`, which copies a saved conversation into a new working
directory.

The cutover uses a frozen manifest:

1. Read the current Beehive catalog and only the newest Pi session header and
   user-authored session name for each current workspace.
2. Record repository, branch, source Pi session id, display label, and target
   Tend station. The manifest contains no message bodies or credentials.
3. Create a new Tend-owned shallow clone for every migrated conversation.
4. Launch `pi --workflow-profile tend --fork <session-id>` in that clone.
5. Move the resulting Tend session from Workers to its native destination
   station when appropriate.
6. Verify all nine sessions through the installed app. Leave the old
   directories and Pi session files untouched as rollback.

The frozen source ids were verified before implementation. If Pi later refuses
one during launch, Tend keeps the session and clone visible for diagnosis; the
operator can then start a fresh conversation there. The importer does not
silently claim that history was restored. Code changes that exist only in a
dirty Beehive checkout are not copied implicitly; the old checkout remains the
recovery source.

The importer is one-shot tooling, not a station. Re-running it is idempotent
against stable migration identities in the Tend canvas. Steady-state station
code has no Beehive dependency.

## Workspace ownership

Each checkout has an unguessable slot id and lives under:

```text
${XDG_STATE_HOME:-~/.local/state}/tend/<station>/workspaces/<slot>/
  metadata.json
  checkout/.git/
```

The workspace module validates the configured repository, branch input,
private directory ownership, containment, metadata, and cloned origin. Clone
commands are argv arrays, never interpolated shell. A clone is prepared in a
private temporary slot and renamed into place only after validation. Failure
or cancelled station work removes only that validated temporary slot.

The clone is both shallow and partial:

```text
git clone --depth 1 --single-branch --no-tags --filter=blob:none ...
```

Workers count only live delegated worker sessions against the ten-worker
limit. Migrated conversations remain visible but do not consume delegation
capacity.

## Pi inside Nix

Tend injects a private Pi adapter at the front of `PATH`. `nix develop`
constructs a new `PATH`, so a naive shell wrapper can bypass Tend's Pi adapter
while still starting Pi successfully.

The devbox launch module carries the adapter directory through Nix as data,
rebuilds Tend's exact adapter/parent `PATH` handshake inside the development
shell, and fails closed to a normal resting login shell if it cannot prove the
handshake. When Pi exits, the wrapper removes Tend-only environment variables
and leaves the terminal in a normal shell. Repository paths and Pi arguments
are positional argv, not shell interpolation.

## Rollback and acceptance

Rollback is switching Pi back to the default `native` profile and restoring
the previous Tend stations directory. The cutover never deletes Beehive
directories, Pi histories, user Zellij state, or the global `work` entrypoint.

Acceptance requires:

- workflow-profile unit tests proving native is byte-for-byte unchanged;
- managed-workspace tests proving shallow clone argv, containment, atomic
  publication, cancellation cleanup, and a hard ten-worker limit;
- the real Tend station build, browser-view build, transfer snapshot, and
  TypeScript gates;
- remote devbox probes proving Pi runs inside the Nix shell with Tend tools;
- installed-app Computer Use proving the nine migrated conversations, a new
  delegated worker, a resting/revived worker, and remote Shells; and
- an explicit simplification and architecture review before live install.

The default linked bootstrap layout is covered by a core discovery regression:
a direct station-directory symlink is discovered under its canvas name, while
missing or cyclic targets remain inert. This keeps versioned personal stations
live without copying them out of their source repository.

## Installed-app evidence

The signed 0.1.8 macOS bundle and its daemon match the reviewed build. Through
Computer Use, the installed app has shown:

- one ordinary remote Shell, full-screen by default and shrinkable to a
  floating window, resting at the user's normal devbox prompt;
- all nine imported records in native Tend stations (seven Workers, one PR
  Reviewer, and one PR Babysitter);
- a revived migrated Pi history with its prior transcript and compaction state
  intact inside a Tend-owned clone; and
- a task-specific four-station workflow with a Terra/medium coordinator and
  three ordinary visible Pi sessions, with no Pi subagent runtime; and
- one native Workers delegation into a Tend-owned shallow `ai-sharing` clone,
  where the visible Terra/medium worker waited for operator `GO`, reported the
  `main` branch, and stopped.

That workflow found and now regression-locks an adapter ordering invariant:
after a station command moves its caller, the command does not resolve until
Pi has refreshed to the new station's scoped Tend tools. The barrier is limited
to `commands.*`; direct draw/kill tools keep their existing cost and credential
lifecycle. The final acceptance replay started fresh sessions against the
rebuilt adapter and all three peers reached Done, leaving zero sessions in
Intake, Inspect, or Prove. The disposable records, station links, and local
build tree were removed exactly afterward; the nine migrated records remain.

The final unrestricted verification gate is 1,310 Bun tests passing, five
intentional platform/transaction skips, zero failures, plus clean core/UI/
example and strict personal-station TypeScript checks. The personal migration,
workflow-profile, workspace, and specialist suites add 28 passing tests. The
old Beehive checkouts and Pi histories were never written or deleted.

Final cleanup removed only the exact disposable workflow sessions, delegated
worker, station links, local build trees, and Tend-owned remote workspace
roots. The remote daemon was stopped before disconnect. The installed app is
not running, no local Tend daemon/socket remains, and `dev-brian` is
`TERMINATED`. The local daemon remained alive after app quit and `TERM`, so the
operator used an exact-PID `KILL`; daemon lifecycle remains a follow-up sharp
edge. No Beehive path was modified and nothing was pushed.
