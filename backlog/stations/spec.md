# Stations

Everything the two September calls, the PoC and the determinism ruling touched,
in one project. Brian, 2026-09-18: "Put everything that is related to this
conversation inside the same project of the backlog. Even if things seem
unrelated, they are going to converge somewhere. I want to prioritize them as a
single project, and then we will prioritize within the project." So this page
holds one ranked table, new and adopted tickets alike, and the order in it is a
proposal for Brian to re-rank.

Brian chose **Station** on 2026-09-26 for the product, code and folders, not
only the UI. [ST-02](issues/02-the-name.md) records the decision;
[ST-28–ST-34](#station-vocabulary-migration) carry the unfulfilled migration.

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

**The stock cut.** Brian, near the end of the Nakul call, wanted a stock first
experience. His 2026-09-23 ruling keeps one launch named Tend: Workers, Pull
requests and Tunnels are managed and on by default; customization is offered
in the same build behind one labelled beta setting
([ST-03](issues/03-two-launches.md)). The stranger's page leads with stock use.

**The extension model.** A station is already a plugin; what a system adds is
provenance. Four origins, one runtime: native (in the bundle, updated with
Tend), installed (a pinned URL), detached (a copy that is yours), written (what
Brian has). Copy, not link; no registry, no loader. The doors and switches are
[ST-05](issues/05-two-doors.md) and [ST-06](issues/06-native-switches.md);
the examples are CA-02's. For installation from a Git address, the
[plugin installer](../toolkit-plugins/issues/06-install-a-plugin.md)
supersedes the proposed context installer and its validation step.

**The name.** "Context" collides with the AI word for both listeners; Nakul
voted to keep it once explained. Brian chose Station for all current Tend
domain vocabulary. The nine agent-facing action descriptions still need
repair, now in [ST-28](issues/28-public-station-contract.md).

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

## Station vocabulary migration

This ordered series implements the ST-02 decision. It is a migration of one
Tend concept, not a new workflow concept. The existing station UI,
`defineStation`, `StationConfig` and `tend.station.ts` are partial progress;
`contextId`, `contextsDirectory`, `apps/daemon/src/contexts/`, persisted state
and wire remain. `context` still names an LLM's window and React context.
Each ticket has its own gate; legacy names are retired only after the
daily-driver and remote update are proved.

| Order | Ticket | Depends on | Result |
| --- | --- | --- | --- |
| 1 | [ST-28 — One public station contract](issues/28-public-station-contract.md) | ST-02 | Canonical SDK/tool names and agent descriptions, bounded aliases. |
| 2 | [ST-29 — Station names for authored source and its roots](issues/29-authored-station-source.md) | ST-28 | Entry files, source roots, templates and deterministic discovery. |
| 3 | [ST-30 — Name station owners in daemon and renderer code](issues/30-station-code-owners.md) | ST-28 | Code and folder ownership, without touching other meanings of context. |
| 4 | [ST-31 — Versioned station state and wire across devices](issues/31-versioned-station-state-and-wire.md) | ST-28–ST-30 | Lossless state/settings migration and desktop, mobile and remote wire cutover. |
| 5 | [ST-32 — Cut over the installed stations with a proved rollback](issues/32-installed-station-cutover.md) | ST-29, ST-31 | Backup-backed daily-driver, ai-sharing and remote proof. |
| 6 | [ST-33 — One station vocabulary in current docs and gates](issues/33-station-docs-and-gates.md) | ST-28–ST-31 | Governing docs, examples and cross-tree gates. |
| 7 | [ST-34 — Retire the legacy Tend-context aliases](issues/34-retire-context-aliases.md) | ST-32, ST-33 | One vocabulary, with old-schema decoders only where needed. |

ST-29 and ST-30 can proceed in parallel after ST-28; ST-32 and ST-33 can
proceed in parallel once their prerequisites pass. Historical quotes,
versioned schema fixtures and third-party vocabulary keep their literal text.

## The ranked table

A proposal. Brian re-ranks within this project; the order here is the order
the work would be taken in if nobody spoke. New tickets first, then the
adopted ones by their rank in [launch priorities](../launch-priorities.md).
Adopted tickets stay where they are and carry a `Project:` line back here.

Re-ranked 2026-09-18 with simplification as the lens, the day Jev access arrived. Every row says what it does to complexity: subtracts, is a fence, or adds. Subtractions and fences first; additions marked beta follow the stock-first path in the same launch (ST-03). Still a proposal for Brian to re-rank.

| Rank | Ticket | Status | Was | Effect | Why here |
| --- | --- | --- | --- | --- | --- |
| 1 | [ST-12 — The determinism line: an ADR for models in stations](issues/12-determinism-line-adr.md) | ready-for-human | new | fence | Signed first: every later ticket is written under it, and it forbids the mechanisms that would grow. |
| 2 | [ST-19 — Fix with an agent: a station that cannot run still gets one](issues/19-fix-with-an-agent.md) | done | new, #270 | adds a mechanism | Brian: Tend is agent first — a worker can always spawn to fix the config; the fresh install's needs-setup Workers is the first case. |
| 2 | [ST-03 — Stock first, customization beta in the same launch](issues/03-two-launches.md) | done | PO-03 | fence | Records Brian's one-launch ruling; the beta implementation remains in ST-05/06/07 and the alpha launch plan. |
| 3 | [ST-08 — Board authoring is Tend's](issues/08-board-authoring-is-tends.md) | done | WB-08 | subtracts code | Board authoring leaves the examples for the SDK; closes WB-07 by construction. |
| 4 | [SDK-01 — Await a conversation's progress, and an idempotent spawn key](../sdk-generality/issues/01-await-and-spawn-key.md) | ready-for-agent | adopted | subtracts code | Four contexts read pi session files by hand for want of an await; the first user-lib verb that becomes Tend's. |
| 5 | [SDK-06 — A durable per-context store](../sdk-generality/issues/06-context-store.md) | ready-for-agent | adopted | subtracts code | Four hand-rolled per-context stores become one. |
| 6 | [WC-02 — Clarify delegation across contexts](../workers-collaboration/issues/02-cross-context-delegation.md) | ready-for-agent | adopted | subtracts code | Decides which of delegate, enqueue and babysit become Tend verbs; the 2,343-line worker-delegation lib shrinks with each. |
| 7 | [ST-11 — defineContext reads in one screen](issues/11-define-context-one-screen.md) | done | SDK-08 | subtracts reading cost | XS; the DSL in one file, the ifs elsewhere. |
| 8 | [LD-04 — Remove personal vocabulary and stale versions](../launch-decoupling/issues/04-personal-vocabulary.md) | ready-for-agent | adopted | subtracts code | Personal vocabulary out of core; station renaming has its own ST-28–ST-34 migration. |
| 9 | [ST-02 — The name: choose it](issues/02-the-name.md) | done | PO-02 | fence | Brian chose Station; ST-28–ST-34 implement it separately from LD-04. |
| 10 | [ST-01 — The pitch sentence and the five-minute demo](issues/01-pitch-and-demo.md) | ready-for-human | PO-01 | adds a page | Docs only: the sentence and the demo order. |
| 11 | [LD-02 — Desktop getting-started for a stranger](../launch-decoupling/issues/02-getting-started.md) | ready-for-agent | adopted | adds a page | The stranger's page, stock launch only, with "bring your own pi". |
| 12 | [ST-17 — Jev spike: replay the prs ledger's landings through the six hold criteria](issues/17-jev-ledger-spike.md) | ready-for-agent | new | fence | One spike, information only, that can close ST-13, ST-14 and ST-16. |
| 13 | [ST-13 — A context without a view: the default decided face](issues/13-words-only-improver.md) | ready-for-agent | new | subtracts a face per context; adds one mechanism once | Faces are half of every context (prs 1,337 of 2,707; backlog 1,568 of 3,253); a context that ships no view gets one from its facts and guards — step 1 has no model, step 2 is an off-by-default switch for words and order only. |
| 14 | [ST-18 — Rules proposed, not written: the Retrospective opens a PR with a situation, its rule and its fixture](issues/18-rules-proposed-not-written.md) | ready-for-agent | new | subtracts prompt iteration; adds no runtime mechanism | A model finds the rule, a PR locks it as the code written by hand today, Brian's merge is the lock; the Retrospective's Edit already carries the shape. |
| 15 | [HR-01 — Prove authored human requests and reliable replies](../human-requests/issues/01-authored-request-reply.md) | ready-for-agent | adopted | adds a mechanism | The authored request and reply the quick reply travels through; the one addition the pitch needs. |
| 16 | [ST-04 — Answer a worker where you are: the quick reply](issues/04-quick-reply.md) | ready-for-agent | HR-04 | adds UI | The quick reply; first beyond-chat thing a stranger feels; after HR-01. |
| 17 | [ST-15 — Typed verdict tools](issues/15-typed-verdict-tools.md) | needs-triage | new | subtracts tool surface | One review tool with a typed verdict instead of approve and request-changes as free tools; fold into ST-12's consequences if it stays small. |
| 18 | [REL-04 — Update Tend without manually replacing the app](../releases/issues/04-app-updates.md) | in-progress | adopted | adds a mechanism | In progress; natives update with Tend only if Tend updates. |

### Fresh-install and configuration bugs from the 2026-09-23 headless run

| Ticket | Status | Owner |
| --- | --- | --- |
| [ST-27 — Settings says when the station list cannot be read](issues/27-stations-list-refusal.md) | done | Includes the switch-schema decoder and visible refusal from the planning branch's former ST-21. |
| [ST-22 — Saved station settings reach the running code](issues/22-settings-reach-running-code.md) | ready-for-agent | Configuration must reach the activated controller. |
| [ST-23 — Removing a repository leaves the Workers roster readable](issues/23-roster-survives-repositories-change.md) | ready-for-agent | Historic roster entries remain readable after settings change. |

### Parked

| Rank | Ticket | Status | Was | Effect | Why here |
| --- | --- | --- | --- | --- | --- |
| parked | [ST-14 — An honest eval set](issues/14-honest-eval-set.md) | ready-for-agent | new | adds a harness | Parked behind ST-17. |
| parked | [ST-16 — A first-party inference endpoint for the daemon](issues/16-inference-endpoint.md) | needs-info | new | adds infrastructure | Parked behind ST-17. |
| parked | [ST-20 — A shipped station composed in memory, not on disk](issues/20-compose-in-memory.md) | needs-triage | #270 follow-up | subtracts a copy | Brian, 2026-09-21: ok as a follow-up. |
| beta | [ST-06 — Native contexts are switches in Settings](issues/06-native-switches.md) | ready-for-agent | CFG-05 | adds a mechanism | Same-launch customization beta. |
| beta | [ST-05 — Two doors on first run / detach](issues/05-two-doors.md) | ready-for-agent | LD-08 | adds a mechanism | Same-launch customization beta; waits on CA-02. |
| superseded | [ST-07 — Install a context from a URL](issues/07-install-from-url.md) | wontfix | CFG-06 | uses the plugin installer | Joined to [PLUG-06](../toolkit-plugins/issues/06-install-a-plugin.md). |
| beta | [CA-02 — Ship editable examples that fit Tend across surfaces](../context-authoring/issues/02-editable-examples.md) | ready-for-agent | adopted | adds examples | Same-launch beta; ST-05 detaches the natives. |
| beta | [CB-01 — Create a context through an agent session](../context-builder/issues/01-context-builder.md) | ready-for-agent | adopted | adds a mechanism | Same-launch customization beta. |
| parked | [CFG-01 — Customize conversation presentation without a fork](../configuration/issues/01-no-fork-configuration.md) | ready-for-agent | adopted | adds a seam | After the stock launch. |
| parked | [CFG-02 — Make Pi extension interpretation configurable](../configuration/issues/02-pi-extension-integrations.md) | ready-for-agent | adopted | adds a seam | After the stock launch. |
| parked | [ST-10 — A context that holds no agent](issues/10-no-agent-context.md) | ready-for-agent | WF-06 | adds an example | A proof of SDK generality; after the stock launch. |
| parked | [ST-09 — Is a drawing better than typing: a benchmark](issues/09-drawing-benchmark.md) | ready-for-agent | WB-09 | adds a harness | Brian's own bar for the board; when the board is next touched. |
| parked | [WF-03 — Show context relationships and session movement](../workflow-visualization/issues/03-live-workflow-map.md) | ready-for-agent | adopted | adds UI | When the workflow map is next touched. |
| parked | [HR-02 — Resolve human requests across devices](../human-requests/issues/02-requests-surface.md) | ready-for-agent | adopted | adds UI | The phone half of the quick reply; after ST-04. |
| closed | [WB-07 — The board helpers re-derive what boards knows](../whiteboard/issues/07-board-helper-reuse.md) | done | adopted | closes | Closed into ST-08. |

## What is not here

The Jev exploration's Depth B (a declarative station as data) and Depth C are
not tickets. Under the determinism line a station's decisions are rules, and a
station whose rules are data is a constrained schema, which the
[context-authoring spec](../context-authoring/spec.md) already refuses and
Brian ruled out again on 2026-09-18: "we have been there before and it is too
limiting." Stations stay ordinary code; the default face (ST-13) is Tend's, not a schema the author fills in. This does
not come back.

## Reconciled ticket index

These tickets are also indexed in [the canonical backlog](../README.md).

| Ticket | Status |
| --- | --- |
| [ST-21 — ST-16's inference key is a credential, entered in Settings › Credentials](issues/21-inference-key-as-credential.md) | needs-triage |
| [ST-24 — Fix with an agent reaches a running station that declares no agent program](issues/24-repair-reaches-a-station-without-an-agent.md) | needs-triage |
| [ST-25 — The sentences on a station's load path still say "context" and "defineContext"](issues/25-load-path-speaks-station.md) | ready-for-agent |
| [ST-26 — The repair-spawn tests wire a whole `ConversationCustody`, not a one-member partial](issues/26-a-whole-custody-for-tests.md) | needs-triage |
