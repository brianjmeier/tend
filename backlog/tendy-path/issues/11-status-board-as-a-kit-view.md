ID: TP-11
Status: needs-triage
Type: task
Created: 2026-10-23
Spec: [Tendy wears scarves, evidence of 2026-10-22](https://claude.ai/artifact/7hEnngQsEPRGB1uY6MMXGc)

# The Workers status board is a kit view filled from station state

**Why**: sandy-bear's status-board experiment drew, every 15 minutes, the page Brian wanted: needs-you list on top, one section per project, one card per Worker with state, progress, PR chips, last activity and blockers. A DeepSeek session did it for $0.73 and spent most of that re-discovering data it should have been handed. Its log says the job is deterministic once TP-01, TP-02, TP-05 and TP-07 exist.

**What**: A `packages/kit` fixture view that renders that page from state: asks (TP-01), roster with activity (TP-02), PR state from the PRs store, lanes from the kit folder's briefs. No model on the render path; a one-line "what moved" per card may come from a session later.

**How**: Build it as fixture views first (the review harness route), then wire it to the daemon view model. The experiment's renderer in the status-board session (`di-board-renderer-v1`) is the layout to match; `brief-status-board.md` is the spec.

**Ref**: dev-brian `~/.local/state/tend/workers/handoffs/document-identity/brief-status-board.md`, `status-board-log.md`; status-board session `sess-9d750cb7-5616`; `packages/kit`

**Now**: A kit view on today's Workers station.

**Toward Tendy**: This is Tendy's board, first slice: the scarf regions of desk v1 are this view split by scarf. Ship it on Workers now, move it under Tendy when the rest exists.

## Comments
