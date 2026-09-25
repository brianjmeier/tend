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
