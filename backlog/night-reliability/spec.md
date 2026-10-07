# First Night reliability

Created: 2026-10-07
Status: research complete; scoped follow-ups open

Brian requested that the first Night observation log become actionable local
tickets, with deeper MCP and per-double investigation using Luna agents. He
also requested a visual explanation of how to inspect Night and improvements
to Day's confusing UI. This effort files findings; it does not repair the live
run or approve its pending decisions.

## Scoped delivery projects

[Seven project charters](projects/README.md) adopt all twelve canonical NIGHT
tickets with one primary owner per ticket. Diagnostics, feed input, double
decisions, raw results, coupled work, ask safety and dependency publication
have independent exclusions, milestone dependencies and completion gates.
The ticket IDs, acceptance criteria and historical outcome remain unchanged.

The [source import receipt](source-import-2026-10-07.json) pins the original
main `26301a3e9` material. Organization adds project links/metadata; original
JPEG/JSON evidence is retained byte for byte. Tendy’s design and new per-session
policy are separate [projects](../tendy-companion/projects.md), not prerequisites
for repairing the existing Night flow. This filing starts no live intervention.

## Implemented double and the expected decision flow

After reviewing the outcome, Brian clarified that doubles should decide what
gets built when Fable considers work buildable. The original request named
Fable medium for each specification, another Fable medium for wait/build
assessment, Opus medium on Claude Code for builds, and GPT 6.1 Sol xhigh on
Pi for model compliance refusals, never Codex.

A [double](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/docs/glossary.md#double--the-agent-that-impersonates-the-user)
is the implemented agent that impersonates Brian for one Worker. Its scoped
user grant, first-person reply path, issuer review and Catch up trail already
exist. A Fable readiness assessment is a worker result; it does not become
Brian's answer by being produced by another model.

The gap is execution and integration: no doubles were assigned, and the
constructed brief permitted direct Fable BUILD-to-Opus delegation without
surfacing the decision Brian expected his double to answer. Counting ten
drafts did not establish success of that process.
[NIGHT-12](issues/12-require-double-build-decision.md) uses the existing
user-impersonation mechanism; it does not define another reviewer or reopen
what a double means. Existing human-only approval restrictions remain in force.

## Recorded outcome

Night opened at 00:19 and ended at the configured 07:00 America/Buenos_Aires.
The final live check confirmed Day mode and AFK off. Ten of the fourteen
requested first-stage workers produced open draft PRs; four waited on design
or security decisions. Existing THE-5689 also ran and waited on one program
questions request. Monitoring neither steered nor stopped these sessions.

The [monitor](evidence/2026-10-07/night-monitor.md) preserves the chronology,
exact session/ticket mapping and PR heads. [Deployment recovery](evidence/2026-10-07/deployment-gaps.md)
preserves the completed source repair and remaining distribution gaps.

## Findings with confidence limits

| Finding | Evidence | What it establishes |
| --- | --- | --- |
| Provider clients reported Tend MCP Connection closed | [MCP investigation](evidence/2026-10-07/mcp-failures.md) | Historical symptom; original stderr/exit was not retained |
| Exact installed MCP command works now | [Probe](evidence/2026-10-07/mcp-night-probe.json) | Session environment and wrapper path work; initialize/list returned 60 tools and exit 0 |
| Three Claude children saw ECONNREFUSED | [Launch audit](evidence/2026-10-07/worker-launches.md) | Provider network failure; no endpoint or common MCP cause recovered |
| A Pi child received an early rest notice and later reported successfully | [Per-child timeline](evidence/2026-10-07/worker-launches.md) | A blanket claim that all six children silently died is incorrect |
| Feed is 2,158,959 bytes against a 1,048,576-byte reader | [Double audit](evidence/2026-10-07/doubles.md) | Rejected read becomes missing/empty feed and prevents claims under deployed code |
| No doubles were dispatched | [Each opportunity](evidence/2026-10-07/doubles.md) | No active/archived double refs, claims or grants; historical per-tick read reasons are missing |
| Day/Workers hide the distinctions Brian needs | [Current screenshots](ui-walkthrough.md) | Last night is not openable before its narrative report; WAIT and a draft both appear settled under Done |
| Remote observability later disappeared | [Monitor](evidence/2026-10-07/night-monitor.md) | Separate Mac/devbox auth/connectivity issue; not an explanation of initial MCP startup failure |

The four prose-WAIT roots are not formal program requests, but resting itself
is a double candidate signal. Do not dismiss their missing doubles solely
because they had no pending dialog. Conversely, no direct sessions.respond
grant alone is not proof that an authorized Workers answer action cannot
handle a dialog. The authority path must be tested through the actual granted
station action, preserving human-required approvals.

## Tickets and suggested order

| Ticket | Outcome | Status |
| --- | --- | --- |
| [NIGHT-01](issues/01-retain-mcp-startup-diagnostics.md) | Retain MCP startup/transport cause and packaged launch proof | ready-for-agent |
| [NIGHT-02](issues/02-diagnose-provider-connection-refusals.md) | Identify provider connection-refusal path | ready-for-agent |
| [NIGHT-03](issues/03-distinguish-startup-from-terminal-rest.md) | Separate first-turn startup from terminal rest notices | ready-for-agent |
| [NIGHT-04](issues/04-bound-worker-feed-and-show-read-failure.md) | Bounded feed and a visible failed/stale read | ready-for-agent |
| [NIGHT-05](issues/05-explain-double-dispatch-per-opportunity.md) | Explain every double candidate and dispatch result | ready-for-agent |
| [NIGHT-06](issues/06-make-wait-decisions-visible-and-structured.md) | Make WAIT decisions answerable and discoverable | ready-for-agent |
| [NIGHT-07](issues/07-coordinate-coupled-builds-before-fanout.md) | One reviewed build owner for coupled tickets | needs-triage |
| [NIGHT-08](issues/08-open-last-night-results-before-morning-report.md) | Openable Last night ledger before narrative report | ready-for-agent |
| [NIGHT-09](issues/09-separate-inactive-from-completed-work.md) | Truthful worker groups and direct links | ready-for-agent |
| [NIGHT-10](issues/10-validate-asks-before-persistence.md) | Ask write validation and supported recovery | ready-for-agent |
| [NIGHT-11](issues/11-publish-dependencies-through-owned-source.md) | Generic dependency custody without repeat SCP | needs-triage |
| [NIGHT-12](issues/12-require-double-build-decision.md) | Route user-facing Night decisions through the implemented double | ready-for-agent |

First repair the shared feed input (NIGHT-04), then prove/trace doubles and
decisions (NIGHT-05/06), and prove the existing double's build handoff (NIGHT-12). Build the
openable result ledger (NIGHT-08) on these
honest facts and align the worker labels (NIGHT-09). MCP/provider/startup
diagnostics can progress independently. Grouping and dependency-publication
contracts need triage before implementation.

## Existing owners, not duplicate tickets

- [AL-05](../alpha-launch/issues/05-tend-mcp-server.md): general modern MCP delivery and per-harness real-binary proof. NIGHT-01 is its diagnostic follow-up, not a missing-env fix.
- [AL-06](../alpha-launch/issues/06-remote-connection-stability.md): remote reconnect/auth and stale connection states.
- [AL-07](../alpha-launch/issues/07-remote-daemon-update-proof.md): packaged remote update/recovery, including the interrupted candidate and manual compatible-package recovery.
- [WC-06](../workers-collaboration/issues/06-draft-tests-run-somewhere.md): source-matched public SDK/test runtime on a clean authoring host.
- [WC-07](../workers-collaboration/issues/07-hosted-worker-landing-refused.md): hosted source replacement evidence, including the completed source-reading synchronization repair.
- [CS-20](../core-stability/issues/20-false-no-daemon-after-press.md): the misleading no-daemon/retired-activation landing answer after the press.

## Boundaries and validation

Night, doubles, tickets, PRs, grouping and result interpretation remain in
trusted authored Day/Workers code. Tend core owns generic sessions,
transports, scoped tools, grants, resource lifetimes and plain renderer facts.
No Night-specific daemon branch, interpretation of arbitrary prose, blanket
approval expansion, reauthentication, hidden fallback or workflow-specific
SDK call is authorized by filing these tickets.

Evidence collection was read-only except local documents and navigation of
the existing UI. The one MCP probe only initialized and listed tools against
an existing session, kept credentials in the remote process, and did not
invoke an action. Five accepted screenshots were captured in this audit;
one loading image was rejected. JSON, Markdown links/index membership,
ticket counts and diff whitespace are checked before filing.

## Comments

2026-10-07 — Filed from Brian's first Night and the three Luna investigations.
The monitored lack of intervention is preserved. Completed core repair is on
main at b9d9c7cc0, with the authored Night/calendar changes at 315d46aed and
the recovery record at 3aaf8709b.

2026-10-07 — Brian's later clarification adds NIGHT-12. The original
eleven-ticket filing and its evidence checks remain recorded at 8cf89db30;
this addition captures the expected double-led decision flow explicitly.

2026-10-07 — Brian corrected the subsequent role-mapping ambiguity: a double
already means an agent impersonating him. The authored glossary now states
that definition, and NIGHT-12 is an integration bug using the implemented
mechanism, with no new reviewer role or definition checkpoint.
