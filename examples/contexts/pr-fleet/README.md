# PR Fleet context

Status: optional example, **not installed and not active**. It only runs if you
explicitly copy this directory into your configured contexts directory
(normally `~/.config/tend/contexts`), and even then every GitHub mutation
command refuses until `githubMutations` is set to `"enabled"` in
`tend.context.ts`. The watcher is read-only regardless of that switch.

This example is the Tend-native decomposition of a single-script PR babysitting
workflow (a coordinator script that triages open PRs, dispatches model-routed
fix agents, performs policy-gated GitHub actions, and arms outage-hardened CI
monitors). It exists to compare the two shapes, not to replace either.

## How the single script maps onto contexts

| Single-script workflow piece | Tend-native equivalent |
| -- | -- |
| Triage agent (LLM reads PR state, emits buckets) | `classifyPullRequest` — deterministic, unit-tested, no LLM |
| One fix agent per PR, model routed by complexity | One fixer session per actionable PR; `fixerLaunch` receives the routed harness label from `DEFAULT_FIX_ROUTING` |
| Coordinator GitHub actions (comment, dismiss, request review, merge) | Typed context commands, each policy-gated by `githubMutations` and audit-logged to `audit.jsonl`; `merge` re-verifies merge-readiness against a fresh snapshot before acting |
| Fleet monitor (debounced polling, outage skips) | The watcher loop: two-poll confirmation via `applyObservation`, `unknown`-verdict cycles skipped, empty rollups never read as green |
| Coordinator chat summaries | Canvas presentation: one status line, plus the fleet's own JSON on `setPresentation({ data })` |
| Board/kanban-style grouping | `tend.view.tsx` beside this file: the region's own React view, grouping the fleet's sessions into needs-fix / merge-ready / waiting lanes and putting the failing check on each card as a `Chip` |

## What each shape is better at

Judged against the same workload, after implementing both:

**The Tend contexts shape wins at:**

- **Longevity.** The daemon owns the loop; there is no chat session to keep
  alive, no monitor that dies with a client restart, and state (debounce,
  fixer-session mapping, audit log) survives reloads by construction.
- **Determinism where determinism belongs.** Bucketing PRs is a pure function
  here with 13 tests; the single-script version spends an LLM call to re-derive
  it every run and can drift.
- **Policy enforcement.** `githubMutations`, the bounded reviewer pool baked
  into the command input schema, and the append-only audit log are hard
  boundaries. The script version enforces the same rules by prompt discipline.
- **Separation of authority.** Watcher never mutates; mutations only happen
  through typed commands a human or agent explicitly invokes. In the script,
  one process holds every capability at once.

**The single-script shape wins at:**

- **Iteration weight at incident time.** An inline throwaway monitor costs one
  chat message; a context patch costs an edit → type-check → validated reload
  cycle. Tend's failed-reload-keeps-last-working-version rule makes mid-incident
  iteration safe, but each loop is heavier.
- **Rich orchestration.** Fan-out/fan-in, adversarial verification, schema-
  validated agent results, and resume-from-cache are one-liners in the
  workflow harness. Here, equivalent structure would be hand-built with
  Effect, and agent results come back as unstructured session activity unless
  a program adapter is added.
- **Proof-quality output.** The script's fix agents return structured proof
  payloads the coordinator posts verbatim. Sessions here would need an agent
  API bridge call (or adapter) to hand structured results back.

**Verdict: equally powerful, including at the tails — because context code is
agent-writable user configuration, not prewritten policy.** The daemon
hot-reloads edited context code after validation, and context authorship is
itself an agent-led session, so the tail-event loop is: watcher detects a
state it cannot classify → wakes a reasoning session → the agent patches this
context → validated hot-swap. The improvisation lands directly in the durable
artifact, where a chat-session coordinator's improvisations die with the
session and must be backported by hand. Three requirements follow: the watcher
must treat unclassifiable state as a wake-worthy event in its own right (today
nothing wires that wake automatically); `githubMutations` must be understood as
a gate enforced by write access to the contexts directory — an agent allowed to
edit this file can flip it; and the validated reload catches broken code, not
wrong policy — keep the contexts directory under version control and review
agent-authored diffs before enabling mutations. The
natural composition stands: Tend owns the loop and the policy boundary, and a
reasoning session (the existing `pr-babysitters` wake pattern) supplies
judgment — now including judgment that rewrites the loop itself.

## Install explicitly (not recommended while evaluating)

Copy `tend.context.ts`, `pr-fleet.ts`, and this directory structure into a
`pr-fleet` child of your configured contexts directory. Keep
`githubMutations: "disabled"` until you have watched the canvas output long
enough to trust the classification. The `*.test.ts` file is a development test
for this repository and is not needed in the installed context.

The example requires `gh` (authenticated) on the daemon's `PATH`, plus the
harness your `fixerLaunch` names (the default names `pi`).
