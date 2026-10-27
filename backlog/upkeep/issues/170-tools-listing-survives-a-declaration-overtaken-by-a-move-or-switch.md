# UPK-170 — A session's tool list keeps its station's grants when a move or a program switch overtakes the declaration

ID: UPK-170
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-258 (report 109). On dev-brian, PRs fixer tidy-gecko (moved in from Workers the day before) was switched from Claude Code to Pi. Pi's Tend tools were exactly the base set: no `actions.prs.*` and no `board.*`. It pushed its fix but could not file `actions.prs.report`. The daemon log showed "The session capability owner changed during declaration" 30 times that day across PRs and Workers sessions.

The `tools` procedure (`apps/daemon/src/transport/procedures.ts`) declared a session's grants with `ensureAgentCapabilities` and then read them with `agentGrants`, as two separate steps, and picked action tools by the caller's own `stationId`:

- A move landing between the two steps revoked the old station's grants before the record changed hands. The read then found no grants, and the listing succeeded with only the base set.
- A switch committing a new credential mid-declaration threw "owner changed during declaration". Nothing retried it, so the listing was refused.

Neither case changed the session's later surface, so the bridge kept the bare list. A plain move followed by a switch was never the problem: it lists the PRs grants on main.

## What

- `SessionHost.agentReach(sessionId, issuer)` declares the grants and reads them for the one station that holds the session throughout. It reads behind the same move and grant-transition barriers the declaration uses. If the holder changed, or the declaration lost its owner, it declares again against the current station, within the declaration budget. It logs whether the retry settled or failed, naming the station.
- `tools` takes its mail policy, its grants and its action tools from that one answer.
- `code.run`'s refusal of station actions is unchanged.

Tests (`apps/daemon/src/conversations/conversation-host-switch.test.ts`):

- a switch to Pi keeps the declared actions
- a Workers session moved into PRs and then switched to Pi lists `actions.prs.*`
- a declaration overtaken by a move is retried against PRs (red on main)
- a declaration overtaken by a switch commit is retried (red on main)
- a listing made while another declaration is pending gets the grants

`walking-skeleton.test.ts`: a station reload that adds an action sends `tools/list_changed` to a live Pi bridge, and its next listing has the action. Two procedures tests now count declarations through the station's capability hook rather than a patched method.

## Comments

- Landed in the commit that carries this ticket (fix(daemon): a session's tool list keeps its station's grants when a move or switch overtakes the declaration).
