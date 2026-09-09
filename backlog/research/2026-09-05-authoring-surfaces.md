# Authoring and visual-pairing implementation-readiness sweep

> Governing product decisions are in [the sweep](../sweep.md). Subsequent answers override early alternatives here: minimal SDK/context-owned actions and policy application; immediate interruption on authored Pause; no non-Pi or mail-capacity work; mail is agent coordination and batched human diff comments go through chat; file editing with LSP, no snippets; focus-preserving reveal; configured roots; frozen code pins.

Date: 2026-09-05. Scope: SS-01–05, WB-01–05, CA-01–04, CB-01, UX-01–08.
Source/backlog investigation; this report is the only changed file.
Focused existing renderer tests passed as recorded below. No native, browser,
live runtime or agent-behavior tests were run. Other existing test sources are
leads for verification, not passing evidence. Artifact work is left to the
coordinating task. Fable/Opus will build the frontend later; design consultation
is not required now. Supplemental research below uses official public docs only.
No personal configuration, live workflow or installed app was accessed.

The governing requirements are ordinary editable code, configuration without a
Tend source fork, powerful neutral primitives, and visual engineering pairing.
Desktop, phone and iPad must support the actual pairing tasks. Equivalent
capabilities do not require identical geometry, but exclusive board/code/browser
tabs do not meet the stated board-coexistence requirement. Nothing here selects
a browser technology or silently approves an artifact proposal.

**Product decisions received after the initial sweep supersede earlier options:**
SS-04 edits real files with LSP autocomplete and syntax highlighting, for
lightweight reading/pseudocode/ideas rather than a full IDE. Scratch snippets are
excluded. SS-02 highlights and comments on diffs, GitHub-style; Accept/Reject,
apply/stage/revert and commit gates are excluded. SS-01 reveals beside the board
without stealing focus, using a cue for background work; accessible roots are
the session cwd plus explicitly configured folders. WB-04 retains frozen exact
excerpts, with explicit update. Non-Pi agent support is excluded. All machines
and phone/iPad/desktop clients use the same daemon-owned services/APIs.

## What the source establishes

| Area | Evidence | Consequence |
| --- | --- | --- |
| Public authoring | `docs/rebuild-plan.md` §§8–9; `packages/kit/src/view.tsx:59` | Arbitrary React, typed draws and authored actions already exist. Improve these rather than invent a compulsory layout or workflow schema. |
| Conversation placement | `packages/kit/src/view.tsx:122–147` | An authored Desk may place Conversation and Boards, but Conversation exposes only sessionId/attach. Composition inside its transcript/composer and generalized resources remain missing public seams. |
| Shared style pipeline | `docs/design-system.md`; `apps/daemon/src/contexts/context-view-styles.ts` | Use the same kit tokens/compiler on every surface. Container width and scroll ownership matter independently of device width. |
| Existing paired layout | `packages/renderer/src/sheet/SheetSplit.tsx:27–100` | One sheet plus chat, including a phone drawer and tablet sizing, already exists. Board plus file/browser requires a deliberate extension of this composition, not just another exclusive tab. |
| File opening | `packages/renderer/src/platform/machine-file-links.ts:1–29`; `native/tend-shell/src/desktop/machine_file_link.rs:149` | Current file links identify machine/path/position and invoke a desktop native editor. They are not a shared file viewer or phone/iPad writing path. |
| Files as stored bytes | `apps/daemon/src/machines/machine-files.ts:22–25,66–75`; tests in adjacent file | An existing bounded machine-local upload store has leases and durable session claims. It does not expose arbitrary filesystem read/write, browser captures, board claims or revisioned editable documents. Reuse custody patterns without pretending these capabilities exist. |
| Diff discussion | `packages/renderer/src/chat/DiffAnnotation.tsx:1–30,51` | Numbered unified-diff lines and ordinary mailbox annotations exist. Extend these for exact range comments; the clarified scope excludes apply/stage/revert and commit gates. |
| Board data | `packages/boards/src/board-geometry.ts:1–25,53` | Core holds geometric shapes and session links. File/page cards need an explicit neutral reference representation and coherent decoder/read/export support, not hidden draw parsing. |
| Board selection | `packages/renderer/src/sheet/selection-block.ts:10–39` | Current message context serializes selected shape IDs/kinds/text. It cannot preserve exact file, hunk or browser-document revision identity. |
| Launch from shape | `packages/renderer/src/boards/BoardCanvas.tsx:1867–1898`; `packages/renderer/src/shell/Shell.tsx:764–767,1125`; `packages/protocol/src/presentation.ts:62` | WB-01's statement that the human flow is missing is stale: a selected shape can invoke authored boardIntake through Delegate. Source still warrants checking context-owned boards, detached windows and mobile. |
| Launch test | `packages/renderer/src/boards/BoardCanvas.test.tsx:321` | The Delegate callback test passed in this sweep. This is not proof of successful action→spawn→link on every host; that end-to-end proof remains. |
| Preview | `tooling/visual/fixture-views.ts:17–25` | The actual compiler is reused, but input defaults to Brian's source directory and a fixed five-context list. CA-03 has a concrete generalization target. |
| Builder | `packages/renderer/src/shell/Shell.tsx:871–873`; `examples/contexts/` | Add a context still opens Settings. No builder template was found in the inspected examples. CB-01 remains needed. |
| Skill distribution | `apps/daemon/src/agents/source.ts:192–200`; `apps/daemon/src/agents/tend-board-skill.ts` | The board skill is materialized from Tend's exact embedded bytes. Editing generated skill files is not a durable user-configuration path. SS-05 must consume CFG-01's replaceable guidance seam. |
| Native parity | `apps/mobile/web/src/main.tsx:1–27`; `apps/mobile/README.md`; shared native connection modules | Mobile uses the shared renderer through the daemon/sealed connection, with platform capability adapters. A desktop-only native editor/webview escape hatch cannot be counted as mobile delivery. |

The reviewed backlog and source do not establish a browser-resource lifecycle,
remote preview forwarding service, exact element reference contract or frozen
capture publication. Those need prototypes. Native limitations and web-page
embedding compatibility must be tested against the selected technology, not
asserted from a static source audit.

## Small shared contracts to settle once

**Keep the SDK minimal.** These are internal reusable interfaces, not approval
for new public verb families. First implement optional daemon-side library
helpers behind ordinary trusted context actions, using existing `tend.manage`
for owned resource lifetimes. Authored actions already become agent tools and
views call their existing dispatcher. Reuse neutral board/message operations.
Only a demonstrated gap an authored action/view cannot express justifies a
narrow new neutral primitive with explicit rationale and the same authority.
Whether configuration changes affect existing workers remains context policy,
not automatic core propagation.

**Resource identity and custody.** A presented thing has an owning machine and
stable identity, a source kind, and version/availability facts. Separate a live
source from retained bytes. The hosting daemon owns filesystem and browser
resources; the shared renderer requests operations through the supported
catalogue/transport. A phone never treats a remote machine's path as its own.
Retained excerpts/images should live out of the board snapshot, with explicit
board/session references keeping them alive. Reuse the existing bounded-store
and claim patterns, but explicitly extend ownership: a capture pinned to a
context board must not disappear merely because the presenting session ends.

**Exact references.** A selection names its resource revision and range/target,
its author, and an exact excerpt or snapshot identity where required. File
identity includes machine and path; a diff includes base/target revision and
old/new side; a page target includes browser/document identity, navigation epoch
and a supported element locator. A selector alone is not durable evidence.
Unsaved human code belongs to a versioned edit buffer for a real file, not a
standalone scratch-snippet feature or a pretend saved revision.
Changing source content must resolve, explicitly rebase or mark a reference
stale. Never silently move it to unrelated current content.

**Presentation requests and local focus.** A neutral capability lets either
authorized participant offer/reveal a resource at a reference. Durable shared
resource facts are distinct from a person's pane arrangement and focus. Default
presentation, agent reveal behavior and selection-to-message formatting must be
replaceable through configuration; contexts may override when useful, without
becoming mandatory owners of every preference. Provide a reusable pairing
surface that can coexist with a board, then expose ordinary components or
composition hooks using the same controllers. File, page and board-card tickets
must not each invent a separate show/selection state machine. This is internal
UI sharing, not a proposed public `show` SDK verb. First prove authored Desk
composition, actions and current draw/reference paths; identify any inability
to target existing shell furniture as a specific gap.

**Writes and comments are separate.** Reading, highlighting and commenting do
not write or spawn. SS-04's explicit file save carries the expected source
revision and returns the committed revision or a conflict. SS-02 only comments
on an identified diff revision; it has no apply, stage, revert, Accept/Reject or
commit gate. A comment can discuss a proposed change without becoming a command
to apply it. No blind retry writes an edit twice.

## Feasible implementation routes to prove

For SS-01, implement a bounded machine-owned read/list/range service and shared
viewer first. Return exact source version and recoverable missing, changed,
denied and disconnected states. Exercise local and simulated second-machine
routing through the existing owner resolution; later native evidence must
include the actual sealed mobile connection. File-tree pagination, large-file
limits, binary treatment and symlink/access policy need explicit contracts.
Do not copy whole files into ordinary RPC replies without checking the existing
request/response budgets.

For SS-04, build the selected lightweight real-file editor with local syntax
highlighting and daemon-hosted LSP autocomplete. An unsaved buffer retains its
real file identity, base revision and unsaved status. Add compare-and-save
conflict semantics at the machine owner and verify mobile keyboard input before
declaring delivery. Desktop editor handoff is optional, not the only supported
writing route. Scratch snippets and full-IDE features are outside this ticket.

For SS-03, compare two narrow working prototypes: an isolated embedded page
with an explicit remote-preview route, and a daemon-owned browser with a
rendered stream plus structured picking/input. Use the same test page and
authored configuration. Prove board coexistence, local/remote development
preview, ordinary page navigation, actual agent-visible/user-visible shared
browser state, input ownership, element picking, keyboard and reconnect on all
three device classes. A screenshot is adequate frozen evidence but does not
establish an interactive browser or element-picking fallback. The browser must
not execute untrusted page code with Tend UI/daemon privileges. Evaluate page
origin, authentication, popup/navigation, cookies, asset/WebSocket routing and
backgrounding in the prototype; do not preselect webview+tunnel because the
artifact sketches it.

For WB-04/05, settle one neutral reference-card representation with the board
contract owner. Then carry it consistently through decode/patch, persistence,
optimistic state, copy/undo, SVG/read, selection and agent interpretation. A
generic opaque metadata bag would recreate the interpretation problem. Retain
a frozen exact excerpt as selected by Brian; updating it is an explicit action
that identifies the replacement revision. Capture must store complete bytes before
publishing a card, and failed publication must release unclaimed resources.

For CA-03, accept explicit authored source plus fixture data and simulated action
ports, use the actual compiler/style pipeline, and render region/Desk/present
through the real host. Start as the smallest extension of the current harness;
the eventual app/CLI entry point is independent. Use a newly named example with
a changed draw shape and layout to prove the harness is not another built-in
context list. Preview is not a security sandbox for arbitrary trusted code:
make normal fixture dispatch inert and ensure this test path does not load
personal contexts or invoke live workflow actions.

## Per-ticket disposition

These are recommendations to refine scope, not status mutations or completion
claims. Research work can begin before all product decisions are answered.

| ID | Disposition and next proof | Shared owner / dependency |
| --- | --- | --- |
| SS-01 | Keep; split common presentation/reference contract from first file-view vertical slice. Roots are cwd plus configured folders; reveal beside board, retain focus and cue background work. Prove local plus second-machine read and exact selected question. | Shared resource/reference owner with SS-03, SS-04, WB-04/05; CFG-01 configuration seam. |
| SS-02 | Keep as comment-only diff discussion. Reuse DiffAnnotation; add exact machine/base/target/range identity, highlights and anchored comments. No Accept/Reject/apply/stage/revert or commit gates. | SS-01 reference/viewer; SS-04 subsequent saves cannot retarget old comments. |
| SS-03 | Keep; start a bounded cross-device browser feasibility comparison. Select mechanism from evidence plus product needs, not artifact suggestion. | Same presentation/reference contract as SS-01; native connection and browser lifetime owner. |
| SS-04 | Keep as required real-file editing with syntax highlighting and daemon-hosted LSP autocomplete. No scratch snippets or full IDE. Prove file-buffer survival, explicit conflict-checked save, exact board excerpt and agent response. | Shared file/reference owner with SS-01/WB-04; bounded CodeMirror/LSP integration proof below. |
| SS-05 | Start guidance and evaluation now; integrate as primitives arrive. Completion needs actual loaded-skill pairing demonstration, configurable guidance and preserved edits. | CFG-01 guidance ownership; final SS-01–04/WB-04–05 capabilities. No new agent-program project implied. |
| WB-01 | Rewrite stale missing-UI premise. Prove existing authored Delegate→intake→spawn/link, cancellation/refusal and absent-capability behavior. Check context boards, phone/tablet and detached-window gaps. | Existing BoardCanvas/Shell/presentation/session spawn/link; can proceed independently of new resource cards. |
| WB-02 | Retain candidate; validate demand with a representative drawing. A pure optional helper resolves below/rightOf to ordinary geometry. Test missing anchors and atomic refusal; no daemon layout policy. | Can run independently once candidate is selected; board geometry API shared with WB-03. |
| WB-03 | Retain candidate; decide supported Mermaid subset and usefulness. Convert/layout outside daemon, fail unsupported input before patch. Require editable native shapes and label preservation. | Independent helper, no required WB-02 dependency. Do not install a library before selection. |
| WB-04 | Keep; frozen exact excerpts with explicit update. Prove subsequent source changes leave the excerpt intact, agent reads exact human contribution, reload/undo and owner-machine availability. | SS-01, SS-04 contribution identity; shared board contract with WB-05. |
| WB-05 | Keep; share reference-card/resource claims with WB-04. Decide capture scope/retention/reopen behavior. Prove unchanged bytes after navigation/offline and no empty card after capture failure. | SS-03 capture capability; shared resource/board-contract owner. |
| CA-01 | Ready for an isolated research pass after selecting a representative authoring task. Record internal-source lookups, iterations and workarounds; distinguish missing guidance from primitive restrictions. | Baseline for CA-02–04; use UX fixtures but measure author effort separately. |
| CA-02 | Keep; select a small editable example set from baseline. Use typed draw/action source, optional layout conveniences, real scroll ownership and present navigation. Prove a customized copy survives reload/tool reuse. | CA-01; shared kit/style source owner; CA-03 can verify early examples. |
| CA-03 | Concrete tooling target found. Generalize fixture input and host projection through actual compiler. Prove arbitrary context name/source, simulated actions, error feedback and container-width previews. | Can develop in parallel with CA-02 after fixture contract agreed. |
| CA-04 | Draft alongside examples/tools; finish with comparative human/agent task runs, preserving customized design. Package editable guidance consumed by ordinary sessions and builder. | CA-02/03 for completion; guidance ownership shared with SS-05. |
| CB-01 | Keep; choose entry/default agent and no-existing-context bootstrap route. Implement an ordinary copy-owned builder template and generic invocation, not special routes/kinds. | Can begin with existing public material; consumes CA improvements incrementally. |
| UX-01 | Remains research. Measure effective touch areas and adjacent taps on native iOS/Android and iPad, including new sheet/reference controls. | Shared isolated device matrix; kit/renderer follow-up only after reproduction. |
| UX-02 | Remains research and becomes delivery evidence for SS-04/03. Exercise native keyboard, rotation, draft/cursor/scroll and board coexistence. | Shared mobile viewport/input owner. Browser resizing is insufficient. |
| UX-03 | Remains research. Recheck isolated setup, pair/retry/cancel/scanner failures; leave physical camera evidence explicitly pending if unavailable. | Existing pairing/connection owner; independent of SS implementation. |
| UX-04 | Remains research. Zero/one/many context Home fixtures plus actual navigation, then inspect builder entry placement in those states. | Shell/CB-01/CA preview integration; do not infer bug from old AX tree. |
| UX-05 | Remains research. Find similar long session names through narrow panes/overflow/search; retain identity/location across reference navigation. | Shared navigation and authored presentation fixtures. |
| UX-06 | Remains research. Follow process, authored activity and connection freshness across reconnect without normalizing workflow meaning. Include unavailable remote resource state. | Neutral state/presentation contract with CFG-01. |
| UX-07 | Remains research. Keyboard and assistive traversal/focus return for current and new surfaces; verify alternatives to drag and touch-only picking. | Shared focus/input owner; actual VoiceOver/TalkBack observations required. |
| UX-08 | Remains research. Rendered light/dark/large-text/long-title checks across desktop, phone and tablet; token tests support but do not prove the experience. | CA examples + shared kit/style validation. |

## Sequencing and safe parallel ownership

1. In one design pass settle resource/reference identity, presentation/focus
   behavior, user-config ownership and browser proof criteria. Document actual
   public catalogue changes before building consumers. No universal workflow
   or proprietary context layout vocabulary is needed.
2. Use one owner for shared resource/board/protocol changes across SS-01/04 and
   WB-04/05. SS-02 reuses source identity for comments independently of save semantics. Run SS-03's
   bounded browser prototype in parallel without letting it independently
   mutate the same protocol. Distinct owners can inspect/implement file viewer,
   browser adapter and editable examples once shared contracts are fixed.
3. Run CA-01 plus preview baseline in parallel with browser feasibility. CA-02
   and CA-03 can then proceed in separate example versus tooling paths. CB-01
   and CA-04 share the public workflow; do not make a circular prerequisite.
4. Verify/reframe WB-01 independently using existing code. WB-02 and WB-03 are
   optional helpers and should not delay pairing delivery if not selected.
5. Develop SS-05/CA-04 guidance with every vertical slice, using the same
   configuration seam. Reuse one device/fixture matrix for UX-01–08; each ticket
   still records its own observed evidence. Avoid eight separate installations
   or competing changes to shared viewport/kit code.

The runtime/Effect project may affect resource lifetime implementation. Agree
the public lifetime contract with its owner, but do not duplicate or opportunistically
migrate daemon runtime internals inside these UI tickets.

## Verification that would justify readiness and delivery

### Checks actually run in this sweep

After inspecting test setup and mocked ports, ran these isolated existing tests
with Bun 1.3.2. Neither command accesses personal configuration or a live daemon:

```sh
bun test packages/renderer/src/boards/BoardCanvas.test.tsx --test-name-pattern 'Delegate'
bun test packages/renderer/src/shell/sidebar-model.test.ts packages/renderer/src/contexts/context-presentation.test.tsx
```

First command: **1 pass, 0 fail, 39 filtered, 5 assertions**. It proves the
selected shape reaches the provided intake callback, a linked card opens beside,
and a gone card exposes Unlink. The filter is an intentionally scoped behavior
check, not a claim about all BoardCanvas tests.

Second command: **30 pass, 0 fail, 96 assertions** across two files. It proves
workflow-shaped draws remain opaque until explicitly presented; missing,
throwing and malformed presenters fall back; view loading uses current data
without a slow predecessor overwriting its successor; and authored/generic
sidebar/navigation models behave as asserted. Expected console errors come from
the throwing/malformed-presenter tests; those tests pass by verifying recovery.

These are Happy DOM/model tests. They do not establish native geometry,
accessibility, live spawn/link, browser previews, editable code or workflow demo
completion. The coordinating task confirms both workflow demos are in scope;
the preview/examples must support both without embedding either workflow into
the generic host.

### Required delivery evidence beyond these checks

- Pure tests: exact reference encode/decode; stale revision detection; diff
  old/new numbering and range comments; geometry helper refusal; board card
  copy/undo; captured bytes remain immutable; message selection always names
  the shown source revision.
- Daemon integration: temporary files and isolated local fake-machine daemons;
  owner resolution, bounded reads, expected-version saves, replay/conflict,
  capture publication and claim cleanup. Include session end with a surviving
  context-board reference, disconnect/reconnect, revocation and shutdown during
  a read/capture/write. Existing machine-files tests provide adjacent custody
  cases, not coverage of the proposed APIs.
- Renderer behavior: actual components with fake ports; user/agent selection
  independence, focus-preserving reveal, stale-switch refusal, interrupted draft
  restore, anchored diff comments, actionable unavailable capability, keyboard
  access and board+resource co-presence. Exercise narrow pane container sizes,
  not only viewport breakpoints.
- Preview/authoring: arbitrary changed example through the real compiler and
  region/Desk/present host, all fixture action calls recorded and simulated;
  author edits remain byte-for-byte intact after reload/re-preview. Compare
  author effort against CA-01 and record private-source lookups still needed.
- Native interaction: isolated desktop, iOS phone, Android phone and iPad;
  keyboard/cursor, pen/touch, rotation, safe area, background/resume, connection
  loss and source-opening behavior. Mark simulator versus physical and actual
  assistive evidence separately. The previous locked-Mac capture is historical,
  neither proof of current access nor permission to bypass a lock.
- Agent behavior: run the complete five-step motivation scenario with the
  actually loaded configured skill; retain observed references, choices and
  human feedback. Confirm the agent reads the human code and changes its next
  proposal accordingly. A mocked tool transcript proves protocol wiring only.
- Repository gates appropriate to changed owners: targeted Bun tests during
  slices, then plain `bun test`, `bun run check-types`, `bun run check-deps`,
  desktop/mobile/sidecar builds and relevant Rust tests when native/connection
  code changes. Shared style changes include kit/tokens and both app builds.
  Do not report this research pass as having run those checks.

## Product choices remaining after clarification

1. On the narrowest phone, what board-and-code/browser arrangement feels usable
   while writing with the keyboard: stacked resizable live regions, a persistent
   interactive board overview, or another demonstrated composition? Keep the
   board available; prototype alternatives before asking for abstract approval.
2. Which page/element capture scope and private-browser evidence retention should
   the first browser slice support? Engineering can offer concrete defaults.
3. Which first context-authoring task/example and builder launch entry/default
   agent should prove reduced effort? Is Mermaid/relative placement demand strong
   enough to include now? These optional candidates should not silently become
   required pairing scope.

Browser mechanism, exact schema, editor library, route framing and test fixture
organization are engineering decisions to investigate and recommend, rather
than questions Brian must solve before useful work can proceed.

## Supplemental research: real-file editing and comment-only diffs

This section incorporates the product answers above. It supersedes the initial
snippet-first and Accept/Reject proposals, which have also been removed from the
active recommendations. Frontend implementation belongs to the later Fable/Opus
build collaboration. This pass inspected code and official public documentation,
without installing packages or implementing application source. The repository
currently lists no CodeMirror, Monaco or language-server package in `package.json`.

### Reuse DiffAnnotation rather than build a review engine

`packages/renderer/src/chat/DiffAnnotation.tsx` already provides:

- `numberDiffLines` at line 51: unified-hunk old/new numbering, with negative
  old-side anchors for removed lines and null anchors for unnumbered content.
- `annotationMail` at line 82: path, anchor, exact quoted line and note become
  an ordinary message body.
- `AnnotatableDiff` at line 113: diff line tones, click/keyboard entry into a
  note, and plain read-only rendering when no annotation port is supplied.
- `AnnotationNote` at line 174: explicit Send/Cancel, disabled empty/pending
  sends, failure feedback and Escape/Cmd-Enter handling.
- `AnnotatableUnifiedDiff` at line 244: the complete number-and-render wrapper.

`SessionSurface.tsx:352,887` supplies `AnnotationPort.send` through the ordinary
`client.sessions.send` path. `Transcript.tsx:157–158` already mounts the component
for real unified diffs and unnumbered old/new pairs. Keep this existing sharing
and authorship mechanism; a comment does not need an apply/revert service.

What is missing for SS-02 is precise range identity and discussion continuity.
Today `file` is a string, selection is one row index, and a sent note leaves the
inline form rather than becoming a persistent anchored comment view. Extend the
reference to machine, file, immutable diff/base/target identity, old/new side and
selected start/end range; retain the quoted original. Comments attach to that
snapshot even after SS-04 changes the file. A later refresh creates a new diff
version; it must not silently relocate earlier comments. Use a public replaceable
comment presenter/formatter and the same shared message operation; avoid parsing
the current human-readable mail back into structured storage. If comments must
reopen on the diff, preserve their reference metadata with a defined durable
message/reference model. This is not a GitHub service integration requirement.

The current row-role approach is a starting point, not proof of touch selection
or a large diff's keyboard usability. Range highlighting, focus return after
cancel/send, a failed send retaining exact note text, and navigation to comments
need behavioral tests. Metadata lines `---`/`+++` currently have null anchors yet
are considered annotatable because only `hunk` tones are excluded: the new range
model should distinguish metadata from actual old/new source lines explicitly.

Three isolated assertions were run successfully against the existing module
using `bun -e`: multi-hunk numbering produced
`[null,null,null,"4","-5","5",null,"-20","20"]`; an old-side note retained
`src/example.ts:-5` and `-old()`; an unnumbered note retained its path and quote.
No existing dedicated DiffAnnotation test file was found by scoped search.
These probes support reuse of the pure helpers; they do not prove the new
range-comment UI, persistence, native selection or end-to-end message delivery.

### CodeMirror is the first editor candidate; language service stays neutral

CodeMirror's documented source exposes asynchronous completion sources, explicit
completion ranges and cancellation hooks. This permits a small completion
adapter calling Tend's daemon service without making the UI an LSP process
owner. Use the library's picker and edit transactions rather than building a
completion menu from scratch. These are API capabilities, not measured Tend
latency or native-input evidence. [Official completion API source](https://raw.githubusercontent.com/codemirror/autocomplete/main/src/completion.ts)

Syntax highlighting is a separate local extension: `syntaxHighlighting` and
`HighlightStyle` support scoped styles and light/dark variants. Reuse Tend's
tokens and a bounded set of language packages. Reading and editing remain
usable when LSP is unavailable; language-server failure should not erase code
or remove lexical highlighting. [Official highlighting source](https://raw.githubusercontent.com/codemirror/language/main/src/highlight.ts)

There is an official `@codemirror/lsp-client`, not only third-party bridges.
Its documented transport sends/receives JSON messages, and its client manages
initialization, open-document state and request lifetimes. Its default workspace
allows one editor per file. It is a reuse candidate, but cannot simply be mounted
independently in every Tend pane/device while a daemon also claims to own the
same document state. Its transport does not itself supply Tend custody, machine
authorization or recovery. [Official client source](https://raw.githubusercontent.com/codemirror/lsp-client/main/src/client.ts)

The official GitHub repository is archived because it moved to the maintainer's
new host. Do not interpret that archive flag as package abandonment or pin an old
GitHub version as today's latest release. The new host and several main docs
pages returned 403/unavailable through this research tool; package release and
exact API compatibility must be rechecked when dependency changes are authorized.
[Official repository and move notice](https://github.com/codemirror/lsp-client)

Monaco is not the recommended first candidate here: its own FAQ says mobile
browsers/mobile web-app frameworks are unsupported. Adopting it would make the
required phone/iPad path a known support gap before Tend-specific integration.
This is sufficient to prefer a bounded CodeMirror proof; it does not prove
CodeMirror works correctly in Tend's native webviews. [Monaco FAQ](https://github.com/microsoft/monaco-editor#faq)

### Recommended daemon boundary and configurable LSP hosting

Engineering proposal, not an already implemented API or new SDK verb family.
Start with a shared helper behind context-defined actions, using the existing
dispatcher and injected agent tools. Trusted context code can already read files
and host work through `tend.manage`; reuse that authority and lifetime boundary.
Prove a new daemon-core primitive necessary before adding one:

1. One machine document service owns canonical permitted file identity, on-disk
   revision, versioned real-file buffers, explicit save and conflict detection.
   Allowed roots are the session cwd plus user-configured folders. Resolve and
   recheck actual paths at read/save, including rename/symlink changes; do not
   use string prefixes as authorization. A file URI is derived from authorized
   machine/path identity, never from an arbitrary renderer-supplied URI.
2. A reusable language-service owner sits beside the document service. It starts
   configured server commands on that machine, routes by configured language
   and root, and owns bounded request queues, cancellation, process teardown and
   reconnection. Configuration chooses executable/args, language IDs, root
   matching and initialization options; no core language enum or Pi extension
   lookup is needed. This is reusable Tend service machinery, not personal Pi
   LSP integration and not an expansion into other agent programs.
3. Desktop, phone and iPad call the same authorized document and completion
   action/library APIs; agent access is the context's declared action access.
   The server process and filesystem stay beside the source file. Complete against
   the acknowledged edit-buffer version; report stale/unavailable results rather
   than applying them to a newer unrelated state. The renderer retains optimistic
   typing and syntax display, with explicit pending/saved/conflict state; an LSP
   completion edits the file buffer and never silently saves the file.
4. Use CodeMirror's async completion source over that neutral service first.
   Reuse an established JSON-RPC/LSP protocol package internally after compatibility
   checks; do not hand-write the entire framing/negotiation stack. Microsoft's
   upstream repository maintains reusable JSON-RPC and protocol packages. This
   does not require bringing in VS Code UI or a full IDE. [Official protocol implementation](https://github.com/microsoft/vscode-languageserver-node)
5. Document lifecycle has one authority. LSP `didOpen` supplies editor content;
   subsequent changes are ordered/versioned and must be synchronized before a
   completion request. Do not let separate device-local LSP clients interleave
   conflicting versions into one shared server session. Choose explicit active
   edit ownership/conflict handling for the first slice; simultaneous collaborative
   code editing is not implicitly required. [Official open-document contract](https://raw.githubusercontent.com/microsoft/language-server-protocol/gh-pages/_specifications/lsp/3.17/textDocument/didOpen.md), [change synchronization contract](https://raw.githubusercontent.com/microsoft/language-server-protocol/gh-pages/_specifications/lsp/3.17/textDocument/didChange.md)
6. Completion results need correct position encoding and version handling.
   Negotiate server capabilities and encoding rather than assuming byte offsets;
   UTF-16 is the protocol default. Include non-ASCII/emoji fixtures. This is
   essential to prevent an accepted completion replacing the wrong text. Limit
   the first service to requested autocomplete; rename, formatting, code actions
   and workspace-wide edits remain out of scope. [Official initialization contract](https://raw.githubusercontent.com/microsoft/language-server-protocol/gh-pages/_specifications/lsp/3.17/general/initialize.md)

Plain-language editing, pseudocode and incomplete code remain valid work. An
unconfigured language or absent server has a truthful unavailable completion
state; it must not block reading, editing, saving or pinning the file excerpt.
Completion documentation is untrusted display content; use Tend's safe text/
Markdown rendering policy rather than a new arbitrary-HTML rendering path.

### Bounded proof versus straightforward implementation work

**Needs a short proof before committing to the editor/LSP integration:** one
real isolated TypeScript file (or another already available configured server),
opened in CodeMirror beside the board, edited with highlighted syntax and a real
LSP completion. Use a second routed machine fixture and the same APIs for phone,
iPad and desktop. Verify software keyboard/IME/composition, selecting and
accepting a completion without stealing board/chat focus, Unicode offsets,
typing during a delayed result, save conflict with an external writer,
disconnect/reconnect without lost buffer, and server exit with editing still
usable. Record permitted root and request identity. No server installation is
authorized in this research; a fake LSP can prove protocol ordering but cannot
replace the real-server completion or native-input evidence.

The proof must also settle how one file buffer is observed/edited from multiple
views/devices. A first active editing lease with explicit takeover and preserved
draft is a bounded candidate; a collaborative text algorithm is not a hidden
dependency. Confirm whether the chosen protocol client can be hosted by the
daemon without browser-only assumptions. Do not transplant CodeMirror's full
browser LSP client merely because it offers autocomplete.

**Can proceed as ordinary tested implementation once the shared contracts are
written:** SS-01 bounded file read/tree/range and focus-preserving reveal;
SS-02 pure diff numbering, exact range-reference/comment payload and extending
the existing note component; WB-04 immutable excerpt pin/update/read; shared
configuration for permitted roots and replaceable presentation. SS-04's
revision-checked file service can be implemented/tested independently of final
editor selection, but the complete ticket is not delivered until real LSP and
all required device paths work. Cross-machine, native and skill demonstrations
remain delivery checks, not reasons to postpone unrelated pure/UI work.

Revised grouping: one file/reference helper owner for SS-01, SS-04 and WB-04;
a separate comment-only SS-02 UI owner after reference shape agreement; one
bounded editor/LSP integration owner; browser feasibility SS-03 can proceed
independently while sharing reveal/reference contracts. SS-05 guidance teaches
reading, actual file editing, comments and frozen references as implemented,
without introducing review gates or scratch-snippet workflows.
