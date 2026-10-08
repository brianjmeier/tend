# Built views lock with their station; agents bind declared parameters

Date: 2026-10-07
Status: accepted in direction by Brian on 2026-10-07 (answers below); the new
SDK verbs are presented to him before they ship. Design:
[the station foundation](../station-foundation.md).

Amends [agent context replacement](2026-09-16-agent-context-replacement.md),
[session-owned contexts](2026-09-17-session-owned-contexts.md) and
[generic session grants](2026-09-27-generic-session-grants.md).

## Context

Brian, 2026-10-07: a Builder Tendy writes a station's UI freely at setup, in
place on the board; once he approves it, it is locked, and only a change he
asks for and approves can alter it. The Tendy that lives on the station every
day may only hook the parameters the view exposes to rules and monitors.

What stands today:

- Station source changes only through `stations.load` create or replace, which
  is user-only over the wire (`apps/daemon/src/transport/procedures.ts:446-448`)
  and reachable by trusted station code with a live lease
  (`apps/daemon/src/stations/station-load.ts:233-241`). A replace carries
  `expectedSourceDigest` and a change message and is logged in
  `station-change-log.ts`.
- An agent reaches a replacement only through a station action. Workers'
  `replaceStation` opens a confirm ask and `landReplacement` loads the exact
  bytes the person allowed
  (`examples/stations/brian/stations/workers/replacement/station-replacement.ts:153-196`).
- A session can host its own station (`hostOwned`,
  `apps/daemon/src/stations/station-hosting.ts:3073`); promotion is one press.
- Grants name only action operations and resources, matched exactly
  (`apps/daemon/src/sessions/grant-store.ts:218-222`). No grant names a daemon
  procedure.
- Station settings are declared with `setting.*`, written by the user-only
  `stations.configure`, and stored as `settings.json` inside the station source
  tree, where they feed the source digest and the activation fingerprint
  (`station-discovery.ts:1226-1230`).
- A view module exports `default`, `Desk`, `present`, `conversation` and, on
  `codex/tendy-companion`, `boardViews` drawn by `kind: "view"` board shapes.
  Nothing declares what a view exposes.

## Decision 1 — what the lock covers

### A. The whole station source (chosen)

The approved station is the lock: controller, view module and manifest
together, pinned by the source digest `stations.load` already checks. Approve
is the session-owned station's promotion; every later change is a replacement
behind the person's Allow press. No new lock state exists.

Cost: a small controller fix needs the same review as a new view.

### B. The view module only

A separate view digest is pinned; the controller stays freely replaceable by
agents. This needs a second digest, a second admission path and a rule for
which files belong to the view.

Rejected direction: an agent could change what an approved face shows by
changing the facts behind it, so the person's approval would not mean what it
appears to mean.

## Decision 2 — where parameter bindings live

### A. Core declares parameters; the daemon stores bindings (chosen)

A view module exports `parameters` (kind, label, initial value per name). The
daemon validates the manifest when it builds the view and keeps one binding
document per station in its state directory, outside the source tree. One
generic grantable operation, `parameters.<station>.bind`, writes it; the
person's parameter sheet calls the same route. The daemon refuses a name the
manifest lacks or a value of the wrong kind. The controller reads
`tend.parameters` and views read `useParameters()`; both update without a
reload because no source byte changed.

A binding is `{ kind: "value" }`, `{ kind: "rule", rule }` or
`{ kind: "monitor", monitor }`. Tend stores rule names verbatim and the
station resolves them; core never evaluates a rule. A monitor name must name
one of the station's monitors (Decision 4); binding to it subscribes the
parameter.

Cost: one SDK export, one daemon store, one grantable operation, presented to
Brian before it ships as every new SDK verb is.

### B. Each station authors its own bindings action and store

No core change. Every station that wants bindings writes an action, a store
and a validator, and each one can disagree about what a parameter is. A
station agent's reach differs per station.

Rejected direction: the same concept would be implemented once per station,
and the lock boundary would depend on each station validating correctly.

### C. Bindings in `settings.json`

Rejected: settings live in the source tree, so every binding write would change
the digest the lock pins and reload the station, and `stations.configure` is
user-only.

## Decision 3 — Builder and station agent are grants, not kinds

Neither role is a session kind. A Builder is a session holding a session-owned
station plus the station actions that draft and land a replacement. A station
agent is a session whose grant names `parameters.<station>.bind`, the
station's own actions and the action that drafts a replacement proposal, and
nothing that reaches `stations.load`. Brian, 2026-10-07: both the person and
the station agent may propose a source change, controller included; every
change lands only through the person's Allow. The daemon's exact-match grant
check is the enforcement.

## Decision 4 — monitors are Tend's; consumers subscribe

Workers' monitors (`lib/worker-monitors.ts`, `lib/monitor-runtime.ts`) are a
named check that runs on a cadence, keeps its last result and reports changes.
Brian, 2026-10-07: the concept extends past Workers (PRs could learn when to
redraw through one), so Tend owns it, as it took over board authoring in
ST-08. Bindings need it from the first slice.

### A. One daemon owner for monitors (chosen)

A station declares or creates named monitors; one daemon owner under the
runtime runs them with bounded time and failures, keeps each last result and
publishes it to the owning controller, to bound parameters and, as mail on
change, to a subscribed session. Workers' monitors move onto it with their
limits as Workers' own declared limits.

Cost: a new daemon owner with scheduling, and an SDK surface presented before
it ships.

Name, settled by debate on 2026-10-08: the noun stays `monitor`, the check
Tend runs, already Workers' word; `subscribe` is what a parameter binding or a
session does with one. `subscription` was rejected because it already means the
person's Claude or Codex plan in agent policy and model routing, and because
the primitive does the work rather than waiting for it.

### B. Keep monitors as authored library code

Each station that wants one copies Workers' library. Rejected: bindings would
have no single thing to name, and every copy would carry its own scheduler.

## Decision 5 — a kit change triggers a repair check

A kit release that changes a component rebuilds every installed station's view
against the new kit and renders its board views headlessly. Clean stations
stay as they are; a failing one keeps its last good build, says its view is
stale, and gets a Builder repair that lands through Allow.

## Consequences

- A view's parameters become its public interface for agents; changing them is
  a source change and needs Allow.
- Approval shows the view at desktop and phone width before the press.
- The person's parameter sheet and an agent's binding are the same write,
  recorded the same way.
- A kit change that alters a component used by a locked view is surfaced as a
  repair the Builder drafts and the person allows.
- Tend core gains no workflow meaning: parameters, bindings and monitors
  are typed values and named checks; what a rule or a check means stays in
  station code.

## Open question

Agent-written monitors: Workers' monitors run a body an agent wrote at runtime
with daemon authority. Keep that path, and under which grant and sandbox, or
allow only monitors declared in locked source?
