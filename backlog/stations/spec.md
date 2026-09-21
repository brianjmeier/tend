# Stations

Everything the two September calls, the PoC and the determinism ruling touched,
in one project. Brian, 2026-09-18: "Put everything that is related to this
conversation inside the same project of the backlog. Even if things seem
unrelated, they are going to converge somewhere. I want to prioritize them as a
single project, and then we will prioritize within the project." So this page
holds one ranked table, new and adopted tickets alike, and the order in it is a
proposal for Brian to re-rank.

The directory is named for the recommended word; the word itself is open
([ST-02](issues/02-the-name.md)). If it comes out "Bench" or stays "Context",
the directory is renamed and nothing else here changes.

Evidence: the Tiago 1:1 of 2026-09-17 (`evidence/2026-09-17-tiago-1-1.txt`, mm:ss), the Nakul
monthly of 2026-09-17 (`evidence/2026-09-17-nakul-monthly.txt`, no clock), the PoC under
`poc/dynamic-station/` (`README.md`, `EVAL.md`) with its two reviews, and the
[canvas](https://claude.ai/artifact/6t56RK9qpMbYbXwihFo74K) (pages: Proposals,
Mockups, Nakul, Stock Tend, Plugins and the name, Jev, Stations project).
Vocabulary is [concepts.md](../concepts.md): a station is the unit
`defineContext` declares today; a worker, the conversation, the board and the
desk are Tend's.

## What converges here

**The pitch.** Three starts on the Tiago call (the SDK, the code, the examples)
before the value landed at 33:18: agents reach you in more ways than chat. The
demo runs in that order or it does not land ([ST-01](issues/01-pitch-and-demo.md)).

**The stock cut.** Brian, near the end of the Nakul call: a basic version that
is just stock, you cannot customize anything, is where to start; the plugin
version is a second launch. Stock = the native stations, all on, Workers fixed,
no contexts root in the UI ([ST-03](issues/03-two-launches.md)). The stranger's
page describes only that.

**The extension model.** A station is already a plugin; what a system adds is
provenance. Four origins, one runtime: native (in the bundle, updated with
Tend), installed (a pinned URL), detached (a copy that is yours), written (what
Brian has). Copy, not link; no registry, no loader. The doors and switches are
[ST-05](issues/05-two-doors.md), [ST-06](issues/06-native-switches.md),
[ST-07](issues/07-install-from-url.md); the examples they install are CA-02's;
SDK-07's validate read is the install gate.

**The name.** "Context" collides with the AI word for both listeners; Nakul
votes to keep it once explained; the nine agent-facing action descriptions are
a prompt bug whatever the word ([ST-02](issues/02-the-name.md)).

**Decided renders, under the determinism line.** The PoC asked whether a
station's rows could be decided by a model instead of written as rules. The
ladder said a flash model reaches 95/93% plate/state agreement at 1.8 s and 86%
run-to-run; the adversarial review said a model-chosen verb is one press from
`gh pr merge --auto`, the eval measured agreement with the rules, and nothing
prevented flapping. Brian's ruling of 2026-09-18 settles it: determinism is a
control point. A model decides nothing an `if` can decide. Models may write
presentation words grounded in a fact they can cite, and may answer judgments
over genuinely unstructured input only inside a worker, with a reason, behind a
rail. Verbs are never model-chosen. The ADR is
[ST-12](issues/12-determinism-line-adr.md). Brian added the same day that
deciding a render is fine for some things, as an option, if it is on the
simplification path: it must delete code per context and add one mechanism
once. Faces are half of every context, so what survives of the PoC is the
default decided face ([ST-13](issues/13-words-only-improver.md)): a context
that ships no view gets rows from its facts and guarded actions with no model
at all, and an off-by-default switch lets a model write words and order within
a plate, never a plate, state or verb. The honest eval
([ST-14](issues/14-honest-eval-set.md)), typed verdict tools
([ST-15](issues/15-typed-verdict-tools.md)) and the endpoint
([ST-16](issues/16-inference-endpoint.md)) serve step 2 only and wait behind
the Jev spike ([ST-17](issues/17-jev-ledger-spike.md)).

**Less mechanics slop.** Brian prefers removing what the SDK makes users write
(SDK-01, SDK-06, [ST-11](issues/11-define-context-one-screen.md),
[ST-08](issues/08-board-authoring-is-tends.md)) over replacing decisions.

## The ranked table

A proposal. Brian re-ranks within this project; the order here is the order
the work would be taken in if nobody spoke. New tickets first, then the
adopted ones by their rank in [launch priorities](../launch-priorities.md).
Adopted tickets stay where they are and carry a `Project:` line back here.

Re-ranked 2026-09-18 with simplification as the lens, the day Jev access arrived. Every row says what it does to complexity: subtracts, is a fence, or adds. Subtractions and fences first; additions parked behind the second launch (ST-03) or behind the Jev spike (ST-17). Still a proposal for Brian to re-rank.

| Rank | Ticket | Status | Was | Effect | Why here |
| --- | --- | --- | --- | --- | --- |
| 1 | [ST-12 — The determinism line: an ADR for models in stations](issues/12-determinism-line-adr.md) | ready-for-human | new | fence | Signed first: every later ticket is written under it, and it forbids the mechanisms that would grow. |
| 2 | [ST-19 — Fix with an agent: a station that cannot run still gets one](issues/19-fix-with-an-agent.md) | in-progress | new, #270 | adds a mechanism | Brian: Tend is agent first — a worker can always spawn to fix the config; the fresh install's needs-setup Workers is the first case. |
| 2 | [ST-03 — Two launches: stock first, customizable second](issues/03-two-launches.md) | ready-for-human | PO-03 | subtracts scope | Decides what the first launch does not contain: no install, no detach, no switches, no contexts root in the UI. |
| 3 | [ST-08 — Board authoring is Tend's](issues/08-board-authoring-is-tends.md) | ready-for-agent | WB-08 | subtracts code | Board authoring leaves the examples for the SDK; closes WB-07 by construction. |
| 4 | [SDK-01 — Await a conversation's progress, and an idempotent spawn key](../sdk-generality/issues/01-await-and-spawn-key.md) | ready-for-agent | adopted | subtracts code | Four contexts read pi session files by hand for want of an await; the first user-lib verb that becomes Tend's. |
| 5 | [SDK-06 — A durable per-context store](../sdk-generality/issues/06-context-store.md) | ready-for-agent | adopted | subtracts code | Four hand-rolled per-context stores become one. |
| 6 | [WC-02 — Clarify delegation across contexts](../workers-collaboration/issues/02-cross-context-delegation.md) | ready-for-agent | adopted | subtracts code | Decides which of delegate, enqueue and babysit become Tend verbs; the 2,343-line worker-delegation lib shrinks with each. |
| 7 | [ST-11 — defineContext reads in one screen](issues/11-define-context-one-screen.md) | ready-for-agent | SDK-08 | subtracts reading cost | XS; the DSL in one file, the ifs elsewhere. |
| 8 | [LD-04 — Remove personal vocabulary and stale versions](../launch-decoupling/issues/04-personal-vocabulary.md) | ready-for-agent | adopted | subtracts code | Personal vocabulary out of core; the rename from ST-02, if chosen, rides in the same PR. |
| 9 | [ST-02 — The name: choose it](issues/02-the-name.md) | needs-info | PO-02 | fence | Decide the word once; costs nothing until LD-04 ships it. |
| 10 | [ST-01 — The pitch sentence and the five-minute demo](issues/01-pitch-and-demo.md) | ready-for-human | PO-01 | adds a page | Docs only: the sentence and the demo order. |
| 11 | [LD-02 — Desktop getting-started for a stranger](../launch-decoupling/issues/02-getting-started.md) | ready-for-agent | adopted | adds a page | The stranger's page, stock launch only, with "bring your own pi". |
| 12 | [ST-17 — Jev spike: replay the prs ledger's landings through the six hold criteria](issues/17-jev-ledger-spike.md) | ready-for-agent | new | fence | One spike, information only, that can close ST-13, ST-14 and ST-16. |
| 13 | [ST-13 — A context without a view: the default decided face](issues/13-words-only-improver.md) | ready-for-agent | new | subtracts a face per context; adds one mechanism once | Faces are half of every context (prs 1,337 of 2,707; backlog 1,568 of 3,253); a context that ships no view gets one from its facts and guards — step 1 has no model, step 2 is an off-by-default switch for words and order only. |
| 14 | [ST-18 — Rules proposed, not written: the Retrospective opens a PR with a situation, its rule and its fixture](issues/18-rules-proposed-not-written.md) | ready-for-agent | new | subtracts prompt iteration; adds no runtime mechanism | A model finds the rule, a PR locks it as the code written by hand today, Brian's merge is the lock; the Retrospective's Edit already carries the shape. |
| 15 | [HR-01 — Prove authored human requests and reliable replies](../human-requests/issues/01-authored-request-reply.md) | ready-for-agent | adopted | adds a mechanism | The authored request and reply the quick reply travels through; the one addition the pitch needs. |
| 16 | [ST-04 — Answer a worker where you are: the quick reply](issues/04-quick-reply.md) | ready-for-agent | HR-04 | adds UI | The quick reply; first beyond-chat thing a stranger feels; after HR-01. |
| 17 | [ST-15 — Typed verdict tools](issues/15-typed-verdict-tools.md) | needs-triage | new | subtracts tool surface | One review tool with a typed verdict instead of approve and request-changes as free tools; fold into ST-12's consequences if it stays small. |
| 18 | [REL-04 — Update Tend without manually replacing the app](../releases/issues/04-app-updates.md) | in-progress | adopted | adds a mechanism | In progress; natives update with Tend only if Tend updates. |

### Parked

| Rank | Ticket | Status | Was | Effect | Why here |
| --- | --- | --- | --- | --- | --- |
| parked | [ST-14 — An honest eval set](issues/14-honest-eval-set.md) | ready-for-agent | new | adds a harness | Parked behind ST-17. |
| parked | [ST-16 — A first-party inference endpoint for the daemon](issues/16-inference-endpoint.md) | needs-info | new | adds infrastructure | Parked behind ST-17. |
| parked | [ST-20 — A shipped station composed in memory, not on disk](issues/20-compose-in-memory.md) | needs-triage | #270 follow-up | subtracts a copy | Brian, 2026-09-21: ok as a follow-up. |
| parked | [ST-06 — Native contexts are switches in Settings](issues/06-native-switches.md) | ready-for-agent | CFG-05 | adds a mechanism | Second launch. |
| parked | [ST-05 — Two doors on first run / detach](issues/05-two-doors.md) | ready-for-agent | LD-08 | adds a mechanism | Second launch; waits on CA-02. |
| parked | [ST-07 — Install a context from a URL](issues/07-install-from-url.md) | needs-triage | CFG-06 | adds a mechanism | Second launch; three open questions. |
| parked | [CA-02 — Ship editable examples that fit Tend across surfaces](../context-authoring/issues/02-editable-examples.md) | ready-for-agent | adopted | adds examples | Second launch; the natives ST-05 detaches. |
| parked | [CB-01 — Create a context through an agent session](../context-builder/issues/01-context-builder.md) | ready-for-agent | adopted | adds a mechanism | Second launch. |
| parked | [CFG-01 — Customize conversation presentation without a fork](../configuration/issues/01-no-fork-configuration.md) | ready-for-agent | adopted | adds a seam | After the stock launch. |
| parked | [CFG-02 — Make Pi extension interpretation configurable](../configuration/issues/02-pi-extension-integrations.md) | ready-for-agent | adopted | adds a seam | After the stock launch. |
| parked | [ST-10 — A context that holds no agent](issues/10-no-agent-context.md) | ready-for-agent | WF-06 | adds an example | A proof of SDK generality; after the stock launch. |
| parked | [ST-09 — Is a drawing better than typing: a benchmark](issues/09-drawing-benchmark.md) | ready-for-agent | WB-09 | adds a harness | Brian's own bar for the board; when the board is next touched. |
| parked | [WF-03 — Show context relationships and session movement](../workflow-visualization/issues/03-live-workflow-map.md) | ready-for-agent | adopted | adds UI | When the workflow map is next touched. |
| parked | [HR-02 — Resolve human requests across devices](../human-requests/issues/02-requests-surface.md) | ready-for-agent | adopted | adds UI | The phone half of the quick reply; after ST-04. |
| parked | [WB-07 — The board helpers re-derive what boards knows](../whiteboard/issues/07-board-helper-reuse.md) | needs-triage | adopted | closes | Closes into ST-08. |

## What is not here

The Jev exploration's Depth B (a declarative station as data) and Depth C are
not tickets. Under the determinism line a station's decisions are rules, and a
station whose rules are data is a constrained schema, which the
[context-authoring spec](../context-authoring/spec.md) already refuses and
Brian ruled out again on 2026-09-18: "we have been there before and it is too
limiting." Stations stay ordinary code; the default face (ST-13) is Tend's, not a schema the author fills in. This does
not come back.
