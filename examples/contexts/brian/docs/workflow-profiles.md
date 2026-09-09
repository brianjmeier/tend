# Personal / Work profiles

Owner: Codex (Astra). Implementation is delegated in bounded slices to Terra.

## Outcome and scope

The three real contexts — `workers`, `prs`, and `shells` — consume one immutable
profile dependency and keep those exact IDs in every selection. Existing Work
behavior is the default. The stale Planner/Toolwrights links are not revived.
All workflow changes live in brian-setup/tend, not Tend core.

`configuration/selection.json` is the visible desired
`{ "mode": "work", "personalRepository": "tend" }` value. The hidden sibling
`.applied-selection.json` is only an observed application receipt. Each workflow
context links `profile -> ../../configuration` and its entry and presenter
statically import `./profile/selection.json`; the Profile context reads the
canonical installed Workers/profile link dynamically and does not fingerprint
the configuration directory itself. The Profile context and CLI share a
validated atomic compare-and-save store. Personal repositories are `tend` and
`michiadas`; coordinates and clone origins come from one catalog.

## Profile contract (lib/workflow-profile.ts)

`ProfileMode = "work" | "personal"`; `PersonalRepository = "tend" | "michiadas"`.

`WorkflowProfile` has nested dependencies:
- `id`, `label`.
- `execution.machine(withAgent?: boolean): Machine` constructs ssh/devboxPi for Work, local/personalPi for Personal; shell calls false. `execution.access` is the nested check/authenticate strategy: Personal is local/no-op, Work uses bounded noninteractive SSH and an explicit local gcloud authentication command.
- `models.resolve(requested?: string): string | undefined` validates delegation overrides. Work uses existing validModelRoute, default undefined. Personal returns configured Codex route, refuses any provider except openai-codex. `models.naming` gives a ConversationNamer factory; Personal uses a deterministic local title from the existing excerpt/cleanName helpers, avoiding a background paid call.
- `repositories.default: ManagedRepository`, `repositories.allowed: readonly ManagedRepository[]`, `repositories.pr: { name: string; workspace: ManagedRepository }`.
- `state.contextId(name: "workers" | "prs" | "shells"): string` always returns the three stable IDs; namespaces still separate Work and Personal repository state. Namespace grammar remains <=64 chars.
- `prs.kind: "team" | "solo"` is resolved ONCE through a factory registry at the PR context composition root. No profile-name checks inside controllers.

Export `createWorkflowProfile(selection, options?)` (explicit injected personal model optional, default openai-codex/gpt-5.4 matching installed subscription config). Each permanent entry explicitly constructs one immutable profile. Pure profile display types stay separate from server-side machine factories.

## Model confinement

Personal Pi is a local launch configuration, retaining the user's local extensions/tools and Codex login. Launch with `--workflow-profile tend --model-profile sub`, and env `PI_MODEL_PROFILE=sub`, `TEND_MODEL_POLICY=codex-subscription`. The personal AgentProgram owns these flags/environment; no global settings edits or credential copies.

Add a Pi extension `subscription-only.ts`, dormant unless that explicit policy env is present. Validate session_start, model_select and immediately before each provider request. Only openai-codex routes are permitted. Pi catches hook exceptions, so denial must synchronously terminate the restricted child with a clear stderr message (an injected termination seam for tests); throwing alone is not a guard. The launch admission check rejects invalid requested models before provisioning. Permission reviewers inherit PI_MODEL_PROFILE=sub and the restriction env. Missing subscription auth fails normally; there is no API fallback.

## Workers

Extend existing createWorkerDelegation with one nested optional `policy` dependency: `{ defaultRepository, allowedRepositories, resolveModel }`, with legacy defaults preserving existing tests. Resolve model and repository before any roster write or clone. Thread default repository into provisionWorkspace. Attached child workspaces remain supported but their model is validated.

Add `createProfileWorkerDelegation(profile, options?)` composition module. Construct a roster/cleanup root using profile.state.namespace, workspace roots through the same mapping, and profile's namer. Reuse the existing lifecycle implementation. No second worker engine.

Workers entry gets the stable context ID, profile machine, profile repository choices, and a controller built by that factory. Preserve all existing actions, inbox, presentation changes. Shells entry uses the same execution dependency, without an agent.

## Personal PR adapter

Keep the existing team PR controller/view as the Work implementation. Personal gets a smaller `solo` adapter which reuses the existing worker engine and managed clones, not team review policy.

One durable frontline lane owns each repository/PR; both review and repairs happen in that lane. The explicit `work` action performs a fresh PR read, validates it is open and its repository matches the profile, uses its current head branch, and durably enqueues the worker. Repeated/concurrent presses reuse the same roster entry; failures remain inspectable and retryable. Children use the same profile worker factory and attached checkout.

Observation lists all open PRs from the configured repository with pagination using existing GitHub reader seams. It only draws; never launches work automatically. It reconciles workers via existing lifecycle. State and identity include repository; PR #1 in Tend cannot reuse Michiadas #1. Work's team ledger, cron parking, Linear lookup, reviewer requests, CodeRabbit, ADR approvals, and GitHub self-review publication do not participate.

The lane prompt instructs inspect diff and repository instructions, independently verify findings, repair confirmed bugs, run repository-appropriate checks, commit/push only on the PR branch when doing requested repairs, and report results. It permits agent collaborators through context delegation. No forced self-approval, no automatic merge, no automatic reviewer request, no global skills that impose organization-specific policy. The user sees `Review & fix` and can open the existing lane.

The personal draw is a discriminated `{kind:"solo", profile, repository, prs, workers, error?}`. A small browser-only view renders repository name, PR rows, loading/error/empty states, and sessions using existing kit. The PR view entry selects team/solo presentation by draw kind using an adapter registry; the existing team present export remains intact for Work. The Work entry is extracted to a factory without changing its action bodies; composition selects exactly one definition factory.

## Mode transition and compatibility

The always-local `profile` context owns Work/Personal radio choices, a Personal
repository selector, and user-only select, refresh, acknowledge, Apply/Retry,
and Authenticate actions. It draws desired selection, observed receipt, and any
speakable error. Saving writes only the desired value. Apply derives the three
opaque configuration keys and waits for Tend's generic exact-key application
before writing the receipt; missing or unequal receipts are pending. The panel
does not spawn sessions or import execution factories.

The panel resolves the source through its installed Workers/profile link (or
`TEND_PROFILE_SELECTION_PATH`) and is local even when Work is not reachable.
There is no profile navigation scope, hidden context, or alternate workflow ID.
Tend core sees only a generic configuration key and never a profile, repository,
or gcloud policy.

Work's access strategy probes dev-example without prompting. Only an explicit
gcloud authentication failure automatically selects Personal; DNS, network, or
host failures remain visible. When Work authentication is required, the user
can press **Authenticate**: it runs local `gcloud auth login`, rechecks Work,
and CAS-selects Work only on success. It never opens Shells, logs in
automatically, or authenticates during Personal selection.

The stable context ID may change machine with the selected composition. Existing
remote sessions remain on their recorded remote terminal. Local-to-remote
selection retires the local controller while preserving its terminal sessions.
Remote-to-local selection persists suspended remote custody before local
activation; it sends no remote retirement RPC and does not need remote
authentication. Later remote snapshots are session history, not authority for
the selected local draw/actions. Resuming Work uses the normal authored SSH
path after the local controller retires. Genuine duplicate declarations and
duplicate session IDs remain errors, not profile alternatives.

## Verification

Behavior-first tests: Work compatibility; every Personal machine local; default/override model admission; extension blocks paid routes at every provider request; isolated state/PR identities; repeated PR press reuses lane; observation never spawns; repository selection/invalid values; clone/lifecycle reuse. Typecheck against current Tend generated declarations, bundle every view/context with actual builders, run entire Tend userland test suite. Review diffs against original dirty source before applying the reviewed files. No pushes or commits requested in this task.

## Small implementation sequence

1. Model guard extension + refusal tests (independent).
2. Profile values/machine/model/state factories + selection CLI + tests (independent).
3. Worker admission policy seam + tests (independent).
4. Worker profile composition/entry and Shells wiring (after 2,3).
5. Solo PR read/launch controller + tests (after 2,3).
6. Solo PR view and entry adapter wiring (after 5).
7. Primary-agent integration review, verification, documented source deployment.
