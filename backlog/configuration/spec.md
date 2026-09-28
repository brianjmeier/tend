# Configure Tend without forking Tend

Status: proposal for discussion, not an adopted architecture or implementation plan.
Audit: 2026-09-05, application source at `4cb75282`.
Ticket: [CFG-01](issues/01-no-fork-configuration.md).

## Governing requirement

Brian's correction: **no forks → configuration**. Users must be able to change
Tend's behavior and UI through supported user configuration. Contexts, with
their current definition, are not necessarily the owner of every customization.
Powerful, contained primitives remain Tend's responsibility; choosing how they
serve a particular user belongs to that user's configuration.

Configuration can include trusted authored code and droppable components, as
the existing product contract allows. It must not require patching Tend source,
importing private application internals, or hand-editing generated files. This
does not mean every resource-lifecycle invariant becomes optional.

## Diagnosis

The architecture opened context page composition but deliberately left the
conversation as fixed shell furniture. The agent adapter similarly exposes
process arguments while the rest of the application assumes Pi's protocol.
Consequently, a new presentation preference or extension convention often has
nowhere public to live except Tend itself. These are missing authoring seams,
not a reason to put all behavior into `ContextConfig`.

The starting example is the Codex task
[Improve chat context and loading](thread://01a06c6a-f02c-7873-a6b6-112cad2b6bfb?hostId=local),
read during this audit. Its history covers token/context display, loading
presentation, and integrating the user's cache guard. These need separating:
footer and loading choices are presentation; restoring a draft returned by an
agent is a reusable capability; deciding when to warn about compaction belongs
to the cache-guard integration. Current source handles generic `set_editor_text`
events, not a named cache-guard policy. That addition is legitimate protocol
support, even though it was discovered through a personal extension.

## Verified examples

Paths below refer to the audited source; line numbers may move as work proceeds.

| Area | Current evidence | What needs to become configurable |
| --- | --- | --- |
| Conversation composition | [`DeskProps`](../../packages/kit/src/view.tsx) around lines 122–147 supplies a `Conversation` with only `sessionId` and `attach`. [`SessionSurface`](../../packages/renderer/src/sessions/SessionSurface.tsx) owns the internal footer, composer, requests and controls. [`chat-surface-plan`](../../docs/chat-surface-plan.md) §5 explicitly calls this shell furniture in v1. | Layout is already authored, but users cannot replace these conversation parts through the supplied component. Expose a supported composition surface over the existing controller and view model. |
| Personal extension protocol | [`option-cards.ts`](../../packages/renderer/src/sessions/option-cards.ts), lines 29–41 and 68–80, recognizes `pi-ask-user`'s exact “Type custom response” sentinel and hides it. [`SessionSurface`](../../packages/renderer/src/sessions/SessionSurface.tsx), lines 388–403, answers the select and then the subsequent input. | This named extension's interpretation and two-step interaction belong in an explicitly selected integration, with ordinary generic request rendering as fallback. |
| Agent program abstraction | [`AgentProgram`](../../packages/tend/src/index.ts), around line 1150, supplies only `id` and launch arguments. [`tend/agents`](../../packages/tend/src/agents.ts) explicitly requires the same Pi JSONL surface. [`conversation-host`](../../apps/daemon/src/conversations/conversation-host.ts), around lines 265 and 828, reads Pi session entries and launches through `spawnPiRpc`. | Selecting a different executable is not selecting a different protocol. Provider-specific events, commands, replay and persistence need a real adapter boundary. Pi support itself is valid; spreading its assumptions through generic layers is the limitation. |
| Tool and command presentation | [`Transcript`](../../packages/renderer/src/sessions/Transcript.tsx) classifies tools through name substrings, decodes Pi-shaped edit data, and recognizes an ask owner through `/ask/i`. [`SessionSurface`](../../packages/renderer/src/sessions/SessionSurface.tsx) fixes built-in command interception; [`chat-session`](../../packages/renderer/src/chat/chat-session.ts) knows Pi reload semantics. | Adapter capabilities and selected tool/request renderers should supply these interpretations. Existing dynamic model/effort/extension-command discovery is useful and should remain. |
| Shipped board guidance | [`source.ts`](../../apps/daemon/src/agents/source.ts) injects the bundled board skill into the normal Pi launcher and rewrites its generated copy when contents differ. [`tend-board-skill.ts`](../../apps/daemon/src/agents/tend-board-skill.ts), lines 39–60, prescribes “Diagram, don't write” and tells agents to put evidence and code in replies. | Provide explicit user selection/replacement of workflow guidance. Adding another skill or bypassing the launcher is not a coherent replacement contract. The current policy needs reassessment for visual pairing; replacing it with another mandatory policy would repeat the problem. |
| Inbox vocabulary and attention | [`INBOX_KINDS`](../../packages/protocol/src/wire-vocabulary.ts), around line 283, includes `pr`, `returned`, `mail`; `needsYouOf` (`../../apps/daemon/src/sessions/inbox.ts`; historical local artifact not committed), lines 83–84, makes `pr` imply attention. [`rows.tsx`](../../packages/kit/src/rows.tsx) attaches prescribed icons/colors. | **Removed 2026-09-23:** there is no Inbox on main, and Brian removed the concept from the backlog. This vocabulary goes with the Inbox residue rather than being made configurable ([IR-01](../inbox-revisit/issues/01-a-place-for-what-needs-you.md)). Authored attention on the rows that remain is CFG-04. |
| Names, ordering and child display | [`names.ts`](../../packages/renderer/src/sessions/names.ts) and `inbox.ts` (`../../apps/daemon/src/sessions/inbox.ts`; historical local artifact not committed) (Inbox residue, queued for deletion) strip a `worker:key · title`-style convention via `JOIN_KEY_NAME`. [`sidebar-model`](../../packages/renderer/src/shell/sidebar-model.ts), lines 156–162, sorts even explicitly authored navigation rows by state. [`subagents.ts`](../../packages/renderer/src/sessions/subagents.ts), lines 75–105, labels non-live children “returned” and fixes their placement at the transcript end. | Preserve literal identity and authored order; make any shortening, sort and child placement a configurable default. Expose liveness as a fact without requiring “returned” as its workflow meaning. Durable `parentId` remains a legitimate primitive. |

No special LSP/MCP extension-name branches were found in this pass. Generic
status maps in `conversation-state.ts` and the footer's consumption of those
maps are useful primitives. Their presentation may be fixed without the data
contract itself being a personal-extension leak. This audit is evidence of
specific boundaries, not a claim that every default or Pi-specific file is wrong.

## Proposed architecture

### Follow-up evidence: an authored global profile already works

A second reading of **Improve chat context and loading** on 2026-09-05 revealed
new work completed during this audit. The task's later request concerned global
Personal/Work modes, despite retaining its earlier title. The agent implemented
the profile dependency in AI Sharing: execution machine, model policy,
repositories, state namespaces and team/solo PR behavior. Workers, PRs and
Shells consume that shared dependency. The applied source and its
`brian-setup/tend/docs/workflow-profiles.md` confirm this structure; the task
reports 598 tests and further integration checks for the initial CLI delivery.
Those checks were reported by that task, not rerun by this audit.

When Brian requested a UI switch, the agent delivered an always-local authored
Profile context accessible through Home and the sidebar, plus a generic authored
reload affordance in Tend. The accepted [reload ADR](../../docs/adr/2026-09-05-authored-context-reload.md)
and five passing authored-reload tests in this sweep verify that supported path.
Profile names, repositories and pending intent remain authored configuration;
Tend coordinates activation and visible completion. Reuse this capability.

This narrows the proposal: a user-defined profile can already be ordinary
configuration composed through existing context modules. Tend does not need a
built-in Personal/Work concept or necessarily a new core profile subsystem.
Use the working composition pattern first; add public primitives only where
the end-to-end user interaction exposes a missing capability. A context can
host configuration UI without becoming the semantic owner of all settings.
The closed conversation internals and extension-specific interpretation remain
separate gaps; this profile implementation does not establish their configurability.

### 1. Keep the runtime reliable and contained

Tend owns resource lifetimes, session identity, authorization, durable drafts,
stream delivery, request identity and responses, and board/file/browser
capabilities. Its public controller and view models should support both the
shipped UI and user-authored UI. Replacing a footer must not mean rebuilding
connection management or creating another conversation-state writer.

### 2. Make the shipped experience a configuration consumer

Allow user configuration to compose conversation presentation and default
agent/skill selection. Shared authored modules can already express a profile
used across contexts, as the follow-up demonstrates. Extend the public surface
where it is closed; do not assume a new core profile registry is necessary.
Permit narrower overrides where useful, without forcing a context to own
application-wide preferences. Exact locations, names and precedence remain
to be designed.

Ship today's conversation as a usable default assembled through those same
public interfaces. Users should be able to replace a footer, activity display,
tool/request renderer or a larger composition without copying the host.
Defaults may be droppable source; updates must not overwrite user-owned copies.
Use a few coherent composition points, not a growing boolean for every request.

### 3. Separate agent protocols and optional extension conventions

A provider adapter translates its protocol into supported conversation facts
and operations, advertises capabilities, and handles provider-specific replay
and commands under Tend's lifecycle ownership. Pi is the first implementation.
Optional integrations decode conventions such as `pi-ask-user` and provide
their interaction/presentation through supported extension points.

Unknown tool data should remain available through an honest generic fallback.
Core should not guess its meaning from tool names or prose. An integration
handling a multi-step question must own reliable request correlation and
cancellation; the renderer must not silently invent it. Preserve the single
authorized SDK and existing async authoring model.

### 4. Make agent behavior user-owned too

Separate primitive usage/reference guidance from workflow preferences. A user
can choose, edit or replace the visual-pairing skill and select it through
configuration. Tend can ship a good default and required capability semantics
without mandating one way of conducting the engineering conversation.

This governs [session sheets](../session-sheets/motivation.md) and
[SS-05](../session-sheets/issues/05-visual-pairing-skills.md): pairing is the
experience Brian wants to configure, built with Fable 5.1 and the linked design
artifact. It must not become another privileged workflow baked into Tend.

### 5. Carry facts explicitly instead of recovering conventions

Let authors choose attention, labels and presentation; preserve explicit
navigation order; represent names and child liveness literally. Useful sorting,
formatting and placement can remain shipped defaults that users can replace.
Migrate compatibility vocabulary without losing durable rows or read state.

## Suggested first proof and subsequent work

Start with the motivating use case: change token/context footer and loading
presentation through user configuration using a public conversation interface.
Run the same conversation through default and customized presentations. Keep
streaming, draft restoration and request handling unchanged. This proves the
seam before designing an entire extension framework.

Then move the `pi-ask-user` convention behind a selected integration, including
freeform cancellation/reconnection behavior and a second request convention.
Follow with skill selection and the remaining display-policy cases. A real
non-Pi protocol is the strongest later proof of the adapter boundary, but
[AG-01](../cli-first-citizen/issues/01-first-non-pi-agent.md) is explicitly excluded
from this delivery. Isolate existing Pi and extension conventions without making
a second agent protocol a prerequisite.

Before adopting the design, choose configuration scopes and precedence,
compatibility/versioning of the public interfaces, and which first vertical
slice demonstrates enough UI and behavior freedom. Record the adopted boundary
in an ADR and update the product contract when a decision is made. Do not
present this research proposal as an already-implemented contract.

## Acceptance evidence for the eventual implementation

- A clean Tend build supports two different footer/loading experiences chosen
  through user configuration, with no private imports or patched app source.
- The default UI uses the same public composition contract as the custom UI.
- A selected request integration supports its freeform protocol; an unknown
  extension remains usable through generic rendering without string heuristics.
- Users can replace pairing guidance, and restart/update does not overwrite it.
- Authored ordering and literal names survive; attention does not require a
  named workflow kind. Durable state survives the migration.
- Lifecycle, permission boundaries, draft restoration and pending requests
  remain correct across presentation changes and reconnects.

Audit verification was source and referenced-task inspection. No runtime
behavior was changed or tested in this pass.

Example:

**Tend needed one generic UI capability and one bug fix—not a built-in profile system.** Work/Personal behavior still lives entirely in your contexts.

### The missing capability

Previously, a context could save configuration, but its UI had no supported way to apply other contexts’ pending versions and await completion.

```mermaid
flowchart TB
  subgraph Before["Before"]
    A["Context saves profile"] --> B["Tend builds pending versions"]
    B --> C["You manually reload through Tend"]
  end

  subgraph After["Now"]
    D["Context saves profile"] --> E["NEW: reloadContexts(ids)"]
    E --> F["Wait for valid pending versions"]
    F --> G["Use Tend's existing reload pipeline"]
    G --> H["Confirm activation + updated UI"]
    H --> I["Context shows success or Retry"]
  end
```

The new bridge is `useRuntime().reloadContexts(ids)`. It reuses Tend’s existing reload machinery rather than creating a second implementation. It also handles timeouts, disconnected services, competing reloads, and retrying failed targets.

Strictly speaking, trusted context code could have called hosting endpoints directly. What was missing was a **supported, coordinated UI API** that also waits for the updated interface—not merely a successful server response. [Architecture decision](/Users/brianmeier/dev/tend/docs/adr/2026-09-05-authored-context-reload.md)

### What belongs where

| Your contexts — AI Sharing | Tend itself |
|---|---|
| Work / Personal selector and repository picker | Generic `reloadContexts(ids)` bridge |
| Mac vs devbox execution | Existing machine hosting |
| Codex-only Personal model policy | No knowledge of that policy |
| Team vs solo PR behavior | No knowledge of PR workflows |
| Saved selection and pending-reload journal | Reload coordination and completion |
| Separate profile context IDs | Existing session retention |

So the **Profile panel itself is a context**, not hardcoded Tend chrome.

### The installation bug fix

Tend’s transfer collector incorrectly tested a candidate like:

```text
selection.json/index.ts
       ↑
Already a file—not a directory
```

That filesystem error aborted transfer. I made that probe skip the invalid candidate, matching the handling already used elsewhere, and added a regression test. [Fix](/Users/brianmeier/dev/tend/apps/daemon/src/contexts/context-discovery.ts)

Separately, I corrected the PR context’s imports to use its existing `lib` link. That change belonged in **AI Sharing**, not Tend.

The remaining Tend changes were tests, documentation, and synchronized build IDs for installation. **No new profile-specific SDK verb, agent tool, RPC endpoint, or session-deletion behavior was added.**
## Implementation slices from the sweep

Use the minimal SDK and context-owned action rules in the [delivery contract](../sweep.md).
No second agent program or centralized workflow-policy engine belongs in this work.

- [CFG-01 — Customize conversation presentation without a fork](issues/01-no-fork-configuration.md)
- [CFG-02 — Make Pi extension interpretation configurable](issues/02-pi-extension-integrations.md)
- [CFG-03 — Make agent guidance selectable and user-owned](issues/03-user-owned-guidance.md)
- [CFG-04 — Respect authored names, navigation and attention](issues/04-authored-presentation-facts.md)
- [CFG-05 — Provider credentials: one seam, every host](issues/05-provider-credentials.md)

## Reconciled ticket index

These tickets are also indexed in [the canonical backlog](../README.md).

| Ticket | Status |
| --- | --- |
| [CFG-06 — One time zone for every station, held by the daemon](issues/06-daemon-wide-time-zone.md) | needs-triage |
