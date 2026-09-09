# 01 — Keep the daemon available when one context fails

Status: ready-for-human
Type: task
Priority: P1
Reported: 2026-09-09

## Problem

An invalid authored context currently can abort daemon startup before the wire
is served. The desktop then shows “daemon lost,” obscuring the actionable
context error and making unrelated work unavailable. The user wants a context
failure to be reported on that context while Tend itself remains available.

During the local PR #88 installation, both the new build and the restored
original build exited with status 1. A diagnostic startup revealed:

> The context "workers" cannot be transferred: "context.ts" imports "../prs/controller", which resolves outside that context. Use an in-context path such as "./lib/...".

The installed app showed “daemon lost” with Retry disabled, while launchd
repeatedly restarted the process. Both binaries passed isolated startup and
shutdown probes with valid empty configurations, and the persisted state
document decoded successfully. This was a context source failure, not a
daemon-wide infrastructure failure.

The immediate configuration repair is already installed and working: import
`./prs/controller` from Workers and provide `workers/prs/controller.ts` as a
symlink to `../../prs/controller.ts`. No PR controller implementation was
copied. All configured contexts passed transfer collection afterward; the
daemon and remote sessions recovered. This ticket is the core error-handling
follow-up, not another configuration migration or a stream-limit change.

## Required behavior

- A deterministic failure attributable to one context's discovery/build,
  validation, or transfer preparation is contained at that context's owning
  boundary. The daemon stays alive, serves health and the board stream, and
  continues hosting healthy contexts and unrelated operations.
- The failed context visibly reports the actionable cause through Tend's
  existing frame/error presentation. A first-load failure retains an identifiable
  directory-titled placeholder; a failed replacement preserves the last working
  activation, sessions, ownership, and available views as the contract requires.
- The desktop must not show daemon-wide disconnection merely because a context
  is invalid. Genuine transport loss and daemon failures must remain visible.
- Correcting the source recovers through the ordinary discovery/reload path,
  without requiring a daemon restart or leaving a stale failure frame.
- Apply the same ownership/error classification at initial reconciliation and
  later reloads. Include the reported remote-transfer preparation case and
  representative local context failures.
- Preserve transfer refusal itself: do not permit cross-directory imports,
  silently drop contexts, interpret authored workflow data, or special-case
  Workers/PRs. Use structured failure boundaries, not message-string matching.
- Do not blanket-catch daemon startup. Invalid durable state, journal recovery
  or reservation authority, unsafe ownership, and other genuinely global
  invariants must still refuse startup when continuing would be unsafe. Do not
  expose the wire before required recovery barriers complete.

## Implementation starting points

Read `docs/rebuild-plan.md`, `docs/architecture.md`, and applicable `AGENTS.md`
first. Inspect the current upstream implementation before choosing the seam:

- `apps/daemon/src/bootstrap/daemon-sidecar.ts`
- `apps/daemon/src/bootstrap/daemon-boot.ts`
- `apps/daemon/src/contexts/context-hosting.ts`
- `apps/daemon/src/contexts/context-discovery.ts`
- Their colocated tests and isolated acceptance/startup fixtures.
- Existing shared protocol/frame and renderer/native error presentation only
  if the ordinary context frame cannot carry the required user-visible result.

Scope is generic context failure isolation and the necessary tests/docs. Do not
change the installed app, live configuration, ai-sharing, unrelated workflows,
or the PR #88 stream bounds as part of this ticket.

## Verification and delivery

- Start with failing behavioral coverage: one invalid context plus one healthy
  context must reproduce the startup failure through real reconciliation.
- Verify daemon health and stream remain usable, the healthy context works,
  the invalid one names its cause, and a subsequent correction recovers without
  restarting. Prove failed replacement preserves last-good work and that a
  genuine global recovery/authority failure still prevents unsafe startup.
- Exercise an isolated daemon process with temporary contexts/state; never use
  the installed configuration or external workflow services as test fixtures.
- Run appropriate focused tests, plain `bun test`, type and dependency checks,
  applicable builds/native checks, and report failures or platform limits
  accurately. Do not install dependencies or a new app for this task.
- Open a focused GitHub PR with the problem, resulting behavior, and validation.
  The user explicitly authorizes pushing this task's branch and creating the PR;
  do not merge it or install it. Keep the current installation checkout untouched
  and exclude local installation-only commits from the new PR.

## Comments

The user requested a separate Codex task using Astra with medium reasoning to
implement this ticket and open a PR. The simpler fix has already shipped locally
as `0.0.1-alpha.14.pr88`; remote main must not be pulled into that installation.

### Implementation — 2026-09-09

- Discovery returns a structured result for each directory. Explicit transfer
  refusals and known source-read errors become the existing `reload-failing`
  frame; an unreadable child stays present instead of triggering removal.
- Last-good controllers, views, draws, sessions, and restart receipts remain
  available. Corrected or reverted source follows ordinary discovery/reload,
  including a healthy context's reload while another source is invalid.
- Remote collection proves the transfer before local retirement or replacement
  of a remote identity. Each handoff publishes only its admitted retirement;
  another context's unprepared local generation keeps its complete record.
  Boot also retains a prior local pin until a newly selected remote destination
  is prepared, while durable remote ownership still takes precedence.
- Source/publication admission keeps the strict fingerprint API. Contexts-root,
  worker infrastructure, durable state, journal recovery, and ownership failures
  retain their existing barriers before the wire opens.

Verification: plain `bun test` completed with 4,086 passed, 96 skipped, and one
five-second timeout in the unchanged delivery-workflow spawn UI test. Its entire
file passed on isolated rerun (48 passed, zero failed). Type and dependency
checks and desktop, mobile web, and sidecar builds passed. Native tests passed
(128 passed, one ignored) with an isolated worktree target directory.

Focused coverage includes actual
source and compiled-sidecar processes with temporary contexts/state, health and
board access, healthy actions, source correction under the same daemon instance,
last-good session/view/pin preservation, multi-context and remote identity
handoffs, unreadable-source recovery, and global authority refusal.

Open questions: none for this implementation. The full-suite UI timeout remains
reported above; the isolated rerun does not turn that run into a clean pass.
