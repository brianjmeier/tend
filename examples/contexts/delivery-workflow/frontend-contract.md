# Public contract for the authored map and list

Import `DeliveryDraw` and `ChildClaim` from `./types` using type-only imports.
The context loop publishes `DeliveryDraw` through ordinary `tend.draw`; `inspect`
returns the same last-committed claim snapshot and observed admission without
waiting for pending work in its declaration to settle. A view can use its regular context-local props and declared action dispatch. No daemon endpoint or
core interpretation of these fields is required.

| Field | Meaning |
| --- | --- |
| `contextId` | This context's declared identity. |
| `admission` | Optional `{mode:"running"|"paused", generation}` from this example's durable admission control. This governs its authored spawn/create/move actions; it does not assert conversation settlement or global workflow state. |
| `sessions` | Current `ContextProps.sessions` facts: id, display name, execution machine, alive, optional conversation summary, timestamps and context-local parent. |
| `activationReceipt` | Nullable historical accepted load receipt: request, declared context, canonical destination name, source digest, activation machine/fingerprint/revision and view status. It does **not** mean the destination is currently active. |
| `source` | Nullable `{directory, retained}` for the configured canonical destination. `retained` observes filesystem existence; it does **not** prove activation or ownership. |
| `children` | This context's authored accepted/pending claims, including children that later moved or disappeared. |
| `children[].key` / `brief` | Author-supplied stable chunk key and task instructions. |
| `children[].originSessionId` | Authenticated spawning caller, or null for a user invocation. This is authored explanation, not global Tend lineage. |
| `children[].displayName` | Unique accepted spawn name used only by this copy's incomplete-spawn reconciliation. |
| `children[].sessionId` | Present once the accepted session identity is recorded. |
| `children[].status` | `pending` or `spawned` describes the authored acceptance/setup record, not current execution or completion. |
| `children[].result` | Optional caller-bound child report. It is unreviewed text; do not infer successful completion from its presence. |

Within the current context, map edges and accessible list rows can join accepted
session IDs against the view's current session props. `RegionProps`, `DeskProps`
and `useContextView` do not currently supply a global context snapshot. A moved
worker is therefore historical/unknown in its origin's view, and current in its
destination's own view. Do not import renderer internals or invent a cross-context
fetch to fill that gap. A later integration must verify an existing public surface
or provide a reviewed neutral projection before claiming a live cross-context map. Do not represent a missing worker
as completed, or a receipt/source existence flag as current readiness. Source
errors and unavailable contexts should retain Tend's existing public frame.

| Declared action | Input | Authority / result |
| --- | --- | --- |
| `inspect` | `{}` | Current-context agents and user; returns `DeliveryDraw`. |
| `setup` | `{id, requestId}` | Present only with destination setup policy. User or the target worker in its current context; returns captured policy/instructions and an accepted configuration receipt. Does not send a new prompt. |
| `pause` | `{}` | User only; closes local authored admission, requests abort for known/claimed conversations and reports per-target acceptance/refusal plus one observed transcript status/error. Includes requested generation, currently observed admission and any claim-read error. No aggregate settled claim. |
| `resume` | `{}` | User only; opens a fresh admission generation without prompting, reviving or restarting any conversation. |
| `create` | `{requestId}` | Present only in configured originating context; returns actual load receipt after accepted activation. No direct agent `contexts.load` tool. |
| `move` | `{id?}` | Present in every copy, with or without `creation`; moves the authenticated agent caller into the already-active destination `id`, or without `id` into the context of this copy's creation receipt (a copy without `creation` refuses the id-less form); returns `{id, contextId}`. The daemon refuses an absent, inactive or incompatible destination before any change. A user cannot impersonate a worker through this action. |
| `spawn` | `{key, brief}` | Current-context agent/user; returns `{id}` for one distinct accepted child, or refuses an unresolved claim. Destination chooses program/model. |
| `report` | `{key, result}` | Only the accepted child authenticated as caller; records unreviewed result. |
| `retain` | `{}` | User only, originating context; returns inspection and keeps source. |
| `remove` | `{}` | User only, originating context; verifies unchanged owned source and removes it. Returns `{contextId, sourceRemoved:true}`; session deletion is not implied. |

`pause`, `resume`, `retain` and `remove` declare human titles. The view offers
Pause and Resume as described below, and must not invent an agent identity for
`move`. Keep action errors visible. Stable RPC `invocationId` belongs to the
existing action dispatch mechanism, outside each authored action's input schema.
A successful exact retry returns its accepted response; repairing a terminal
failed setup uses a fresh invocation ID with the same chunk key.

## Implemented Pause/Resume controls

The view (`tend.view.tsx`) offers `pause` and `resume` as rows of its declared
actions list, each with one press that dispatches the declared action with `{}`.
Each press is gated by its own action name in the optional declared actions the
public context from `useContextView` exposes: Pause appears exactly when `pause` is
declared, Resume exactly when `resume` is, and neither when the context declares no
actions. Admission data is never that authority: a declared press stands with no
`admission` drawn (or no draw at all), and no press appears on a retained
`admission` alone. The declared actions are the context's optional readonly array
of descriptors (`name`, `title`, `takesInput`, optional `primary`); the view reads
their names and nothing else. An admission line above the rows prints
the newest reading the view holds, "unknown · not assumed running" when it holds
none, and says so when the loop's own draw is behind it or silent.

Admission readings are ordered by generation, not by arrival. The reviewed backend
opens a fresh generation on every Pause and every Resume, so the higher generation
is the newer reading; the same generation is the same reading, kept as first held,
and no transition is invented inside a generation. The view keeps the newest
reading across the draws it has seen and every Pause or Resume answer, so an older
loop draw or a late answer never regresses it, and an answer without a readable
admission changes nothing.

Each Pause press is its own numbered request settled only by its own answer. The
answer is decoded field by field: `requestedGeneration`, `admission`, `sessions[]`
(exact `id`, `abort.accepted`/`abort.error`, `observed` transcript facts or
`observationError`) and optional `claimObservationError`. Per target the view
prints the abort's acceptance ("a request, not a stop") and, separately, the
transcript as observed, including "still running when observed"; a refused abort
keeps its error on its target, an observation error stays on its target, a claim
observation error is printed with the note that claimed sessions may be missing
from the targets, and an empty `sessions[]` prints "nothing was aborted". The
summary counts acceptances, refusals and observations and never calls any worker
settled or stopped. Each answer is labelled as the current admission only when the
admission known now is paused at its requested generation; otherwise it is labelled
history (or "not reported" when the answer omitted its generation or admission),
with its per-target outcomes preserved. An answer the view cannot read prints that
and invents no acceptance. Pending and refusals stand beside the press that ran the
verb; only the newest answer is announced.

Resume dispatches `resume` with `{}` and nothing else. Its answer's `admission`
feeds the known reading; the note says the admission was reopened and that no
conversation was prompted, revived or restarted. An unreadable answer says so and
assumes no reopening. Outcomes live in the region's own state, so they survive
Map/List switching; nothing is kept globally. Redirect stays unavailable; `move`
and `report` still take no user press. Verification of these controls belongs to
Codex's focused UI checks and to L7's isolated daemon/browser Pause then Resume
proof; this packet claims neither.

This contract is the bounded continuation example, not the complete lane
coordinator. The authored Pause/Resume backend is bounded to this context's
admission and known/claimed conversations. Its result may be partial or superseded;
show refusal/observation errors and never rename request acceptance to settled.
Redirect, unit reservations, independent review and completion acceptance are not
implemented here and should not appear enabled.
# Reserved next slice: public observation

The current Fable view remains context-local until the separate public-prop
integration is implemented and verified. The approved next contract is optional
`RegionProps.observed` (inherited by `DeskProps`), with public type
`TendObservedContexts` from `tend/kit`. `observeContexts` in the protocol layer
projects the reading daemon's existing snapshot once per snapshot/connection
change; authored views receive the value, never that projector or a client.

The value contains `connection`, `revision` and `contexts`. Context entries carry
`id`, `title`, `updatedRevision`, `frame`, optional declared `actions`, and
`sessions`. Session entries carry `id`, `displayName`, `alive`, `machine`, optional
`createdAt`, `lastActiveAt`, `parentId`, and optional conversation
`{program,status,model?}`. It is deeply read-only. Opaque draws/cards, mail, boards,
status-line text, source, configuration and transport diagnostics are absent.

No snapshot means absent `observed`; that keeps the existing context-local view
valid. `connecting`/`unavailable` with a retained snapshot must say last observed,
never live. `ready` means connected and is not an authored work-completion state.
Join destination identity using an actual receipt contextId or explicit authored
identity; a directory basename is not evidence of that identity. Report a moved
worker's current observed context only when its exact session id is present in
the projection. Missing ids remain unknown; an absent observed context is not a
completed/removed workflow. Map and List retain the same exact identities and
relationship facts, including deeper nesting and cycles without hiding workers.

Existing `stage.openSessionTab` reaches actual sessions through the shell. No new
context-page navigation or action authority is implied. Current-context dispatch
must not become remote-context dispatch. The backend now supplies local authored
Pause/admission/Resume; controls must use those declared actions and preserve their
partial/superseded results. Redirect and cross-context steering remain unavailable.
The Fable view now implements those local controls (see "Implemented Pause/Resume
controls" above); their verification remains separate from this observation slice.


## Available destination setup backend

Optional `DeliveryDraw.arrivals` contains historical moved-session IDs recorded by
arrival, and `setups` contains `{requestId,sessionId,policy,status,acceptance,error?}`. Policy
holds `{model:{provider,modelId},instructions}`. `requested` means an incomplete
attempt with `acceptance: "unknown"`; `failed` retains the SDK/action error and
`acceptance: "unknown"`, since a model change may precede a rejected/lost SDK
acknowledgement. `configured` records `acceptance: "accepted"`, not current model or completed
work. Compare exact session IDs with current public observations. A committed move
can coexist with a failed arrival frame or failed setup. Never portray that as a
rolled-back move, a replacement worker, or proof of destination work completion.

A successful setup request replays its captured policy without another configure.
An explicit fresh request uses current active source policy; ordinary reload alone
never changes live worker configuration. A failed terminal RPC needs a fresh
invocation ID with the same authored request ID for recovery. The backend can
repeat an idempotent model setting after interrupted persistence; the UI must not
claim exactly-once provider delivery. Authored instructions are returned action
content, not an SDK system-prompt change. Spawn supplies initial model/instructions
explicitly and does not add an arrival record. The Fable view has not been changed
in this slice; setup controls remain a separate UI task.
