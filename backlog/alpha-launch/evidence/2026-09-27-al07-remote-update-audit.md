# AL-07 remote update audit — 2026-09-27

Audited at `2907b1d60dcf3cd27151d922818d89196fadd774` in the isolated
`codex/al07-remote-update` clone. No installed daemon or remote machine was
contacted.

## Existing implementation

- `apps/daemon/src/machines/machine-provisioner.ts` owns remote deployment.
  Persistent service upgrades acquire `openRemoteForcedUpdateHold` through the
  machine-specific forwarded socket before stopping the service. A missing,
  lost, or refused hold prevents stop. The hold is released in `finally`.
- `apps/daemon/src/machines/remote-update-hold.ts` keeps the socket response
  open as the remote fence. The force route intentionally has no commit verb.
- `apps/daemon/src/transport/daemon-server.ts` maps that route to
  `prepareForcedUpdate`; closing a committed hold triggers shutdown.
- `apps/daemon/src/conversations/conversation-host.ts` records
  `interruptedTurn` only for a run whose summary was `running` or `waiting`,
  stamps daemon-rested sessions, and shuts down the daemon-owned process set.
  `apps/daemon/src/bootstrap/boot-revive.ts` selects only daemon-rested
  sessions for boot revival. Thus a live but idle session is not marked as an
  interrupted turn; shutdown/revive tests assert that it remains idle.
- Persistent deployment stages and validates exact runtime/bundle bytes,
  keeps a predecessor and backup, records a start intent, and verifies exact
  build/generation health before retiring predecessor custody. Recovery tests
  cover failures before and after candidate start, including retaining both
  generations when candidate health is uncertain.
- The reusable-looking maintenance implementation is currently
  `tooling/maintenance/cutover-alpha47-alpha48.ts` plus
  `cutover-alpha47-alpha48-remote.sh`. It is deliberately pinned to alpha.47,
  alpha.48, schema 2→8, and one Linux x64 service layout. It is not a general
  signed-release update owner. It does check the target artifact descriptor
  against runtime and daemon bundle bytes, then checks exact alpha.48 health
  and state continuity from the Mac after activation.

## Existing focused proof

- `apps/daemon/src/machines/remote-update-hold.test.ts`: hold lifetime,
  commit and force-hold route semantics.
- `apps/daemon/src/machines/machine-provisioner.test.ts`: persistent older
  daemon upgrade, forced hold admission/loss, stop refusal, candidate failure,
  recovery and interrupted transaction retry.
- `apps/daemon/src/conversations/conversation-host.test.ts`: active turn is
  recorded on shutdown, idle session receives no prompt, only interrupted
  state is cleared on a later explicit continuation.
- `apps/daemon/src/bootstrap/boot-revive.test.ts`: reboot selects records marked
  daemon-rested.

These are local behavior proofs. They do not establish the combined signed
host N→N+1 to remote Linux N journey, mail continuity, phone reconnection,
offline pending status, or a live rollback on a disposable host.

## Smallest safe next slice

Do not generalize the alpha47/48 helper into a release owner. First add a
behavior-first host/remote integration gate under `tests/acceptance/` that uses
the production `createRemoteDaemonProvisioner` and a disposable Linux service
fixture. Exercise a host build N+1 against remote N with two sessions (one
active, one idle) and committed mail. Assert:

1. only the machine-specific remote daemon is fenced and stopped;
2. staged runtime and daemon bytes match the host artifact descriptor;
3. the active turn's interruption is durable and only that session resumes;
4. the idle session stays idle, and committed mail remains readable;
5. exact N+1 build ID and artifact generation appear in remote health before
   the provisioner reports success;
6. a forced candidate health failure retains or restores the prior runnable
   generation and produces a failure result;
7. a remote absent at host startup reports pending, then converges on its next
   authenticated host contact without a separate manual update command.

Keep release signing as REL-01/REL-04's prerequisite. Once their public signed
N→N+1 artifact exists, run this gate against a disposable Linux machine and
record the artifact identity and receipt. The offline Mac case and phone/desktop
reconnection are live acceptance steps, not substitutes for the local gate.

## Decision

No implementation change was safe in this audit slice: the existing tested
transaction already owns interruption, activation, exact health and recovery,
while the required proof depends on a signed artifact and disposable remote
machine that are not available in this isolated workspace. AL-07 remains open;
this memo identifies the next code gate and the live proof still required.
