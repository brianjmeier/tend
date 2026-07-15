# Tend next work handoff

## Objective

Continue Tend from verified current behavior without deleting capabilities in the
name of simplification. The next concrete gap is mutable session naming, followed
by the larger generic agent-rendered UI surface. Keep the product centered on
contexts, sessions, and the canvas, with the UI acting as an expressive surface
through which agents can communicate with the user.

## Canonical checkout

- Repository: `/Users/brianmeier/dev/michiadas/tend`
- Branch: `main`
- Current head before the display-name slice: `7710e1c4 docs(tend): hand off remaining product work`
- This ledger records the completed display-name slice in the same commit.
- Recent rendering work:
  - `aea856ad fix(tend): fit and retheme live sessions`
  - `fe0e9235 feat(tend): add persisted dark appearance`
  - `e4167660 fix(tend): align top bar actions`

Read these before changing behavior:

1. `docs/core-direction.md` — current product and architecture truth.
2. `tmp/tdd-plan-tend-edge-cases.md` — the most current implementation ledger.
3. `docs/examples/brian-pr-setup.md` — personal Workers/Reviewers/Babysitters
   policy, explicitly not Tend core.
4. `docs/ui-design-lock.md` — useful visual baseline, but its placement of the
   canvas plus is stale; the current approved UI places both plus and Settings in
   the top bar with the same treatment.
5. `docs/rebuild-backlog.md` and `tmp/tdd-plan-tend-production.md` — historical
   inputs whose checkboxes no longer reflect all implemented work.

## Session display-name foundation

Session display names are now implemented end to end as optional durable
metadata. The stable Tend session ID, Zellij identity, attachment identity,
capability identity, workspace identity, React key, and mutation lookup remain
immutable. Users rename from the session card; authenticated agents use the
generic `set-display-name` session action for themselves or a teammate.

The version-one registry remains backward compatible, all daemon/native/canvas
decoders remain strict, and successful changes publish through the authoritative
canvas snapshot path. Open attachment titles reconcile from those snapshots.
There is intentionally no optimistic client snapshot or separate syncing state.

## Verified capability ledger

| Capability | Status | Evidence / boundary |
| --- | --- | --- |
| Context Builder creates trusted TypeScript contexts | Complete | Dedicated Builder agent and safe endpoint; context files hot refresh. |
| Context hot refresh | Complete | Candidate validation/staging, last-good behavior, stable context identity, and support-file watching exist. |
| Context-controlled session creation callback | Complete | `ContextDefinition.onSessionCreate` resolves executable, args, env, and cwd before persistence/start. Workers and Reviewers use it. |
| Isolated Workers sessions | Complete | `create-task` creates a randomized, tracked, isolated shallow-clone workspace through context-owned policy. |
| Isolated Reviewers sessions | Complete | `create-review` accepts a PR reference and creates an isolated review workspace through context-owned policy. |
| Agents can create another Worker/Reviewer session | Complete | Agents inspect the catalog and invoke typed context-owned commands. Tend core does not hard-code Worker or Reviewer concepts. |
| PR Babysitters reacts to human comments | Complete in code and recorded acceptance | Durable context-owned cursors, exact-session wake input, bot filtering, and retry/error cases are covered. `tmp/tdd-plan-tend-edge-cases.md` records native proof of two exact wakes and two real merges; the proof media itself is not indexed in this repo. |
| PR Babysitters auto-archives merged PR sessions | Complete | Context uses generic archive control; tests cover merge, stalls, archive failures, and cursor durability. |
| Agent team management | Complete for current vocabulary | Authenticated agents can inspect teammates, set self/teammate display names, send best-effort input, transfer, archive, and invoke context commands. Input is intentionally not durable or acknowledged. |
| Derived session activity | Complete | Harness-neutral `running`, `idle`, and `requires-attention` are separate from lifecycle and agent-authored task status. |
| Automatic local-service recovery | Complete | Bounded cold-start and stream reconnection retry behavior exists; manual retry coalesces with recovery. |
| Pi configuration isolation | Complete | Tend adds its own profile/extensions without removing user extensions or changing Pi's global configuration. Credentials stay out of the frontend. |
| Pi personal subscription profile | Complete for current build policy | Uses Pi's Codex subscription path. Do not use Vertex or API keys while building this personal setup. |
| Alternate harness architecture | Seam exists; second adapter unproven | Core uses a generic program adapter and does not present Pi as a canvas concept. Only Pi is implemented/tested, so actual harness replacement is not yet proven. |
| Context-authored canvas presentation | Limited but complete as designed | One status, short text blocks, and labelled actions. This is deliberately bounded and is not the requested arbitrary agent rendering system. |
| Session rendering accessibility | Complete for reported issues | Light/dark paper themes, natural fit, padding, no persisted Zellij frames, and no green tool-call background. Computer Use proof lives under `~/.codex/visualizations/.../tend-session-rendering/`. |
| Top-bar plus and Settings cleanup | Complete | Both actions are grouped in the top bar and share the same color/treatment. |
| Session display name | Complete | Optional bounded durable metadata crosses registry/model/daemon/native/UI/agent seams without mutating stable identity; authoritative snapshots reconcile cards and open windows. |
| Agent-authored task/progress/status | Deferred | Only harness-derived activity exists. The user explicitly chose to focus on derived state first. |
| Generic agent-rendered UI | Missing | No MDX/component-kit artifact, per-session render surface, interactive form surface, or explain-diff/visual-planning surface exists. |
| Guaranteed cleanup callback | Missing | Creation callback exists; a general guaranteed user-authored cleanup hook does not. |
| Built-in stock contexts | Intentionally absent | Workers, Reviewers, and PR Babysitters are optional installable examples/personal configuration, not hard-coded defaults. |

## Remaining product work, ordered

### 1. Session metadata foundation — complete

Mutable display names are complete across core model, backward-compatible
registry persistence, daemon/native clients, the user affordance, canvas/title
reconciliation, and authenticated agent control. The field remains separate
from later agent-authored meaning.

Evidence:

- Full gates: 322 Bun tests / 1,142 expectations; core and UI typechecks;
  production Vite build; `git diff --check`.
- Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High
  `019f6809-466a-70b0-8df2-1f23002c668b` both returned PASS after their
  concurrency and tool-schema findings were fixed.
- Computer Use proof:
  `/Users/brianmeier/.codex/visualizations/2026/07/14/019f6287-b4d6-7cf1-bd92-d6ba5afa4c98/tend-display-name/`
  (`display-name-light.png`, `display-name-edit-light.png`,
  `display-name-dark.png`, `display-name-edit-dark.png`).

### 2. Generic agent-rendered UI architecture

This is the largest unfulfilled product request and a central Tend capability,
not optional polish. Research Builder.io Agent Native and the referenced
`explain-diff` work before locking the design.

The desired direction is a fixed, reliable, rich component kit—potentially MDX
with a shadcn-like vocabulary—rather than agents writing arbitrary HTML. The
mechanism must remain generic: questions, options, diffs, plans, demos, progress,
and novel artifacts should all be expressions of the same rendering primitive,
not separate Tend product concepts.

Open design questions to resolve with reasonable defaults and adversarial review:

- one isolated render/document stream per session;
- how the canvas indicates a new render without overwhelming the user;
- how the user chooses which session artifact to open;
- concurrency and replacement/version rules when agents render simultaneously;
- persistence, history, and ownership of rendered artifacts;
- reliable component validation and failure fallback;
- keeping credentials and privileged native APIs unavailable to rendered UI;
- allowing contexts and agents to influence the UI without coupling the core to
  PRs, questions, diffs, or any one harness.

### 3. Agent-authored session meaning

After the generic metadata/rendering seam is clear, add agent-authored task or
progress state separately from derived activity. Expected future operations
include changing a session label/status, moving it, checking peers, rendering a
demo, and asking interactive questions. Avoid a universal workflow state machine.

### 4. Adapter and lifecycle completeness

- Prove the generic program-adapter seam with a minimal second harness only when
  the user prioritizes it.
- Design a guaranteed cleanup callback separately from `onSessionCreate`.
- Restore UI, detached Context Builder recovery, and search remain deferred
  usability work from the older production plan.
- Paper reveal motion remains unfinished. Reduced-motion work was explicitly
  deprioritized; do not let it displace functional agent/UI work.

### 5. Documentation reconciliation

Update `docs/ui-design-lock.md`, `docs/rebuild-backlog.md`, and the production
plan after the next functional slice. Do not erase their historical intent, but
stop using their stale checkboxes as the current source of truth. The edge-case
plan is the best current ledger.

## Execution and review constraints

- Think first, keep changes surgical, and simplify without removing features.
- The UI's agent-controlled expressivity is a key product motivation. Preserve
  the sketch-like paper style and leaf identity.
- Use TDD for each new slice and run focused tests before full gates.
- Use exactly two independent reviewers after each meaningful slice:
  - Sol High: correctness and aggressive simplification without feature loss.
  - Terra High: permission boundary plus correctness/simplification review.
- Use Pi's Codex subscription/subagent setup for Tend work. Never introduce
  Vertex or API-key configuration during this personal build.
- Tend-local Pi extensions must be additive to the user's existing extensions;
  never modify global Pi behavior to make Tend work.
- Record Computer Use evidence for visible behavior. Keep proof paths or attach
  screenshots so later sessions can audit claims.
- If a product question is non-blocking, write it down, choose a conservative
  generic default, and continue. Use a researcher subagent when external design
  precedent materially affects the choice.

## Suggested next-session plan

1. Load `resume`, `tdd`, `test-writing`, `frontend-design`, and
   `computer-use`; use `research-workflow` for the later Agent Native study.
2. Begin generic rendered-UI tracer A: a versioned durable session-owned
   artifact protocol/store with `(sessionId, artifactId)`, stable component IDs,
   expected-revision conflict handling, lifecycle/history, and own-session
   capability.
3. Follow with tracer B (trusted fixed React catalog, unseen indicator/chooser,
   graceful fallbacks in both themes) and tracer C (one typed interaction
   envelope with local form state until explicit dispatch).
4. Keep all three tracers independently tested, reviewed only by Sol High and
   Terra High, and visually proven where visible.
