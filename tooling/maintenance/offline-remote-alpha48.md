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
- Prepared target at `/private/tmp/tend-install-alpha48` has all three version
  pins at `0.0.1-alpha.48`. Its descriptor names archive SHA-256
  `e90030a1be2e768a9e1b8f0730f35c14b9acb27df194e56e62350d5f5dc26b0b`
  (36,426,247 bytes), uncompressed runtime SHA-256
  `235ad48dc4b4a89d1eec30e541f32824111c6fef78447de7e8ca4f14e5ee791d`
  (81,315,296 bytes), and daemon bundle SHA-256
  `23ea50dcf1ed36f9d92f591cf229349bdc4c48ac6ea6d0c8143cf2220d98c4ba`
  (7,659,099 bytes). The manifest derives generation
  `33f56e30fd07fdf771e70b35ecb9b817215df25dc96d06f1f9aa5c1bf81c52f4`.
  The adapter must read and hash the actual bytes and descriptor before SSH.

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
   commands, and `RESTORE_PREVIOUS_ACTIVE_GENERATION` for a failure before any
   candidate start attempt. Each rename must be followed by directory fsync;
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
