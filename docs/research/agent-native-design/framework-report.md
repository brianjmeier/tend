# Agent Native, Design, and Tend's boards

Research date: 2026-09-13. Proposal only; no framework migration or production edits.

## Finding

The concern that Agent Native necessarily limits applications to a fixed, high-level component vocabulary is **not supported by the inspected evidence**. Its Design application generates HTML prototypes, and its source-edit action accepts whole-file replacement. However, customizing an Agent Native application's source is not proven equivalent to Tend's explicit promise that each end user can install arbitrary context React into an existing host. The useful distinction is ownership and extension boundaries, not “components versus freedom.”

For Tend, adopt the review workflow and evidence discipline: real component specimens, reusable design guidance, preview-before-apply, and honest operation status. Keep context React unrestricted, keep boards as editable geometry, and keep every operation on the existing SDK/authoring boundaries.

## Evidence and scope

**Observed repository source:** public Agent Native `main` resolved through GitHub's tree API to `29e74236c3be02a5673ba81b75ab4e6e98f741fe`. Links below pin that revision where actual implementation was read. This is source evidence, not proof that the hosted app deployed the same revision.

**Observed live app, by the coordinating research front:** the supplied address initially redirected to `design.agent-native.com` and presented authentication. Later, the user supplied an authenticated settings surface; the coordinating front inspected Agent provider settings and the Codex MCP guide. No design was created, repository connected, write consent granted, or authenticated editor exercised. The editor's usability and integration reliability remain unverified.

**Observed primary documentation:** Design describes complete Alpine/Tailwind HTML documents rendered in an iframe, multiple design directions, tweaks, reusable design-system preferences, HTML import, exports, and anchored comments. These are documented capabilities, not successful interaction tests. [Design README](https://github.com/BuilderIO/agent-native/blob/main/templates/design/README.md)

## What the actual framework and app do

| Evidence | Implication for Tend |
| --- | --- |
| The framework defines shared actions with a schema and `run`; public documentation describes UI, agent, HTTP, MCP, A2A and CLI projections. The implementation carries validation and resolved invocation context. | The one-operation/multiple-surfaces principle is already central to Tend. Preserve it; do not add a separate design-agent mutation path. [README](https://github.com/BuilderIO/agent-native), [action implementation](https://github.com/BuilderIO/agent-native/blob/29e74236c3be02a5673ba81b75ab4e6e98f741fe/packages/core/src/action.ts) |
| `apply-source-edit` supports full replacement or unique exact replacement, reads the live file, checks an optional expected hash, passes a live hash to the writer, and returns a diff and version hash. This action explicitly accepts only inline Design files. | Structured editing controls do not establish a closed generated-UI vocabulary. The useful pattern is concrete source diff plus freshness checking; the operation's inline scope is a real limit. [source edit](https://github.com/BuilderIO/agent-native/blob/29e74236c3be02a5673ba81b75ab4e6e98f741fe/templates/design/actions/apply-source-edit.ts) |
| `create-design-system` accepts custom token data, assets and free-form guidance; alternatively it copies a source-linked template. Its custom data validation checks for a JSON object, not conformity with Tend's usage rules. | A saved design system can guide generation, but it does not enforce Tend's semantics, accessibility or component identity. A Tend export would need source revision and mapping notes. [creation action](https://github.com/BuilderIO/agent-native/blob/29e74236c3be02a5673ba81b75ab4e6e98f741fe/templates/design/actions/create-design-system.ts) |
| Source capabilities distinguish available, planned, disabled and unavailable operations. The localhost map declares file operations available through its consented bridge, but component indexing and token write-back planned. Connected Fusion also marks token write-back planned. | Do not describe source connection as complete design-system round-trip support. Borrow the discipline of disclosing the exact enabled operation, not the entire capability vocabulary. [capability maps](https://github.com/BuilderIO/agent-native/blob/29e74236c3be02a5673ba81b75ab4e6e98f741fe/templates/design/shared/design-source-capabilities.ts) |
| `apply-design-token-edit` merges current tweak selections and returns resolved CSS variables; it currently uses inline capabilities and reports that source token write-back is unavailable. | A visual token experiment can persist inside the prototype while Tend's stylesheet remains untouched. Exported/reference token values must not become a second authority. [token action](https://github.com/BuilderIO/agent-native/blob/29e74236c3be02a5673ba81b75ab4e6e98f741fe/templates/design/actions/apply-design-token-edit.ts) |

An important nuance: the capability file's prose for connected Fusion says `applyEdit` is available, but the actual map marks it planned. Prefer executable declarations and verified behavior over prose when deciding whether an operation works. We did not test that bridge.

Agent Native also packages a much broader application runtime: SQL-backed state, agent chat, auth, teams and automations. That is a different product boundary from Tend's context/session host, not a reason to import those concerns into Tend. [Agent Native product contract](https://github.com/BuilderIO/agent-native/blob/main/PRODUCT.md)

## Tend has two different visual contracts

**Context views are arbitrary UI.** The plan explicitly says a context's `tend.view.tsx` owns its interior, including sessions, and that `tend/ui` is optional. Draws are opaque data carried to that author's React. Full component source can be copied and owned. A design-system agreement can bind first-party surfaces without changing that user promise. [View contract](https://github.com/brianjmeier/tend/blob/5fccb0cad97ae1e936b59eb5674c0cb69be1d817/docs/rebuild-plan.md#8-views), [component ownership](https://github.com/brianjmeier/tend/blob/5fccb0cad97ae1e936b59eb5674c0cb69be1d817/docs/rebuild-plan.md#9-components-are-full-code-in-the-users-hands)

**Boards are a specific drawing document.** `packages/boards/src/board-geometry.ts:3` defines shared decoded geometry, with `BoardShape` at line 68 and named theme-aware colors at line 35. It accepts rectangles, ellipses, diamonds, text, arrows, lines, paths and file cards; it does not render arbitrary React. A session link is an ID reference, and file provenance stays a reference. This is deliberately a finite geometry vocabulary rather than a workflow ontology.

`apps/daemon/src/sessions/session-boards.ts:1` sends board patches from human and agent hands through the same writer and scoped ownership. `packages/tend/src/index.ts:895` and `:950` catalogue `board.patch` and `board.read`. `packages/boards/src/board-layout.ts:1` shares text layout between committed and optimistic patches; `board-svg.ts` provides the export rendering. These are useful consistency foundations already present.

Higher-level authoring need not expand core: [the board-authoring helpers, now in `tend/kit`](../../board-authoring.md) turn relative placement and a bounded Mermaid subset into ordinary board patches. [The acceptance scenario](../../../tests/acceptance/board-authoring.test.ts) checks that authored actions invoke them and that resulting geometry remains editable. We inspected the scenario; we did not run it. This is the right model for a future design review board helper.

Consequently, do not convert the living component reference into a board-shape approximation. Real React/HTML is the right specimen medium for layout, text, keyboard focus and component states. A board can organize review decisions and relationships, while an authored context supplies the live specimens.

## Adopt, adapt, and reject

| Decision | Concrete proposal | Boundary/tradeoff |
| --- | --- | --- |
| Adopt | Give each reference specimen a stable ID, source path, state label, intended usage, and revision. Capture proposed changes beside their current version. | Improves review and agent targeting without interpreting arbitrary draws. |
| Adopt | Keep one mutation path and test human/agent parity for relevant existing operations. | Tend already does this architecturally; it is verification work, not a new SDK. |
| Adapt | Use Design's tokens + assets + prose bundle as an optional exported generation brief derived from Tend CSS, fonts and reference. | Helpful exploration; generated Alpine/HTML is not the actual React kit. Review imports, semantics and behavior separately. |
| Adapt | Prototype anchored feedback as an authored context: reference specimen ID and source revision, record proposed change, let an explicit action apply a reviewed source change in a development checkout. | Context code owns feedback meaning. No core “design issue” type, no edits to installed configuration. Implementation is future work requiring scope and agreement. |
| Adapt | Evaluate source version hashes and preview diffs for any future reference editing tool. | Prevents stale proposals from appearing safe. Does not imply current boards lack concurrency handling or require retrofitting a new core transaction API. |
| Reject | A global schema describing every context's components, workflow states, or PR/worker semantics. | Breaks opaque draws and arbitrary React. |
| Reject | Replacing Tend boards with generated HTML documents. | Loses the compact, shared, editable geometry contract; prototype documents solve a different problem. |
| Reject | Importing Agent Native runtime, SQL state, agent orchestration, standard shell, or shadcn component implementation as part of this design agreement. | No migration is needed; Tend's own kit and one daemon remain the authorities. |
| Reject | Treating a saved Design token set or visual tweak as an automatic update to Tend CSS/components. | Inspected source explicitly distinguishes persisted prototype tweaks from real source write-back. |

## Earlier comparisons recovered

A case-insensitive search for `agent.?native` and `agentnative` across repository documents, hidden scratch files, packages, examples and backlog returned no prior Agent Native comparison. This is a scoped negative search, not evidence that no earlier discussion happened.

Accessible task context did recover the September 9 discussion beginning “crazy idea also to explore on subagents: maybe I can make Tend a framework and ship multiple apps built with it…” (task `01a08427-41a3-7642-9d17-821140fdce6a`). It explored the same ownership tension: maintained applications can own integration and upgrades while a source fork transfers maintenance to the user. The discussion's synthesis proposed proving one maintained development app entirely above public APIs; packaging does not repair runtime defects. It was an exploration, not a contract amendment. It does not directly compare Agent Native, and we have not reconstructed an absent original comparison from it.

That history sharpens the recommendation: first-party consistency and ownership of fixes are compatible with arbitrary context UI. The unresolved policy is how to support updates after someone copies and customizes source. A reference should show source lineage and changes, not overwrite their copy.

## Agreement and staged adoption

1. Agree on the real Tend component reference, usage rules, state coverage and the boundary between first-party compliance and user freedom.
2. Generate an optional Design import brief from that agreed source; label its revision and limitations. Assess whether its alternatives help a concrete Tend screen before adding infrastructure.
3. After agreement, sweep first-party app and repository context consumers against actual kit specimens, in small verified groups. Keep custom draw contracts and layouts intact.
4. If useful, later author a design review context using public APIs and copied helpers. Its proof is a complete review/change/verification cycle without any workflow-specific core code.

Open questions: Is first-party conformance mandatory while user copies remain unrestricted? Is Design wanted as a manual exploration tool or a maintained export target? Who owns updates after copying a component? What single real screen should test the value of generated alternatives?

Verification: full AGENTS.md and rebuild plan read; local board/authoring source inspected; live primary documentation and pinned public implementation read; prior-task context inspected; no production edits, installs, publishing or external writes. Hosted editor behavior, bridge operation, source synchronization, accessibility and export fidelity were not exercised. Only this report was authored by this research front.


## Follow-up: use the Codex subscription instead of a provider API key

**Supported route: use Codex as the external agent, connected to Design over MCP.** This lets Codex generate the HTML/source using its existing ChatGPT subscription login, then save or edit the artifact through Design's tools. It does not turn the hosted Design chat's OpenAI API-key setting into a subscription login.

The coordinating front observed the authenticated [Design Codex connection guide](https://design.agent-native.com/settings/mcp?guide=codex), with server `https://design.agent-native.com/mcp` and a connect command. Its provider settings showed OpenAI and other API-key providers, plus local Ollama; no Codex subscription selector was observed there. This is current UI evidence for those inspected settings, not a claim that every possible integration was exercised.

The upstream [external-agent documentation](https://github.com/BuilderIO/agent-native/blob/29e74236c3be02a5673ba81b75ab4e6e98f741fe/packages/core/docs/content/external-agents.mdx) gives this Codex-specific setup:

1. Use Codex with its normal ChatGPT subscription sign-in. This is separate from authorizing Design access. OpenAI documents ChatGPT login as subscription access and API-key login as usage-based access ([authentication](https://developers.openai.com/codex/auth/)).
2. Run the documented connector command, scoped to Codex:

   ```sh
   npx @agent-native/core@latest connect https://design.agent-native.com --client codex
   ```

3. Keep the command running, sign in to Agent Native in the opened browser, and authorize the requested app access. Upstream documents a device-code compatibility flow for Codex that writes a scoped bearer entry into its MCP config.
4. Restart/reload Codex and start a new task so the newly configured tools appear. Ask Codex to author the prototype itself and persist it to Design; open the returned Design link for visual review.

Example task after connection: “Use my Tend reference to author a complete HTML prototype yourself, save it in Agent Native Design, and return its editor link. Do not use a separate hosted AI generation service or edit my production repository.” Tool names and schemas should be discovered from the connected server rather than guessed.

**The saving step is concretely supported by source.** Despite its name, `generate-design` receives the generated `files` content from the caller and persists it; its agent schema asks for complete renderable HTML. `create-file` similarly validates and persists supplied content, and `apply-source-edit` performs source replacement. No model-generation call was found in those inspected action bodies. Thus an external Codex agent can supply the content; a second LLM call is not inherent to saving it. [generate-design](https://github.com/BuilderIO/agent-native/blob/29e74236c3be02a5673ba81b75ab4e6e98f741fe/templates/design/actions/generate-design.ts), [create-file](https://github.com/BuilderIO/agent-native/blob/29e74236c3be02a5673ba81b75ab4e6e98f741fe/templates/design/actions/create-file.ts)

**Limits:** this does not establish that Agent Native hosting, image generation, every action, or its built-in chat becomes free or subscription-backed. Avoid invoking another model service when the intention is to use only Codex for generation. The MCP credential authorizes app access; it is not an OpenAI model API key. No connection/configuration command was executed in this research because installs and external configuration mutations were excluded.

Local readiness was not established: the installed `codex login --help` was readable, but `codex login status` stopped on an existing config type error at line 163. We did not edit configuration or inspect credential contents. The connector instructions above are verified documentation, not a claim that this machine's CLI setup has passed an end-to-end connection test.

There is also separate upstream **Agent Native desktop** code for a local Codex CLI runtime and ChatGPT-auth subscription status. It is an additional implementation route, not evidence that the web Design provider panel can run the laptop's CLI. Its compatibility with this hosted Design workflow was not exercised, so the verified MCP route above is the concrete recommendation. [desktop local runtime](https://github.com/BuilderIO/agent-native/blob/29e74236c3be02a5673ba81b75ab4e6e98f741fe/packages/desktop-app/src/renderer/lib/desktop-local-agent-runtime.ts), [subscription status implementation](https://github.com/BuilderIO/agent-native/blob/29e74236c3be02a5673ba81b75ab4e6e98f741fe/packages/desktop-app/src/main/codex-subscription.ts)
