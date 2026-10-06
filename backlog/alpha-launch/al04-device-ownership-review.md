# AL-04 device ownership review

Status: review memo for Brian; no architecture choice is approved here.

## Question

Should device choice mean (A) one machine-bound Workers station on each
available machine, with a delegation routed to the selected station, or (B) one
Workers station that accepts a per-session machine and routes each spawn?

## Existing contract and implementation

The current SDK says a station declares one machine and terminal. A session
records those facts at spawn; the owning context supplies the lifecycle owner.
`sessions.spawn` takes no machine override. Move is ownership-only and requires
the destination context to share the session's machine and terminal. Revive
uses the stored launch through the recorded machine. Remote hosting syncs and
activates a context on the declared machine, where its action closures run.

In the current Workers source, `delegate` is an authored action, exposed to the
user and agents from the same schema and implementation. It is `access: "all"`
so other contexts' agents can call it. Its `run` enqueues a durable launch;
the controller provisions the workspace and then spawns through the station's
`tend.sessions`. The settings select one station machine, and the New Worker
intake currently passes a single-option `Where` field that does not affect the
action input. Thus UI/agent parity already has the right seam: the authored
action. The absent part is destination ownership and a real destination choice.

## A — machine-bound Workers station instances

Each available device hosts its own Workers context instance and durable
roster. Choosing a device chooses which instance's `delegate` action is called;
the action schema itself need not accept an arbitrary host string. An agent
can invoke another machine's `access: "all"` action over the authenticated
daemon channel. The current authored view's `dispatch` is bound to its own
context, however, so it cannot invoke a different instance's action. The UI
needs an app-level New Worker affordance that targets the chosen context's
ordinary action route, or a narrowly amended targeted dispatch surface. A
local context closure must not call another action route. A stale or
unreachable instance refuses with the hosting or action-routing reason; it
must not fall back to another machine.

- **Custody:** the selected instance owns the new session, its machine,
  terminal, lifecycle hooks, roster and recovery. A Worker cannot be attached
  to another machine by editing a label or guessing an id.
- **Actions:** choice is among authorized station targets. The UI target
  chooser and agent action catalogue must resolve to the same context/action
  route and its existing access checks. If a schema field is desired for both
  UI and agents, it must resolve only to an explicitly admitted instance and
  must be checked again by the action.
- **Code and credentials:** existing remote hosting transfers the fingerprinted
  context source and activates it on that instance's host. Host-specific
  credential stores already stay with their host. A new remote instance still
  needs source/settings setup and a clear identity; context ids are globally
  unique, so two simultaneously hosted instances cannot both be named `workers`.
- **Workspace:** provisioning naturally runs on the selected host through that
  host's terminal and configured repository/program. The roster's paths remain
  local to its owning host. Each instance needs its own state namespace; sharing
  a roster across machines would require a separate coordination design.
- **Move, revive, restart:** moves remain legal only to a context with matching
  machine and terminal. A Worker moved away is no longer in that station's
  custody; its lifecycle owner remains recorded. Revive/restart continue through
  its recorded machine and launch. Machine loss produces a clear unavailable
  owner refusal, not a local respawn.
- **Tradeoff:** fits current Tend ownership rules, but presents multiple
  Workers regions/identities unless the UI provides an authored target selector.
  Cross-device roster visibility and worker-to-worker coordination are not
  shared automatically. In particular, current Workers background delegation
  records the calling session as supervisor and its mail path expects both
  sessions in the destination context's session map. An agent on another daemon
  can reach the all-access action, but that existing supervisor/mail path cannot
  notify the remote supervisor. Cross-machine agent delegation therefore must
  either refuse background role for a foreign supervisor (frontline only), or
  wait for a generic cross-machine relationship and mail contract. It must not
  accept background work silently without its promised completion/failure
  notification.

## B — one station with per-session machine routing

The action schema would accept a destination device, and both UI and agents
would call that one action. This is a direct-looking `Where` control, but the
action's context owns the session and runs on its own machine today. Calling
`tend.sessions.spawn` there necessarily spawns there. Implementing B therefore
requires a new authored routing/custody layer or a generic spawn-machine
override plus durable destination ownership semantics.

- **Custody:** must define whether the initiating context or destination
  machine's context owns the session and lifecycle hooks. Current move,
  action-scope, and `sessionLifecycle` rules assume one owning context, and
  context agent tools follow moves.
- **Actions/security:** the destination cannot be an unchecked host string or
  client-supplied machine id. Admission must resolve a current authorized
  destination, check its availability and terminal/program offer, bind the
  accepted launch to that exact destination, and recheck at commit. Refuse stale,
  unauthorized, ambiguous, or unavailable destinations without fallback.
  The UI and agent must call the same `delegate` schema/action; a privileged UI
  spawn would split authorization.
- **Code and credentials:** a remote target needs the trusted launch code and
  host-local credentials on that machine. The action host cannot pass secret
  values or treat an agent's requested machine as trusted code. Either the
  target's authored action must execute the spawn, or the plan must specify a
  separately authenticated remote spawn capability and its source/generation
  binding.
- **Workspace:** cloning, shared checkout admission, cleanup, and path records
  must be rooted on the selected host. The current single-host workspace
  controller cannot provision remotely merely by changing `sessions.spawn`.
- **Move, revive, restart:** the record must retain selected machine, terminal,
  workspace host and owner across moves, archive/restore and restart. A revived
  Worker must launch on that same machine. Existing same-home move refusal and
  owner lifecycle dispatch need an explicit reconciliation with any
  cross-machine owner/runner split.
- **Tradeoff:** gives one region and one roster, but changes core custody and
  remote execution contracts. It is not safe to prototype as a generic spawn
  override before those laws are written into the plan.

## Review direction, still open

The least disruptive path is A: route the user's and agent's request to a
machine-bound Workers instance and keep each instance's roster/workspaces
host-local. This preserves the recorded-machine, action, and revive contracts.
It does not settle how a single New Worker intake chooses among instances,
how unique instance ids/titles appear, or whether a shared cross-machine roster
is required. Brian's decision is needed on those product/ownership points before
amending the relevant ADR and architecture or changing the SDK.

## Next implementation gate

After Brian chooses the ownership model, record the decision in the relevant ADR and architecture. For A, specify
the authored instance identity and the UI's target-action routing, then prove
one user launch on each of two machines, one same-machine agent launch on each,
cross-machine agent delegation refusal/notification semantics, refusal for
unavailable and unauthorized targets, and restart/revive/move custody. For B, first specify
the generic SDK/daemon spawn authorization, durable owner versus runner,
remote source/credential binding, host-local workspace lifecycle, and move/
restore rules; only then prototype. No two-machine integration proof was run in
this review clone.
