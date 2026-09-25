# alpha.47 -> alpha.48 offline devbox upgrade: implementation boundary

This is an implementation handoff, **not an executable upgrade command**. Do
not run `bootstrap:remote` or `upgrade:remote-unit` for this cutover. The former
cannot replace a different persistent active generation; the latter changes
only the user unit. `remote-offline-upgrade.ts` records the allowed identities
and tested safety order, but no SSH adapter currently implements its port.

## Exact admission

- Base worktree: `origin/main` at `401f74d6d`, whose three local version pins
  still say `0.0.1-alpha.46`. It cannot serve as an alpha.48 artifact source.
- Installed source to prove on the devbox, by two stable remote observations:
  health build `0.0.1-alpha.47`, manifest-derived generation
  `d6581f89cb1d849d33e2292a533b313568601e446291861256819744126fe773`,
  exact owner-held active files, canonical persistent state authority, exact
  `dev.michiadas.tend.daemon.service` text and MainPID/process identity, and
  schema version 2. A claimed version without matching bytes is refused.
- The target must have all three version pins at `0.0.1-alpha.48`. The
  descriptor and artifact bytes must be built *after* the final alpha.48 source
  changes. The earlier dry build in `/private/tmp/tend-install-alpha48` is
  provisional; its hashes are not an allowlist for the cutover. The adapter
  must read and hash the final archive, expanded runtime, bundle, and
  descriptor before SSH, derive the manifest generation, freeze that exact
  identity in the attempt, and prove it again after start.

## Adapter transaction still required

1. With the Mac Tend app and local daemon closed, observe the source twice
   using `observePersistentRemoteDaemon` and state-authority probes. Inspect
   remote snapshot, pending requests, waiting/running turns and authored
   producers. The alpha.47 host has no atomic admission fence, so this is a
   human quiet-window check. The user has accepted interruption of an active
   turn after the exact backup; record this in the command's output.
2. Stage the target archive, runtime and bundle with the existing artifact
   digest/owner/mode validators under the persistent provision gate. The
   candidate must remain inert; `active` and the service remain alpha.47.
   Explicitly bind the staged paths and expected source identity to one
   durable intent so a lost SSH response can be classified on retry.
3. Provide one exact same-user devbox stop-and-backup command. It must stop
   `dev.michiadas.tend.daemon.service`, prove `inactive/dead`, `MainPID=0`, no
   active socket/writer, and copy the persistent root into a newly created
   private, mode-preserving sibling outside that root. Prove the copied state
   bytes and ownership and fsync the backup and its parent. Failure aborts.
   Do not replace live state with this backup.
4. Re-enter with continuous provision-lock custody. Reprove the exact unit,
   stopped writer, unchanged source active generation, backup, and state digest.
   Use `stageActivePairCandidate`, the exact active-to-previous and promotion
   commands. `RESTORE_PREVIOUS_ACTIVE_GENERATION` handles a fully promoted
   candidate before start. It does **not** handle active missing / previous
   exact / damaged stage after a failed promotion. Add an offline pre-start
   recovery command that, after re-proving no writer and unchanged state under
   the lock, moves that exact previous generation back to active while leaving
   the damaged stage inert for inspection. Each rename needs directory fsync;
   exact topology classification governs retry after uncertain SSH output.
5. Start that same systemd user unit. After **any** start attempt, a timeout
   is ambiguous: the candidate may have started and migrated state. Prove
   exact unit/PID, process argv, manifest, socket health build and generation,
   state continuity, and session identity. On failure, retain candidate,
   previous generation, and private backup for state-aware manual recovery.
   Only proof that no candidate write was accepted *and* that the current
   state remains alpha.47-readable could permit old-code restart. The default
   path must never do so. Once target health is proved, previous-generation
   cleanup is allowed but retaining it is safer until the Mac and remote
   daemons agree.

## Required fixture gate before a CLI can be shipped

Run a Linux systemd-user fixture with two actual compiled bundles. Inject
failure before/after artifact publication, backup fsync, active-to-previous
rename, candidate promotion, systemd start, health response, and predecessor
cleanup; retry with the exact intent. Assert wrong build/generation/unit/PID,
extra or symlinked files, state change, live socket, and lost SSH refuse before
mutation or retain custody. Test a candidate that writes schema-8 state before
health failure; alpha.47 must never be restarted onto it. Test candidate
success against preserved context/session identities.

The disposable signed alpha.47 state seen in review is schema 2. The prepared
alpha.48 daemon writes schema 8, and its pure migration of that fixture kept
one context and one session. This does not prove live-state continuity. It
does prove that blindly swapping alpha.47 binaries back after candidate boot
is unsafe.

The focused coordinator tests pass on macOS. The real filesystem fixture in
`remote-offline-upgrade-filesystem.test.ts` passes under the cached `oven/bun:1.4.2`
Linux image with a read-only source mount and `--network none`. It exercises
the existing shell commands and exposes the damaged-stage recovery gap above.
It does not exercise systemd or a compiled candidate daemon. A runnable CLI
still needs the SSH/systemd adapter, durable recovery classification, final
artifact proof, and the two-bundle Linux fixture before it can be used.
