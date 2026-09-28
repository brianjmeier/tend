# Workers collaboration questions

Brian asked to preserve concise questions during cleanup. The original build
and its ten review findings are complete; do not reimplement that plan.
Worker roles, rosters and delegation policy remain authored context behavior.

## Questions to revisit

Sweep decision: mail is agent-to-agent coordination, while the human communicates
through chat and visual references. Make that distinction clear in the shipped
UI/docs and move human diff reviews to the conversation path (WC-04).
Mailbox capacity/draining is excluded from this delivery. The historical
capacity note below records the existing contract only.

- **Mailbox capacity:** has any real long-lived coordinator hit the 1,000
  message / 1 MiB ceiling? The current contract refuses further sends when
  full. Decide whether observed usage warrants retention or a drain mechanism;
  this is a design limit, not a newly reproduced bug.
- **Delegation across contexts:** is this wanted or already used? Before
  expanding it, verify current userland ownership and locking for the shared
  roster and cleanup intents. The old notes warn that any cross-context lock
  must cover both files; they do not establish today's implementation state.
- **Residual live acceptance:** are any checks from the old manual checklist
  still useful after subsequent releases? Automated collaboration acceptance
  exists. Reconfirm only the gaps that matter: actual agent tool access,
  model routing, real review quality and coexistence with non-Tend Pi usage.
  Do not treat August installation or cutover instructions as current work.

## Evidence and scope

The [product contract](../../docs/rebuild-plan.md) defines mail and lifecycle
semantics; [acceptance scenarios](../../tests/acceptance/) cover collaboration.
The [architecture review](../../docs/reviews/2026-09-04-architecture-cleanup.md)
records the recent passing acceptance suite and explicit workflow projections.
Personal context sources and live configuration were not inspected in this
cleanup, so these remain questions rather than verified defects.

## Tickets

- [WC-01 — Assess mailbox capacity for long-lived coordinators](issues/01-mailbox-capacity.md)
- [WC-02 — Clarify delegation across contexts](issues/02-cross-context-delegation.md)
- [WC-03 — Identify remaining live collaboration checks](issues/03-remaining-live-checks.md)
- [WC-04 — Clarify agent mail and human conversation](issues/04-agent-mail-and-human-chat.md)
- [WC-05 — A Worker's PR is self-reviewed before it is undrafted](issues/05-self-review-before-undraft.md)
- [WC-12 — A background Worker that reported by queue mail still triggers "came to rest without reporting"](issues/12-reported-by-mail-still-alarms.md)
- [WC-13 — A replayed delegate request starts a second Worker](issues/13-delegate-request-replay-starts-a-second-worker.md)
- [WC-18 — Captured source resolves a code module beside settings.json](issues/18-captured-source-settings-ambiguous.md)

## Reconciled ticket index

These tickets are also indexed in [the canonical backlog](../README.md).

| Ticket | Status |
| --- | --- |
| [WC-06 — A context draft's tests run before the press](issues/06-draft-tests-run-somewhere.md) | ready-for-agent |
| [WC-07 — A hosted Worker's `landReplacement` is refused by the publication authority](issues/07-hosted-worker-landing-refused.md) | ready-for-human |
| [WC-08 — Every in-place context change carries a commit message and leaves a git-styled record](issues/08-context-change-record.md) | ready-for-agent |
| [WC-09 — A Worker standing in a workflow node is away, not departed: sub-workers keep their supervisor and their node](issues/09-workflows-on-sub-workers.md) | ready-for-agent |
| [WC-10 — A Worker gone between the glance and the read is a departure, not a naming failure on Workers' frame](issues/10-departed-worker-naming-frame.md) | ready-for-agent |
| [WC-11 — A Worker's tool call in flight across a daemon restart wedges the session](issues/11-tool-call-lost-across-restart.md) | ready-for-agent |
| [WC-14 — PRs reads nothing from its process environment: `PRS_*` onto the station's declarations](issues/14-prs-variables-off-the-environment.md) | needs-triage |
| [WC-15 — The Workers gcloud sign-in and CFG-05 credentials: move it, or say why not](issues/15-gcloud-sign-in-and-credentials.md) | needs-triage |
| [WC-16 — A remote replacement's own history entry reaches its devbox only on the next sync](issues/16-remote-history-entry-lags-a-sync.md) | needs-triage |
| [WC-17 — `register-owner` calls from the source publication relay fail in bursts](issues/17-register-owner-bursts.md) | needs-triage |
| [WC-19 — The daemon authors a send made inside an agent-called action as that agent](issues/19-in-action-send-authored-as-the-agent.md) | needs-triage |
| [WC-20 — `tend-replacement-review` commits with the change entry's subject, body and digests](issues/20-review-commits-from-the-change-entry.md) | needs-triage |
| [WC-21 — Babysitting starts without a raw request popup](issues/21-babysit-starts-without-manual-request.md) | needs-triage |
