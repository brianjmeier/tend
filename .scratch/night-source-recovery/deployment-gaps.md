# Deployment gaps observed during Night recovery

Working evidence and acceptance criteria for follow-up triage, 2026-10-07.

Brian's requirement: normal installation, upgrade, and station replacement must
provide their required dependencies and development support automatically.
Manual SCP and approval-file repair cannot become deployment steps.

## Captured station dependencies

Day's calendar synced successfully through normal station transfer, which carried
the reachable installed Zapier SDK files. Its source-publication path captured
the authored tree and refused the bare SDK import during isolated preparation.
An installed `node_modules` inside the authored tree also made the source
unpublishable. Moving it to the parent preserved resolution but exposed a
transfer-collector bug for ancestor-installed packages; that collector bug is
fixed in this worktree.

The recovery placed a self-contained SDK 0.114.4 bundle, declaration facade, and
license in Day's owned calendar source. That source travels with subsequent
replacements. Its client-credentials path remains the existing adapter path;
the unavailable optional interactive SDK CLI login fails closed.

Acceptance: capture or prepare declared dependency bytes generically, retain
their bounded immutable identity, and rebuild on a clean owning machine through
the standard publication flow. Keep package and workflow meaning in authored
code. No Zapier- or Night-specific daemon branch and no manual remote copy.

## Authoring and test SDK distribution

The devbox had declaration support but could not import `tend/testing` when
running station tests. A temporary public SDK runtime bundle and the production
controller Kit exports enabled the Workers request tests and Day's targeted
tests. A Workers test importing daemon implementation source still lacked that
private repository implementation.

Acceptance: install the source-matched public authoring/test runtime through
the normal daemon distribution. Verify public SDK station tests on a clean
devbox without copying packages or constructing Kit stand-ins. Keep authored
tests on supported public seams.

## Approval record validation

Workers' replacement helper persisted Day's generated 2,247-character confirm
question, although `QUESTION_CHARS` is 2,000. Every later approval-store read
then failed. The agent's automatic review denied direct shared-file repair.
Brian explicitly approved a bounded repair: the full file was backed up, only
that question was shortened to 1,785 characters, and every approval field and
answer was preserved. The stale request was then declined through the normal
answer API and the final changes were approved through that same API.

Acceptance: validate complete ask records before persistence, test exact-bound
and over-bound generated replacement questions, preserve a full reviewable
change message, and expose a supported recovery path for an invalid record.

## Automatic remote artifact update recovery

The rebuilt Mac app's attempted Linux artifact update did not finish normally.
Cancelling recovery left the service stopped on the selected candidate. The
guarded `RESTORE_PREVIOUS_ACTIVE_GENERATION` operation restored the exact
preserved predecessor under the exclusive provision gate, verified unchanged
state-document bytes, retained the rejected candidate, and started the same
systemd service.

The installed repair therefore carries the verified new Mac daemon and the
standing alpha.76 Linux artifacts. The source-owner fixes run on the Mac; the
existing remote source receiver already supports them. The cause of the
automatic artifact-update failure remains to be diagnosed.

Acceptance: a normal deploy must update or retain an explicitly compatible
generation without manual package assembly or SSH recovery. Exercise interrupted
promotion/start/recovery against a real systemd user service, preserve state and
sessions, and report the failing phase and underlying cause.

## Verification evidence

- Core source publication, hosting, coordinator, and discovery: 364 passed.
- Prepared Workers delegation requests: 11 passed.
- Final Day calendar adapter, Night, and proposal tests: 106 passed.
- Core type checking, dependency boundaries, and runtime ownership passed.
- Final QA rebuild and signed packaged-daemon startup/shutdown gates passed.
- Installed Mac daemon SHA-256:
  `4df91a4e6fe5a2d4e2dc634fbc49fa39ec02b837b909ea9a17c59a857919aa3c`.
- Standing Linux artifact generation:
  `60e8f58363ec3edce9e43378ca3bc968b1d51a42a651f01b15b4630cfc4701cd`.
- Final package decision: `.cache/mac-source-repair-final/package.json`.
- Final signed daemon evidence: `/private/tmp/tend-packaged-daemon-4DnVWl`.
- Bounded approval backup on devbox:
  `/tmp/tend-asks-before-question-repair-af064afc.json`.

## Completion and remaining status gap

The fourteen requested Tonight proposals were taken through the installed app.
Good night was clicked through computer use. The live UI confirms Night is on
until 07:00, with the existing THE-5689 item retaining its original settings.
All fourteen requested sessions are alive and use Fable 5.1. A subsequent
transcript check found twelve running and two idle after substantive initial
turns; every session had transcript items, no failed turn, and no pending
approval. Some have already delegated the next stage of the brief.

Day still labels these rows Starting because the Workers feed exceeds Day's
1 MiB read limit. The live finding attributes its 2.07 MiB feed to 406 archived
workers carrying repeated full briefs. This status-reporting problem remains
open; the actual session transcripts confirm work started. Acceptance: bound
or page the public feed and surface a read failure instead of reporting no
workers. Keep workflow-specific feed presentation in authored station code.

Tracked core changes in this worktree:

- `apps/daemon/src/machines/remote-stations.ts` and its test: repair source
  metadata on an unchanged remote ownership path, including after restart.
- `apps/daemon/src/stations/station-hosting.ts` and
  `station-source-generation.test.ts`: carry prepared replacement source into
  remote synchronization.
- `apps/daemon/src/stations/station-discovery.ts` and its test: preserve relative
  dependencies of packages resolved from an ancestor node_modules directory.

The initial recovery stopped before committing or pushing. Brian subsequently
requested that all this work be pushed to main to preserve the latest build.
The final diff whitespace check passed.

## Main alignment

The live Night changes were ported into the matching authored examples under
`examples/stations/brian/`, preserving main's newer injected IO and deterministic
test fixtures. This includes optional worker program/model/thinking selection
through delegation requests, visible and persisted Tonight choices, undoable
brief/selection changes for unstarted items, and the self-contained calendar
bundle with its declaration facade, package provenance, and license notices.
Unrelated changes in the separate owned station repository were not copied.

The port's delegation, calendar, Night, and proposal tests passed: 119 tests.
The Workers station suite passed: 62 tests. Core and example type checking,
dependency boundaries, runtime ownership, and diff whitespace checks passed.
The earlier 364 core regression tests still describe the unchanged six daemon
repair files that produced the installed verified Mac daemon.

Normal deployment gaps listed above remain open. Generated native app bundles,
live approval/session state, and temporary test SDK copies are not source
changes to publish. The temporary workspace dependency link is removed after
validation.
