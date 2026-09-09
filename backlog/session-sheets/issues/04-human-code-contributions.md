# SS-04 — Write code and discuss it through the board

ID: SS-04
Status: ready-for-agent
Type: task
Priority: unprioritized
Blocked by: [SS-01](01-file-sheets.md)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

[Visual pairing with the agent](../motivation.md) governs this ticket.
This is a required part of pairing. Brian selected lightweight real-file editing
with LSP autocomplete and syntax highlighting, without scratch snippets.

## Problem

The human must be able to contribute code to the engineering conversation, not only ask the agent to edit or approve its diff. The previous diff-only proposal did not supply this path.

## Outcome

The human writes or changes code, points to it on the shared board, and the agent reads the exact contribution and discusses or builds on it while the board remains visible.

## Acceptance criteria

- [ ] Provide a lightweight shared file editor with syntax highlighting and LSP
  autocomplete on phone, iPad and desktop, with services on the file's daemon
  machine. No snippets or full IDE feature set is required.
- [ ] Demonstrate human-authored code becoming an explicit board reference the agent can read, including the exact content or file revision and selected range.
- [ ] Keep the board available during writing/review, preserve the human’s draft and distinguish saved changes from proposed or unsaved content.
- [ ] The agent can compare the human’s code with its own proposal and respond without silently replacing or executing the contribution.
- [ ] Specify how references update or become stale after further edits; reconnect and cancellation do not silently lose the contribution.
- [ ] Deliver and exercise the associated agent guidance with SS-05, including when to solicit and incorporate the human’s code.

## Open questions / prerequisites

Reuse SS-01's revisioned file service and configured roots. Save checks the
expected file revision and returns a conflict instead of overwriting concurrent
human/agent edits. Keep unsaved buffers recoverable and explicitly distinguished
from saved file references; publishing an unsaved excerpt names that buffer
revision rather than pretending it was saved. Language servers are configured
programs on the owning machine with managed lifetimes, bounded requests and
document-version checks. Completion must never silently apply to an obsolete
buffer; unavailable servers leave a usable editor with explicit status.
Choose the editor and LSP transport through the [surface research](../../research/2026-09-05-authoring-surfaces.md),
including real mobile keyboard/IME verification. No automatic server installation.

## Design reference and collaboration

Build collaboratively with Fable 5.1. Brian confirmed artifact access during
implementation; the [feature spec](../spec.md) links the reference and records
which earlier proposals the pairing motivation supersedes.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-authoring-surfaces.md).

## Comments

2026-09-05 — Brian clarified that the purpose is to stay involved and pair with
the agent through visual engineering discussion, including human-authored code
and skills that teach agents how to use the primitives effectively.
