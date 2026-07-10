# Implementation reset

Date: 2026-07-10

The pre-daemon startup spike was deliberately removed before production
implementation. It modeled a window-owned Tauri startup observation, Pi/app
data probes, local-work counts, retry generations, and a fixed startup UI.
Those contracts no longer describe the approved product.

Do not reconstruct that spike from prior conversation, temporary directories,
git history, historical Tend code, or stale evidence.

Durable engineering lessons retained:

- Decode untrusted daemon/RPC input with exact Schemas.
- Use closed, display-safe typed failures without raw payload leakage.
- Scope client subscriptions so UI detach releases only client resources.
- Reject malformed, stale, duplicate, out-of-order, or post-terminal events if
  the selected transport streams events.
- Bound cleanup so an unresponsive external stop cannot strand local resources.
- Test daemon identity, attach, detach, and reattach deterministically.
- Use Effect for real daemon concurrency and resource lifecycles, not routine UI
  classification.

The old empty-daemon handshake is not a required standalone slice. Current work
is driven by the user stories in `rebuild-backlog.md`; related stories may be
implemented together when that is simpler. The reset exists only to prevent the
removed window-owned startup model from being reconstructed.
