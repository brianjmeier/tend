# Alpha launch choices for Brian

Working draft, 2026-09-27. `proposed` means an agent may gather evidence,
prototype in an isolated branch and write a reviewable design, but must not
treat the choice as Brian's approval. This register travels with the alpha
backlog when it is reconciled onto main.

| ID | Status | Proposed direction | What can proceed independently | Decision to review |
| --- | --- | --- | --- | --- |
| A-01 | Proposed | Alpha Board ships reliable editing, readable native flow/ER/class/state/mindmap and basic Pencil safety. Sequence and the remaining Mermaid types wait, with a pre-write refusal rather than an uneditable block. | Finish BD-57/61, visual proof, physical Pencil probe; keep BD-62/63/64 branches saved. | Is the supported Mermaid subset sufficient for first public alpha? |
| A-02 | Proposed | An [isolated prototype](issues/01-stock-station-quality.md) lets a first Worker start in a private, slot-stable scratch workspace on its station machine, without GitHub login or a repository; GitHub clone remains optional. It is not merged. | Clean first-install fixture, program/model discovery, folder consent and restart proof; define scratch retention. | Should scratch be the default first Worker, and how long should archived scratch work remain? |
| A-03 | Proposed | A managed station keeps receiving Tend updates; Customize makes an owned source copy. `Use Tend version` keeps a changed copy as a backup/export and never silently overwrites it. One beta switch reveals customization. | Document current paths and prototype the states/rollback. | Confirm reattach semantics and how a remote customized copy is owned. |
| A-04 | Open architecture choice | The [two-design review](al04-device-ownership-review.md) recommends one machine-bound Workers instance per device before changing the generic `sessions.spawn` machine rule. UI and agent must choose the same authorized station target. | Prototype unique instance IDs, targeted UI action routing and cross-machine background refusal; test two machines and restart. | Which ownership model, roster view and cross-machine background behavior should be recorded in the relevant ADR and architecture? |
| A-05 | Proposed | A Board workflow edit is a visible proposal; an authored station action validates and adopts it. Tend core never interprets nodes/edges as workflow commands. | AL-03 baseline comparison and one shipped authored proof. | Does this interaction match how Brian expects to steer a visual workflow? |
| A-06 | Proposed | The [launch-local probe](evidence/2026-09-27-al05-mcp-probe.md) supports a per-session `tend mcp` stdio bridge for MCP 2026-07-28, with legacy negotiation only where a harness needs it. The same catalogue/authorization serves UI, CLI and MCP. | Run real client negotiation, choose an SDK under Brian's package rule, and prove fail-closed credentials and catalogue refresh. | Is local stdio sufficient for alpha, or should a remote MCP endpoint be in scope? |
| A-07 | Proposed | The public shared relay uses one Durable Object per home and proves two-home isolation before phone machine doors activate. | Implement LD-11 in isolation and measure load/cost; leave #395 draft on hold. | Confirm this availability isolation/cost tradeoff; separately review the phone PR. |
| A-08 | Approved direction from Brian | PR #395 is held for Brian's later review. Its title says `[HOLD for Brian review]`; no agent edits, pushes, reviews or merges it during this work. | Other alpha gates, including relay tests outside that PR. | Brian will reopen this decision when ready. |
| A-09 | Proposed | Public stock Tunnels starts with optional SSH host/user settings, a deterministic empty draw and no activation loop. A prototype is saved on isolated branch `codex/al01-stock-tunnels-prototype`; it stays out of the managed bundle until real forwarding and setup are proven. | Review the authored source, then implement managed open/close and a clean-profile configured/unconfigured walkthrough. | Are host/user the right minimal portable settings, and should setup live in Settings or an authored action? |
| A-10 | Open architecture choice | The [station rename audit](../stations/rename-audit-2026-09-27.md) sequences public names, dual-read source roots, schema 8→9 state/wire migration, installed cutover and alias retirement. No code/path sweep should precede that contract. | Draft ST-28 canonical names and ST-29 root precedence as isolated proposals; keep old-state fixtures and installed backups. | Which SDK/wire/config-root names are canonical, and what compatibility window should the versioned migration support? |
| A-11 | Open architecture choice | BD-61's one-step Undo needs a [narrow restoration contract](../board/issues/61-convert-existing-mermaid-shapes.md) for an exact preexisting Mermaid block; ordinary new Mermaid writes remain refused. A pure receipt prototype is isolated at `codex/bd61-undo-ui` and is not daemon-wired. | Define daemon-private receipt bounds, owner/board scope, atomic persistence, retention and retry tests before any UI conversion button. | Approve a bounded server-owned conversion receipt for Undo, or keep conversion out of the UI until an equivalent safe design exists? |
| A-12 | Open product/security choice | DK-29's [file authority audit](../desk/issues/29-file-explorer-reach-and-authoring.md) proposes an explicit human grant for browsing full paths outside the Worker's configured roots, while retaining the same held-directory validation and user-scoped SDK path. Agent credentials get no implicit wider access. | Build a trusted picker and canonical identity tests in isolation; continue folder-aware indexing inside existing roots. | Does a grant last only for the current session/activation, persist across restart, or belong to a machine-wide user library? |
| A-13 | Open product/architecture choice | The [corrected DK-28 custody review](../desk/issues/28-worker-terminals-and-placement.md) establishes a generic shell session path, but agents need a trusted context action to spawn and a separate authenticated input/resize/stop contract. `sessions.attach` is an open private-socket read, and authored launch environment persists. | Prove a bounded context action and user desk attachment as a partial slice; design scoped Worker control, retention and restart before claiming several managed terminals. | Should Shells stay a station, become a Worker desk region, or offer both doors? |

## Questions found during review

1. **Station URL install:** ST-07 has unresolved source pin and remote-host
   trust rules. The beta entry can be prototyped, but no unverified URL may
   activate authored code until the rule is reviewed.
2. **Phone revocation while a machine is offline:** Brian previously chose
   `pending per machine until acknowledged`. An offline machine may keep an
   old grant indefinitely. A finite grant lease would bound that window but
   reduce Mac-off availability. Capture the tradeoff in LD-10 before enabling
   machine doors; do not infer an immediate global revoke.
3. **First public OTA:** The local alpha.49 install intentionally skipped
   updater-archive signing. The public N→N+1 proof needs a signed channel,
   credentials and release artifacts on both Mac and Linux. REL-01/04 and
   AL-07 own that proof.
