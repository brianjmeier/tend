# Alpha launch: one cross-project release bar

Decision snapshot: 2026-09-26. This plan supersedes the launch order in
`backlog/launch-priorities.md` and `backlog/prioritization-2026-09-22.md` where
they disagree. It classifies **outstanding work across projects**, rather
than promoting a whole project's queue into the release. The path-level
[inventory](inventory-2026-09-26.csv) is the complete split: `alpha` means
required for the first public alpha; `defer` means it may follow; `closed`
means the ticket is recorded done or wontfix in either reviewed inventory.
An alpha row can need implementation, proof, or ticket closure. The release
gate is the observable outcome below, not a fixed number of PRs.
Unresolved choices live in [the proposed-choice register](choices-for-brian.md);
its `proposed` rows are not approvals. PR #395 remains held for Brian's review.

## Scope of the alpha

A stranger can install a signed Tend on supported macOS or Linux, start a
Worker on a chosen available device after selecting an installed agent
program, without first supplying a GitHub login or repository, see and steer
its work visually, use the
shipped stations without writing source, and use Tend's tools from each
advertised agent harness. A customizer can understand and own station source.
The app and its remote daemon update without manual replacement and recover
from real connection failures. Phone access to a remote machine with the Mac
off remains a launch requirement from the 2026-09-23 ruling; it stays disabled
until the multi-user relay and key-origin proof is complete.

The alpha makes **no promise of advanced Board layout controls, variable-width
ink, Pencil hover, a general workflow engine, or a polished IDE**. Those rows
are in `defer`. Basic Board touch and palm-safe Pencil ink get a physical
BD-52 release pass. No user-created workflow meaning is
added to Tend core: stations author the graph and its actions; the Board is
the visual surface. This follows `docs/rebuild-plan.md`.

## Launch gates, in dependency order

Before parallel work starts, [AL-08](issues/08-reconcile-backlog-branches.md)
must put this path-keyed inventory onto one canonical branch with unique IDs.
That is a coordination gate; it does not hold an installed release by itself
once every product gate is tracked unambiguously.

| Gate | Required result and release proof | Existing work | New owner |
| --- | --- | --- | --- |
| A. Reliable host and update | An N→N+1 signed install and OTA update on macOS and Linux; the Mac and remote daemon reach the same build promptly, including an active turn at the cutoff. Only turns actually interrupted resume safely; idle sessions stay idle. No lost committed mail or stranded tool result. Local CI, packaged-app launch, rollback and real remote cutover pass. | REL-01/02/04, LD-01, CS-10/13/15/17/23, CH-02, WC-11 | [AL-07](issues/07-remote-daemon-update-proof.md) owns the remote cutover proof |
| B. Remote connection | Diagnose the repeated devbox “connection dropped” episode by reason, fix the demonstrated cause, and prove a loaded local/remote run through disconnect, reconnect and recovery. A refusal must not masquerade as transport loss. | CS-08/09/18, WC-17, TEL-01/02 | [AL-06](issues/06-remote-connection-stability.md) |
| C. Understandable stations | A fresh install has the decided Workers, Pull requests and Tunnels stations with safe empty settings; a first Worker can start in a scratch workspace on its selected machine or a chosen folder without GitHub setup. The app and README explain a station, which are Tend-managed, what Customize changes, how to return to a managed version, and the beta boundary. Configuration edits reach running code. Public code, folders, wire and docs consistently say station after a versioned migration. | ST-03/05/06/07/22/23/25/27–34, CA-02/04, LD-02/04/05 | [AL-01](issues/01-stock-station-quality.md), [AL-02](issues/02-customization-and-station-story.md) |
| D. Board that earns use | Desktop and touch can select, move, resize and edit without a sluggish whole-board redraw; a Pencil can ink without palm marks; an agent can draw readable native elements from supported Mermaid and the user can change them. One measured scorecard, installed visual walkthrough and physical BD-52 probe pass. Unsupported Mermaid is refused before write; historical blocks stay readable and can be converted explicitly. | Selected BD and WB rows in the inventory, especially BD-05/06/24–27/41/43–47/52/57/59/61 | Existing Board stack |
| E. Visual workflows | One authored Worker workflow shows meaningful nodes, edges, sessions, handoffs and state on a Board; user and agents can see and steer it after restart on desktop and phone. A comprehension test shows it explains the work better than the current view. No Tend-core workflow types. | WF-01/02/03, WC-09, WB-01, SDK-01/06 | [AL-03](issues/03-board-based-workflow-proof.md) |
| F. Choose a Worker device | New Worker offers real available device choices and names the chosen device; an agent can make the same choice through the same authored action schema. A remote choice starts and revives there; unavailable or unauthorized devices refuse clearly. The architecture decision reconciles the current fixed station-machine contract before code changes. | LD-05, SDK catalogue, Workers intake | [AL-04](issues/04-worker-device-choice.md) |
| G. Tend tools in all harnesses | The Tend tool catalogue is served as MCP 2026-07-28 over a per-session local transport, with the same authority, schemas, refusals and authorship as the UI/CLI. Pi, Claude Code, Codex and OpenCode run a real permitted and refused call. Older client negotiation remains usable where a shipped harness requires it. | AG-01, SDK-02/03 and the existing catalogue | [AL-05](issues/05-tend-mcp-server.md) |
| H. Product finish | Copy/paste and application colour work in Shells; a Worker terminal and file explorer have the user-approved minimum; the key desktop/mobile and assistive flows survive installed-app checks. Requests and transcript content remain visible through a daemon restart. | DK-09/14/15/26–29, CH-10, HR-01/02/03, selected UX rows | Existing owners |
| I. Phone reaches its enrolled machines | Only a trusted installed Mac/Linux host mints a pairing QR; a phone grant is bound to one home and machine, is kept off a shared relay origin, and revocation reports offline machines as pending until acknowledged. A paired phone reaches an enrolled remote while the Mac is off, with no direct unauthenticated relay route. Two homes on the default relay cannot read each other's metadata or be taken down by one home's load or restart. | LD-10/11; LD-10a's audience and home-proof foundation is already on main | Existing owners |

The gate order does not force sequential implementation. The update and
connection investigations start first because they protect every live proof.
Station source cleanup, Board completion, and MCP can proceed in parallel on
isolated branches. Visual workflows use the Board result; device choice needs
the station/machine decision; installed end-to-end proof comes last. Phone
machine doors stay disabled until gate I passes its live security proof.

### First execution sequence

1. Reconcile the two backlog inventories (AL-08) while AL-06 captures one
   actual reconnect episode and the release lane prepares signed N→N+1
   artifacts. The current failure message alone cannot distinguish SSH loss
   from an application refusal.
2. Finish the Board alpha work already in isolated branches (BD-57 and
   BD-61), then implement the remaining supported native diagram and
   drag-release alpha criteria. Keep BD-63's reviewed work saved for the
   deferred sequence/relative-anchor lane unless the alpha workflow proof
   demonstrates a need for it. In parallel, complete the station vocabulary migration,
   portable stock set and Customize/reattach story.
3. Use that Board and station foundation for AL-03's workflow proof and
   AL-04's device decision. Implement AL-05 against the same catalogued SDK
   after real harness version probes.
4. Run the signed desktop/remote/phone and loaded-connection proofs on
   packaged builds. Close only tickets whose actual acceptance evidence is
   present; keep the deferred lane out of the release checklist.

## Explicit deferrals

- Board groups, Lasso, extra shortcuts, advanced routing/layout refinements,
  sequence diagrams and the remaining Mermaid types beyond the alpha-supported
  native set, Pencil hover, variable-width outlines and semantic interpretation
  of ink. Basic wet ink and palm safety remain in gate D. Unsupported Mermaid
  must refuse before write; it cannot silently become an uneditable block.
- General workflow execution machinery in Tend core, a workflow-specific
  dashboard, and later workflow teaching/evaluation beyond gate E's one
  authored, recoverable proof.
- Browser/file evidence cards, richer session sheets, broad file-editor or
  IDE replacement, animation work, and product polish without a failing
  alpha walkthrough. DK-29 is kept in alpha because Brian specifically
  identified its basic filesystem operations and search as a quality gap.
- In-memory station composition, ST-13's model-backed default-view step,
  extra inference products, Pi-specific
  configuration refinements, and architecture rewrites without a demonstrated
  release defect. Custom station creation and URL installation stay in alpha
  under the existing same-launch beta ruling.

The inventory gives every other open ticket a `defer` row. Deferral is a scope
choice, not a claim that its current behaviour is correct. A discovered
security or data-loss defect can move a ticket to `alpha` with evidence.

## Inventory reconciliation before merging this plan to main

The inventory began by comparing main `2862653fe` with the backlog planning
branch `a64a71454`, then adds the eight new AL tickets as `new-plan` rows.
The two trees diverged: one has new implementation tickets,
the other has later planning and feedback tickets. Rows are keyed by **path**,
not ID, because CS-16, HR-03, SDK-04, ST-21 and WC-13–15 were assigned to
different subjects in different files. The two CS-16 files coexisted at the
source main commit. The canonical inventory now has one row per reconciled
ticket and records `main_status`, `backlog_branch_status` and
`reconciled_status` separately; the lane is the new launch decision. An old
`ready-for-agent` label is not evidence that a merged feature is unbuilt.

The reconciliation maps committed-mail CS-16 to CS-23; hosted-transfer CS-16
keeps its ID. The planning switch-list ST-21 is historical evidence under the
completed ST-27; planning WC-13 is historical evidence under WC-18. Planning
WC-14/15 become WC-19/20, preserving main's distinct WC-14/15 subjects.
The [reconciliation receipt](reconciliation.md) lists the complete mapping
and mechanical checks.

## Comments

- 2026-09-26 — Brian made the alpha split cross-project and named Board,
  station explanation/customization, full station rename, default source
  quality, visual workflows, OTA updates, Worker device choice, modern MCP,
  and recurring devbox reconnects as launch concerns.
