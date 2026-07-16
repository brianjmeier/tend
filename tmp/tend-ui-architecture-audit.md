# Tend UI and architecture audit — 2026-07-16

## Scope and product guardrails

This ledger records every material suggestion from the post-goal UI review,
primary-source research, Sol High, Terra High, and the attempted OpenCode
GLM-5.2 Max review. Decisions favor the smallest coherent model that preserves
all existing behavior.

Non-negotiable constraints:

- Preserve Tend's paper/sketch identity and leaf/wheat motif.
- Preserve contexts, sessions, the canvas, and generic agent-controlled
  artifacts as the product model.
- Preserve every current capability, especially agents managing teammates and
  rendering expressive UI without a PR-, question-, form-, diff-, or Pi-specific
  core API.
- Keep Pi terminals full-screen, naturally fitted, padded, borderless, readable
  in both appearances, and free of ANSI tool-call backgrounds.
- Keep credentials and agent bearer capabilities outside the frontend.

## OpenCode Go GLM-5.2 Max review

The original desktop attempts never reached GLM. OpenCode's local log showed
every prompt dying while it loaded the global `pr-tools.ts`: that tool imported
`$` from the Bun runtime, which is unavailable inside OpenCode Desktop's Node
tool loader. The smallest runtime-neutral fix replaced that import with
`node:child_process.execFile`, resolved the script through `os.homedir()`, and
made temporary-body cleanup unconditional. The canonical source is outside
Tend at `/Users/brianmeier/dev/ai-sharing/brian-setup/opencode/tools/pr-tools.ts`.

Proof after the fix:

- `opencode run --model opencode-go/glm-5.2 'Reply exactly OK.'` returned `OK.`
- Every subsequent OpenCode review invocation used only
  `opencode-go/glm-5.2 --variant max`, per the user's model restriction.
- Session `ses_096bb3c32ffeVVwhG17SXx9WFv` logged provider
  `opencode-go`, model `glm-5.2`, and variant `max`, loaded the review brief,
  screenshots, current diff, and repository files.
- GLM-5.2 does not decode image input in the desktop path. The PNGs were
  transmitted to the CLI review attempt, but the completed one-shot report was
  explicitly based on the attached textual diff and faithful visual transcript.
  Visual claims therefore remain grounded in Computer Use, not attributed to
  GLM pixel inspection.

GLM's useful suggestions and decisions:

| ID | Suggestion | Decision | Rationale |
| --- | --- | --- | --- |
| G1 | Treat queued terminal sizes as a coalesced last-value slot, never a queue. | **Preserved** | This is the smallest deep behavior and avoids replaying stale geometry. Sol and Terra then found that the first implementation still allowed concurrent native resizes; the final controller keeps `connecting` while it serially drains the latest value. |
| G2 | Guard stale asynchronous terminal failures by generation and attachment identity. | **Applied beyond the initial GLM diff** | Attach, write, queued resize, and ready resize failures can no longer poison a replacement attachment. A public-controller regression test covers stale resize rejection after reattach. |
| G3 | Remove the Settings alert's overriding `aria-label`. | **Applied** | The actionable visible message is now the alert's accessible content and the test asserts that message. |
| G4 | Consider a z-index token and a complete ordered surface stack. | **Defer** | Tend has only a few explicit layers and their ordering is cheap to inspect. Add a token only when another repeated z-order decision appears. |
| G5 | Replace regex CSS checks with rendered/computed-style proof. | **Defer with mitigation** | The source test is retained as a cheap invariant, while Computer Use hit-testing and screenshots remain the required behavioral proof. |
| G6 | Log the raw Settings error for diagnostics. | **Rejected** | Native path/details intentionally do not cross into the frontend or console. Fixed safe copy is the trust-boundary contract. |
| G7 | Extract a generic async modal form. | **Rejected for now** | There is one use site. Extraction would add vocabulary without removing an invariant; revisit only after a second modal mutation repeats the full state machine. |
| G8 | Decide whether native resize failure is fatal to a live attachment. | **Preserve current contract** | All native write/resize failures already mean the attachment bridge is unusable. The final queued resize runs before `ready`, so there is no transient live-ready state to revoke. |
| G9 | Review the fixed artifact catalog separately from this small diff. | **Accepted as prior/next architecture work** | Sol and Terra inspected the catalog and found the explicit fixed renderer cohesive. Canonical machine-readable component help remains the next improvement. |
| G10 | Clear a failed Settings message as soon as any field changes. | **Rejected** | The failed save remains factual until the next attempt, close, or reopen. Clearing it on edit can hide a transport/persistence failure that field edits cannot resolve. |
| G11 | Serialize ready-state resizes as well as the connecting flush. | **Defer with a concrete trigger** | This slice fixes the proven attach-sizing race. Add one shared ready-state coalescer only after a failing out-of-order native resize regression or observable crop; do not broaden the state machine speculatively. |
| G12 | Comment the mutation inside `takePendingResize`. | **Rejected** | The helper name, return type, and focused last-value tests already state the ownership; a narration comment would duplicate code. |
| G13 | Complete modal focus placement, containment, and restoration. | **Accept next** | All three reviewers independently identified this as the next accessibility slice. It needs keyboard behavior proof and should use the smallest reliable modal primitive. |

GLM's final post-fix verdict was **safe to commit with no correctness,
security, accessibility, or concurrency blocker**. It explicitly verified the
serial connecting resize, stale-generation guards, Settings state machine,
safe error copy, and full-viewport modal against the final diff. No other
OpenCode model was used.

## Primary-source findings

| ID | Suggestion | Decision | Rationale |
| --- | --- | --- | --- |
| R1 | Keep normal text at 4.5:1 contrast and large text at 3:1. | **Preserve / verified** | Light and dark semantic text tokens already have a WCAG-AA contract test. Xterm also enforces a 4.5 minimum dynamic contrast ratio. |
| R2 | Give keyboard focus a clearly visible indicator with sufficient contrast and area. | **Accept next** | Buttons and form controls have a 3px accent outline. Canvas search intentionally replaces the input outline with a thinner container treatment; keyboard Computer Use proof should decide whether to strengthen that one exception. |
| R3 | Keep pointer targets at least 24px or sufficiently separated. | **Preserve** | Top-bar actions are 40px and session-window controls are 44px. Shrinking them for density would reduce accessibility without freeing meaningful space. |
| R4 | Use stable semantic colors across light, dark, and increased-contrast contexts. | **Preserve / defer expansion** | Tend already centralizes paper, surface, ink, muted, accent, danger, and status roles. Do not add more tokens until a repeated visual decision needs one. Increased-contrast OS adaptation is separate future work. |
| R5 | A group of three or more toolbar controls can use the ARIA toolbar pattern and arrow-key navigation. | **Defer** | Adding `role=toolbar` without the complete roving-focus keyboard contract would create false semantics. Current top-bar buttons remain ordinary, independently tab-addressable controls. |
| R6 | React components should split by stable responsibility/data boundaries, not by arbitrary JSX size. | **Adopt as architecture rule** | This rejects mechanical `App.tsx`, `ArtifactPanel.tsx`, and CSS splitting while supporting deep state-machine seams below. |
| R7 | Agent-native UI should hydrate reliable elastic primitives rather than generate raw HTML/CSS. | **Preserve / deepen next** | Tend's strict artifact document and fixed React catalog already implement this direction. The next improvement is machine-readable component help, not executable HTML or a second renderer. |
| R8 | Human and agent actions should share durable state/action models and leave inspectable work. | **Preserve** | Tend already routes user and agent actions through generic session/context/artifact seams and authoritative snapshots. Do not add Worker/Reviewer special cases. |

Research anchors:

- W3C WCAG 2.2: contrast minimum, target size, and focus appearance.
- Apple Human Interface Guidelines: color, macOS layout, windows, and toolbars.
- WAI-ARIA Authoring Practices: toolbar and modal-dialog patterns.
- React: *Thinking in React*.
- Builder.io: *Designing Generative UI in an Agent-Native World* and
  *Agent-Native: The Next Architecture for Software*.

## Consolidated reviewer and implementation decisions

| ID | Priority | Suggestion | Decision | Evidence / rationale |
| --- | --- | --- | --- | --- |
| A1 | P1 | Retain and serially apply the latest PTY size requested while native attachment is connecting. | **Applied with TDD** | The controller previously discarded connecting-state resizes. The first fix marked `ready` before flushing and allowed a newer resize to race it; Sol/Terra caught that defect. The final controller remains `connecting`, drains the latest value serially, and becomes `ready` only after the native size is current. |
| A2 | P1 | Keep the declared Settings modal above and interaction-blocking across session windows, the app bar, and agent surfaces. | **Applied with TDD** | `.dialog-layer` was `20` and began below the app bar. It is now full-viewport at `60`; the Settings trigger is also disabled/guarded while open so a pending save cannot be reset. Existing agent surfaces remain alive behind the overlay. |
| A3 | P2 | Contain Settings save rejection and expose pending, safe error, and retry states. | **Applied with TDD** | The old success-only promise produced an unhandled rejection and silent UI. A local `idle/pending/failed` state keeps the dialog open, disables duplicate edits/submits/reopen, hides native details, exposes the actionable alert copy, and retries without a form framework. |
| A4 | P1 | Ignore failures from stale attachment generations. | **Applied with TDD** | Every async attach/write/resize path captures generation plus attachment ID before awaiting. A delayed resize rejection from attachment A cannot fail fresh attachment B. |
| A5 | P2 | Publish a canonical compact artifact-kit vocabulary to agents. | **Accept next** | The fixed catalog is rich, but the Pi schema exposes generic `type/properties`, forcing agents to guess. One canonical description should feed tool help and docs without changing execution semantics. |
| A6 | P2 | Render Tend tool calls with concise user-facing summaries while retaining exact JSON for the model. | **Defer for a dedicated product slice** | The screenshots are dominated by raw `tend_inspect` JSON. This is valuable, but it belongs to Pi presentation/tool rendering and needs its own exact-data/visible-summary contract. |
| A7 | P3 | Replace the Wheat geometry with a distinct canonical leaf asset. | **Defer** | Current packaged SVG and Lucide mark share the same geometry and the visual identity is already recognizable. Do not spend a correctness slice inventing a new mark. |
| A8 | P3 | Strengthen canvas-search focus treatment and modal focus containment after keyboard proof. | **Accept next** | The full overlay and disabled trigger make pointer behavior coherent. A dedicated keyboard slice should place initial focus, contain Tab, restore focus on close, and test the canvas-search exception without tangling this mutation fix. |
| S1 | Medium | Extract one deep attachment-window controller owning geometry, z-order, pointer lifecycle, snapshot reconciliation, and teardown. | **Defer with acceptance criteria** | This can remove about 300 lines of real `App.tsx` complexity, but only if the hook/state machine exposes a narrow command surface and preserves all existing window props and tests. Stop if it creates callback/prop sprawl. |
| S2 | Medium | Extract archive/transfer locks, pending → snapshot-confirmed → failed transitions, and retry policy into one session-mutation coordinator. | **Accept next architecture slice** | Sol/Terra both identified this cohesive state machine. It must retain the drag-lock invariant and expose intent/state, not a giant props bag. |
| S3 | Medium | Deepen the Tauri daemon RPC adapter around body encoding, invoke containment, strict envelope decoding, safe errors, and typed result decoding. | **Accept after S2 or independently characterized** | Repetition is real, but this is a trust boundary. Preserve exact-key rejection, content type/status checks, and safe UI messages. Do not split decoders merely by LOC. |
| S4 | Medium/high | Centralize daemon readiness, agent authentication, request decoding, and typed Effect-to-HTTP mapping. | **Defer** | A cohesive policy helper may help, but a generic route table could blur public UI routes and bearer-authenticated agent routes. Characterize status/auth behavior first. |
| S5 | Medium/high | Extract a cohesive agent-orchestration service. | **Defer** | Distributed orchestration is now substantial, but context versions, caller identity, publication, artifacts, and session control are tightly coupled. Proceed only with a narrow dependency object; never split by endpoint. |
| S6 | Low/medium | Deduplicate persisted-record replacement in transfer/display-name/restore. | **Defer** | `session-service.ts` is a deep lifecycle module whose archive checkpoints and exact adapter/Zellij cleanup are justified. Characterize transactions before touching it. |
| P1 | Product | Keep per-session unseen artifact badges and explicit user choice; never let new agent renders steal focus. | **Preserve** | This is the current non-overwhelming concurrency policy and matches the requirement for isolated, concurrent renders. |
| P2 | Product | Keep generic team discovery and context-owned session creation. | **Preserve** | `tend_inspect` plus typed context commands lets any agent delegate to Workers or Reviewers without putting workflow policy in core. A generic `manage-session create` would bypass context workspace/profile policy. |
| P3 | Product | Keep the current trusted artifact renderer switch and safety budgets. | **Preserve** | It is already the deep generic UI-kit seam with bounded JSON, cycle/node guards, data-only images, local form state, and typed revision-bound interactions. |

## Explicitly rejected changes

| ID | Rejected change | Why |
| --- | --- | --- |
| X1 | Split `styles.css` by selector family. | File shuffling without a cascade/layer strategy does not reduce conceptual complexity. |
| X2 | Split `ArtifactPanel` into one file or registry entry per component. | The current explicit catalog is cohesive and auditable; a registry adds indirection without new behavior. |
| X3 | Replace the fixed catalog with arbitrary HTML, JavaScript, or unrestricted MDX execution. | This harms reliability and forces agents to debug generated UI instead of their task. Expressivity should grow through elastic primitives and typed composition. |
| X4 | Split `runtime.ts` or `session-service.ts` solely to reduce line counts. | Their lifecycle and orchestration invariants are coupled; mechanical splitting moves complexity rather than hiding it behind a deeper API. |
| X5 | Add Worker-, Reviewer-, PR-, question-, diff-, or Pi-specific core endpoints. | Contexts and adapters own those policies. Core remains generic. |
| X6 | Close or delete live agent windows/artifacts when Settings opens. | A modal may cover them temporarily, but Tend must preserve agent work and expressive surfaces. |
| X7 | Shrink 40px/44px controls or the 56px session header for compactness. | The accessibility cost is larger than the recovered space. |
| X8 | Replace callback sprawl with one giant props object or a reducer that mirrors every existing state variable. | That changes syntax, not the model; extraction is worthwhile only when one module owns an invariant. |

## Current controlled slice acceptance

1. A delayed attachment serially receives the latest fullscreen size before it
   becomes ready; new connecting-state resize requests coalesce behind the
   in-flight native resize.
2. A stale async resize failure cannot poison a fresh attachment generation.
3. Settings is topologically modal above the app bar, sessions, and
   agent-rendered surfaces without closing or mutating them, and its trigger
   cannot reset an in-flight save.
4. A Settings save can be pending, fail with fixed safe copy, remain open, and
   succeed on explicit retry without duplicate submission or native-detail
   leakage.
5. Focused tests, full UI tests, UI/core typechecks, full Bun/Rust/build gates,
   Computer Use screenshots, and the exact final Sol/Terra review are required
   before commit.
