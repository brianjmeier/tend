# One action seam for the person and every agent

Date: 2026-10-01
Status: proposed. Brian reviews it in the DAY-05 pull request.

Amends [generic session grants](2026-09-27-generic-session-grants.md),
[reviewed grants](2026-09-30-reviewed-grants.md) and
[every UI action is agent-callable](2026-10-01-every-ui-action-is-agent-callable.md).

## Context

Brian, 2026-10-01: after the expose pass, "refactor how actions are exposed so
the UI and the agent are a polymorphic seam of the same module — one
declaration of an action, with the person (view dispatch) and agents (tools,
under grants and review) as callers of it". A double, the Day assistant and a
project agent are then ordinary callers, not special cases.

What stood before this change:

- An action is already declared once (`actions.<name>` in `defineStation`), and
  the daemon's `invokeAction` is already the one route for the view's dispatch,
  ⌘K, an agent's tool and another station's agent.
- But the route treated its callers differently. An agent's call met the
  `confirm` field, the grant, the review and the journal. The person's call met
  none of them: its confirmation lived only in the view's dialog, and nothing
  recorded it. A view that forgot its dialog, or a second view pressing the same
  action (Day's Take of another station's act), had no confirmation at all.
- `delegable` was allowed only beside `access: "user"`. Ten Workers presses
  are `access: "context"` because Workers' own agents hold them through
  session grants; making them `user` would take them from those agents.
- No view could press another station's action as the person, so a proposal
  that "runs the owning station's own path" had no path to run.

## Options

### A. The daemon route is the seam (recommended)

Keep the declaration where it is and make `invokeAction` treat every caller
the same way, in one place, in this order:

1. **Access.** Who may reach the action at all: the person always; an agent of
   the station under its owner's `for: "session"` grant; any agent — the
   station's own or another's — under a `for: "user"` grant when the action is
   `delegable`. `delegable` may now stand beside `access: "context"` too: the
   station's own agents keep their session route, and another station's agent
   reaches it only through a user grant, so it acts in the person's place.
2. **Confirmation.** An action that declares `confirm: "<field>"` refuses
   every call that does not set that boolean to `true` — the person's
   included. The page's dialog is what sets it; a second page that presses the
   action (Day's Take) reads `confirm` from `tend.stations.actions()` and asks
   the same question before it sets it.
3. **Review.** A call under a `review: "issuer"` grant is judged by the issuing
   station first, as before. The person holds no grant and is never reviewed.
4. **Record.** Every call is one daemon journal entry: an agent's under the
   grant that admitted it (unchanged), and the person's as a person entry —
   operation, input digest, outcome — with no grant and no raw input. The
   issuer read `grants.calls` is unchanged.

A view gains `stage.dispatchStation(station, action, input)`: the person's own
call to another station's action through the same route. It is the person's
authority, which ⌘K already exposes for titled actions.

Station code stops branching on caller kind for authority: an agent that
reached a `delegable` action that is not `all`, and is not one of the
station's own sessions, holds the person's grant, so the station treats it as
the person's hand (`handOf` in the shared caller lib). Records still name the
agent that acted.

Cost: a page that confirms must send its field (PRs' Close did not). Every
person call writes one small journal file.

### B. A userland `defineAction` wrapper

A shared lib wraps each action's `run` with a per-caller confirm check and a
station-side record, and each station declares its actions through it. Core
stays as it is.

Rejected: the record would be a station's word, not a daemon fact, while
doubles' records already come from the daemon journal (the gate ADR, point 6);
a station that skips the wrapper has no seam; and the context-local presses
still cannot be granted without a core change.

### C. Adapters per caller

The declaration names its callers — `person: { confirm, view }`,
`agent: { review, describe }` — and core derives one adapter for each.

Rejected: a new SDK concept with workflow-shaped fields, where the generality
principle wants fewer. Every policy it would hold already has a home on the
action (`confirm`, `delegable`, `grantResource`) or on the grant (`review`).

## Decision (proposed)

Option A. Core learns no workflow concept: the four steps read only fields
the action and the grant already declare.

- `delegable: true` is allowed beside `access` absent, `"context"`,
  `"station"` or `"user"`; still refused beside `"all"`.
- `confirm` is enforced for every caller, before admission and before the
  journal.
- The person's calls are journaled as person entries when the daemon has a
  journal.
- `tend.stations.actions()` lists context-local delegable actions too, with
  their `access`.
- `RegionStage.dispatchStation(stationId, action, input)` presses another
  station's action as the person.

What it carries in the example stations:

- Workers' archive, fileWorker, newFolder, renameFolder, removeFolder,
  sortFolder, groupWorkers, promote, models and babysit become `delegable`;
  their Workers keep them. A foreign granted agent is the person's hand.
- PRs' Push is `delegable`, held by nobody until a station grants it; its
  code treats a granted agent as the person's hand. Clean up declares
  `confirm`, and Workers' page asks before it presses.
- Day's own presses are exposed the same way, except **What the assistant
  may do**, which decides what agents hold: grant authority is never
  delegated (grants ADR), so it stays the person's.
- **What the assistant may do** (Day's settings) lists every station's
  agent-callable actions from `tend.stations.actions()`. A ticked operation
  rides the assistant's reviewed grant; Day's review lets it through by an
  `if` while it is still ticked. An unticked one stays reachable as a
  proposal: `proposeAction {station, action, input, reason}`, whose Take
  presses the owning station's action through `dispatchStation`, asking its
  confirmation first.

## Reversibility

Each step is one branch in `invokeAction` or one admission rule; reverting
the commit restores the old route. Stations keep working if the person's
journal is absent (test daemons have none).

## Open questions for Brian

1. Should a person's call be readable by stations (a `calls` read of the
   actions a station owns), or is the daemon record enough for now?
2. A ticked action that declares `grantResource` would need per-resource
   picks. The picker lists those disabled for now.
3. Remote stations are still not listed by `tend.stations.actions()`.
