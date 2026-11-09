# Rewrite modules: who builds what, in what order

This file owns the rewrite's build order and parallelism. It splits the plan ([gardens-build-plan.md](gardens-build-plan.md)) and every port verdict ([port-rebuild.md](port-rebuild.md)) into modules that separate agents build at the same time. The model is [README "The model"](README.md#the-model-decided-by-brian-2026-10-28); the shape rules are the module-design skill. Nothing here re-decides a verdict.

**98 modules** in six waves, plus two composition roots. **13 owners** build them, each holding one cluster of neighbouring modules for the whole build, with at most **10** building at once; one integrator owns the roots. The critical path is C3 → C7 → D15 → D11 → D24 → D32 → R2 (the world, the repository port, worktrees, sessions, code Tendies, boot), and the finish line is R2 passing C9, the Rust acceptance crate.

## How agents build this

- **Contracts first.** Wave 0 writes every interface that crosses an owner's boundary: the wire, the world ports, the SDK with the daemon's shared session types and ports, the program and machine ports, the app's view contract, and the acceptance crate (C9), whose scenarios come from known-issues before wave 1. Each contract comes with its fake and its contract suite, so every later module builds against fakes from day one. Wave 0 also fixes `[workspace.dependencies]`; no builder adds a third-party crate without the integrator.
- **Owners, not one agent per module.** Each builder owns one cluster of closely related modules for the whole build (the table below), so fewer agents hold more context. Within its cluster an owner writes each module's tests first, builds the inside, and passes the contract suites of the ports it fills. It never edits a file another cluster owns. Every build, fix and contract change loads the rust-skills, ponytail, simplify and leanness-review skills: the smallest change that fully satisfies the card, and a simplify pass over each module before its commit.
- **Neighbours review.** A module is reviewed by the owners of its dependency neighbours: the clusters it builds on and the clusters that build on it, across a crate edge or a port. There are no dedicated reviewer agents. The reviewer writes failing tests from the module's brief before reading its code, then reviews the connection: the interface, the behaviour and the responsibilities on each side of the edge. After a fix round, one recheck covers every reviewer's findings: the reviewer with the most edges re-reads each edge a finding names, on either side. Every review, recheck and fix round loads the rust-skills, simplify and leanness-review skills: over-built code across an edge is a finding, and a fix round ends with a simplify pass over what it changed. The builders on both sides of an edge agree its interface; a disagreement goes to the contract-change lane.
- **The contract-change lane.** The owners of C2 and C5 (K1) stay alive through wave 3. A builder who needs a contract changed files a one-paragraph change request; the owner lands it in the contract, its fake and its suite; the builder rebases.
- **Shared files are append-only.** Two places are shared: `tend-wire/src/lib.rs` (each owner adds its own `pub mod` line) and the catalog's `Show` match, which C8 writes with one stub file per entry; the cluster that builds an entry owns that one file.
- **Integration is the roots' job, continuously.** Each binary has one composition root (R1, R2), and one integrator owns both. It lands each module as it finishes, not per wave, wires it into the roots, arms the C9 scenarios that module completes, and runs the contract suites and C9 against R2 on every landing. Modules never wire each other.
- **A tracer bullet first.** Right after wave 0 and Brian's review of C5, the owners of D2, D3, D5, D8, D11, P2, A4, A10 and A11 build one thin slice across every layer, with real processes: a person types in the Dioxus app, the daemon launches a program (P2, or `FakeProgram`), its rows come back to the transcript, and one MCP tool call travels helper → D2 → D3 (fake `Admit` and `Judge`) → a fake tool → the answer. Wave 1 starts on what the tracer shows.
- **The plan picks the next module.** The DAG and the waves decide what an owner starts next. An owner that finishes a module hands back to the plan ("D15, done"), never to a named agent.
- **Integrated and fast tests.** Each module's tests run its real code wired together and fake only the world's edge: clock, timers, ids, processes, files, network, programs, git, ssh. Each real adapter runs the same contract suite as its fake. Performance tests assert work done (bytes written, rows decoded, reads per revision); wall time is a criterion bench in a non-gating lane. Replay fixtures (program events, GitHub, Linear) come only from the recorder in a real-lane run. Real installs (a program, the devbox, a phone, window behaviour) are named manual lanes with a checklist in the brief.
- **One model.** Only Opus 5.5 runs in the build, at effort mid, high or max; no Sonnet, Haiku or Fable. The table recommends each cluster's effort: max for the contracts and the acceptance crate, high for the critical-path core, mid for leaf app and tool modules.
- **Two tracks, one seam.** The app track talks to today's TS daemon over the wire (C1) and renders new shapes from C2 fixtures. The daemon track serves the same wire. The TS/Tauri app stays the product until the Dioxus app on the Rust daemon is stable; the two install side by side (F3).

## Owners

13 clusters, each a connected neighbourhood in the graph. "Reviewed by" lists the clusters across a crate or port edge; a module's own reviewers are the ones on its card. Effort is a recommendation.

| Owner | Cluster | Modules | Effort | Reviewed by |
|---|---|---|---|---|
| K1 | Contracts and acceptance | C1, C2, C3, C4, C5, C6, C7, C8, C9 | max | One reviewer per contract group: C1, C2, C8 by K2; C3, C7 by K7; C5 by K10; C6 by K5; C4, C9 by K8 |
| K2 | App shell and board | A1, A2, A3, A4, A5, A6, A14, A18, A19, A24 | high | K3 App regions, K4 Native crates, phone and ssh, K9 Link, serve and helper, K11 Gardens, boards and workflows |
| K3 | App regions | A8, A9, A10, A11, A12, A13, A15, A20, A21, A25 | mid | K2 App shell and board, K4 Native crates, phone and ssh, K5 Programs and models, K6 Conversations, K7 Sessions and worktrees, K8 State, boot and handover, K9 Link, serve and helper, K11 Gardens, boards and workflows, K12 PR work |
| K4 | Native crates, phone and ssh | N1, N2, N3, A16, A22, A23, P7 | mid | K2 App shell and board, K3 App regions, K8 State, boot and handover, K9 Link, serve and helper |
| K5 | Programs and models | P1, P2, P3, P4, D6 | high | K3 App regions, K6 Conversations, K7 Sessions and worktrees, K9 Link, serve and helper |
| K6 | Conversations | D5, D23, D26, D27, T15 | high | K3 App regions, K5 Programs and models, K7 Sessions and worktrees, K8 State, boot and handover, K9 Link, serve and helper, K10 Runtime, admission and gate, K11 Gardens, boards and workflows |
| K7 | Sessions and worktrees | D11, D15, D24, D29, P6 | high | K3 App regions, K5 Programs and models, K6 Conversations, K8 State, boot and handover, K10 Runtime, admission and gate, K11 Gardens, boards and workflows, K12 PR work, K13 Pantry, Tunnels, Safety, Upkeep and Home |
| K8 | State, boot and handover | D1, D7, D32, D34 | high | K3 App regions, K4 Native crates, phone and ssh, K6 Conversations, K7 Sessions and worktrees, K9 Link, serve and helper, K11 Gardens, boards and workflows |
| K9 | Link, serve and helper | D2, D8, D10, D16, D17 | high | K2 App shell and board, K3 App regions, K4 Native crates, phone and ssh, K5 Programs and models, K6 Conversations, K8 State, boot and handover, K10 Runtime, admission and gate |
| K10 | Runtime, admission and gate | D3, D4, D19, D28 | high | K6 Conversations, K7 Sessions and worktrees, K9 Link, serve and helper, K11 Gardens, boards and workflows, K12 PR work, K13 Pantry, Tunnels, Safety, Upkeep and Home |
| K11 | Gardens, boards and workflows | D13, D14, D20, D21, D30, D31, D33 | high | K2 App shell and board, K3 App regions, K6 Conversations, K7 Sessions and worktrees, K8 State, boot and handover, K10 Runtime, admission and gate, K12 PR work, K13 Pantry, Tunnels, Safety, Upkeep and Home |
| K12 | PR work | T2, T3, T5, T6, T7, T13, S2, S3, S6, S8, S9, S10, S11, S21 | mid | K3 App regions, K7 Sessions and worktrees, K10 Runtime, admission and gate, K11 Gardens, boards and workflows, K13 Pantry, Tunnels, Safety, Upkeep and Home |
| K13 | Pantry, Tunnels, Safety, Upkeep and Home | T1, T8, T10, T11, T12, T14, T20, S13, S15, S17, S18, S19, S20, S22 | high | K7 Sessions and worktrees, K10 Runtime, admission and gate, K11 Gardens, boards and workflows, K12 PR work |
| – | Integrator | R1, R2; runs C9 | high | Brian |

## Build steps

The workflow (`.claude/workflows/rust-build.js`) runs one step at a time and reads this table from `backlog/rust-rewrite/build-plan.json`; no agent picks owners, order or reviewers. Reviewers are the two owners with the most crate and port edges into or out of the owner's modules in that step, one when every edge goes to one owner, ties broken by the owners table's order; K1 takes the two owners its contracts name most. The tracer is judged end to end.

| Step | Owner | Builds | First | Reviewed by (edges) |
|---|---|---|---|---|
| 0 | K1 | C1, C2, C3, C4, C5, C6, C7, C8, C9 | yes | K2 (12), K7 (5), K10 (5), K5 (7), K8 (1) |
| tracer | K2 | A4 | yes | – |
| tracer | K3 | A10, A11 |  | – |
| tracer | K5 | P2 |  | – |
| tracer | K6 | D5 | yes | – |
| tracer | K7 | D11 | yes | – |
| tracer | K9 | D2, D8 |  | – |
| tracer | K10 | D3 |  | – |
| 1 | K2 | A1, A2, A3, A4, A5 | yes | K3 (24), K4 (2) |
| 1 | K4 | N1, N2, N3, P7 |  | K9 (4), K2 (1) |
| 1 | K5 | P1, P2, P3, P4, D6 |  | K6 (4), K7 (2) |
| 1 | K6 | D5 | yes | K5 (4), K3 (2) |
| 1 | K7 | D15, P6 | yes | K10 (1), K12 (1) |
| 1 | K8 | D1, D7 | yes | K11 (3), K3 (1) |
| 1 | K9 | D2, D8, D10 |  | K4 (2), K6 (2) |
| 1 | K10 | D3, D4, D19, D28 |  | K13 (7), K12 (6) |
| 1 | K12 | T2, T5, T6, T7, T13 |  | K10 (5), K3 (1) |
| 1 | K13 | T1, T8, T10, T11, T12, T14, S19 |  | K10 (6), K12 (3) |
| 2 | K2 | A6, A14 |  | K4 (1), K9 (1) |
| 2 | K3 | A8, A9, A10, A11, A12, A13, A15, A25 |  | K2 (20), K6 (3) |
| 2 | K4 | A16 |  | K8 (1) |
| 2 | K6 | D26 |  | K7 (1), K8 (1) |
| 2 | K7 | D11 | yes | K6 (4), K12 (4) |
| 2 | K8 | D34 |  | K4 (2), K9 (1) |
| 2 | K9 | D16, D17 |  | K4 (4), K3 (1) |
| 2 | K11 | D13, D14, D30 |  | K8 (2), K3 (1) |
| 2 | K12 | T3, S2, S11 |  | K7 (1), K10 (1) |
| 2 | K13 | S13, S15, S17, S18, S20 |  | K7 (4), K10 (1) |
| 3 | K2 | A18, A19, A24 |  | K11 (2), K4 (1) |
| 3 | K3 | A20, A21 |  | K2 (4), K4 (1) |
| 3 | K4 | A22, A23 |  | K2 (3), K9 (2) |
| 3 | K6 | D23, D27 |  | K7 (2), K3 (1) |
| 3 | K7 | D24, D29 | yes | K3 (2), K10 (2) |
| 3 | K11 | D20, D21, D33 |  | K2 (2), K7 (2) |
| 3 | K12 | S3, S6, S8, S9, S10, S21 |  | K7 (5), K13 (3) |
| 4 | K8 | D32 | yes | K6 (2), K7 (2) |
| 4 | K11 | D31 |  | K6 (2), K2 (1) |

**Agent calls per step.** Always: one plan call (blocked modules only), one build per owner, one review per reviewer, one landing per owner. At most, on top: a rebuild after the contract lane and a finish round per owner, two fix rounds per reviewed owner, one recheck per reviewed owner, a landing fix and a second landing per owner, and one contract-lane call per batch of requests. Only Opus 5.5 runs.

| Step | Owners | Reviews | Always | At most |
|---|---|---|---|---|
| 0 | 1 | 5 | 8 | 18 |
| tracer | 7 | 0 | 16 | 51 |
| 1 | 10 | 20 | 41 | 141 |
| 2 | 10 | 19 | 40 | 140 |
| 3 | 7 | 14 | 29 | 99 |
| 4 | 2 | 4 | 9 | 29 |

## Waves

| Wave | What | Modules | Owners building |
|---|---|---|---|
| 0a | Bottom contracts: the wire, the world ports, the boundary checks, `[workspace.dependencies]` | C1, C2, C3, C4 | 4 modules (4 contract), 1 owner |
| 0b | The SDK with the shared session types and ports, program and machine ports, the app's view contract, then the acceptance scenarios | C5, C6, C7, C8, C9 | 5 modules (5 contract), 1 owner |
| tracer | After wave 0 and Brian's C5 review: one thin slice across every layer, real processes | thin slices of D2, D3, D5, D8, D11, P2, A4, A10, A11 | their owners and the integrator |
| 1 | Everything that needs only contracts: app foundation, native crates, adapters, the first core modules (admission and the gate among them), most tools | A1, A2, A3, A4, A5, N1, N2, N3, P1, P2, P3, P4, P6, P7, D1, D2, D3, D4, D5, D6, D7, D8, D10, D15, D19, D28, T1, T2, T5, T6, T7, T8, T10, T11, T12, T13, T14, S19 | 38 modules (5 app, 3 native crate, 6 adapter, 12 core, 11 tool, 1 scarf), 10 owners |
| 2 | App regions and the desktop shell, sessions, mail, the handover, the isolate, the stores built on state, the PR tool, the scarves whose tools are ready | A6, A8, A9, A10, A11, A12, A13, A14, A25, A15, A16, D11, D13, D14, D16, D17, D26, D30, D34, T3, S2, S11, S13, S15, S17, S18, S20 | 27 modules (11 app, 8 core, 1 tool, 7 scarf), 10 owners |
| 3 | App screens that sit on regions, the core that sits on sessions (monitors, gardens, boards, code Tendies, asks, workflows), the scarves that pick wave 2 tools | A24, A18, A19, A20, A21, A22, A23, D20, D21, D23, D24, D27, D29, D33, S3, S6, S8, S9, S10 | 19 modules (7 app, 7 core, 5 scarf), 7 owners |
| 4 | Comments, and boot with the revive the handover drives | D31, D32 | 2 modules (2 core), 2 owners |
| roots | Landed continuously as modules finish | R1, R2 | the integrator |

Wave 0 runs in two steps because the SDK re-exports the wire's shared values (`View`, `Answer`, `Address`) and the world ports; C9 is written last in step 0b, on C5, C6 and C7's fakes.

**Critical path.** C3 → C7 → D15 → D11 → D24 → D32 → R2, done when R2 passes C9. The path through D21 boards into D31 comments is as long; D11 sits on both, so D15 and D1 start first in wave 1. The app's longest path is C2 → C8 → A4 → A14 → A18 → R1.

## Dependency graph

Every module also builds on its wave 0 contracts; those edges are left out after wave 0 so the graph stays readable.

```mermaid
flowchart LR
  subgraph W0a["Wave 0, step a"]
    direction TB
    C1["C1 wire-gen"]
    C2["C2 wire-shapes"]
    C3["C3 world"]
    C4["C4 boundaries"]
  end
  subgraph W0b["Wave 0, step b"]
    direction TB
    C5["C5 sdk"]
    C6["C6 program-ports"]
    C7["C7 machine-ports"]
    C8["C8 view-contract"]
    C9["C9 acceptance"]
  end
  subgraph W1["Wave 1"]
    direction TB
    A1["A1 tokens"]
    A2["A2 view-model"]
    A3["A3 catalog"]
    A4["A4 board"]
    A5["A5 face"]
    N1["N1 supervise"]
    N2["N2 line"]
    N3["N3 update-core"]
    P1["P1 pi"]
    P2["P2 claude-code"]
    P3["P3 codex"]
    P4["P4 opencode"]
    P6["P6 git"]
    P7["P7 ssh-iap"]
    D1["D1 state"]
    D2["D2 serve"]
    D3["D3 runtime"]
    D4["D4 registry"]
    D5["D5 turns"]
    D6["D6 models"]
    D7["D7 diagnostics"]
    D8["D8 helper"]
    D10["D10 link"]
    D15["D15 worktrees"]
    D19["D19 admission"]
    D28["D28 gate"]
    T1["T1 hours"]
    T2["T2 github"]
    T5["T5 unblock"]
    T6["T6 plan"]
    T7["T7 tickets"]
    T8["T8 databases"]
    T10["T10 tunnels"]
    T11["T11 safety-rules"]
    T12["T12 verdicts"]
    T13["T13 push"]
    T14["T14 overseer"]
    S19["S19 upkeep"]
  end
  subgraph W2["Wave 2"]
    direction TB
    A6["A6 desktop-shell"]
    A8["A8 home-regions"]
    A9["A9 asks"]
    A10["A10 transcript"]
    A11["A11 composer"]
    A12["A12 agent-header"]
    A13["A13 desk"]
    A14["A14 pages"]
    A25["A25 workflow"]
    A15["A15 plan-grid"]
    A16["A16 updater"]
    D11["D11 sessions"]
    D13["D13 settings"]
    D14["D14 templates"]
    D16["D16 machines"]
    D17["D17 phone-gateway"]
    D26["D26 mail"]
    D30["D30 isolate"]
    D34["D34 handover"]
    T3["T3 pr"]
    S2["S2 plan"]
    S11["S11 spec-writer"]
    S13["S13 pantry"]
    S15["S15 tunnels"]
    S17["S17 safety-gate"]
    S18["S18 safety-reviewer"]
    S20["S20 home"]
  end
  subgraph W3["Wave 3"]
    direction TB
    A24["A24 windows"]
    A18["A18 comments"]
    A19["A19 palette"]
    A20["A20 settings-agents"]
    A21["A21 settings-machines"]
    A22["A22 pairing"]
    A23["A23 phone"]
    D20["D20 gardens"]
    D21["D21 boards"]
    D23["D23 monitors"]
    D24["D24 tendies"]
    D27["D27 asks"]
    D29["D29 files"]
    D33["D33 workflows"]
    S3["S3 github"]
    S6["S6 lander"]
    S8["S8 builder"]
    S9["S9 reviewer"]
    S10["S10 scout"]
  end
  subgraph W4["Wave 4"]
    direction TB
    D31["D31 comments"]
    D32["D32 boot"]
  end
  R1["R1 app root"]
  R2["R2 daemon root"]
  C2 --> C5
  C3 --> C5
  C2 --> C6
  C3 --> C6
  C3 --> C7
  C2 --> C8
  C1 --> C9
  C2 --> C9
  C3 --> C9
  C5 --> C9
  C6 --> C9
  C7 --> C9
  N1 --> A6
  A4 --> A24
  A6 --> A24
  A2 --> A8
  A3 --> A8
  A4 --> A8
  A5 --> A8
  A2 --> A9
  A3 --> A9
  A4 --> A9
  A3 --> A10
  A4 --> A10
  A4 --> A11
  A3 --> A12
  A4 --> A12
  A5 --> A12
  A4 --> A13
  A4 --> A14
  A3 --> A25
  A4 --> A25
  A5 --> A25
  A3 --> A15
  A5 --> A15
  N3 --> A16
  A14 --> A18
  A2 --> A19
  A4 --> A19
  A3 --> A20
  A4 --> A20
  A3 --> A21
  A4 --> A21
  N2 --> A22
  A4 --> A22
  N2 --> A23
  A4 --> A23
  D1 --> D11
  D15 --> D11
  D6 --> D11
  D1 --> D13
  D4 --> D13
  D1 --> D14
  D10 --> D16
  N2 --> D17
  D2 --> D17
  D11 --> D20
  D13 --> D20
  D4 --> D20
  D14 --> D20
  D14 --> D21
  D11 --> D21
  D3 --> D23
  D11 --> D23
  D26 --> D23
  D3 --> D24
  D4 --> D24
  D11 --> D24
  D5 --> D26
  D10 --> D26
  D11 --> D27
  D5 --> D27
  D10 --> D27
  D11 --> D29
  D30 --> D33
  D1 --> D33
  D21 --> D31
  D26 --> D31
  D1 --> D34
  D2 --> D34
  D1 --> D32
  D11 --> D32
  D5 --> D32
  D26 --> D32
  D24 --> D32
  D34 --> D32
  T2 --> T3
  T6 --> S2
  T7 --> S2
  T2 --> S3
  T3 --> S3
  T1 --> S6
  T2 --> S6
  T3 --> S6
  T5 --> S6
  T6 --> S6
  T3 --> S8
  T8 --> S8
  T10 --> S8
  T13 --> S8
  T3 --> S9
  T3 --> S10
  T7 --> S10
  T7 --> S11
  T8 --> S13
  T10 --> S15
  T1 --> S17
  T11 --> S17
  T12 --> S17
  T12 --> S18
  T14 --> S20
  A18 --> R1
  D32 --> R2
  D31 --> R2
  classDef c fill:#e8f1fb,stroke:#4280b2,color:#292430
  classDef a fill:#efebf5,stroke:#7a6fb1,color:#292430
  classDef p fill:#e5f4f3,stroke:#238b8b,color:#292430
  classDef k fill:#f4eee4,stroke:#9d712d,color:#292430
  classDef s fill:#edf1e9,stroke:#668644,color:#292430
  classDef t fill:#f4e9eb,stroke:#ac606d,color:#292430
  classDef r fill:#f6e8e6,stroke:#a64743,color:#292430
  class C1,C2,C3,C4,C5,C6,C7,C8,C9 c
  class A1,A2,A3,A4,A5,A6,A24,A8,A9,A10,A11,A12,A13,A14,A25,A15,A16,A18,A19,A20,A21,A22,A23 a
  class N1,N2,N3 a
  class P1,P2,P3,P4,P6,P7 p
  class D1,D2,D3,D4,D5,D6,D7,D8,D10,D11,D13,D14,D15,D16,D17,D19,D20,D21,D23,D24,D26,D27,D28,D29,D30,D33,D31,D34,D32 k
  class T1,T2,T3,T5,T6,T7,T8,T10,T11,T12,T13,T14 t
  class S2,S3,S6,S8,S9,S10,S11,S13,S15,S17,S18,S19,S20 s
  class R1,R2 r
  linkStyle default stroke-width:1px
```

## Module map

| Id | Module | Track | Size | Wave | Depends on |
|---|---|---|---|---|---|
| C1 | `wire-gen` | Contract | M | 0a | – |
| C2 | `wire-shapes` | Contract | M | 0a | – |
| C3 | `world` | Contract | M | 0a | – |
| C4 | `boundaries` | Contract | S | 0a | – |
| C5 | `sdk` | Contract | L | 0b | C2, C3 |
| C6 | `program-ports` | Contract | M | 0b | C2, C3 |
| C7 | `machine-ports` | Contract | M | 0b | C3 |
| C8 | `view-contract` | Contract | S | 0b | C2 |
| C9 | `acceptance` | Contract | L | 0b | C1, C2, C3, C5, C6, C7 |
| A1 | `tokens` | App | S | 1 | – |
| A2 | `view-model` | App | M | 1 | C2, C3, C8 |
| A3 | `catalog` | App | M | 1 | C2, C8 |
| A4 | `board` | App | M | 1 | C2, C8 |
| A5 | `face` | App | M | 1 | C8 |
| A6 | `desktop-shell` | App | M | 2 | N1, C1, C3 |
| A24 | `windows` | App | M | 3 | A4, A6 |
| A8 | `home-regions` | App | M | 2 | A2, A3, A4, A5 |
| A9 | `asks` | App | L | 2 | A2, A3, A4, C1 |
| A10 | `transcript` | App | M | 2 | A3, A4, C1 |
| A11 | `composer` | App | M | 2 | A4, C1, C3 |
| A12 | `agent-header` | App | M | 2 | A3, A4, A5, C1 |
| A13 | `desk` | App | M | 2 | A4, C1 |
| A14 | `pages` | App | M | 2 | A4, C2 |
| A25 | `workflow` | App | M | 2 | A3, A4, A5 |
| A15 | `plan-grid` | App | M | 2 | A3, A5 |
| A16 | `updater` | App | M | 2 | N3, C1 |
| A18 | `comments` | App | M | 3 | A14, C1 |
| A19 | `palette` | App | M | 3 | A2, A4, C1 |
| A20 | `settings-agents` | App | M | 3 | A3, A4, C1 |
| A21 | `settings-machines` | App | M | 3 | A3, A4, C1, C2 |
| A22 | `pairing` | App | M | 3 | N2, A4 |
| A23 | `phone` | App | M | 3 | N2, A4 |
| N1 | `supervise` | Native crate | M | 1 | C3 |
| N2 | `line` | Native crate | M | 1 | C2, C3 |
| N3 | `update-core` | Native crate | M | 1 | C3 |
| P1 | `pi` | Adapter | M | 1 | C6 |
| P2 | `claude-code` | Adapter | M | 1 | C6 |
| P3 | `codex` | Adapter | M | 1 | C6 |
| P4 | `opencode` | Adapter | M | 1 | C6 |
| P6 | `git` | Adapter | S | 1 | C7 |
| P7 | `ssh-iap` | Adapter | M | 1 | C7 |
| D1 | `state` | Core | L | 1 | C2, C3 |
| D2 | `serve` | Core | M | 1 | C1, C3, C5 |
| D3 | `runtime` | Core | L | 1 | C5, C3, C7 |
| D4 | `registry` | Core | M | 1 | C5 |
| D5 | `turns` | Core | L | 1 | C2, C3, C6 |
| D6 | `models` | Core | M | 1 | C2, C3, C6 |
| D7 | `diagnostics` | Core | M | 1 | C2, C3 |
| D8 | `helper` | Core | M | 1 | C1, C3 |
| D10 | `link` | Core | M | 1 | C2, C3, C7 |
| D11 | `sessions` | Core | L | 2 | D1, D15, D6, C2, C3, C6 |
| D13 | `settings` | Core | M | 2 | D1, D4 |
| D14 | `templates` | Core | S | 2 | D1, C8 |
| D15 | `worktrees` | Core | M | 1 | C3, C7 |
| D16 | `machines` | Core | M | 2 | D10 |
| D17 | `phone-gateway` | Core | M | 2 | N2, D2 |
| D19 | `admission` | Core | M | 1 | C5 |
| D20 | `gardens` | Core | M | 3 | D11, D13, D4, D14 |
| D21 | `boards` | Core | M | 3 | D14, D11 |
| D23 | `monitors` | Core | M | 3 | D3, D11, D26 |
| D24 | `tendies` | Core | M | 3 | D3, D4, D11 |
| D26 | `mail` | Core | M | 2 | D5, D10 |
| D27 | `asks` | Core | M | 3 | D11, D5, D10 |
| D28 | `gate` | Core | M | 1 | C5, C6 |
| D29 | `files` | Core | S | 3 | D11 |
| D30 | `isolate` | Core | S | 2 | C3, C5 |
| D33 | `workflows` | Core | M | 3 | D30, D1 |
| D31 | `comments` | Core | M | 4 | D21, D26 |
| D34 | `handover` | Core | M | 2 | D1, D2 |
| D32 | `boot` | Core | M | 4 | D1, D11, D5, D26, D24, D34 |
| T1 | `hours` | Tool | S | 1 | C5 |
| T2 | `github` | Tool | M | 1 | C5 |
| T3 | `pr` | Tool | L | 2 | C5, T2 |
| T5 | `unblock` | Tool | M | 1 | C5 |
| T6 | `plan` | Tool | M | 1 | C5 |
| T7 | `tickets` | Tool | M | 1 | C5 |
| T8 | `databases` | Tool | L | 1 | C5 |
| T10 | `tunnels` | Tool | S | 1 | C5 |
| T11 | `safety-rules` | Tool | M | 1 | C5 |
| T12 | `verdicts` | Tool | S | 1 | C5 |
| T13 | `push` | Tool | S | 1 | C5 |
| T14 | `overseer` | Tool | M | 1 | C5 |
| T15 | `messages` | Tool | S | 2 | C5 |
| T16 | `board` | Tool | S | 4 | C5 |
| T17 | `session` | Tool | S | 4 | C5 |
| T20 | `knit` | Tool | S | 4 | C5, T12 |
| S2 | `plan` | Scarf | S | 2 | C5, T6, T7 |
| S3 | `github` | Scarf | M | 3 | C5, T2, T3 |
| S6 | `lander` | Scarf | M | 3 | C5, T1, T2, T3, T5, T6 |
| S8 | `builder` | Scarf | S | 3 | C5, T3, T8, T10, T13, T15 |
| S21 | `fixer` | Scarf | S | 3 | C5, T3, T8, T10, T13, T15 |
| S9 | `reviewer` | Scarf | S | 3 | C5, T3 |
| S10 | `scout` | Scarf | S | 3 | C5, T3, T7 |
| S11 | `spec-writer` | Scarf | S | 2 | C5, T7 |
| S13 | `pantry` | Scarf | S | 2 | C5, T8 |
| S15 | `tunnels` | Scarf | S | 2 | C5, T10 |
| S17 | `safety-gate` | Scarf | M | 2 | C5, T1, T11, T12 |
| S18 | `safety-reviewer` | Scarf | S | 2 | C5, T12 |
| S19 | `upkeep` | Scarf | M | 1 | C5 |
| S20 | `home` | Scarf | S | 2 | C5, T14 |
| S22 | `knitting` | Scarf | S | 4 | C5, T20 |

Sizes: **S** is a day or less for one agent, **M** a few days, **L** a week. Nothing is over L; anything bigger is split into crates of its own (GitHub into `github` and `pr`).

### Contracts (wave 0)

#### C1 `wire-gen` · core · M · wave 0a

Today's wire, generated: every procedure in the catalogue and the app procedures, with TS-written fixtures and a drift test.

```rust
// generated; one module per procedure family
pub mod gen { pub mod sessions; pub mod board; pub mod stations; pub mod settings; /* … */ }
pub trait Procedure { const NAME: &'static str; type Input: Serialize; type Output: DeserializeOwned; }
pub struct BuildId(..);   // tend_wire::stream, beside PROTOCOL_VERSION: the build a daemon runs, as its health answer and hello name it; built only by `parse` (or `from_static`) by the TS `isBuildIdentity` rule: R2 parses the daemon's own and D2 serves it; N1 and N3 parse the one a health answer names and compare; the client parses the one a board stream's hello names (`BoardStream::build_id() -> Option<&BuildId>`; a hello naming a build the rule cannot read is a stream fault, as the TS reader refuses it), and A6 compares it with the app's
// tend-client: the person's client, or one speaking for a session by its launch's bearer credential (D8 over D2's MCP endpoint); ClientError::Io and Request sent nothing, Http may have reached the daemon
impl Client { pub fn new(socket: impl Into<PathBuf>) -> Client; pub fn for_session(socket: impl Into<PathBuf>, credential: &str) -> Result<Client, ClientError>; pub async fn call<P: Procedure>(&self, input: &P::Input) -> Result<P::Output, ClientError>; pub async fn mcp(&self, message: &str) -> Result<McpPosted, ClientError>; pub async fn tool_changes(&self) -> Result<ToolChanges, ClientError>;
              pub async fn update_hold(&self) -> Result<UpdateHold, ClientError>; }   // GET /v1/update/hold, which D2 answers only for the person's app: A16 fills N3's `Hold` with it
pub struct UpdateHold; impl UpdateHold { pub async fn next(&mut self) -> Result<Option<HoldLine>, ClientError>; }   // C2's lines, then None once the daemon ends the hold; dropping it closes its connection, which lets the hold go, so an app that ends never leaves its daemon held
pub enum McpPosted { Answer(String), Accepted, Refused(String) }
// a refusal is {"error": {"message", "code", "machine"?}}; one whose `machine` reads as C2's MachineFault is ClientError::Machine, so a call forwarded to another machine fails naming that machine and the procedure (D10)
```

- `crates/tend-wire (src/gen/, fixtures/)` · depends on nothing · old app slice 0
- Owner: K1 · reviewed by K2
- Adapters and fakes: Fixtures written by `write-fixtures.ts` from the TS protocol code; the drift test is the fake's contract.
- Ports: `packages/tend/src/catalogue.ts`, `D/transport/procedures.ts:425-1631`, `packages/protocol/src/installation-view.ts:20`, `packages/protocol/src/wire-vocabulary.ts:217` (`isBuildIdentity`, with `build-identity-cases.json`), `apps/cli/src/hook.ts` (the hook's `permissions.judge`), `dioxus/crates/tend-wire` · rows fix-cli (the generated shapes), fix-open-asks (`sessions.openAsks` into the catalogue)
- Must keep: The daemon's health answer is a generated wire shape with a fixture both the supervisor and the stager decode (d697b7e3f, UPK-231).
- Must keep: One rule says what a build id is, the TS wire's `isBuildIdentity`, case for case: the daemon's own is parsed by it and so is every build a daemon names, so the supervisor never leaves a daemon alone for a build it cannot read.
- Must not migrate: KI-28: no hand-written shapes that drop stray input

#### C2 `wire-shapes` · core · M · wave 0a

The new shapes the Gardens model adds to the wire, before any daemon serves them: templates, the catalog `View`, `WorkState`, gardens, scarves, addresses, answers, refusals (a forwarded call's machine fault among them), asks with `answer_by` and `lean`, refusal records, link states, the landing record, code Tendy states, the update hold's lines, and the procedures the Gardens model adds that answer them.

```rust
pub struct Template { pub id: TemplateId, pub locked: bool, pub regions: Vec<Region> }
pub enum View { Stack(..), Card(..), Prose(..), Grid(..), Ask(..), Face(..), Press(..), Page(..), Conversation(..), /* §5 */ Unknown(Value) }
pub struct Face { pub session: SessionId }   // the state, scarf and callsign are read from the app's data when the face renders, never drawn
pub struct Grid { pub columns: Vec<GridColumn>, pub rows: Vec<GridRow> }   pub struct GridColumn { pub label: String, pub beside: Vec<View> }   // a label never wraps; beside it, what its drawer puts there (a switch, a scarf's name), so the app reads no setting of the drawer's
pub struct GridRow { pub header: String, pub beside: Vec<View>, pub cells: Vec<View>, pub press: Option<Press>, pub menu: Vec<Press> }   // the header keeps its place and truncates last; what is beside it (chips, tags, an author) drops whole first; `press` is the row's own, `menu` its ⋯, none when empty
pub struct Prose { pub markdown: String }    // never HTML: the app renders it (A3), so no draw puts its own markup on a board
pub enum Fill { View(View), Page { page: PageId, body: PageBody } }   pub enum PageBody { Html(String), Markdown(String) }   // what a session fills a region of its board with: a catalog entry, or a page it wrote, by its id with its body (HTML shown in a sandboxed frame, markdown as prose); a fill names no session, since the filling session's record keeps it (D11's `Holding::Fill(RegionId, Fill)`), so ending that session drops it; D21 reads it back as C8's `Drawn` and `DrawnPage`, and C8 re-exports `PageBody`
pub struct Thread { pub id: ThreadId, pub session: SessionId, pub page: PageId, pub element: String, pub quote: String, pub body: String, pub replies: Vec<Reply>, pub resolved: bool, pub mark: Option<Mark> }   pub struct Reply { pub from: Hand, pub body: String }   // each comment thread on an element (`#id`, or its `data-board-*` attribute as a selector) of a page a session drew, by that session and the page's id, resolved ones among them: D31 keeps and serves it, C8 re-exports it for `Data.threads`, A18 shows the open ones, and a resolved one no longer shows, nor does its mark
pub enum Mark { Arrow { from: Point, to: Point }, Line { from: Point, to: Point }, Ring(Rect), Path(Vec<Point>) }   pub struct Point { pub x: f32, pub y: f32 }   pub struct Rect { pub x: f32, pub y: f32, pub w: f32, pub h: f32 }   // the Smart draw mark a comment points with (A18 reads a stroke as one), in CSS pixels from the top-left of its element, so it moves with the element; D31 keeps it with its thread
pub enum Letter { Answers { to: Asker, answers: Vec<Answering> }, Comments { to: SessionId, comments: Vec<NewComment> } }   pub struct Answering { pub ask: AskId, pub values: Vec<String> }   pub struct NewComment { pub page: PageId, pub element: String, pub quote: String, pub body: String, pub mark: Option<Mark> }   // what the person's Send hands D31 for one recipient (A18 makes one letter per recipient): a value per question for each of an asker's open asks it answers, or each comment on an element of a page that session drew; it carries nothing of the app's draft (its id, its recipient again), and comments go only to a session
pub struct Setting { pub id: SettingId, pub path: Vec<String>, pub label: String, pub value: Value, pub control: Control }   // a field on the whole setting (`path` empty) or on the place inside its value `path` names, each key a field of an object: a switch on one column of a setting kept per column; `value` is what is there now
impl Setting { pub fn write(now: Value, path: &[String], value: Value) -> Option<Value>; }   // the setting's value with `value` at `path`, the rest as it was; None when it holds no place there, so a write never makes one: D13 refuses it `Invalid`, C5's Garden::write panics
pub enum Control { Select { options: Vec<String> }, Toggle, Text, Secret, Json }
impl Control { pub fn can_write(&self, value: &Value) -> bool; }   // the field Home's settings edit a setting with: a select writes one of its options, a toggle a boolean, a text or secret field a string, a JSON field any value (a number, a list, an object); D13 refuses a write its field cannot make, as C5's Garden::choose does
pub enum WorkState { Working { verb: String }, Stalled { silent_for: Duration }, WaitingOnYou { ask: AskId, since: At }, Done { handed_to: Option<RoleName> }, Waits { for_step: String }, Idle, StoppedByDaemon }   // StoppedByDaemon: the daemon stopped it, as a restart does, and has not revived it yet; never a rest, a failure or done work (KI-8)
pub enum Answer { Done(Done), Queued(Condition), Refused(Refusal) }   impl Answer { pub fn into_done(self) -> Result<Done, Answer>; }   // what a done answer says, else the answer whole, so a typed wrapper (C5) hands a queued call back as it came (KI-15)
pub struct Condition { pub waits_for: String, pub on: Waits }   pub enum Waits { Ask(AskId), Role, Session, Delivery, Gate, Authored }   // what queued work waits for, in words, and on what, typed: the person's answer to the ask whose id the daemon minted (the asker withdraws it by that id, never read out of the words), someone to hold a role, a session to be ready for mail, the same mail already being delivered, the gate's verdict, or whatever an authored tool or rule names
pub struct Done(Map<String, Value>);   // at least one named field, so a success that says nothing cannot be built or decoded (KI-3); Done::new(field, value).with(field, value), fields()
pub enum Hand { Person, Session(SessionId), Tendy(TendyId), Tend, Machine(String) }   // whose hand did something; a call forwarded over another machine's authenticated link acts as that machine (D10), named as C3's MachineId spells it, as MachineFault's `id` is
pub struct Ask { pub id: AskId, pub from: Asker, pub context: String, pub questions: Vec<Question>, pub wait: Wait, pub raised_at: At, pub answer_by: At }   pub struct AskEntry { pub from: Asker, pub ask: AskId }   // an ask is its asker's own: it shows on the asker's board and in Home's asks, and the answer comes back to it
pub enum Asker { Session(SessionId), Tendy(TendyId) }   impl Asker { pub fn of(hand: &Hand) -> Option<Asker>; }   // who asks: an agent's session, or a code Tendy (whose `TendyState::WaitingOnYou` names its own ask); the person, Tend and another machine ask nothing
pub struct AskOption { pub label: String, pub consequence: String, pub lean: bool, pub whole: Option<Whole> }   pub struct Whole { pub label: String, pub consequence: String }   // whole: the label and consequence as the asker wrote them, when a display cap clipped either (D27 clips them and keeps them here, so the whole ask shows them, A9); an asker writes none
pub enum RefusalKind { Unknown { closest: Vec<String> }, Unreachable, Gone, Denied, Invalid, Machine(MachineFault) }
pub fn closest<'a>(name: &str, live: impl IntoIterator<Item = &'a str>) -> Vec<String>;   // the names an Unknown refusal offers as `closest`: up to three of `live`, those sharing the longest start with `name` first, ties in the order given
pub struct MachineFault { pub id: String, pub procedure: String, pub reason: MachineReason, pub waited: Duration }   // a call forwarded to another machine that got no answer; `id` is the machine's name as C3's MachineId spells it; Display is the one wording
pub enum MachineReason { SignedOut, Unreachable, Refused { why: String }, Deadline }   // Deadline: sent, unanswered in time; it may have run
pub enum LinkState { Connected, Slow, DevboxBusy, SignedOut, Updating, Down { since: At } }
pub enum HoldLine { Waiting { working: u32 }, Held }   // the update hold's lines (C1's `Client::update_hold`): how many sessions this daemon runs still work, at once and on each change, until none does; then `Held`, and no turn starts until the app lets the hold go; tagged from outside (`"held"`), since serde lets a unit variant tagged inside carry fields it does not name
pub struct Landing { pub requested: ModelChoice, pub landed: ModelChoice, pub reason: LandingReason, pub until: Until }
pub enum Until { At(At), Checking, SignIn }   // an at-time, "checking until it answers", "until you sign in"
pub struct Skill { pub name: SkillName, pub body: String }   // a skill a scarf ships (C5's `Scarf.skills`) and a launch carries (C6's `LaunchPlan.skills`): its body, the whole SKILL.md, is written into the conversation's own folder under its name, so only inside that folder
// the procedures the Gardens model adds (`next::procedures`, each marker its name in Pascal case): hand-written, each input refusing a field it does not name (KI-28), each named apart from every generated procedure, so one daemon serves both
pub struct ListedSetting { pub setting: Setting, pub chosen: bool }   // `settings.list` (no input) answers Home's settings, every one declared, secrets and fences among them, each with whether the person chose its value (for a secret, gave it), so a field reads "default" from `chosen`, never by comparing values; a secret's value is always null
pub struct MachineLink { pub machine: String, pub link: LinkState }   pub struct StorageLine { pub machine: String, pub live: u32, pub archived: u32, pub worktrees: u32 }   // `machines.links` (no input) answers each machine this daemon links to; `sessions.storage` (no input) the storage line (D11's) of each machine it reaches, its own among them; a machine named as C3's MachineId spells it
pub struct MemoryFloor { pub machine: String, pub floor_bytes: Option<u64> }   // `memory.configure` takes it on the keys the TS daemon's handler of that name takes (no TS app sends it, so C1 does not generate it), answered `Done`: the bytes a machine keeps free before an agent or a database waits to start, null for a quarter of its memory, `floorBytes` required so a write that names none never resets the floor (D16's `set_floor`)
pub struct Filter { pub text: String, pub clauses: BTreeMap<String, Vec<String>>, pub options: BTreeMap<String, String> }   pub struct BoardFilter { pub board: Subject, pub filter: Filter }   pub struct FilterOf { pub board: Subject }   // a board's one filter (KI-27): its search words, the values each facet keeps, and each option's choice (the asks list's sort and group), every field required, so a save that leaves one out is refused rather than resetting it; `boards.saveFilter` takes a `BoardFilter` and keeps its filter as that board's in place of the one before, answered `Done`; `boards.filter` takes a `FilterOf` and answers the board's filter, null until one is saved; D21 serves both, and A19 saves and reads through them; `asks.undo` takes an `UndoOf { ask }` and answers `Done` once D27 takes the person's answer back while its Undo lasts, which A9's Undo calls; `sessions.holdings` takes a `HoldingsOf { session }` and answers `Holdings { fills, files }`, how many board regions the session's record, live or ended, still fills and how many files it still holds as given, refused for a session no record holds
pub struct SessionOf { pub session: SessionId }   pub struct BoardOf { pub board: Subject }   pub struct TendyOf { pub tendy: TendyId }   pub struct TendyStart { pub scarf: ScarfId, pub machine: String }   pub struct TendyPress { pub tendy: TendyId, pub action: ActionId, pub input: Value }   pub struct FileWrite { pub session: SessionId, pub path: String, pub text: String }   // the reads and presses R2 serves the person's app for the Gardens model, each answering C2's shapes: `templates.list` (no input) the templates boards open on (D14), `gardens.list` every garden, Home first (D20), `scarves.list` every scarf compiled in as a `ScarfInfo`, `tendies.list` every code Tendy as a `CodeTendy` (D24), `tendies.start` (`TendyStart`), `tendies.press` (`TendyPress`) and `tendies.stop` (`TendyOf`) answering D24's `Answer` whole, so a press that parks reads queued, `sessions.state` (`SessionOf`) a live session's `WorkState` and `sessions.landed` its `Landing` (D11, D6), `boards.drawn` (`BoardOf`) the `View` filling each region by its `RegionId` and `boards.presence` the `Hand`s that have it open (D21), `asks.list` (no input) the `Ask`s open here and `asks.answer` (`Answering`) the person's answer as D27 stamped it (`Answered`, held for its Undo), `refusals.list` the gate's `RefusalRecord`s, newest first (D28), `files.write` (`FileWrite`, answered `Done`) a file the person writes whole on a session's desk, and `sessions.revealed` (`SessionOf`, answered `Option<String>`) the latest file its agent revealed there, null before its first (D29), and `sessions.spawnOn` (`SpawnOn { machine, spawn }`, answered `SpawnAnswer`) the person's spawn on the machine it names, this one or a linked one (D16)
pub struct RunLine { pub run: String, pub what: String }   pub struct RunOf { pub run: String }   pub struct WorkflowRun { pub source: String, pub args: Value }   pub struct WorkflowShape { pub phases: Vec<WorkflowPhase>, pub nodes: Vec<WorkflowNode>, pub edges: Vec<(u32, u32)> }   pub enum WorkflowNodeState { Starting, Started { session }, Replayed { session }, Refused { answer: Answer } }   // `runs.list` (no input) every run D3 holds now as a `RunLine`, `runs.cancel` (`RunOf`, answered `Done`) the person's cancel of one, ending it `Gone` with the calls it waits on (a call forwarded to another machine ends there too, D10's `Cancel`), `workflows.run` (`WorkflowRun`, the calling session's own) a D33 workflow run to its end, answering D33's `Answer` naming the run, and `workflows.view` (`RunOf`) its `WorkflowShape`
tend_wire::ids! { ToolId }   // every id, SessionId to ToolId: built by `parse`, or by the const `from_static` for one spelled in the source (one outside the grammar fails to compile); one grammar (KI-2), except that a `ModelId` joins such ids by `/`, as Pi and OpenCode name a model (`anthropic/claude-sonnet`), a `SkillName` (a `Skill`'s name) takes no capital letter and no `:`, since a launch writes the skill under it as one path segment, and a `SettingId` holds six characters more than any other id, so `fence.` and any scarf id name one, as D13 names each scarf's fence (F9)
```

- `crates/tend-wire (src/next/)` · depends on nothing · old app slice 2
- Owner: K1 · reviewed by K2
- Adapters and fakes: Hand-written JSON fixtures per shape; C9's round trip checks the Rust daemon's served output against them.
- Ports: `backlog/rust-rewrite/gardens-build-plan.md` §1, §2, §5, "Data the daemon lacks"; `ports/safety.md` §7; `ports/prs.md` §7 · rows dec-views, dec-asks, dec-answer-by, dec-undo, dec-handed-off, dec-handoff, fix-fallbacks (landing record), rebuild-link (states)
- Must keep: `Landing.until` tells an at-time from "checking until it answers" and "until you sign in"; an at-time renders on the person's clock (d711ea5a8, UPK-202).
- Must keep: A drawn face names only its session, so it always shows the agent's live state; a face drawn with its own state, scarf slot or callsign is the "can't show this" box.
- Must keep: A prose entry carries markdown, never HTML: only the app renders it (A3), so no draw, an agent's included, puts its own markup on a board; a prose drawn with its own `html` is the "can't show this" box.
- Must keep: Mail names only a session: there is no address type. A role is reached through `hand_off` and the person through `ask`, so a station or a person's name can never be looked up as a session.
- Must keep: A machine fault's words name that machine and the procedure, never the caller's own daemon (d01c5d09a, UPK-222).
- Must keep: A usage limit's note names the account, the provider's reason and what Tend did, on the person's clock (eebe895740): `UsageLimitNote` rides a conversation note's `detail` under `usageLimit`, and its one sentence comes from `words(now, zone)`.
- Must not migrate: KI-3 (no unit-like success), KI-A (mail names only a session: a role is a hand-off, the person an ask), KI-12 (no per-surface wording)

#### C3 `world` · core · M · wave 0a

The world's edge: clock, timers, ids, random bytes, the environment, processes, process groups and the pipes to them, files, HTTP. Ports, fakes, real tokio adapters, one contract suite run against both. Also the install's identity, resolved once in each root: the Rust app is `dev.tend` with its own data directory, socket, ports, launchd label and a fresh version line, so it installs beside the TS app.

```rust
pub trait Clock: Send + Sync { fn now(&self) -> Instant; fn wall(&self) -> At; }
pub trait Timers: Send + Sync { fn sleep_until(&self, at: Instant) -> BoxFuture<'static, ()>; }
pub trait Ids: Send + Sync { fn mint(&self) -> Id; }
pub trait Random: Send + Sync { fn fill(&self, buf: &mut [u8]); }   // keys, nonces, jitter: the real one panics rather than hand back bytes the system did not draw
pub trait Env: Send + Sync { fn vars(&self) -> BTreeMap<String, String>; fn var(&self, name: &str) -> Option<String>; }   // the daemon's own environment, every variable whose name and value are text, `var` one of them: what a program port passes on to its program whole, as the TS daemon does, or layers its own over (P4's OPENCODE_CONFIG_CONTENT)
pub trait Processes: Send + Sync { fn run(&self, cmd: Command) -> BoxFuture<'_, Output>; fn group(&self, cmd: Command) -> BoxFuture<'_, Result<Group, SpawnFault>>;
    fn pipe(&self, cmd: Command) -> BoxFuture<'_, Result<Piped, SpawnFault>>;   // as `group`, with pipes to its standard input and output, which every program port (P1-P4) speaks over; its standard error goes nowhere
    fn kill(&self, group: &GroupId) -> bool; }   // a group known only by its stored id (an owner after a restart); answers whether it killed a running group, and false, signalling nothing, for an id from another boot
pub struct Piped { pub group: Group, pub input: Box<dyn AsyncWrite + Send + Unpin>, pub output: Box<dyn AsyncRead + Send + Unpin> }   // futures' io traits, so the world builds without tokio; closing the input ends what the program reads
pub struct GroupId { pgid: u32, boot: i64 }   // minted only by `group`, with the boot it was minted in; stored as its `Display` text, read back by `parse`
pub trait Files: Send + Sync { fn read(&self, p: &Path) -> BoxFuture<'_, io::Result<Bytes>>; fn write_atomic(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>>; /* list, rename, remove: a symlink goes itself, never what it points to */
    fn write_program(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>>; fn is_program(&self, p: &Path) -> BoxFuture<'_, io::Result<bool>>;   // a file the system may run, and whether one is (N3 stages an app's programs so); a `Files` keeping no mode answers `Unsupported`
    fn create_dir_all(&self, p: &Path) -> BoxFuture<'_, io::Result<()>>;   // a folder and each missing one above it; a folder already there is no error, anything else there is
    fn symlink(&self, original: &Path, link: &Path) -> BoxFuture<'_, io::Result<()>>;   // as the system makes one (`original` need not exist, a relative one read from `link`'s folder), the missing folders above `link` made; anything already at `link` is refused `AlreadyExists`
    fn kind(&self, p: &Path) -> BoxFuture<'_, io::Result<FileKind>>;   // what `p` itself is, the folders above it followed as every call follows them and `p` never: a symlink answers the path it holds as written, whatever is there or not (a path through a loop of symlinks is an error)
    fn is_symlink(&self, p: &Path) -> BoxFuture<'_, io::Result<bool>> { /* as `kind` answers it */ }   // a write through a symlinked folder lands where it points, so a caller that keeps its writes inside a folder asks this first
    fn canonicalize(&self, p: &Path) -> BoxFuture<'_, io::Result<PathBuf>>;   // `p` as the system resolves it: each symlink followed, each `..` taken after the symlinks before it; a path that is not there or runs through a loop of symlinks is an error
    fn lock(&self, p: &Path, holder: &str) -> BoxFuture<'_, Result<Lock, LockFault>>; }   // one holder at a time, in this process or another, until its `Lock` drops or its process ends; a second holder is refused `Held`
pub enum FileKind { File, Folder, Symlink { to: PathBuf }, Other, Missing }   // `Other`: a socket, a pipe or a device, never read as a file; `Missing`: nothing there, or a path that runs below a file
pub struct Lock { /* the held file */ }   pub enum LockFault { Held { by: String }, Io(io::Error) }   // `by`: the name the holder took the file under, which the file holds
pub trait Http: Send + Sync { fn send(&self, req: HttpRequest) -> BoxFuture<'_, Result<HttpResponse, HttpFault>>; }
pub struct World { pub clock: Arc<dyn Clock>, pub timers: Arc<dyn Timers>, pub ids: Arc<dyn Ids>, pub random: Arc<dyn Random>, pub env: Arc<dyn Env>, pub processes: Arc<dyn Processes>, pub files: Arc<dyn Files>, pub http: Arc<dyn Http> }
pub struct Install { pub bundle_id: BundleId, pub data_dir: PathBuf, pub worktrees: PathBuf, pub socket: PathBuf, pub ports: Ports, pub launchd_label: String, pub version: Version }   // dev.tend; never a dev.michiadas.tend path
pub struct Configured { pub repo: Option<PathBuf>, pub folder: PathBuf, pub machine: MachineId }   impl Configured { pub fn file(home: &Path) -> PathBuf; pub fn defaults(home: &Path) -> Configured; pub async fn read(files: &dyn Files, home: &Path) -> Result<Configured, String>; pub async fn write(&self, files: &dyn Files, home: &Path) -> Result<(), String>; }   // the person's install file, `dev.tend/install.json` beside the person's data, never in ~/.config/tend
impl Placement { pub async fn resolve(&self, home: &Path, files: &dyn Files) -> Result<(Install, MachineId), String>; }   impl Install { pub fn configured(home: &Path, c: &Configured) -> Install; }
impl Install { pub fn state_dir(&self) -> PathBuf;   // the state document's folder, inside `data_dir`: R2's writer opens it and D8's rollback restores it, so both reach the one folder
    pub fn app_credential(&self) -> PathBuf; }   // the credential the person's app sends, in a folder beside the socket: R2 writes it and A6's connect reads it, so the daemon and the app reach the one file
pub struct MachineId(String); pub struct Branch(String); pub struct RefName(String); pub struct CommitId(String);   // names more than one port shares (C5's Cx::push and Cx::squash, C7's Repo and Pipe), each built only by `parse`
pub struct Push { pub to: RefName, pub lease: Option<CommitId> }   // the pusher's worktree head to `to`: with a lease the remote ref must still be at it, without one only a fast-forward is sent
```

- `crates/tend-world` · depends on nothing
- Owner: K1 · reviewed by K7
- Adapters and fakes: `World::real()` (tokio, random bytes from the system) and `World::fake()` (manual clock, random bytes from a seed, an environment holding only what the test set (`FakeEnv::set`), recorded processes, temp-dir or in-memory files, scripted HTTP). Same contract suite for both. A test `Install` points every path into a temp dir. `FakeProcesses::reboot()` ends every group and starts pgids over in a new boot. `script_args(program, args, script)` scripts a program for the runs whose arguments start with `args`; a run follows the script for the longest start of its arguments, the program's own (`script`) otherwise. A `run` held by `Script::Runs` ends once the same program and arguments are scripted `Ends`, with that output. A program `pipe` starts that is scripted `Runs` is played by the test: `piped()`, awaited before or after it starts, hands over its other ends (what it was sent, where it says what it says) and its group to end; one scripted `Ends` has printed its output and ended. `ManualClock::sleeping()` counts only the sleeps still awaited, never one whose future was dropped. `MemFiles` refuses a second holder of a file while its `Lock` lives, so a test holds a lock without a second process. `MemFiles::symlink(original, link)` is the port's `symlink` answered at once, for a test's setup; every path through a symlink follows it as the system does, a loop refused. `FakeHttp::respond_never(method, url)` scripts the next request there to be sent and never answered, as a read that stalls: only its caller's own deadline ends the wait.
- Ports: `D/runtime/timers.ts`, `D/conversations/process-groups.ts`
- Must keep: The person's install is the one the install file names, wherever the app is opened from: a release with no `--under` runs on it (Finder included, as TS did: "it does not matter where it runs from"), and so does the daemon it starts. The file holds three values, the repository Tend's builds come from, the data folder and the machine the daemon runs as (`local`, or a linked machine's id, as TS's `--machine-id`), and is written down with its defaults the first time; one that does not read is refused naming it, never read as the defaults or overwritten. Settings › This Mac shows and changes them, and a change applies the next time Tend opens. A development placement (`--under`, `--checkout`) reads no such file and runs as `local`.
- Must keep: A development build derives its `Install` from its checkout: its own data directory and ports from a hash of the checkout path, so worktree builds run beside each other and beside both installed apps without colliding.
- Must keep: The install names a worktree root with no dot-folder below the home folder, so D15 takes it on every platform: `<data_dir>/worktrees` on macOS, `~/tend-worktrees/<bundle>` elsewhere, where `data_dir` sits under `~/.local/share`.
- Must keep: A process group's id carries the boot it was minted in: `kill` with an id from another boot answers false and signals nothing, even when a group holds that pgid now.
- Must keep: A lock on a file holds across processes and ends with its holder's process, so a holder that crashed never locks the next one out.
- Test: Two `Install`s derived from two checkout paths share no directory, socket, port or launchd label with each other or with the installed `dev.tend`.
- Must not migrate: Every real-clock or global `sleep` call site in TS (inject-io-interfaces); any path, label or port shared with the TS app

#### C4 `boundaries` · core · S · wave 0a

The checks that keep the shape: a scarf depends on `tend-sdk` and tool crates, never on another scarf; a tool never depends on a scarf; a change to `scarves/**` or `tools/**` touches no core crate (the daemon root R2 excepted, where a new scarf is listed); core names no product or workflow word; adapters are reached only from a root, and from a core crate's tests on the adapter of a port it uses; only `adapters/git` runs `git push`. Wave 0 also fixes `[workspace.dependencies]`: every third-party crate and its version, so no builder adds one.

```rust
cargo xtask boundaries          // cargo metadata: dependency rules below
cargo xtask scarf-diff <base>   // git diff: a change to scarves/** or tools/** that also touches crates/** fails; crates/tend-daemon (R2) is exempt
cargo xtask leaks               // core crates, whole words only: no GitHub|Linear|Supabase|gcloud|PR|ticket|lane|lead|review|fix; a per-crate allow-list in xtask/leaks.toml names each kept word and why; no `git push` outside adapters/git
```

- `xtask/` · depends on nothing
- Owner: K1 · reviewed by K8
- Adapters and fakes: Runs on fixture workspaces in its own tests (a scarf that depends on another scarf, a tool that depends on a scarf, and a tool that runs `git push`, must fail; `prefix` and `fixture` pass `leaks` while a bare `fix` fails; a scarf change that also lists the scarf in R2 passes `scarf-diff`).
- Ports: `tooling/` check-deps (`bun run check-deps`) as the model · rows rebuild-core ("a check fails any scarf change that touches a core crate")
- Must keep: `cargo xtask traceability` maps every Must keep and Test bullet of a module card to a named `#[test]` and fails on orphans; the build workflow's gates and the integrator use it.
- Must keep: `cargo xtask edge-tests` fails when a commit whose subject starts `test(edge):` touches anything but `<crate>/tests/edge_from_*.rs`, or when an edge test is ignored; a reviewer runs it on its own branch and the integrator on every landing.
- Must not migrate: KI-B: a scarf that reaches into another scarf

#### C5 `sdk` · core · L · wave 0b

Everything a tool or a scarf can see: tools, rules, events, the context a rule or tool runs in, tool and scarf declarations (settings, secrets, skills, template; a scarf never names a ladder), stores, monitors, hand-off, asks, mail and draws. Plus `tend_sdk::testing`, the fake garden every tool and scarf tests in. It also holds the daemon's shared session types and the ports that cross daemon modules, so no module waits on another to learn them: `Roster` and `OwnerState` (D11 fills them; D19 and D28 read them), `SessionLookup` (D11 fills it; D3, D26 and D30 ask it), `ScarfBook` (D4 fills it), `Admit`, `Judge` and `Checker` (D19, D28 and D3 fill them), `McpTools` (R2 builds it from D19's list and D3's call; D2 serves it), `Verbs` (R2 composes it from D20, D11, D27, D26, D21 and D23; D3 hands it every hand-off, start, end, ask, withdrawal, mail, draw and monitor added or removed, and reads each caller's monitors from it), and `Words` (R2 composes it from the brief D11 keeps for each session and the person's lines in D5's transcript; D3 asks it for every `Cx::told`).

```rust
pub struct Toolset { pub id: ToolsetId, pub tools: Vec<Arc<dyn Tool>>, pub settings: Vec<SettingDecl>, pub secrets: Vec<SecretDecl> }   // every tools/* crate exports `pub fn toolset() -> Toolset`; `id` is its own name, no other toolset's, and its settings and secrets are declared under it (the id, or the id, a dot and the rest), as a scarf's are under the scarf's id (D14)
pub struct Scarf { pub id: ScarfId, pub code_only: bool, pub tools: Vec<ToolId>, pub rules: Vec<Arc<dyn Rule>>, pub skills: Vec<Skill>, pub settings: Vec<SettingDecl>, pub secrets: Vec<SecretDecl>, pub template: TemplateId, pub helpers: Vec<ScarfId> }   // `helpers`: the scarves the helpers its wearer starts may wear, often just itself, which its wearer's own garden picks; every scarves/* crate exports `pub fn scarf() -> Scarf`; no ladder: Home's ladders name the scarves they serve (D6); no brief: what its wearer needs for any work, whoever sends it, is in its skills, each with its body (C2's `Skill`), which every launch, a revive's among them, writes into the conversation's own folder (D11), where a brief is a first prompt compaction may summarise
pub trait Tool: Send + Sync { fn id(&self) -> ToolId; fn input(&self) -> Schema; fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer>; fn only_reads(&self) -> bool { false }
    fn ended<'a>(&'a self, cx: &'a Cx, session: &'a SessionId) -> BoxFuture<'a, ()> { /* nothing */ } }   // `ended`: what the tool lets go of once a session leaves the roster (a server it started for it); D3 runs it once per session that leaves, in Tend's hand where the session stood, over the toolset's store
pub trait Rule: Send + Sync { fn id(&self) -> RuleId; fn wakes_on(&self) -> &[EventKind]; fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome>; }   // every rule that wakes on one event runs side by side with the scarf's others, each in its own run (D3 and `Garden` alike): none waits for another or can count on another's work from that event, so work that must go in order is one rule's `Cx::step`s
pub enum Outcome { Settled, Parked(Condition), Failed(Refusal), Crashed(String) }   impl From<Answer> for Outcome   // Done settles, Queued parks on its condition, Refused fails (KI-15); a run whose own code panicked crashes, with the words D3 logged, never one that hands a refusal on, so D24's one restart counts crashes alone
impl Cx { pub async fn call(&self, tool: &ToolId, input: Value) -> Answer; pub async fn hand_off(&self, garden: GardenId, to: RoleName, work: Work) -> Answer;   // to whoever holds `to` in `garden` (D20 resolves it there): the caller's own, or another a Home code Tendy hands work across to; its `Done` names the role (`handedTo`) and the session the work reached (`reached`)
          pub async fn start(&self, scarf: &ScarfId, brief: Brief) -> Answer; pub async fn draw(&self, region: RegionId, view: View) -> Answer; pub async fn page(&self, region: RegionId, page: PageId, body: PageBody) -> Answer; pub async fn reply(&self, thread: ThreadId, body: String) -> Answer; pub async fn resolve(&self, thread: ThreadId) -> Answer;   // page: a page it wrote, on its own board, which the person comments on; reply and resolve: a thread on its own page (D31)
          pub async fn start_in(&self, garden: GardenId, scarf: &ScarfId, brief: Brief) -> Answer; pub fn garden_worked(&self) -> GardenId;   // start_in: a garden's own work, standing in the caller's garden or one above it (D20 refuses any other `Denied`), where `start` stands a session's helper in its own garden (`Caller::starts_in`); garden_worked: the garden the caller stands in, or for a helper the one its planter works in, climbing past sessions' own gardens alone, so never Home for a hand standing elsewhere
          pub async fn start_once(&self, key: &str, scarf: &ScarfId, brief: Brief) -> Answer;   // `start` under the caller's own key, which D11 keeps with the session in the spawn's commit: made again by that hand under a key it started a session under, it answers that session, live or ended, and starts none, so a caller that may have started already, a workflow run resumed after its daemon died (D1, D33) or a holder never recorded (KI-30), starts again under the same key and never doubles a Tendy; another scarf or brief under the key is refused `Invalid`, and a start that started nothing leaves its key free
          pub async fn end(&self, session: &SessionId, why: String) -> Answer;   // ends a session the caller started, saying why (D11 ends it; S17 retires the reviewer it started for a session gone from the roster): the hand that started it alone ends it, any other is refused `Denied`, and one that has ended already is `Gone`
          pub async fn ask(&self, ask: Ask) -> Answer;   // its asker's own: `ask.from` is the caller, a session or a code Tendy, and any other is refused `Denied` (KI-5), so no hand asks for another and the person, Tend and another machine ask nothing
          pub async fn withdraw(&self, ask: &AskId, why: String) -> Answer;   // the raiser withdraws an ask it no longer needs, saying why (UPK-194): another's is refused `Denied`, an answered or withdrawn one `Gone`
          pub async fn close(&self, ask: &AskId, why: String, answered_elsewhere: Option<String>) -> Answer;   // the caller's own, as withdraw; another session's that went stale or was answered elsewhere, through D27's `close` (4ecaf956b)
          pub async fn mail(&self, to: SessionId, body: String) -> Answer;   // to a session in any garden, waking it if it rests (D26 delivers); mail names only a session, and one that has ended is refused `Gone`, one no session holds `Unknown`, naming the closest (KI-A)
          pub fn setting<T: DeserializeOwned>(&self, id: &SettingId) -> Result<T, Refusal>;   // the person's choice, else the declared default; a choice that does not decode as T is refused `Invalid`; an undeclared id or a default of another type panics (a bug its Garden tests meet)
          pub fn store(&self) -> &dyn Store; pub async fn monitor(&self, m: MonitorSpec) -> Answer; pub fn world(&self) -> &World;
          pub async fn unmonitor(&self, monitor: &MonitorId) -> Answer; pub fn monitors(&self) -> Vec<(MonitorId, MonitorSpec)>;   // a Tendy removes and lists its own monitors, whatever scarf it wears or garden it stands in (D23's Test, UPK-196): an id that names none of the caller's, another Tendy's among them, is refused `Unknown`, naming the closest of the caller's own
          pub async fn push(&self, p: Push) -> Answer;   // the caller's worktree, through the Repo port; the only way a tool pushes; `to` is the branch that worktree holds, and D3 refuses any other ref `Denied` (`refs/tend/*`, another session's branch, a tag)
          pub async fn squash(&self, base: Branch, message: String) -> Answer;   // the caller's worktree's branch as one commit on where it left `base`, through the Repo port, answering that commit; the only way a tool squashes
          pub fn roster(&self) -> Arc<Roster>;   // every session as the roster has it now (KI-4), whatever its garden, since Home's code Tendies serve them all: a tool finds its caller's worktree, or whether a session it started still runs, in it
          pub async fn told(&self, session: &SessionId) -> Result<Told, Refusal>;   // what a live session was told by those it works for, through `Host::told` and the `Words` port (S17 hands each check's reviewer the caller's and every ancestor's, T12 holds a quote to them): an ended session is refused `Gone`, one no session holds `Unknown`, naming the closest
          pub async fn verdict(&self, check: &CheckId, s: Settle) -> Answer;   // a reviewer settles the check the gate waits on, by its own hand (D3 routes it to the waiting `Checker`); a check nothing waits on is refused `Unknown`, one settled or given up `Gone`
          pub async fn step<T: Send>(&self, name: &str, work: impl Future<Output = T> + Send) -> T;   // awaits `work` as a named step of the run, through `Host::step`: D3 logs a step past 30 s and names it in an overrun, `Garden` just awaits it
          pub fn checked(&self) -> Option<&Allowed>;   // the gate's allow of the call this context runs: its reason, the hand that gave it, and the person's own words it rests on, typed (T3 reads Safety's allow on the person's words from `words`, never from a reason, S17, UPK-186); none outside a call the gate judged: a rule run, a session's own context, a call in `Garden` before its test says `allow`
          pub fn new(host: Arc<dyn Host>, caller: Caller, world: World, store: Arc<dyn Store>) -> Cx; pub fn for_run(&self, store: Arc<dyn Store>) -> (Cx, Open); pub fn for_call(&self, store: Arc<dyn Store>, allowed: Allowed) -> (Cx, Open); }   // every host starts each rule run and tool call with `for_run`, or with `for_call` a call the gate let through on `allowed` (D3, every call): once its `Open` drops, that run's Cx refuses every verb `Gone` and its store every write (KI-7)
impl Brief { pub fn names(&self, tool: &ToolId) -> bool; }   // in code style, or as a whole word for an id that is not one plain lowercase word: the one rule a start's or a hand-off's brief is checked by
pub struct Work { pub title: String, pub brief: Brief, pub report: Option<Report> }   // what a hand-off hands on: the title boards show, the brief its holder reads, and the report of the agent it is about (T5's stuck reason), when one comes with it
pub struct Report;   impl Report { pub const MAX_CHARS: usize = 2000; pub fn new(words: impl Into<String>) -> Report; pub fn as_str(&self) -> &str; }   // an agent's own words, cut to MAX_CHARS characters when built, handed on as data beside the brief: never part of it or checked as one (whoever delivers the work keeps it apart), and shown as that agent's words
// store(): a tool's is its toolset's, shared by its tools on every call, a session's or a rule's, from any scarf that picks one (one GitHub budget, one pool, one plan ledger); a rule's, or a session's own, is its scarf's, which no other scarf reads (KI-B); so what an agent files on work a code Tendy sent it (T3's report verbs) that Tendy reads back by calling a tool of the same toolset, and no event or mail carries it back; a store is get, put, remove, keys and `update(key, f)`, which hands `f` the key's value and keeps what `f` leaves, with no other write to the key between
// tool crates also export typed wrappers (`hours::now(cx)`) that go through Cx::call: same deadline, admission and journal as an agent's call; each answers `Result<T, Answer>`, what its tool's `Done` says or the answer whole (`Answer::into_done`), so a rule hands a queued call on as its outcome (`answer.into()`) and parks, never fails (KI-15)
pub mod testing { pub struct Garden; /* a fake garden: fake Cx running real tool crates over a scripted World, recorded asks/withdrawals/mails/draws/hand-offs/starts/ends/monitors/pushes/squashes/verdicts (each Tendy's monitors listed to it until it removes them; an end only by the hand that started the session, which then leaves the roster; a start made again under its key answers the session its first started; a squash answers a commit it mints; a judge event's check waits for one; a mail to a session that ended is refused `Gone`, one its roster never held `Unknown`), a roster the test writes and every start joins, as D11's spawn does (in its starter's garden, under the session that started it), what each session on it was told (`words()`, a `FakeWords`: a start's brief, and each line `say` has the person type), manual clock; `emit` runs one event's rules side by side, the last declared first, so a rule counting on another's work from that event fails its own test; `allow(reason, by, words)` runs every later call as `by` allowing it at the gate for `reason`, on the person's `words` when there are some, none before (a garden has no gate); `wear(scarf)` acts as a new session, `wear_as(scarf, hand)` as the session, the person or Tend the test names; `wear_helper(scarf, planter)` as a new session standing in `planter`'s own garden, which finds what it keeps in this one; `bind(garden, role, scarf)` answers the session every hand-off to the role there reaches, and panics on a code-only scarf, since D20 resolves a role only to a session and no code Tendy holds one */
                  pub struct Recorder; /* sits in the real World::http path; writes replay fixtures only during a real-lane run */
                  pub mod contract { pub trait Bench { fn wear(&self, s: &ScarfId) -> Result<Cx, Refusal>; fn emit<'a>(&'a self, cx: &'a Cx, e: Event) -> BoxFuture<'a, Vec<(RuleId, Outcome)>>; }   // each outcome in the order the scarf declares its rules
                                     pub async fn calls<B: Bench>(make: impl FnOnce(Vec<Toolset>, Vec<Scarf>) -> B); /* and stores, briefs, rules: the scenarios Garden and D3's runtime both pass */ } }
// shared daemon types and ports
pub struct Roster { /* every session: id, callsign, scarf worn, garden, host machine, worktree (where its pushes and squashes go from), state, tree; `get(id)` matches the id alone, `find(ref)` an id or a callsign; `tree(root)` lists each session below once, even where parents loop */ }   pub struct OwnerState { /* what each owner holds: tree, folders, repositories, PR threads */ }
pub trait SessionLookup: Send + Sync { fn find(&self, r: &SessionRef) -> Option<RosterEntry>; fn watch(&self) -> watch::Receiver<Arc<Roster>>; fn get(&self, id: &SessionId) -> Option<RosterEntry> { /* the roster's get, as watch has it now */ }
    fn ended(&self, r: &SessionRef) -> bool; }   // whether r, an id or a callsign, names a session that has ended, until its archive is swept; the roster lists no such session, so a reference to it is refused `Gone`, never `Unknown` (KI-A)
pub struct Told { pub brief: Option<Brief>, pub said: Vec<Said> }   // the brief the session was started with, none when the person started it, and each line the person typed in it, oldest first
pub struct Said { pub line: String, pub answered: Option<String>, pub at: At }   // a line whole, with the agent message it answered when one came between it and the line before; never mail, agent text or a program's task notice
pub trait Words: Send + Sync { fn told(&self, session: &SessionId) -> BoxFuture<'_, Result<Told, Refusal>>; }   // R2 composes it from D11's briefs and D5's transcripts; refusals as `Cx::told`'s
pub trait ScarfBook: Send + Sync { fn scarf(&self, s: &ScarfId) -> Option<&Scarf>; fn scarves(&self) -> Vec<&ScarfId>; fn input(&self, tool: &ToolId) -> Option<Schema>; }   // D4 fills it from the scarves and toolsets it compiled; D19 lists each tool a scarf picks with its input; `scarves` lists every scarf it holds in id order, so a start of a scarf it lacks (D24's, D11's) is refused `Unknown`, naming the closest
pub trait Admit: Send + Sync { fn admit(&self, call: &Call) -> Result<Admitted, Refusal>; }   pub trait Judge: Send + Sync { fn judge(&self, call: GatedCall) -> BoxFuture<'_, Judgment>; }
pub enum Verdict { Allow { reason: String, by: Hand, words: Option<Quoted> }, Refuse { reason: String, by: Hand }, Unavailable { why: String } }   // each says why, which D28's journal and R2's hook answer carry; a settled one's `by` is the settling caller's hand; an allow carries the person's own words it rests on, when it rests on any, which D28 and D3 hand on unchanged
pub enum Settle { Allow { reason: String, words: Option<Quoted> }, Refuse { reason: String } }   impl Settle { pub fn by(self, by: Hand) -> Verdict; }   // what a reviewer settles with names no hand: its host, D3 and `Garden` alike, stamps the caller's; T12 sets `words` only for the person's words it heard
pub struct Allowed { pub reason: String, pub by: Hand, pub words: Option<Quoted> }   // the allow a call the gate judged runs under (`Cx::checked`); `by` is the person when they let a refused call run once
pub struct Quoted { pub session: SessionId, pub quote: String }   // the person's own typed words, from the session named by its id (KI-14): a reader takes them from this field and checks the session is its caller; no reason's text is searched for them (S17)
pub enum Judgment { Verdict(Verdict), Pending { why: String } }   impl From<Verdict> for Judgment   // the gate's answer: a verdict, or, once its wait is over with none, still deciding (the call did not run and is not refused); a checker answers, and a reviewer settles, only a verdict
pub struct Admitted { pub caller: Caller }   // the caller as owner state has it now, read on this call, never the call's own copy (KI-4); D3 builds the gated call and the tool's Cx from it
pub trait Checker: Send + Sync { fn check(&self, call: GatedCall) -> BoxFuture<'_, Verdict>; }   // the gate asks the scarf that answers its judge event
pub struct GatedCall { pub check: CheckId, pub caller: Caller, pub gated: Gated, pub at: At, pub made_by: MadeBy }   impl GatedCall { pub fn by_caller(check: CheckId, caller: Caller, gated: Gated, at: At) -> GatedCall; }   // `by_caller`: a call its caller made, as a tool or a test builds one to classify or judge
pub enum MadeBy { Caller, Monitor(MonitorId) }   // who made a gated call: only D3 sets it, never a call's own input; a monitor's repeat check is code running a check the gate judged when the monitor was added (D23), so the gate decides it in code, the rules' deny standing (S17; Brian, 2026-11-05)
pub trait McpTools: Send + Sync { fn list(&self, caller: &SessionId) -> ToolListing; fn call(&self, caller: &SessionId, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer>;
    fn check(&self, caller: &SessionId, repeat: &Repeat, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer>; }   // `check`: `call`, made by a monitor repeating its check for `caller` (D23); the gated call is `MadeBy::Monitor` only when its tool only reads and the call is the one `repeat` names, else the caller's
pub struct Repeat { pub monitor: MonitorId, pub allowed: CallHash }   pub struct CallHash;   impl CallHash { pub fn of(tool: &ToolId, input: &Value) -> CallHash; }   // the call a monitor's first check passed through the gate: a SHA-256 of the tool and its input, its fields in name order
pub enum Verb { HandOff { garden: GardenId, to: RoleName, work: Work }, Start { garden: GardenId, scarf: ScarfId, brief: Brief, once: Option<String> }, End { session: SessionId, why: String }, Ask(Ask), Withdraw { ask: AskId, why: String }, Mail { to: SessionId, body: String }, Draw { region: RegionId, view: View }, Page { region: RegionId, page: PageId, body: PageBody }, Reply { thread: ThreadId, body: String }, Resolve { thread: ThreadId }, Monitor(MonitorSpec), Unmonitor { monitor: MonitorId } }
pub trait Verbs: Send + Sync { fn act<'a>(&'a self, caller: &'a Caller, verb: Verb) -> BoxFuture<'a, Answer>; fn monitors(&self, caller: &Caller) -> Vec<(MonitorId, MonitorSpec)>; }   // the verbs other modules own; D3 hands each on with its caller as owner state has it (KI-4), and reads the caller's monitors that still run (D23's `list`)
```

- `crates/tend-sdk` · depends on C2, C3
- Owner: K1 · reviewed by K10
- Adapters and fakes: `tend_sdk::testing::Garden` is the fake every tool, scarf and the rule runtime's contract suite use. The real `Cx` is built by D3. `Garden::choose(id, value)` makes the person's choice as Home's settings write it: null clears it, so the setting reads its default again, and it panics on a setting nothing declares or a value its field cannot write (`Control::can_write`), so a week chosen into a text field fails the tool's own test. `Garden::write(field, value)` writes with a field a Tendy drew (C2's `Setting`), at its `path` inside the setting's value now (the choice, else the default), as Home's settings do, and panics as `choose` does, on a value the field cannot write, or on a place the setting does not hold, so a switch drawn on the wrong place fails the tool's own test. A fake per shared port (`FakeRoster`, `FakeLookup`, `FakeAdmit`, `FakeJudge`, `FakeChecker`, `FakeMcpTools`, `FakeVerbs`, `FakeWords`) records what it was asked or answers what its test set; `FakeRoster::remove` ends a session, so `FakeLookup::ended` answers true for its id and callsign while the roster does not list it again, and `FakeWords` (over a `FakeRoster`) answers each listed session what `say` had the person type there, an ended one `Gone` and any other `Unknown`; `Garden` is the fake `ScarfBook`, its scarves and the input of each tool its toolsets hold. `FakeAdmit::wears(caller)` admits a hand as the scarf it wears now; `FakeJudge` (a judgment) and `FakeChecker` (a verdict) answer at once (`answering`), never (`silent`), or once the test answers the check (`held`, then `answer(check, answer)`); `FakeVerbs::answering(answer)` answers every verb so, and `lists(hand, monitors)` gives a hand the monitors its reads list. Replay fixtures for GitHub GraphQL and Linear come only from `Recorder` in a real-lane run; each carries the API version, the date and a checksum.
- Ports: `packages/tend/src/` (handle.ts, station-config.ts, skills.ts, request-rules.ts), `lib/rules-engine/`, `lib/lanes/` · rows rebuild-core (the capability list), fix-grants, fix-secrets, fix-lanes (park outcome), dec-handoff, dec-models-scarf
- Must keep: `Cx::session` is a session's alone, and a read of another session through it reaches only one in the caller's garden (`Roster::peers`): another garden's is refused `Denied`.
- Must keep: A setting the person chose that does not decode as the type its tool reads is refused `Invalid`, naming the setting, never read as its default, so no tool runs on a value nobody chose (K13's reviewers: T1's week stored as text would hold S6's Lander to UTC Mon–Fri); the refusal never repeats a text choice, which may be a secret.
- Must keep: `Roster::get(&SessionId)` matches ids only; a tool resolving its caller or any session it was handed as an id uses it. `find(&SessionRef)` is for what a person or agent typed, and a callsign never takes the shape of a session id, so a name can never land on another session.
- Must keep: `Garden::leave` takes a session off the roster and runs every tool's `ended`, in Tend's hand where it stood and over its toolset's store, as D3 does, so a tool proves what it lets go of in its own test.
- Must keep: an id's head of `s-` and eight characters names the one session it starts (f31be4518d); one that starts two or more names none, and `ambiguous` names them all by callsign and id.
- Must keep: A tool changes a value its toolset shares with `Store::update`, never a `get` then a `put`: a toolset's calls run on many threads at once, and two that change one ledger, filing list or budget together both land; every store a host hands out keeps an update whole (the stores scenario, on `Garden` and D3 alike).
- Test: `tend_sdk::testing` renders every brief a scarf sends and fails when a brief names a tool the receiving session's scarf does not pick (devbox reports 24, 42, 45).
- Test: every tool's input schema names each field its call decodes, typed as it decodes, required exactly when the field has no default, and nothing else: `testing::input_mismatches` samples each schema against its input type, and each tool crate's test lists every tool of its toolset with that type (a real Safety review was refused when `safety.verdict`'s schema left out `cites`).
- Must not migrate: KI-3 `{}` success; KI-7 opt-in `ctx.signal`; KI-11 actions that block; KI-15 parks counted as failures; KI-B reading another scarf's files; a budget primitive

#### C6 `program-ports` · core · M · wave 0b

The port every agent program fills (Pi, Claude Code, Codex, OpenCode), with a fake and a contract suite every adapter must pass. Every program reaches Tend's tools one way: the helper (D8) as a standard stdio MCP server, launched by absolute path. The port has no other tool path. The program's own commands (Claude Code's Bash and the like) go through exactly one hook per program, also the helper (its `hook` job), which asks the gate (D28) and blocks the command whenever the gate can't answer. A program that asks before its own commands (Codex) is gated through its asks instead: its port runs the same hook for each ask and declines when there is no answer, and the commands it treats as safe, which it never asks about, run unjudged (Brian, spike 7). A program with neither runs without the gate: its own commands are not judged, its capabilities say so, and its Tendy's row says it runs ungated (ruling A, F8). Its tools still go through MCP and D3's admit, gate, call. The port also declares `TurnEvents`, the turn events of every conversation: D5 fills it, R2 hands it to D11 (working, resting, stalled; the conversation a revive continues; each model refusal, which D6 marks and retries from; the routing decision between turns) and D28 (the person's words, and the turn it stops at `stopAfter`). Spike 7 answers, per program, whether a blocking hook exists and whether its MCP client acts on `tools/list_changed`; the answers set each adapter's `Capabilities`.

```rust
pub trait Program: Send + Sync { fn name(&self) -> ProgramName; fn can(&self) -> Capabilities; fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>>;
    fn translate(&self, message: &str) -> Vec<ProgramEvent>;
    fn own_call(&self, tool: &str, input: &Value) -> Option<calls::OwnCall>; fn home(&self) -> Option<&'static home::HomeKind>; }   // `home` (default `None`): how the program runs in an account home Tend adds, with its own login and status (`home::SignIn`, none for Pi yet); only translates; D5's assembler owns ids, order and lifecycle; `own_call` reads one of the program's own calls, as its hook names it, as a command or a call of a `CallKind` on a subject (`calls::read` over the port's table), `None` (the default) for a port that reads none
pub struct Capabilities { pub steer: bool, pub queue: bool, pub follow_up: bool, pub fork: bool, pub own_approval_asks: bool, pub blocking_hook: bool, pub tools_list_changed: bool }   // from spike 7, reported by the adapter's own code; gated() is blocking_hook or own_approval_asks (asks its port answers from the hook)
pub struct LaunchPlan { pub cwd: PathBuf, pub folder: PathBuf, pub guidance: Guidance, pub skills: Vec<Skill>, pub route: Route, pub mcp: McpServer, pub hook: Option<Hook>, pub resume: Option<Resume> }  // hook is Some exactly when can().gated(); the program's own setup is read, never written; `folder` is the conversation's own, one Tend owns under `Install.data_dir`: whatever the program reads at launch as a file (an add-on, a plugin, a guidance file, the skills) is written there, and a launch may clear it first; whoever builds the plan keeps it apart from `cwd` (the person's worktree, which a launch writes nothing into) either way, and no folder from the data directory down to it is a symlink; a port, which cannot see the data directory, checks only what the plan itself shows
pub use tend_wire::next::Skill;   // C2's, as a scarf ships it (C5's `Scarf.skills`): a `SkillName` is one lowercase path segment, parsed where the plan is built, so a launch writes each skill only inside the conversation's folder
pub struct Route { pub program: ProgramName, pub credential: Credential, pub model: Option<ModelId>, pub effort: Option<Effort> }   // the routing ADR's route: what a launch and a switch carry, and what D6's ladders hold; no model or effort means the program's own; serde, so D11 and D6 keep it as it is, and a kept one with a field it does not name does not read
pub enum Credential { Home(CredentialName), Tag(CredentialName), Own }   // what a limit counts against, by its name on this machine, never a key; kept as `{"home": name}`, `{"tag": name}` or `"own"`; `CredentialName`, `Effort` and `WindowName` are ids
pub enum Resume { Continue(ResumeToken), Fork(ResumeToken) }   // Fork only when can().fork
pub enum ProgramEvent { Launched, Resumable(ResumeToken), TurnStarted, ItemOpened, TextDelta, ItemClosed, Usage, Compacting, CompactionFailed, SessionReset, ModelRefused, TurnEnded, Exited }   // Resumable: once the program names its conversation (settle with P1-P4 before D32's scenario is armed); Compacting: its context began compacting, and SessionReset follows once it is done, or CompactionFailed when it ended without starting the context over (failed or stopped); D5 holds words from Compacting until one of them or the turn's end (KI-2)
pub enum ItemKind { Message, Tool { tool: String }, Command { line: String }, Agent { name: String } }   // ItemOpened's kind; Agent: one of the program's own agents, open from its start to its report, which for a background agent comes after its turn ends, so D5 keeps that turn open
pub struct McpServer { pub command: PathBuf, pub args: Vec<String>, pub env: BTreeMap<String, String> }   // the helper inside the app bundle, by absolute path; the same for every program; env (the session's credential among it) goes in its environment, never its args, which `ps` shows every user
pub struct Hook { pub command: PathBuf, pub args: Vec<String>, pub env: BTreeMap<String, String> }        // the same helper, `hook` job; a blocking hook runs it before each of the program's commands, and a port for each of its program's own asks; no answer means blocked; env as the MCP server's
pub trait Running: Send { fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>>; fn events(&mut self) -> BoxStream<'_, ProgramEvent>; fn stop(&mut self) -> BoxFuture<'_, Interrupt>; }   // deliver resolves once the program has the words, or has refused them at once, never later on an answer the program sends only once its running step is done (D5 awaits it inline and takes no stop meanwhile); stop sends the interrupt on its first poll, before it waits on the program's answer, so a stop polled once and dropped has still been sent (D5 sends one so when its grace runs out), and answers as the program's own acknowledgement says, never on the write, with no timer of its own: Claude Code's control_response, Pi's response to abort, Codex's turn/interrupt answer, an ACP program's session/prompt answered cancelled
pub enum DeliveryFault { Busy, Unsupported(Mode), Refused(String), Gone }   // why words were not taken: a prompt mid-turn, sent again once the turn ends; a mode the program lacks; the program refused them at once for a reason of its own (no model, a request it cannot read), and no turn follows; the program has ended
pub enum Interrupt { Accepted, NothingRunning, Refused(String) }   // what a stop did: the turn is interrupted and ends with TurnEnded; no turn was running; the program would not, and the turn runs on
pub struct Launched { pub guidance: String, pub tools_at: String, pub mcp: McpServer, pub hook: Option<Hook> }   // ProgramEvent::Launched, every launch's first event: the launch as the program received it; the contract reads every launch clause from it
pub enum ModelRefusal { Spent { window: WindowName, resets: Option<At> }, SpendLimit, RateLimited { resets: Option<At> }, Overloaded, ServerError, SignedOut, ContentRefused }   // ProgramEvent::ModelRefused: what the provider reported; D6 marks (credential, window) and retries from it, and maps it to C2's LandingReason for the landing record
pub trait TurnEvents: Send + Sync { fn subscribe(&self) -> BoxStream<'static, (SessionId, TurnEvent)>; fn switch(&self, s: &SessionId, to: Route) -> BoxFuture<'_, Result<(), Refusal>>;
                                    fn stop(&self, s: &SessionId, by: Hand) -> BoxFuture<'_, Result<(), Refusal>>; }   // D5 fills it; switch lands between turns and answers once it has landed (after `Switched`) or was refused, so one asked mid-turn answers only after that turn ends, and whoever reads the events awaits it apart from them; stop interrupts the running turn and answers once the interrupt is sent, never waiting for the turn to end (the gate stops a turn from inside one of its calls)
pub enum TurnEvent { Started, Ended, PersonSaid, Stalled { silent_for: Duration }, Working, Compacting, Switched(Route), Stopped(Hand), Resumable(ResumeToken), ModelRefused(ModelRefusal) }   // a stall lasts until Working (its program spoke again) or Ended; Resumable: each time the program names its conversation, which D11 keeps for a revive (the latest counts); ModelRefused: each time the program reports one, which D11 hands D6
pub mod contract { pub async fn program(p: &dyn Program, on: [Route; 2], w: &World); pub fn translation(p: &dyn Program, recording: &Recording); }   // program: on two routes the install under test has, in a folder it makes through `w.files`, a plan carrying a skill whose launch writes nothing into the working folder
pub mod record { pub struct Recorder; /* keep(Traffic::Sent | Traffic::Received) on both lanes of a real-lane run; writes scenario fixtures stamped with program, version, date and checksum */
                 pub struct Tap; /* the processes a real-lane run hands its port (C3's Processes over the real ones): traffic() is each line a program started with pipes was sent and printed, in the order it passed */ }   // the run keeps the port's traffic from its Tap and its events; D5's manual lane fills each recording's transcript from its events, since no port may depend on D5
```

- `crates/tend-programs` · depends on C2, C3
- Owner: K1 · reviewed by K5
- Adapters and fakes: `FakeProgram` (scripted events, records deliveries, writes the guidance it reads into its plan's launch folder at each launch, reaches tools only through the MCP server in its plan, runs its own commands only past the hook in its plan), `FakeTurnEvents`. The contract suite fails an adapter that offers tools any other way; for a program whose capabilities declare a blocking hook, it fails one that lets a command run without the hook's answer or runs one when the hook can't reach the gate; for one gated by its own asks, it checks that the launch carries the plan's hook; for one that declares neither, it checks that the launch carries no hook and the session reads as ungated. Event replay fixtures come only from `record::Recorder` in a real-lane run; a hand-edited fixture fails its checksum test.
- Ports: `packages/tend/src/programs/*.ts`, `D/conversations/transport-client.ts` · rows port-skills, fix-mcp (guidance through one seam), fix-carried (never change a program's setup), dec-gate-asks
- Must keep: Each adapter's launch guidance names where that program's MCP client puts the helper's tools, read from the program's own setup, never hard-coded; Pi's code-mode tool is Brian's setup, not core (f146f7ca7, UPK-232).
- Must keep: Every adapter's launch carries Tend's guidance where its model reads it (Pi through an appended system prompt file); `files.give` names its trigger: whenever you would point the person at a path on your machine, give the file instead (UPK-195).
- Must keep: Recorded scenarios per program, shared by every program port: approval allow and deny, compaction, fork, resume, steer, stop mid-turn, subagent, question, auth failure, a tool list that changes mid-conversation. Each scenario keeps both directions of the program's traffic as recorded lanes; an accepted difference between programs is listed with its reason, and the recorder redacts on re-record.
- Must keep: A port only translates its program's traffic into semantic events (turn opened, item opened and closed, text delta, usage, session reset); it never mints ids, orders, dedupes or tracks turn and item lifecycle. D5's one assembler does that for every program.
- Must keep: Capabilities (fork, steer mode, who enforces approvals, a blocking hook) are reported by the code that implements them, the adapter's answer to the one program interface; no program declares abilities for a port to narrow to (Brian, 2026-11-05: "There are no abilities, just a general program interface and adapters."), and nothing sends a program a request its port did not advertise.
- Must keep: The contract runs on the two routes its caller names, in a folder it makes through the world and removes after, so P1-P4 run it unchanged against a real install; it makes up no model, credential or folder.
- Must keep: A launch and a switch carry the whole route (program, credential by name, model, effort), so a move that keeps the model on another credential is a switch (UPK-201, UPK-221).
- Must keep: A model refusal says what its provider reported: a spent window by name with its reset, a spend limit, a rate limit with its reset, an overload, a server error, a signed-out credential or refused content; D6 marks and retries from it (UPK-202).
- Must keep: Each recorded scenario keeps its expected events and its expected transcript beside its two lanes; the `Recorder` writes all three, and the replay tests in P1-P4 and D5 compare against them.
- Test: Contract: the guidance names the tools' place as the program's own setup reports it, for every adapter (f146f7ca7, UPK-232).
- Test: Contract: each adapter's delivered launch carries every guidance item, including the `files.give` trigger (UPK-195).
- Test: Contract: a launch carries the same MCP server whatever model or provider the session runs on, and a relaunch after a first turn that never started carries it again (devbox reports 133, 137).
- Test: The recorded-scenario format round-trips: a fixture scenario written by the recorder reads back lane for lane, and a listed difference names its program and reason.
- Must not migrate: KI-F: guidance only in MCP server instructions; the carry rewiring Pi's and Claude Code's setup; a tool path or transport particular to one program; more than one hook per program

#### C7 `machine-ports` · core · M · wave 0b

The repository port (full clones, worktrees, every push: archive refs and branches, and every squash) and the pipe port a machine is reached through (the lanes its link runs over, and the one-shot scripts D16's machine work runs in its shell), with fakes and contract suites.

```rust
pub trait Repo: Send + Sync { fn ensure(&self, r: &Remote) -> BoxFuture<'_, Result<RepoDir, RepoFault>>; fn add_worktree(&self, d: &RepoDir, b: &Branch, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>>;
    fn clones(&self) -> BoxFuture<'_, Result<Vec<(Remote, RepoDir)>, RepoFault>>;   // every clone on this machine with its remote, read without reaching any remote
    fn worktrees(&self, d: &RepoDir) -> BoxFuture<'_, Result<Vec<(PathBuf, Branch)>, RepoFault>>; fn remove_worktree(&self, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>>;   // a worktree with changes no commit holds stays, refused `Dirty`
    fn unpushed(&self, at: &Path) -> BoxFuture<'_, Result<Vec<CommitId>, RepoFault>>;   // what no ref of the remote holds, newest first, read after a fetch: a remote it cannot reach is `Unreachable`, never answered from the refs fetched before
    fn push(&self, at: &Path, p: &Push) -> BoxFuture<'_, Result<(), RepoFault>>;   // archive refs (D15) and branches (T13 through Cx::push); a ref that already holds the head is done, lease or none, so a push repeated once it landed answers as it did
    fn squash(&self, at: &Path, base: &Branch, message: &str) -> BoxFuture<'_, Result<CommitId, RepoFault>>; }   // the branch as one commit on where it left `base` (as the clone last fetched it), holding its head's tree, under `message`, authored and committed as its head's author, answering that commit; uncommitted changes stay as they were; `Refused`, changing nothing, with no commits since or a base the clone lacks (T13 through Cx::squash)
pub trait Pipe: Send + Sync { fn open(&self, m: &MachineId, lane: Lane) -> BoxFuture<'_, Result<Channel, LinkFault>>;
    fn run(&self, m: &MachineId, script: Bytes) -> BoxFuture<'_, Result<Output, LinkFault>>; }   // `script` run once in m's shell, `sh` reading it on its standard input, answered with how it ended and what it printed, a script that fails among them; a run whose connection drops before its answer is `Unreachable` and may have run; signed out is `SignedOut` from the adapter, never text
pub enum Lane { Control, Streams, Bulk }
pub enum LinkFault { SignedOut, Unreachable, Refused(String) }
pub struct Channel { pub incoming: BoxStream<'static, Bytes>, pub outgoing: Box<dyn Outgoing> }   // incoming ends only when its connection drops or the other end lets go, after everything that end sent
pub type FarEnds = BoxStream<'static, (Lane, Channel)>;   // how a machine receives the channels opened to it: each adapter delivers them on the machine it reaches (FakePipe::serve, P7's ends), and D10's serve answers them
pub type Links = watch::Receiver<BTreeMap<MachineId, Arc<Link>>>;   // this daemon's D10 link to each machine it reaches, as they are now: D16 starts a machine's `Link` when it adds the machine and drops it when it removes one, through the sender R2 hands it; D26, D27, D16 and R2's forwarding read the one they need, so none depends on D16
pub trait Outgoing: Send { fn send(&mut self, bytes: Bytes) -> BoxFuture<'_, Result<(), LinkFault>>; }   // whole, and after everything sent before; dropping it, alone or with its channel, is letting go: the other end's incoming ends, and this end's still hears the other until it lets go too
pub struct Remote(String);       // parsed: no empty address, no whitespace or control characters, no leading `-`
pub struct RepoDir(pub PathBuf); // where a remote's clone lives on this machine
pub enum RepoFault { Unreachable(String), Missing(PathBuf), Taken { branch: Branch, at: PathBuf }, Rejected { to: RefName, why: String }, Dirty(PathBuf), Refused(String) }   // Unreachable even when a clone exists
pub mod contract { pub async fn repo(r: &dyn Repo, bench: &dyn Bench, w: &World); pub async fn pipe(p: &dyn Pipe, echo: &MachineId, w: &World, pass: impl AsyncFn(Duration)); pub async fn shell(p: &dyn Pipe, sh: &MachineId, w: &World); pub const SCRIPT: &str; }   // `echo`: a machine whose far end sends back every byte and lets go once what it hears ends; `pass` lets time pass on `w`, as C3's `contract::time` takes it; `sh`: a machine whose shell is `sh`, which `shell` runs `SCRIPT` on (a line on each stream, then its own failure)
pub trait Bench: Send + Sync { fn remote(&self) -> Remote; fn base(&self) -> PathBuf; fn touch(&self, at: &Path); fn commit<'a>(&'a self, at: &'a Path) -> BoxFuture<'a, CommitId>; fn advance<'a>(&'a self, branch: &'a Branch) -> BoxFuture<'a, CommitId>;
    fn cut(&self); fn mend(&self); }   // contract::Bench: changes and commits are made by agents and other pushers, never by the port; `cut` makes the remote unreachable from this machine until `mend`
```

- `crates/tend-repo, crates/tend-link (port half)` · depends on C3
- Owner: K1 · reviewed by K7
- Adapters and fakes: `FakeRepo` (in-memory branches and worktrees; `touch` a worktree, `cut` and `mend` a remote; its commits carry no message or author, which P6's own tests read), `FakePipe` (in-process duplex with injectable stalls and drops; an end that lets go ends the other's incoming behind whatever a stall holds; `serve(m)` hands out `m`'s `FarEnds`; `shell(m, sh)` answers each script run on `m`, served or not; `refuse(m, fault)` refuses runs as it refuses opens).
- Ports: `lib/workspace-checkout.ts`, `D/machines/machine-ssh.ts:347-486` · rows rebuild-worktrees, rebuild-link, port-ssh (running a command)
- Must not migrate: KI-6: liveness from a slow request

#### C8 `view-contract` · core · S · wave 0b

The app's internal contract: the subject, the filled board, the resolved face values, the five shipped templates as a fixture, and one stub component file per catalog entry and per own region so app agents each own one file.

```rust
pub enum Subject { Home, Garden(GardenId), Agent(SessionId), CodeTendy(TendyId), Settings }
pub struct Filled { pub template: Template, pub views: Vec<(RegionId, Shown)> }
pub enum Shown { View(View), Own(Own) }   // a region shows a catalog entry (drawn by a station, an agent or fill) or one of the app's own regions
pub enum Own { Standup, Gardens, CodeTendies, Asks(Option<Asker>), Roster(GardenId), Header(SessionId), Log(TendyId), Section(SettingsSection) }   // a region the app draws with its own component from the data, for what fill resolved it to: A8's stand-up, garden cards, code Tendies and roster, A9's asks (one asker's, every asker's when none), A12's header and Code Tendy log, A20's and A21's Settings sections
pub struct Resolved { pub dot: Dot, pub pose: Pose, pub word: String }
pub struct Data { pub gardens: Vec<Garden>, pub scarves: Vec<ScarfInfo>, pub agents: Vec<Agent>, pub home_tendy: Option<SessionId>, pub code_tendies: Vec<CodeTendy>, pub asks: Vec<Ask>, pub drawn: Vec<Drawn>, pub pages: Vec<DrawnPage>, pub threads: Vec<Thread> }   // what the app holds from the daemon, as fill reads it; home_tendy is one of `agents`, whose conversation Home's chat region shows (none while Home has no Tendy); A2's owner confirms or changes these fields through the contract lane before building fill
pub struct Agent { pub session: SessionId, pub callsign: String, pub scarf: ScarfId, pub garden: Option<GardenId>, pub state: WorkState, pub gated: bool }   pub struct Drawn { pub session: SessionId, pub region: RegionId, pub view: View }   // gated: false when the session's program has no blocking hook (F8, C6's `Capabilities`), so its own commands run unjudged and its roster row says it runs ungated (A8)
pub struct DrawnPage { pub session: SessionId, pub page: PageId, pub body: PageBody }   // each page a session drew, which D21 serves: the page entry naming its session and id shows its body (A14), HTML in a sandboxed frame, markdown as prose; `PageBody` is C2's, the body a page fill carries, re-exported here
pub use tend_wire::next::{Thread, Reply, Mark, Point, Rect};   // C2's, the comment threads D31 serves, re-exported for `Data.threads`
pub fn fill(subject: &Subject, template: &Template, data: &Data, now: At) -> Filled;   // signature only; A2 builds it; an agent's header and each Settings section resolve to `Own::Header` and `Own::Section`; `now` is the wall time the data's own times (`answer_by`, `since`) are read against
#[component] pub fn Show(view: View) -> Element;                                         // match with one arm per entry; each arm calls a stub in its own file
#[component] pub fn ShowOwn(own: Own) -> Element;                                        // match with one arm per own region; each arm calls a stub (`ShowGardens`, `ShowAsks { asker }`, …) in the file its owner's card names; its root carries `data-own` naming the region, as an entry's carries `data-view`
// An entry or own region reads the app's live data from `Signal<Data>`, the open board's path from A2's `Signal<BoardPath>`, A11's `ComposerPorts`, the app's wall clock as C3's `Arc<dyn Clock>`, and the daemon's verbs behind A9's answers, A15's presses, A12's header and A13's desk (`Rc<dyn Answers>`, `Rc<dyn Actions>`, `Rc<dyn SessionVerbs>`, `Rc<dyn DeskFiles>`), a conversation's rows (`Rc<dyn Transcripts>`, read every second), A11's start (`Rc<dyn Starts>`) and Settings' reads and writes (`Rc<dyn SettingsReads>`, `Rc<dyn SettingWrites>`), which the app root (R1) provides as Dioxus context and the catalog test provides too (`use_context`, so tend-app depends on tend-view):
// a face finds its session in `Data.agents` (state through A2's `resolve`, callsign, scarf) and its scarf in `Data.scarves` (slot, name); an `Opens` press opens its board on the path; the conversation entry mounts A11's `Composer`; a time-left bar and Undo read the wall clock
```

- `crates/tend-view (types), tend-app/src/catalog/ stubs, fixtures/templates.json` · depends on C2 · old app slice 2
- Owner: K1 · reviewed by K2
- Adapters and fakes: `fixtures/templates.json` (Home locked) and `Data::fixture()`; these are the fakes app modules render against.
- Ports: `backlog/rust-rewrite/gardens-build-plan.md` §1 type sketch · rows dec-views
- Must keep: The five shipped templates' ids are what D14 serves and A2's `Templates::for_subject` opens: `home` for Home, `garden` for a garden, `agent` for an agent, `code-tendy` for a code Tendy, `settings` for Settings; only `home` is locked.

#### C9 `acceptance` · core · L · wave 0b

The Rust daemon's finish line. One named Rust scenario per known-issues group that spans modules, written by the contract owners from each group's invariant before wave 1; the known-issues text is the oracle, never today's Bun `tests/acceptance`, which drives stations and cannot run against Rust. Each scenario names the modules it needs and is armed once R2 wires them: an armed scenario must pass, and an unarmed one prints the module it waits on, so none is ever `#[ignore]`d. The integrator runs it continuously against R2 built on `World::fake()`, `FakeProgram`, `FakePipe` and `FakeRepo`. It also owns the C2 round trip (the Rust daemon's served output decoded against C2's fixtures) and the one real-process lane: the blue-green handover between two daemon binaries.

```rust
pub struct Scenario { pub name: &'static str, pub groups: &'static [KiGroup], pub needs: &'static [ModuleId], pub run: for<'d, 'h> fn(&'d mut Daemons<'h>) -> BoxFuture<'d, ()> }
pub trait Harness: Sync { fn compose(&self, w: World, install: Install, fakes: Fakes) -> BoxFuture<'_, DaemonHandle>; }   // src/harness.rs calls R2's compose; the integrator writes that one file
pub struct Fakes { pub machine: MachineId, pub program: Arc<FakeProgram>, pub pipe: FakePipe, pub repo: FakeRepo }   // what one daemon is composed on; daemons composed together share the pipe and the repository
pub struct DaemonHandle(pub Box<dyn Any + Send>);   // whatever keeps a composed daemon running; dropping it stops that daemon
pub struct Daemons<'h>; impl Daemons<'_> { pub fn one(h: &dyn Harness) -> Daemons<'_>; pub fn two(h: &dyn Harness) -> Daemons<'_>; pub fn client(&self, at: usize) -> Client;   // keeps the harness that composed it
                                   pub fn program(&self, at: usize) -> &FakeProgram; pub fn pipe(&self) -> &FakePipe; pub fn repo(&self) -> &FakeRepo; pub fn clock(&self) -> &ManualClock;   // every session daemon `at` launches runs on its one program, so no launch has to name its session
                                   pub fn machine(&self, at: usize) -> &MachineId; pub fn world(&self, at: usize) -> &FakeWorld; }   // a scenario cuts a machine's link by its id and reads its live processes
pub fn waits_on(needs: &[ModuleId], wired: &[ModuleId]) -> Vec<ModuleId>;   pub fn check(scenario: &Scenario, daemons: fn(&dyn Harness) -> Daemons<'_>);   pub fn check_lane(name: &str, needs: &[ModuleId]);
pub fn arm(scenario: &Scenario, daemons: fn(&dyn Harness) -> Daemons<'_>, h: Option<&dyn Harness>, wired: &[ModuleId]);   // check with the harness and the wired modules given
pub mod steps { pub async fn hand_over(d: &mut Daemons<'_>, at: usize); }   // a newcomer composed through the same harness on daemon `at`'s machine and Install, so the two contest one writer and one socket; the old daemon runs until the newcomer's compose is done
pub mod harness { pub const WIRED: &[ModuleId]; pub fn harness() -> Option<Box<dyn Harness>>; }   // the integrator's one file: the modules R2 wires so far, and R2's compose once tend-daemon exports it
cargo test -p acceptance                            // armed scenarios must pass; unarmed ones name the module they wait on
cargo test -p acceptance --features real-process    // the handover lane: two daemon binaries on one temp Install
```

- `tests/acceptance` · depends on C1, C2, C3, C5, C6, C7
- Owner: K1 · reviewed by K8
- Adapters and fakes: Its own fakes are C3, C6 and C7's. The scenarios drive the daemon only through the wire (C1, C2) and the fakes' scripts, never a module's insides. Written in step 0b after C5, C6 and C7, by the same owners.
- Ports: `backlog/rust-rewrite/known-issues.md` (the oracle); today's Bun `tests/acceptance` is replaced as the finish line, not ported · rows rebuild-core (blue-green), dec-updater (install handover)
- Test: `stop_during_mail_delivery` (groups 1, 2; D5, D26): a Stop pressed while mail is mid-delivery stops the turn the mail started; the mail is held, never delivered twice, and the sender hears once.
- Test: `ask_answered_from_home_across_two_daemons` (groups 6, 26; D27, D10, through the wire A9 calls): an ask raised on the devbox daemon is answered from Home on the Mac daemon over `FakePipe`; the answer lands once across a dropped and redialled link, with its answered-by stamp.
- Test: `end_frees_everything` (group 24; D11, D15, D21, D29): `end` removes the worktree (unpushed commits archived first), kills the process group, drops the board fills and the given files in one pass; nothing is left for a sweep.
- Test: `cancel_table` (group 7, group D): one table over every hook kind (rule pass, health run, action, judge, core call, forwarded call, isolate run, monitor check), each cancelled mid-flight, each ends within the grace and writes nothing after.
- Test: `handover_mid_turn` (group 8; D32, D34, D5, D8): a handover during a turn, as D34 and D32 have it (every handover restarts every agent): the new daemon relaunches the session once on its own conversation (`Resume::Continue`), the turn carries on, and the cut-off work logs one warning, never an error. A helper MCP session that survives the swap is the real-process lane's.
- Test: `c2_round_trip`: every shape the Rust daemon serves decodes against C2's fixtures, and every C2 fixture is served by some procedure or stream (the update hold's lines by D2's update hold, once D34 fills it).
- Test: Real-process lane `handover_two_binaries`: two daemon binaries on one temp `Install`, the newcomer taking the old one's own socket and writer; a helper MCP session that survives the swap; a newcomer that fails health while the old daemon keeps the socket; after a passing handover every session revives.
- Test: `tools_follow_a_move` (group 4; D11, D19, D2): a session moved while a call is in flight is judged against the station that now holds it, its next tool list is the new station's, and it is never left with only the base tools. Unarmed until D19 lands.
- Test: `long_text_travels` (group 9; D26, D5, D27): a 1 MB mail, brief and answer each arrive as an attachment with a preview; none is refused for length. Unarmed until D27 lands.
- Test: `mail_to_a_session_that_is_not_there` (group A; D26, D11, D7): a removed id and a truncated id are each mailed 50 times; the removed one is refused `Gone`, the truncated one `Unknown` with the closest live sessions, and each is one log group with a count of 50. Unarmed until D26 lands.
- Test: `tracer` (the tracer bullet; D2, D3, D5, D8, R2): a session the person spawns over the wire takes their words, its program's rows come back through `sessions.transcript`, and one tool call made as that session, on the socket and credential its launch hands the helper, is admitted, judged, run and answered.
- Test: `revive_and_move_through_delivery` (group C; D32, D5, D11): a waiting conversation moved to an agent mid-turn hears nothing while the turn runs or when it ends: the move's words go once, first in the next real turn; a session revived without its launch inputs gets them written or is parked with its reason. Unarmed until D32 lands.
- Manual lane checklist: Until Brian records Codex: through the real D5 with Codex's recorded events, a tool-list change mid-turn lets the turn finish, then relaunches the session once on the same conversation, and its next turn lists the new tools (P3, KI spike 7).
- Must not migrate: A scenario ported from the Bun suite; a scenario `#[ignore]`d instead of waiting on its module; a scenario that reaches past the wire into a module

### App track

#### A1 `tokens` · core · S · wave 1

The kit's token layer copied with markers, `tailwindcss` from mise, the fonts, and the drift test.

```rust
cargo test -p tend-app tokens_match_kit   // fails naming the first token that differs
```

- `tend-app/tailwind.css, src/tokens_test.rs` · depends on nothing · old app slice 0
- Owner: K2 · reviewed by K3
- Adapters and fakes: Reads both sheets as text; no fake needed.
- Ports: `packages/kit/src/design-system.css` · rows port-appearance (system/light/dark)

#### A2 `view-model` · core · M · wave 1

`fill`, `Templates::for_subject`, `WorkState` to dot, pose and word, the roll-up cell to garden to Home, and the board path. Pure, clock injected.

```rust
impl Templates { pub fn for_subject(&self, s: &Subject) -> &Template; }
pub fn fill(subject: &Subject, template: &Template, data: &Data, now: At) -> Filled;
pub fn resolve(state: &WorkState) -> Resolved;  pub fn roll_up(cells: &[WorkState]) -> Attention;
pub struct BoardPath { .. } impl BoardPath { pub fn open(&mut self, s: Subject); pub fn rise(&mut self); pub fn go_back(&mut self, stands: impl Fn(&Subject) -> bool); pub fn go_forward(&mut self, stands: impl Fn(&Subject) -> bool); }
```

- `crates/tend-view` · depends on C2, C3, C8 · old app slice 1, 2
- Owner: K2 · reviewed by K3
- Adapters and fakes: Fixture templates and `Data` from C8; manual clock from C3.
- Ports: `kit/` state words, `renderer/shell/` navigation · rows dec-camera (breadcrumb, no zoom), dec-views
- Must keep: An agent's board shows its helpers, the agents standing in its own garden, once it has one, and a row opens that helper's board one step down the path; the board an agent's own garden opens on is that agent's (`Subject::of_garden`; README "Every view is a garden": "An agent's view is its own garden").

#### A3 `catalog` · core · M · wave 1

The `Show` match and the generic entries, one file each as C8 laid them out (`stack.rs`, `row.rs`, `card.rs`, ...): `Stack`, `Row`, `Card`, `Heading`, `Prose` (its markdown rendered by comrak), `Chip`, `List`, `Progress`, `Opens`, toasts, and the visible "can't show this" box.

```rust
#[component] pub fn Show(view: View) -> Element;   // unknown kind: the box, logged, never a blank board
```

- `tend-app/src/catalog/` · depends on C2, C8 · old app slice 1
- Owner: K2 · reviewed by K3
- Adapters and fakes: SSR render of JSON fixtures; the shared accessibility suite: axe in the WebKit lane over every `Show` arm, rendered from its fixture.
- Ports: `kit/overlays.tsx:791-941`, `kit/markdown-preview.tsx:194` · rows dec-views, dec-toasts, dec-markdown
- Must keep: Prose renders its markdown as the kit's preview does: raw HTML shows as text, a link opens only on a safe scheme, and an image shows its alt text, so a draw puts no markup, script or remote fetch on a board.
- Test: The shared accessibility suite: axe runs in the WebKit lane over every `Show` arm rendered from its fixture, and fails on any violation; a new arm without a fixture fails the suite.
- Must not migrate: KI-27: a page drawing its own primitive

#### A4 `board` · core · M · wave 1

The one renderer: grid areas from each region, a container query that stacks under 640 px, empty regions dropped, the top bar with breadcrumb, the one route component.

```rust
#[component] pub fn Board(board: Filled) -> Element;   #[component] pub fn TopBar(path: BoardPath, asks: u32, working: u32) -> Element;
```

- `tend-app/src/board/` · depends on C2, C8 · old app slice 2
- Owner: K2 · reviewed by K3, K4
- Adapters and fakes: Fixture `Filled` boards; WebKit at 1280 and 390 px.
- Ports: `kit/board.tsx` (replaced) · rows rebuild-canvas, dec-camera

#### A5 `face` · core · M · wave 1

Sprite atlases, one edition per scarf served by the sheet's route, generated keyframes, reduced motion, the state dot, the accessible name.

```rust
#[component] pub fn Face(callsign: String, scarf: String, edition: Edition, resolved: Resolved) -> Element;
```

- `tend-app/src/face/, assets/` · depends on C8 · old app slice 3
- Owner: K2 · reviewed by K3
- Adapters and fakes: Keyframe test against `manifest.json`; contrast pairs added to the kit's test first.
- Ports: kit `token-contrast.ts` · built by `build-editions.py` · rows (design D2, D3)

#### A6 `desktop-shell` · core · M · wave 2

Single instance keyed on `dev.tend`, window state in the Rust app's own data directory, close-to-hide, Dock reopen, external links, traffic lights on Dioxus/wry/tao; the supervision crate wired into the app, and the build-skew warning from the stream's `hello`.

```rust
pub async fn desktop_config(install: &Install, store: Arc<dyn Files>) -> dioxus::desktop::Config;   // the saved frame is read through the async `Files`
pub async fn connect(sup: &Supervisor, install: &Install, files: &dyn Files, build: BuildId) -> Result<(Client, BoardStream), Unreached>;   // the checked stream, its first board in `latest()`; the credential at `install.app_credential()`
pub enum Unreached { Down(SuperviseFault), Credential(io::Error), Stream(ClientError), NoHello, Skew { app: BuildId, daemon: BuildId } }
```

- `tend-app/src/desktop/{shell,daemon}.rs` · depends on N1, C1, C3 · old app slice 0, 15
- Owner: K2 · reviewed by K4, K9
- Adapters and fakes: Fake `Files` and a temp-dir `Install` from C3; fake supervisor; a skewed build id shows the warning.
- Ports: `native/tend-shell/src/desktop/mod.rs`, `apps/desktop/src/tauri-client.ts:46` · rows dec-desktop, port-skew, dec-supervision
- Manual lane checklist: Dock click on a hidden window reopens it; ⌘Q quits while ⌘W hides; a second launch focuses the first instance; traffic lights stay aligned at 100%, 125% and ⌘-zoomed text; an external link opens in the browser.

#### A24 `windows` · core · M · wave 3

Tabs, splits and windows, and every window equally powerful. A window holds tabs; a tab holds a split tree of panes; each pane shows one board (Home, a garden, an agent's board with its chat region). Opening a board replaces the pane, or opens it as a new split, tab or window. Any tab, split or pane can be dragged to another window, into a new window, or back; no window is a lesser "detached" kind. Each window's tabs and splits are saved in the Rust app's own data directory and restored at launch. The phone shows one pane at a time, with tabs as the switcher.

```rust
pub struct Layout { pub windows: Vec<WindowLayout> }   pub struct WindowLayout { pub tabs: Vec<Tab>, pub active: usize }   pub enum Split { Pane(BoardPath), Row(Vec<(Split, f32)>), Column(Vec<(Split, f32)>) }
#[component] pub fn Window(id: WindowId) -> Element;   pub fn move_to(layout: &mut Layout, what: Piece, to: Target);
```

- `tend-app/src/windows/` · depends on A4, A6 · old app slice 15
- Owner: K2 · reviewed by K4
- Adapters and fakes: Pure layout tests for open, split, close and move between windows; fake `Files` for save and restore; WebKit at 1280 px with two windows and a split.
- Ports: `renderer/shell/PaneTree.tsx:224`, `kit/panes.tsx:14`, `renderer/app/DetachedBoardWindow.tsx:75` (rebuilt so every window is equal) · rows rebuild-windows
- Manual lane checklist: Drag a tab to a second window and back; drag a split pane out into a new window; quit and relaunch with two windows, three tabs and a split, and every window, tab and split comes back where it was.
- Must not migrate: A detached window that can hold only one tab; the tab strip snapping back to the active tab while scrolled (report 50)
- Must keep: A pane showing a board looks at it (`boards.look`), renewed every 10 s while it shows it; a board it stops showing is let lapse, as another pane may still show it.
- On screen (R1, `desktop/open_windows.rs`): every layout window is a dioxus window drawn by the same root with its own daemon hold, as each TS window ran its own client; the layout and the dragged piece are shared through a `watch` channel; a window opens 120 points beside its opener at 960×720 (`besideThisWindow`); its close button drops it from the layout, quitting drops nothing; the palette's "New window" opens one on Home. Left: a window's frame is not kept; the launched window hides (A6) rather than closes when the layout drops it.

#### A8 `home-regions` · core · M · wave 2

Home's garden cards, the code Tendies card, the stand-up, "N working", the health region (the daemon's build, link states and log groups from D7, which `tend diagnose` used to print); the Garden template's roster and notes. Stations stand in for gardens (build plan D8) and draw no colour.

```rust
#[component] pub fn GardenCard(card: GardenCardView) -> Element;   #[component] pub fn CodeTendies(rows: Vec<TendyRow>) -> Element;   #[component] pub fn Health(h: HealthView) -> Element;
```

- `tend-app/src/catalog/{garden_card,code_tendies,standup,health}.rs` · depends on A2, A3, A4, A5 · old app slice 4
- Owner: K3 · reviewed by K2, K7, K8
- Adapters and fakes: Fixture data from C8.
- Ports: `renderer/shell/new-station-request.ts:59` (replaced), `apps/cli/src/cli.ts` (`diagnose`) · rows drop-new-station, dec-spend (no cost shown)
- Must keep: A Tendy whose program has no blocking hook shows "runs ungated" on its roster row (ruling A, F8).
- Must keep: A garden's own code Tendy goes by the garden it tends on Home's Code Tendies, its rules beside it (`design/system/14-code-tendy#code-row`).
- Must keep: A garden's Gardens region shows a card per garden made just inside it, its faces the agents its Scarves region names (`Data::agents_in`, one source for both), and New garden only on Home's, where the person makes one (`design/system/13-gardens#gardens-inside`).
- Must not migrate: A diagnose command

#### A9 `asks` · core · L · wave 2

`AskCard`, `TimeLeft`, the agent's asks region, Home's asks region, optimistic answers with rollback, Undo, secret fields, Read the whole ask, withdrawn or gone askers, the new-ask notice.

```rust
#[component] pub fn AskCard(ask: AskView, on_answer: EventHandler<Answer>) -> Element;   #[component] pub fn AsksRegion(asker: Option<Asker>) -> Element;   // the asks of the asker fill resolved the region to (C8's `Own::Asks`), every asker's on Home
```

- `tend-app/src/catalog/{ask,time_left,asks_region}.rs` · depends on A2, A3, A4, C1 · old app slice 5
- Owner: K3 · reviewed by K2, K6
- Adapters and fakes: Wire fixtures per ask shape; a daemon test against the isolated TS daemon.
- Ports: `renderer/shell/QuestionsPage.tsx:218`, `renderer/shell/AskNotices.tsx:28`, `kit/secret-field.tsx:44`, `apps/desktop/src/adapters/ask-notifier.ts:5` · rows dec-asks, port-answer, port-askopen, port-secret, fix-open-asks, fix-withdraw-ask, fix-ask-notices, dec-answer-by, dec-undo, dec-gate-asks
- Must keep: An answer goes in one press, on a board as on the Questions page, never drafted for a board's Send with its comments (277a7f43a, UPK-291); sign-in and secret answers send at once and are never written down (85ffed537, UPK-217).
- Must keep: A secret ask that names its sign-in page shows the field and a link to the page beside it, with the page's host, pressed again if it did not open (R-250).
- Must keep: A secret or sign-in ask from the wire answers in its own field (650eae4b66): the card's field is the ask's `AskField`, never re-derived.
- Must keep: A sign-in page opens only as an absolute https address (`sign_in_host`, read by the `url` parser, which also gives the host it shows); any other draws no link.
- Must not migrate: KI-26 (UPK-132): swapping the surface to `failed` on a read error; KI-20 per-surface notices

#### A10 `transcript` · core · M · wave 2

Chat rows: tool output, thinking, compaction, subagent cards, said markers, mail rows, refusal cards.

```rust
#[component] pub fn Rows(session: SessionId, rows: Vec<RowView>) -> Element;
```

- `tend-app/src/catalog/conversation/rows.rs` · depends on A3, A4, C1 · old app slice 6
- Owner: K3 · reviewed by K2, K6
- Adapters and fakes: Transcript fixtures from C1.
- Ports: `renderer/sessions/Transcript.tsx:282-474`, `kit/chat.tsx:125`, `kit/conversation.tsx` · rows fix-chat (rows), port-said
- Must keep: A usage limit's note names the account, the provider's reason and what Tend did, its time on the person's clock (eebe895740), worded as of when it was noted.

#### A11 `composer` · core · M · wave 2

The composer: `sessions.prompt` as the person's turn, Stop and Continue, steer and queue, withdraw and recall, attachments, drafts that survive a drop, slash commands, the program and model menu.

```rust
#[component] pub fn Composer(session: SessionId) -> Element;   pub fn draft_store(files: Arc<dyn Files>) -> Drafts;
pub trait Starts { fn start<'a>(&'a self, scarf: &'a ScarfId, garden: &'a GardenId, words: &'a str, on: Option<&'a str>) -> Call<'a, SessionId>; fn machines(&self) -> Call<'_, Vec<String>>; }   #[component] pub fn NewAgent() -> Element;   // the top bar's New agent: a scarf an agent can wear, the machine it starts on (this one unless the person picks a linked one) and its first message, drawn where R1 gives `Rc<dyn Starts>`
```

- `tend-app/src/catalog/conversation/composer.rs` · depends on A4, C1, C3 · old app slice 6
- Owner: K3 · reviewed by K2, K6
- Adapters and fakes: Fake client calls; fake `Files` for drafts.
- Ports: `renderer/chat/chat-draft.ts:3`, `chat-session.ts:140`, `sessions/stash.ts:21`, `composer-keys.ts:72`, `renderer/sessions/attachments.ts:4`, `kit/program-menu.tsx:223` · rows fix-chat, fix-drafts, port-attachments, port-slash, port-models (menu)
- Must keep: "Stopping…" clears on the stop's answer; "Still stopping…" shows if the turn outlives the grace (3733daa8e, UPK-220).
- Must keep: A new-agent draft is finished once its first message is delivered: the agent's board opens and the draft clears in one step; the next New press always starts a new agent; the draft never renders a started agent's conversation; an unsent draft reopens with its words (bac3089d0, UPK-216).
- Must not migrate: KI-1: a Stop latch in the client; KI-26 lost drafts

#### A12 `agent-header` · core · M · wave 2

The Agent header (state, Revive, Rest, Restart now, Rename, downloads) and the Code Tendy template's state, log and buttons regions.

```rust
#[component] pub fn Header(h: HeaderView) -> Element;   #[component] pub fn TendyLog(rows: Vec<LogRow>) -> Element;
```

- `tend-app/src/catalog/{header,code_tendy}.rs` · depends on A3, A4, A5, C1 · old app slice 6, 7
- Owner: K3 · reviewed by K2, K7
- Adapters and fakes: Fixture code Tendy; daemon test presses a stand-in Pantry button.
- Ports: `C:613`, `C:737-817`, `renderer/sessions/downloads.tsx:104`, `renderer/shell/station-history-menu.tsx:29` · rows port-session-verbs, port-rename, port-downloads, port-callsigns, fix-lifecycle (presses), dec-history
- Must keep: End rises to the agent's garden, and the ended agent stays on no path; Revive asks for no words, and Restart now asks to carry on only what its rest cut off.
- Must keep: The header shows a pin with Unpin, or a Pin press listing the hosting machine's ladders (30f8dc18c, e20e1fd6c, UPK-218, UPK-219).
- Must keep: A menu row's label stays on one line, cut with an ellipsis, its whole words its tip (R-247).

#### A13 `desk` · core · M · wave 2

The desk region: file tree, one open file in CodeMirror, the reveal chip.

```rust
#[component] pub fn Desk(session: SessionId) -> Element;
```

- `tend-app/src/catalog/desk.rs` · depends on A4, C1 · old app slice 9
- Owner: K3 · reviewed by K2, K7
- Adapters and fakes: Fixture `sessions.desk` answers.
- Ports: `kit/desk.tsx:73`, `kit/desk-files.tsx:60`, `kit/file-editor.tsx:385` · rows port-desk
- Must keep: The open file is edited as a draft the person saves whole (`files.write`, Save or ⌘S) or discards; its chip says Saved, Unsaved changes or Saving…, and a refused save keeps the draft and says why (`kit/file-editor.tsx`).
- Must keep: The desk reads what its agent saved again as it changes (`code.held`), not once as it opens.

#### A14 `pages` · core · M · wave 2

A region filled with a sandboxed HTML page or markdown, Mermaid inside a page through merman, fitted to the region with no pan or zoom.

```rust
#[component] pub fn Page(page: PageView) -> Element;   // sandboxed; data-board-* anchors exposed for comments
```

- `tend-app/src/catalog/page.rs` · depends on A4, C2 · old app slice 10
- Owner: K2 · reviewed by K11
- Adapters and fakes: Fixture pages; WebKit fills the region at both widths.
- Ports: `renderer/boards/HtmlShape.tsx:168`, `page-bridge-script.ts`, `packages/boards/src/page-policy.ts`, `renderer/boards/MermaidShape.tsx:97`, `renderer/chat/DiffAnnotation.tsx:92` · rows fix-pages, rebuild-mermaid, rebuild-diff-notes, rebuild-canvas
- Must not migrate: The SVG shape canvas, `board.patch` shape ops, the arrow router

#### A25 `workflow` · core · M · wave 2

The workflow region: the phases as columns, each node a Tendy face in its scarf's ring with its state, edges for hand-offs, ticket dependencies, PR reviews and fix rounds. A press on a node opens that Tendy's board, by the open rules of A24. Drawn only from `WorkflowView`; nothing on it is edited by hand.

```rust
#[component] pub fn Workflow(view: WorkflowView) -> Element;
```

- `tend-app/src/catalog/workflow.rs` · depends on A3, A4, A5 · old app slice 9
- Owner: K3 · reviewed by K2, K11
- Adapters and fakes: Fixture `WorkflowView`s from C8 at 1280 and 390 px; a node press yields the Tendy's board path.
- Ports: None: rebuilt · rows rebuild-workflows

#### A15 `plan-grid` · core · M · wave 2

`Grid`, `Note` and `Press` entries: a `role=grid` with roving tabindex, a sticky first column, what is drawn beside each column's label (the per-column Auto switch and scarf a plan draws there) and beside each row's header, the row press and ⋯ menu, and the stacked `StepTrack` under 640 px. It renders only what the grid carries and reads no plan setting.

```rust
#[component] pub fn Grid(grid: GridView) -> Element;
```

- `tend-app/src/catalog/grid.rs` · depends on A3, A5 · old app slice 12
- Owner: K3 · reviewed by K2, K12
- Adapters and fakes: Fixture plan grid draw.
- Ports: `stations/prs/region.tsx:42`, `prs/page.ts` (replaced) · rows dec-rail, fix-backlog (rows)
- Must keep: At about 740 px the first column keeps at least 12ch and its title truncates with an ellipsis; chips, tags and author shrink and drop whole before the title; column labels never wrap; the row press and ⋯ never run off the right edge; under 640 px the row stacks with an icon-only press and ⋯ (9f4ab043d, UPK-209).

#### A16 `updater` · core · M · wave 2

Updater glue on Dioxus: signing check, staged swap, hold until idle, version floor, install handover, over the update-core crate.

```rust
pub async fn run_updates(core: &UpdateCore, ui: UpdateUi) -> UpdateOutcome;
```

- `tend-app/src/desktop/updater.rs` · depends on N3, C1 · old app slice 14
- Owner: K4 · reviewed by K8
- Adapters and fakes: Fake feed and fake swap from N3. N3's `Hold` is filled from C1's `Client::update_hold`, the hold D34 keeps and D2 serves.
- Ports: `native/tend-shell/src/updater.rs:77`, `update_hold.rs:152` · rows dec-updater
- Manual lane checklist: On a real install: an update stages while an agent works and swaps only when idle; a refused signature leaves the running build; a build under the version floor refuses to start; the install handover keeps the daemon serving through the swap.
- Must keep: A staged build swaps only after the person's Install and restart (Settings › This Mac, as `05-forms-settings` draws it), and then only once the daemon holds idle; a press made before a build is ready installs nothing. A feed that cannot be read says so, never "up to date". R1 runs the loop only for a build whose channel (`TEND_UPDATE_FEED`, `TEND_UPDATE_KEY`) is compiled in and that runs from a `.app` bundle, and relaunches into the swapped bundle once this app has ended (`issues/05-updates-and-release.md`).

#### A18 `comments` · core · M · wave 3

Comments on page elements: pins, threads, resolve, drafts, the outbox, the Smart draw mark that rides on a comment, pins and marks that never cover each other.

```rust
#[component] pub fn Comments(region: RegionId, anchors: Vec<Anchor>) -> Element;   pub fn place(pins: &[Pin], bounds: &[Rect]) -> Vec<Placed>;
```

- `tend-app/src/catalog/comments/` · depends on A14, C1 · old app slice 10
- Owner: K2 · reviewed by K11
- Adapters and fakes: Fixture threads; fake outbox store.
- Ports: `packages/boards/src/board-comments.ts`, `renderer/boards/BoardComments.tsx`, `comment-outbox.ts`, `renderer/boards/pen.ts:369` (`recognizeSmartStroke`), `board-comment-layout.ts` · rows fix-comments, fix-board-overlap, drop-drawing-tools (Smart draw stays)
- Must keep: Send delivers every comment drafted on the board at once, one letter per recipient, and carries no answer (answers go in one press, A9; 277a7f43a, UPK-291); a failing recipient keeps its drafts (85ffed537, UPK-217).
- Must not migrate: Shape anchors; the other 10 drawing tools

#### A19 `palette` · core · M · wave 3

⌘K: search gardens, agents, code Tendies and asks, indexed from the roster, gardens and asks the app already streams; Enter opens the board; verbs and scarf actions; filters saved per board through D21; the keyboard map; a verb that files a report.

```rust
#[component] pub fn Palette(index: PaletteIndex) -> Element;   pub fn index(data: &Data) -> PaletteIndex;   pub fn keymap() -> &'static [Binding];
```

- `tend-app/src/palette/` · depends on A2, A4, C1 · old app slice 11
- Owner: K2 · reviewed by K11
- Adapters and fakes: Fixture `Data` from C8; fake `boards.saveFilter`.
- Ports: `renderer/shell/palette-index.ts:122`, `questions-filter.ts:13`, `keys.ts:40`, `kit/filters.ts:35` · rows dec-palette, dec-questions, port-keys, fix-filters, fix-report-press
- Must not migrate: KI-27: a filter per page; a daemon search feed
- Must keep: A code-only scarf a garden picks offers its start until its Tendy runs there; the app's start and a press on a code Tendy's board reach `tendies.start` and `tendies.press`.
- Must keep: A filter is kept by the daemon (`boards.saveFilter`) as its words and kinds, and read back (`boards.filter`) when ⌘K opens on that board.

#### A20 `settings-agents` · core · M · wave 3

Settings board and band; sections for programs and fallback, ladders, models per scarf, accounts, credentials and scarf secrets, per-scarf settings, appearance. Optimistic writes with rollback.

```rust
#[component] pub fn SettingsSection(section: SettingsSection) -> Element;   #[component] pub fn Setting(s: SettingView) -> Element;   // SettingsSection draws each section region fill resolves (C8's `Own::Section`), A21's three among them
```

- `tend-app/src/catalog/settings/{agents,models,accounts,secrets,appearance}.rs` · depends on A3, A4, C1 · old app slice 13
- Owner: K3 · reviewed by K2, K5, K11
- Adapters and fakes: Fixture per section; a daemon test per write.
- Ports: `renderer/shell/SettingsPage.tsx`, `AccountSettings.tsx:44`, `CredentialSettings.tsx:25`, `kit/provider-model-menu.tsx`, `kit/usage-limit.tsx:21` · rows fix-settings, port-models, port-accounts, fix-secrets, dec-models-scarf, dec-usage, port-appearance
- Must keep: Settings › Accounts lets a credential declare a daily reset per window (d711ea5a8, UPK-202).
- Must keep: Each ladder lists the scarves it serves; a scarf never names a ladder (ADR).
- Must keep: Settings › Models edits each scarf's fence beside the ladders, and shows any crossing with its fix (F9).
- Must keep: Settings › Accounts adds an account home for Claude Code, Codex or Pi, signs one signed out in through its program's own login, removes one, and says when a spent one is tried again (05895b88a, 8775a4dc3).
- Must not migrate: KI-28: a press with no daemon verb

#### A21 `settings-machines` · core · M · wave 3

Machines (link state, reload, restart, sync, sign in again), memory floor, updates (install, switch), the storage line and lifecycle timings.

```rust
#[component] pub fn Machines(m: Vec<MachineView>, linked: BTreeMap<String, String>) -> Element;   // `linked`: Home's `machines.linked`, which Add machine writes
```

- `tend-app/src/catalog/settings/{machines,updates,storage}.rs`, `tend-app/src/catalog/away.rs` · depends on A3, A4, C1, C2 · old app slice 13
- Must keep: A linked machine's row offers only the presses its link can take: Reload and Sync while its daemon runs, slow and busy among it, Reconnect and Restart once it is down or signed out, none while it updates; This Mac offers none.
- Must keep: A chat whose agent's machine is away wears its banner: reconnecting for the first two minutes with no press, since Tend redials already; unreachable past them, saying when it was last heard, with Reconnect; signed out, with Reconnect once the person has signed in; each says the draft is kept.
- Owner: K3 · reviewed by K2, K9
- Adapters and fakes: Fixture link states from C2.
- Ports: `renderer/shell/machine-recovery.tsx:56`, `renderer/shell/ArchivePage.tsx:8` (replaced) · rows port-host-presses, port-memory, fix-settings (updates), rebuild-machine-away, rebuild-archive-page, fix-gcloud
- Test: Add machine names a machine and the ssh host that reaches it and writes Home's `machines.linked` through the one settings write, keeping the machines already there; a name or host left empty is refused before sending, and the press is drawn only with the settings write bound.
- Must not migrate: "Reconnecting" as the only link word (Rebuild 5)

#### A22 `pairing` · core · M · wave 3

Pairing on Dioxus: QR display, scanner, relay, the device credential and rekey, the "Pair another phone" dialog.

```rust
pub async fn pair(w: &World, dial: Arc<dyn Dial>, scan: Arc<dyn Scanner>, name: &str) -> Result<Paired, PairRefusal>;   // the scan names the doors and fingerprint the line opens to; Paired holds that Line and the device credential the home minted
```

- `tend-app/src/pairing/` · depends on N2, A4 · old app slice 16
- Owner: K4 · reviewed by K2, K9
- Adapters and fakes: Fake scanner; fake relay from N2. The real scanner reads the phone's camera through the app's own webview (`getUserMedia`) and each frame with `quircs`: no native camera code.
- Ports: `native/tend-shell/src/mobile.rs:169`, `docs/mobile-connections.md` · rows port-pairing, fix-phone-line

#### A23 `phone` · core · M · wave 3

The phone runtime: dx iOS and Android builds under `dev.tend`, deep links that open a board path, the native edit menu, the same-version rule, a save path for downloads, signed IPA and APK with every install.

```rust
pub fn mobile_launch(line: Line, build: BuildId) -> LaunchConfig;
pub fn opened(link: &str) -> Option<BoardPath>;   // a deep link's board path, from Home with no board twice; None for a link it cannot read in full
```

- `tend-app/src/mobile/` · depends on N2, A4 · old app slice 16
- Owner: K4 · reviewed by K2, K9
- Adapters and fakes: Simulator check by hand; same-version refusal as a unit test.
- Ports: `native/tend-shell/src/mobile.rs:27`, `apps/mobile/web/src/PairedRoot.tsx:187`, `native-edit-menu.ts:30`, `docs/releases.md:247` · rows port-phone-version, port-phone-menu, port-phone-release, dec-deeplinks, port-downloads
- Manual lane checklist: iOS Simulator and an Android emulator: a deep link opens its board path; the native edit menu copies and pastes; a phone on another version is refused with the same-version line; a download saves; the signed IPA and APK from the install open and pair.

### Native crates

#### N1 `supervise` · core · M · wave 1

Daemon supervision, the LaunchAgent under the Rust app's own launchd label, rearm. Moved from `native/tend-shell`, trimmed, its tests kept.

```rust
pub struct Supervisor; impl Supervisor { pub fn new(install: Install, w: World) -> Self; pub async fn ensure(&self) -> Result<SocketPath, SuperviseFault>; pub fn health(&self) -> watch::Receiver<Health>; }
```

- `crates/tend-supervise` · depends on C3
- Owner: K4 · reviewed by K2, K9
- Adapters and fakes: Fake `Processes` and `Files` and a temp-dir `Install` from C3.
- Ports: `native/tend-shell/src/desktop/daemon.rs:443` · rows dec-supervision
- Must keep: The LaunchAgent's PATH, which every program the daemon launches finds programs on, is the person's login shell's PATH with the system folders after it; the system folders alone when no shell is named or it does not answer within 10 s (edf65d73f).
- Must not migrate: The TS app's LaunchAgent label

#### N2 `line` · core · M · wave 1

The phone's sealed line: seal, connection state, heartbeat, local proxy, uds bridge. Shares Rebuild 5's link state names.

```rust
pub struct Line; impl Line { pub async fn open(cfg: LineConfig, w: &World) -> Result<Line, LineFault>; pub fn state(&self) -> watch::Receiver<LinkState>; }
```

- `crates/tend-line` · depends on C2, C3
- Owner: K4 · reviewed by K9
- Adapters and fakes: In-process relay fake.
- Ports: `native/tend-shell/src/connection/{seal,state,line,proxy,trusted_app}.rs` · rows fix-phone-line, port-pairing
- Must keep: Only a refusal sealed by the home signs a line out: the home sends it sealed before it closes, and any unsealed close (whatever its code or words, since the relay can forge them) is a plain drop that reconnects; the words shown come only from the sealed refusal.

#### N3 `update-core` · core · M · wave 1

Updater core: the Rust app's own feed and fresh version line, signature, staged swap, hold until idle, version floor.

```rust
pub struct UpdateCore; impl UpdateCore { pub async fn check(&self) -> Option<Release>; pub async fn stage(&self, r: &Release) -> Result<Staged, UpdateFault>; pub async fn swap(&self, s: Staged, hold: &dyn Hold) -> SwapOutcome; }
```

- `crates/tend-update` · depends on C3
- Owner: K4 · reviewed by K8
- Adapters and fakes: Fake feed over C3 `Http`; temp-dir installs.
- Ports: `native/tend-shell/src/updater.rs:77`, `update_hold.rs:152` · rows dec-updater
- Must keep: The stager's read of the running build is a typed failure (connect, timeout, unanswered, status, decode, identity, no build) that the update line names; a refused prepare of the same build is retried at the next scheduled check, and the line says when (d697b7e3f, UPK-231).
- Must keep: A signature counts only for the release it names: the release tooling signs the version, floor, file name and digest in the signature's trusted comment, every one is read from there rather than the unsigned feed, and an update whose unpacked build's own version differs from the signed version is refused; no update installs a version at or below the one running.
- Must keep: The running build's version is read from the daemon's build id (`tend-daemon-<version>`), and an archived program is staged runnable (C3's `write_program`). The release tooling is `cargo xtask release`, which writes a release only into a local folder.
- Must not migrate: The TS app's feed and alpha numbers

### Adapters

#### P1 `pi` · core · M · wave 1

The pi adapter of `Program`: launch from the program's own setup, deliver in the modes it supports, its events, guidance rendered so the model sees it, skills written into the conversation's own folder, the helper (D8) named as its stdio MCP server by absolute path, and, when spike 7 finds the program has a blocking hook, its one hook adapter: the program's own commands wait on the helper's `hook` job and are blocked whenever the gate can't answer. Without a blocking hook the program runs ungated and its capabilities say so (ruling A). Tend's tools reach the program through the MCP server and nothing else.

```rust
pub fn program(w: World, homes: PathBuf) -> impl Program;   // passes tend_programs::contract::program
```

- `adapters/pi` · depends on C6
- Owner: K5 · reviewed by K6
- Adapters and fakes: Contract suite from C6 against a real install in a manual lane; event fixtures in the fast lane replay what C6's `Recorder` wrote in that lane, and the hand-back names the recording run.
- Ports: `packages/tend/src/programs/pi.ts` · rows port-skills, fix-mcp, fix-carried, dec-gate-asks, port-models (launch)
- Must keep: LiteLLM's budget 429 decodes as a spent window, any other 429 as `rate_limited`, a 401 or an expired key as `signed_out` (d711ea5a8, UPK-202).
- Must keep: A provider's 5xx, a dropped connection and a gateway's missing model-group 404 decode as `server_error`, so D6 asks the turn again (de8cf9418f, R-481).
- Must keep: Pi's commands are held by a small Pi extension the launch loads by absolute path: on every `tool_call` it runs the helper's `hook` job and throws on a refusal, on any failure and on its own timer, since Pi waits on a handler without one. The extension carries no tools (spike 7).
- Must keep: The program's hook skips calls to Tend's own MCP tools (its matcher or add-on names them), since D3 already admits and judges those; nothing is judged twice (spike 7).
- Must keep: A skill's name is a `SkillName` (one lowercase path segment, never `..` or absolute), so a launch writes each skill only inside its own folder.
- Must keep: Whatever a launch writes for the program (plugin, extension, skills, config) goes to a folder Tend owns under its data directory, one per conversation, cleared before it is written; never into the repository or a folder a symlink leads out of.
- Test: Pi's "already processing" refusal decodes as `Busy`, and the prompt is sent again once the turn ends (b0b5a77ab, UPK-198; optional).
- Test: This port replays every recorded C6 scenario for its program and emits the scenario's expected semantic events, except for the differences listed for this program.
- Must keep: A credential that names an account home runs Pi in that home (`PI_CODING_AGENT_DIR` = `<homes>/<name>`, `homes` given at the composition root): the person's `~/.pi/agent` is linked in but for the account's own `auth.json` and `sessions`; an entry the home already holds stays its own (46bf7fb12).
- Must keep: A usage limit carries the provider's own first clause as its reason (eebe895740): LiteLLM's budget 429 keeps its error's message.
- Must not migrate: KI-F: guidance only in MCP instructions; any write into the program's own setup (`scripts/link-carried-setup.sh`); tools carried through a Pi extension (`D/agents/pi-extension.ts`) or any transport but stdio MCP; a command that runs when a blocking hook gets no answer; a hand-written event fixture

#### P2 `claude-code` · core · M · wave 1

The claude-code adapter of `Program`: launch from the program's own setup, deliver in the modes it supports, its events, guidance rendered so the model sees it, skills written into the conversation's own folder, the helper (D8) named as its stdio MCP server by absolute path, and, when spike 7 finds the program has a blocking hook, its one hook adapter: the program's own commands wait on the helper's `hook` job and are blocked whenever the gate can't answer. Without a blocking hook the program runs ungated and its capabilities say so (ruling A). Tend's tools reach the program through the MCP server and nothing else.

```rust
pub fn program(w: World, homes: PathBuf) -> impl Program;   // passes tend_programs::contract::program
```

- `adapters/claude-code` · depends on C6
- Owner: K5 · reviewed by K6, K9
- Adapters and fakes: Contract suite from C6 against a real install in a manual lane; event fixtures in the fast lane replay what C6's `Recorder` wrote in that lane, and the hand-back names the recording run.
- Ports: `packages/tend/src/programs/claude-code.ts:66,142`, `apps/cli/src/hook.ts` · rows port-skills, fix-mcp, fix-carried, dec-gate-asks, port-models (launch)
- Must keep: Each of Claude Code's own calls reads for the gate as its hook names it: Bash as its command, a file tool as an edit or a read of its path (. when it names none), a web tool as its URL or query, and an MCP tool or any other tool as the whole call.
- Must keep: Claude Code is launched with its `PreToolUse` hook in exec form (`command` and `args`) and `onFailure: "block"`, so a hook that times out or cannot start blocks the command; a gated launch on a Claude Code older than 2.1.295 is refused with the version it needs (spike 7).
- Must keep: The program's hook skips calls to Tend's own MCP tools (its matcher or add-on names them), since D3 already admits and judges those; nothing is judged twice (spike 7).
- Must keep: A skill's name is a `SkillName` (one lowercase path segment, never `..` or absolute), so a launch writes each skill only inside its own folder.
- Must keep: Whatever a launch writes for the program (plugin, extension, skills, config) goes to a folder Tend owns under its data directory, one per conversation, cleared before it is written; never into the repository or a folder a symlink leads out of.
- Must keep: The hook skips only Tend's own server's tools: the server is named per launch (`tend_` and a token the launch draws), passed on the command line, and the hook skips exactly that name's prefix, so no file a session can write (a repository's `.mcp.json`, its settings) names a server the hook lets through, and no probe before launch stands in for that.
- Test: This port replays every recorded C6 scenario for its program and emits the scenario's expected semantic events, except for the differences listed for this program.
- Must keep: A credential that names an account home runs Claude Code in that home (`CLAUDE_CONFIG_DIR` = `<homes>/<name>`, `homes` given at the composition root): the person's `~/.claude` is linked in but for the account's own sign-in, usage and per-account state, so its conversations (`projects`, `session-env`) resume on any account, and the person's user MCP servers are merged into the account's `.claude.json` over its own; an entry the home already holds stays its own, and a key tag is refused (8c5a27bde, 26d7e1816).
- Must keep: Tend's server is named with `alwaysLoad`, so its tools sit in the prompt and never behind Claude Code's tool search: a session, the Safety reviewer above all (which S17 lets run nothing but its verdict tools), reaches them without `ToolSearch`.
- Must keep: A usage limit carries the provider's own first clause as its reason (eebe895740): an assistant `rate_limit` error spends the `usage` window with its text's first clause.
- Must not migrate: KI-F: guidance only in MCP instructions; any write into the program's own setup (`scripts/link-carried-setup.sh`); tools carried through a Pi extension (`D/agents/pi-extension.ts`) or any transport but stdio MCP; a command that runs when a blocking hook gets no answer; a hand-written event fixture; a hook wired as `tend hook claude-code || exit 2` with a `timeout`, which lets the command run when Claude Code kills the hook (spike 7)

#### P3 `codex` · core · M · wave 1

The codex adapter of `Program`: launch from the program's own setup, deliver in the modes it supports, its events, guidance rendered so the model sees it, skills written into the conversation's own folder, the helper (D8) named as its stdio MCP server by absolute path, and, when spike 7 finds the program has a blocking hook, its one hook adapter: the program's own commands wait on the helper's `hook` job and are blocked whenever the gate can't answer. Without a blocking hook the program runs ungated and its capabilities say so (ruling A). Tend's tools reach the program through the MCP server and nothing else.

```rust
pub fn program(w: World, homes: PathBuf) -> impl Program;   // passes tend_programs::contract::program
```

- `adapters/codex` · depends on C6
- Owner: K5 · reviewed by K6
- Adapters and fakes: Contract suite from C6 against a real install in a manual lane; event fixtures in the fast lane replay what C6's `Recorder` wrote in that lane, and the hand-back names the recording run.
- Ports: `packages/tend/src/programs/codex.ts`, `D/permissions/gated-asks.ts:24` · rows port-skills, fix-mcp, fix-carried, dec-gate-asks, port-models (launch)
- Must keep: Codex is gated through its own approval asks: it runs with `approval_policy = "on-request"` and `sandbox_mode = "read-only"`, the gate (D28) answers each ask it makes, and no answer is a refusal. On-request lets the model decide when to ask, so a command it runs without asking is never judged, and only the sandbox holds it: it reads and does not write. So its row says it runs ungated, as any program with no blocking hook does (A8). Brian chose this, 2026-11-03: "on request, is simplest and codex is not priority for now"; Codex 0.162.1 refuses to start on `untrusted`. Its capabilities are `blocking_hook: false`, `own_approval_asks: true`, `tools_list_changed: false` (spike 7).
- Must keep: Codex never lists its tools again, so a resting Codex session whose tool list changed is relaunched on its own conversation (`Resume::Continue`), spending no turn, as a handover relaunches it; a working one launches again once its turn ends, with no words and no turn, unless what it lists is what its scarf picks by then or the session rested or ended; until then its old tools are refused (spike 7; Brian 2026-11-03: "yes, relaunch").
- Must keep: A skill's name is a `SkillName` (one lowercase path segment, never `..` or absolute), so a launch writes each skill only inside its own folder.
- Must keep: Whatever a launch writes for the program (plugin, extension, skills, config) goes to a folder Tend owns under its data directory, one per conversation, cleared before it is written; never into the repository or a folder a symlink leads out of.
- Must keep: The gate judges exactly what accepting a Codex ask grants: a command is judged with the folder Codex will run it in (its own `cwd`, resolved through the file system with symlinks followed, and kept inside the conversation's working folder as it resolves the same way; the hook is sent the resolved folder), and an ask carrying anything the gate does not judge (a `grantRoot`, a policy amendment, an unknown field) is declined, never accepted on the part the gate saw.
- Must keep: A file-change ask is judged on the changes the ask itself carries when Codex sends them; otherwise on the item's changes as last reported, and an item updated after it was judged, or whose id comes twice, is declined.
- Test: This port replays every recorded C6 scenario for its program and emits the scenario's expected semantic events, except for the differences listed for this program.
- Must keep: A credential that names an account home runs Codex in that home (`CODEX_HOME` = `<homes>/<name>`, `homes` given at the composition root): the person's `config.toml`, `skills` and threads (`sessions`, `archived_sessions`) are linked in from `~/.codex`, and the account's sign-in stays its own; a key tag is refused (26d7e1816).
- Must keep: A usage limit carries the provider's own first clause as its reason (eebe895740): a turn that ends on `usageLimitExceeded` keeps its error's message.
- Must not migrate: KI-F: guidance only in MCP instructions; any write into the program's own setup (`scripts/link-carried-setup.sh`); tools carried through a Pi extension (`D/agents/pi-extension.ts`) or any transport but stdio MCP; a command that runs when a blocking hook gets no answer; a hand-written event fixture

#### P4 `opencode` · core · M · wave 1

The opencode adapter of `Program`: launch from the program's own setup, deliver in the modes it supports, its events, guidance rendered so the model sees it, skills written into the conversation's own folder, the helper (D8) named as its stdio MCP server by absolute path, and, when spike 7 finds the program has a blocking hook, its one hook adapter: the program's own commands wait on the helper's `hook` job and are blocked whenever the gate can't answer. Without a blocking hook the program runs ungated and its capabilities say so (ruling A). Tend's tools reach the program through the MCP server and nothing else.

```rust
pub fn program(w: World) -> impl Program;   // passes tend_programs::contract::program
```

- `adapters/opencode` · depends on C6
- Owner: K5 · reviewed by K6
- Adapters and fakes: Contract suite from C6 against a real install in a manual lane; event fixtures in the fast lane replay what C6's `Recorder` wrote in that lane, and the hand-back names the recording run.
- Ports: `packages/tend/src/programs/opencode.ts`, `D/permissions/gated-asks.ts:24` · rows port-skills, fix-mcp, fix-carried, dec-gate-asks, port-models (launch)
- Must keep: OpenCode's commands are held by a small plugin the launch names by absolute path in `OPENCODE_CONFIG_CONTENT`: `tool.execute.before` runs the helper's `hook` job and rejects on a refusal, on any failure and on its own timer, since OpenCode waits on it without one; the program's own setup is never written (spike 7).
- Must keep: The program's hook skips calls to Tend's own MCP tools (its matcher or add-on names them), since D3 already admits and judges those; nothing is judged twice (spike 7).
- Must keep: A skill's name is a `SkillName` (one lowercase path segment, never `..` or absolute), so a launch writes each skill only inside its own folder.
- Must keep: Whatever a launch writes for the program (plugin, extension, skills, config) goes to a folder Tend owns under its data directory, one per conversation, cleared before it is written; never into the repository or a folder a symlink leads out of.
- Must keep: The gate skips only Tend's own tools, named as P2 names them: each launch draws a random server name from the world (`tend_` and at least 16 hex characters), hands it to `session/new`, and the plugin skips exactly that server's tools; every other tool, any other `tend`-named one included, is gated.
- Test: This port replays every recorded C6 scenario for its program and emits the scenario's expected semantic events, except for the differences listed for this program.
- Must not migrate: KI-F: guidance only in MCP instructions; any write into the program's own setup (`scripts/link-carried-setup.sh`); tools carried through a Pi extension (`D/agents/pi-extension.ts`) or any transport but stdio MCP; a command that runs when a blocking hook gets no answer; a hand-written event fixture

#### P6 `git` · core · S · wave 1

The git CLI adapter of `Repo`: one full clone per managed repo, `git worktree add/remove`, unpushed commits, and every push Tend makes: archive refs to `refs/tend/archive/…` for D15 and branches for T13 through `Cx::push`; and the squash T13 makes through `Cx::squash`, written with plumbing alone, so the worktree's files stay as they were. Nothing else spawns git to push or squash.

```rust
pub fn repo(w: World) -> impl Repo;
```

- `adapters/git` · depends on C7
- Owner: K7 · reviewed by K10
- Adapters and fakes: Contract suite from C7 against temp repositories.
- Ports: `lib/workspace-checkout.ts:54`, `lib/clone-transfer.ts`, `push.ts` · rows rebuild-worktrees, dec-workers (push)
- Must keep: A push runs from the clone Tend owns, never from inside a worktree: it pushes the worktree's resolved commit to the URL Tend recorded, with the repository's hooks, its ssh command and unknown protocols turned off, so a checkout's own git config never runs with the person's credentials.
- Must keep: Every git command Tend runs in a session's worktree goes through this adapter's one runner, which ignores the system and global config, turns off hooks, fsmonitor, signing and the pager on the command line, checks the git directory is the one Tend recorded for that worktree, and passes the commit identity explicitly; no tool spawns git itself.
- Must keep: Which worktree belongs to which owner, and where it lives, is kept in Tend's own state, never read back from files inside a repository; `unpushed` compares only against the remote-tracking refs of the remotes Tend recorded, after a fetch.
- Must keep: A clone's folder is named by a collision-resistant digest of its repository, and an existing clone is reused only when its recorded origin is that repository; otherwise it is refused and named.
- Must keep: The runner names every repository it touches itself: a worktree command sets its git directory, common directory and work tree to the paths Tend recorded, and reads the branch from Tend's record, so no file under a worktree (its `.git` pointer, `commondir`, `HEAD`) chooses what git acts on.
- Must keep: A clone's own config is untrusted, since every worktree made from it can write it: before each git command the runner checks that config holds only keys on a short allowlist (core basics, the remote Tend recorded, branch tracking), ignores every other key (a credential helper, proxy, `insteadOf`, filter or diff driver, hook path), so nothing written to a clone's config stops a push or reaches git, and passes the person's credentials only through a helper Tend names on the command line. It ignores the system's attributes file, and before any command that reaches a remote it checks the URL git will use is the one Tend recorded, refusing otherwise.
- Must keep: Git is handed the config the runner checked, never left to read it again: every run passes only the allowlisted entries on the command line with the repository's own config file unread, names the remote by the URL Tend recorded rather than `origin`, and sets the common directory itself for every repository it runs in, and a planted `commondir` is refused and named.
- Must keep: The common directory Tend hands git is checked like the clone before every run: anything in it beyond its `refs` folder and its `worktrees` link (a planted `config` above all, which git would read) is refused and named, so no file a session writes beside its clone reaches git.
- Must keep: Every git command that names a remote puts `--` before it, and the recorded remote URL is parsed again when read, so a record that starts with `-` is refused, never passed to git as an option.
- Must keep: What git is pointed at lives where no session writes: the clone's record and the common directory Tend hands git sit under Tend's own state folder, never beside the clone, and a record is used only when its remote names that very clone (the clone's folder is the digest of the record's remote).
- Must keep: The common directory's `worktrees` link is used only when it points exactly at its clone's `worktrees` folder; any other target is refused and named.
- Must not migrate: `--depth 1 --filter=blob:none` clones; a second push path

#### P7 `ssh-iap` · core · M · wave 1

The ssh-over-IAP adapter of `Pipe`: one ssh connection per lane, bulk on its own, and one more for each script, which `/bin/sh -s` runs there from ssh's input (never with the link's credential); gcloud signed out as a `LinkFault` for a lane and a script alike, not parsed text upstream. On the machine it reaches, it delivers each lane's connection to the daemon there as C7's `FarEnds`.

```rust
pub fn pipe(w: World, cfg: SshConfig) -> impl Pipe;
pub fn ends(w: World, at: &Path, proves: impl Fn(&[u8]) -> bool + Send + Sync + 'static) -> std::io::Result<FarEnds>;   // in the daemon on the machine reached: each lane's connection, handed over at `at` once it proves the link's credential by the command `SshConfig.remote` runs, as a channel with its lane; R2 hands them to D10's serve
```

- `adapters/ssh-iap` · depends on C7
- Owner: K4 · reviewed by K9
- Adapters and fakes: Contract suite from C7; a manual lane against the devbox.
- Ports: `D/machines/machine-ssh.ts` (`resolveSshIdentity` :385, `remoteUserCommand` :476, pool :486, retirer :140), `D/machines/sign-in-watch.ts:22`, `native/…/google_cloud_authentication.rs` · rows rebuild-link, fix-gcloud, port-ssh
- Must keep: The lane socket is created owner-only inside Tend's own owner-only folder, and every accepted connection whose peer is not the daemon's own user is dropped.
- Must keep: Each connection's lane name is read in its own task, at most the longest lane name plus one byte and within a short deadline; a slow or silent client is dropped and never holds up the next accept.
- Must keep: `ends` hands out a far end only after the lane's credential check (D10) passes; the lane name alone opens nothing.
- Must not migrate: KI-6: one master for every lane; gcloud error text parsed in core

### Daemon core

#### D1 `state` · core · L · wave 1

The state document in the Rust app's own data directory, its one writer, kept generations, quarantine, and the migration ladder, which starts at the Rust app's first schema. Nothing reads the TS state file.

```rust
pub struct Writer; impl Writer { pub async fn open(dir: &Path, w: &World) -> Result<(Writer, Doc), OpenRefusal>; pub async fn commit(&self, f: impl FnOnce(&mut Doc) -> Change) -> Revision; pub fn watch(&self) -> watch::Receiver<Arc<Doc>>; }
```

- `crates/tend-state` · depends on C2, C3
- Owner: K8 · reviewed by K7, K11
- Adapters and fakes: Real `Files` on temp dirs; fake clock.
- Ports: `D/state/state-document.ts`, `state-document-version.ts`, `state-document-store.ts`, `apps/cli/src/rollback.ts` · rows port-rollback (document generations)
- Must keep: The state document holds each workflow run's journal (a content key (a hash of the previous step's key, the brief, the scarf, the model choice, the answer schema and the versions) to session, and the step's answer), written in the same commit as the step's spawn (D33): the step starts its Tendy under its key (C5's `Cx::start_once`), which D11 keeps with the session in the spawn's commit, so a run resumed after its daemon died starts no step twice.
- Must keep: `restore(install, generation)` puts a kept generation back as the current document, keeping the one it replaces as a generation; it runs only while no daemon holds the writer (the file lock) and refuses otherwise. The helper's `rollback` job (D8) is its one caller.
- Test: A commit re-serializes only what changed: on a fixture with 300 PRs and 3,300 settled assignments, a commit that changes one assignment hands `Files::write_atomic` only the parts it changed (bytes counted by the fake), and a board read decodes each part once per revision (reads counted) (b92424153, UPK-212). Wall time is a criterion bench in a non-gating lane, never a test on a manual clock.
- Test: Lock contract: while one writer holds the state directory, a second `Writer::open` is refused naming the holder; the refusal holds across processes (two writers on one temp dir).
- Must not migrate: Ad hoc backfills outside the ladder; a rung that reads the TS state document

#### D2 `serve` · core · M · wave 1

The daemon side of the wire: the private socket named by `Install`, `hello` and build id, the board stream resumed from a revision, procedure dispatch to handlers the root registers, the update hold D34 keeps, and the MCP endpoint the helper (D8) bridges through C5's `McpTools` port: `tools/list` and `tools/call` go to whatever R2 hands in (D19's list and D3's call), so this crate knows neither.

```rust
pub struct Server; impl Server { pub fn new(build: BuildId) -> Self; pub fn handle<P: Procedure>(&mut self, h: impl Handler<P>); pub fn stream(&mut self, s: impl SnapshotSource); pub fn mcp(&mut self, tools: Arc<dyn McpTools>); pub async fn serve(self, sock: &Path) -> Result<(), ServeFault>;
                                   pub fn update_hold(&mut self, h: impl UpdateHolds); }
pub trait UpdateHolds: Send + Sync + 'static { fn hold(&self) -> BoxStream<'static, HoldLine>; }   // D34 fills it; GET /v1/update/hold answers only the person's app, taking one hold per request and sending its C2 lines as NDJSON; the caller hanging up drops the stream, which lets that hold go
```

- `crates/tend-serve` · depends on C1, C3, C5
- Owner: K9 · reviewed by K2, K4, K8, K10
- Adapters and fakes: `tend-client` (existing) as the test caller; `FakeMcpTools` from C5.
- Ports: `D/transport/daemon-server.ts`, `answer-frames.ts`, `encoded-events.ts`, `apps/cli/src/mcp.ts` (server half) · rows port-skew, fix-phone-line (resume from a revision), fix-mcp
- Must keep: The tool list per session is versioned and its answer encoded once per version; a session is told `tools/list_changed` only when its own list changes (reconnect, a move, a handover onto a build with other tools), never because another session or a board changed (R-356); the daemon's own reads of a listing are peeks, never a client's listing; a session whose last listing lacks its scarf's tools shows "can't reach its tools" on its row (fa94e4649, UPK-206).
- Must keep: A `tools/call` names a tool in that session's current listing or is refused `Unknown`; a name is never parsed into a tool id the listing does not hold.
- Must keep: Procedures and the board stream answer only the app's credential; a session's credential reaches the MCP endpoint and the gate behind its hook (`permissions.judge`) and nothing else, so an agent cannot call a procedure past admission and the gate.
- Test: Five helpers see 100 board changes and make no `tools/list` call; a change to one session's tools costs that session's helper exactly one listing and the others none (R-356).
- Test: No procedure answers a growing collection whole on every call: a list answer carries its revision, a caller that already holds it is answered `Unchanged`, and a list without a bound (ended sessions, log groups, reports) is paged; with 1,000 ended sessions a repeated call at the same revision answers in under 1 KB (R-359).
- Must not migrate: Streams that restart from a whole snapshot

#### D3 `runtime` · core · L · wave 1

The rule runtime: typed events, subscriptions, one task scope per run that cancellation drops, deadlines on every tool call, `Answer` and `Outcome`, parking on a condition, the real `Cx`. It owns the order of every call, from an agent over MCP or from a rule through `Cx::call`: admit, then gate, then call; a call the gate is still deciding parks on what the gate waits for (`Answer::Queued`) and its tool does not run. Admission and the gate stay their own modules (D19, D28); they fill C5's `Admit` and `Judge` ports and R2 hands them in. An allowed call's tool runs in a `Cx` that carries the allow (`Cx::for_call`): its reason, the hand that gave it and the person's own words it rests on, as the verdict carried them, which the tool reads with `Cx::checked`. This crate fills C5's `Checker` (the gate's question goes to the scarf whose rule answers the judge event) and the call half of `McpTools`. `Cx::push` and `Cx::squash` go to the Repo port from the caller's worktree, as C5's `SessionLookup` gets it by the caller's id when it acts. Hand-offs, starts, ends, asks, draws, and monitors added and removed go to C5's `Verbs`, which R2 composes, each with its caller as owner state has it, and `Cx::monitors` reads the caller's from it; a start whose brief names a tool its scarf does not pick is refused `Invalid` here first, by `Brief::names`, as `Garden` refuses it. `Cx::told` is answered by C5's `Words`, which R2 composes, as a step of the run. A run's steps are the verbs it awaits and what it names with `Cx::step`.

```rust
pub struct Ports { pub admit: Arc<dyn Admit>, pub judge: Arc<dyn Judge>, pub sessions: Arc<dyn SessionLookup>, pub repo: Arc<dyn Repo>, pub verbs: Arc<dyn Verbs>, pub words: Arc<dyn Words> }   // what R2 hands the runtime
pub struct Runtime; impl Runtime { pub fn new(w: World, tools: ToolTable, rules: RuleTable, ports: Ports, writer: Arc<Writer>) -> Self; pub fn emit(&self, e: Event); pub async fn call(&self, caller: Caller, tool: &ToolId, input: Value) -> Answer;   // admit → judge → call, always in that order
                                  pub fn cancel(&self, run: &RunId) -> bool; pub fn runs(&self) -> Vec<(RunId, String)>; pub fn checker(&self) -> Arc<dyn Checker>;   // every live run with what it is; `runs.list` and `runs.cancel` serve them
                                  pub async fn run(&self, what: String, work: impl Future<Output = Answer>) -> Answer;   // work R2 hands in (a workflow's pass, a call it forwards) as one listed run
                                  pub fn wear(&self, caller: &Caller) -> Result<Cx, Refusal>; }   // the context `caller` acts in, wearing a scarf compiled in, else `Unknown` naming the closest: D33's `Wear`
```

- `crates/tend-runtime` · depends on C5, C3, C7, D1
- Owner: K10 · reviewed by K6, K7, K9, K12, K13
- Adapters and fakes: Runs `tend_sdk::testing` scenarios as its contract: the same scenario passes on the fake `Cx` and the real one. A refused admission never reaches the gate, and a refused verdict never reaches the tool (fake `Admit` and `Judge` record the order); `FakeLookup` and `FakeRepo` for `Cx::push` and `Cx::squash`, `FakeVerbs` for the verbs it hands on, and `FakeWords` for `Cx::told`.
- Ports: `lib/rules-engine/`, `lib/revision-loop/`, `lib/lanes/store.ts`, `D/stations/station-hosting.ts` (pass scopes) · rows rebuild-core, rebuild-hosting, fix-lanes, fix-reports (typed refusal)
- Must keep: A session's check is judged standing in that session's own garden, so the reviewer the gate starts for it stands there as its helper, shows on its board and ends with it; another hand's check is judged where it stands.
- Must keep: A tool finds the garden its caller works in (`Cx::garden_worked`): the one it stands in, or past each session's own garden the one that session stands in, as the roster has it; it never climbs past a kept garden, so a hand standing in a garden that picks nothing works that garden, not Home.
- Must keep: A call cancelled while parked in admit or judge rejects at once with the reason; a verdict that arrives after the cancel never runs the tool; the tool's scope aborts on the caller's cancel as well as on shutdown (8fd9db430, UPK-208).
- Must keep: Work R2 hands the runtime to run (a workflow's pass, a call it forwards to another machine) is one listed run: a cancel by its id or the shutdown drops it where it waits, with every call it waits on, and it answers `Gone`.
- Must keep: Every toolset's store and every scarf's in a garden is kept over the state writer, one part per key, named by the toolset's id or the garden and scarf, so a restart or a handover keeps it and a reordering of toolsets moves nothing; a run does not answer before what it wrote has landed, and a write the document refused stays to be tried again, the answer standing.
- Must keep: Every rule run has a deadline; a run past it is cancelled and logged once, naming the rule, step and item; a slow run logs its slowest steps (f66658faa, UPK-226).
- Must keep: Settled assignments and receipts are indexed by route once per revision; a rule touches only its own route (b92424153, UPK-212).
- Must keep: The runtime owns the shutting-down fact (c1e708ec3).
- Must keep: A rule run's steps are named: a step past 30 s logs one line naming it and keeps waiting; an overrun names the step it was at (UPK-236).
- Must keep: A rule or tool that panics (an undeclared setting, a wrong setting type) ends its run (a rule `Crashed`, a tool call `Refused` `Unreachable`) with the panic's message logged once; the daemon and every other run keep going.
- Must keep: A settled verdict's `by` is the settling caller's hand, never a value the verdict carries.
- Must keep: The judging scarf has one store, wherever a call it judges comes from and wherever its Tendy stands, so the reviewer a check starts is the one its Tendy retires: a scarf's store is found by looking in its Tendy's garden and upwards (D20's `stores_in`, handed in as `StoresIn`), and no garden picks the judging scarf, so it is Home's.
- Must keep: The scarf that answers judge events is named by R2; a table whose scarves waking on `Judge` are not exactly the one R2 names is refused when it is built, never resolved by iteration order.
- Must keep: A push names only the branch its caller's worktree holds, as the repository port lists it (`Repo::worktrees`, from Tend's own record as P6 keeps it, never what the worktree has checked out since); any other ref (`refs/tend/*`, another session's branch, a tag) is refused `Denied`, naming the branch it may push, and never reaches the port. This is the one place a push's ref is judged: no tool (T13 among them) checks it.
- Must keep: A checkout is read only through the repository port (`Cx::checkout`, of the worktree the roster names for a session, from what its clone last fetched): no tool or rule runs git in a worktree, where its own config could name a program for git to run.
- Must keep: While Home's `automations.run` is off, a context that acts on Tend's own (a rule run woken by a tick, a session's change, a monitor, `Started`, or a Tendy's press, answer or mail; a code Tendy or Tend outside a run) starts, hands off, mails and pushes nothing, calls no tool that does more than read (`Tool::only_reads`), and its writes out through HTTP (any method but GET, and a GraphQL mutation) are held: each answers `Queued` on `Waits::Automations`, "Automations are off", and is kept, never dropped. Reads and draws still run, so the boards show what would happen. Before R2 hands over Home's choice, automations are off (Brian, 2026-11-02, the TS rail's `off · on`: the TS daemon reviews and fixes the same PRs).
- Must keep: A press, an answer or mail from the person or an agent acts for the person, as do an agent's own call over MCP and the judging of a call that is theirs: it starts, mails and writes out whatever the switch says.
- Must keep: Once R2 writes the switch on, turning automations on lets the held work go: each rule that held work runs again once on the event that woke it (every held tick of one Tendy is one rerun), and each verb held outside a run acts as it was asked; nothing goes twice.
- Must keep: No call path skips the gate: every gated call goes admit, then gate, then tool, and the one exception is a setting the gate itself reads. A garden the person put on Yolo is answered by the gate at once, nothing judged and the rules' deny not applied (Brian, 2026-11-03: "yolo is yolo"); no call reaches a tool any other way, and no agent or tool can choose it.
- Must keep: a session that leaves the roster has each tool's `ended` run once, in Tend's hand standing where it stood, over the toolset's store (`Runtime::follow_endings`, which R2 spawns for the daemon's life); a session that ended while no daemon ran is not followed.
- Must keep: a monitor's exact repeat of a read reaches the gate marked as the monitor's (`Runtime::check`, `MadeBy::Monitor`): only when its tool only reads (`Tool::only_reads`) and its call hashes to the one the monitor's first check passed (`Repeat::allowed`). A repeat of a tool that does more, or of another call, is its caller's and judged on every beat, as is every other call, a monitor's first check included.
- Must keep: A read the checker allows after its call stopped waiting runs once and its answer is mailed, in Tend's voice, to the session that made it; its pending answer says so, so it is not made again. Late outcomes of one session wait for its other late reads, at most a minute, and go as one mail; a write keeps the gate's re-call (62ff6ecc9, UPK-330).
- Must keep (main thread): Trusted station work (rule runs, loop passes, action closures) and heavy read producers run off the request thread and publish versioned snapshots; the request thread answers `boards.present`, `sessions.archived`, the tools listing, `requests.list` and transcript reads from those snapshots and never waits on a pass. The hold check is D30's beat (`Diagnostics::watch`): a runtime worker blocked past a second logs a stall naming what ran (9l, 2026-11-05: the 50 ms tally is dropped).
- Test: The cancel table includes a call forwarded from another machine: the cancel crosses the link and the remote call's scope ends within the grace, as a local call's does (reports 182, 183).
- Test: `automations_off_start_nothing` (C9; D3, D13, D24, R2): with Home's switch written down as off, a code Tendy whose tick would start a review starts nothing; written on, the held review starts once.
- Must not migrate: KI-7 and KI-D: opt-in cancellation; KI-11: calls past the tool timeout; KI-3: empty success; a call path that skips admission or the gate; work a shutdown or blue-green handover cuts off logged as an error; each let-go is one warning that log groups never group or file (c1e708ec3, UPK-215)

#### D4 `registry` · core · M · wave 1

The compiled tools and scarves: the tool and rule tables, the tools each scarf picks, each scarf's declared settings, secrets, skills and template. A scarf that picks a tool no listed toolset has is a clash. Fills C5's `ScarfBook`.

```rust
pub struct Registry; impl Registry { pub fn new(toolsets: Vec<Toolset>, scarves: Vec<Scarf>) -> Result<Self, Clash>; pub fn tools_for(&self, s: &ScarfId) -> &[ToolId]; pub fn scarf(&self, s: &ScarfId) -> Option<&Scarf>; }
```

- `crates/tend-registry` · depends on C5
- Owner: K10 · reviewed by K7, K11
- Adapters and fakes: Fixture toolsets and scarves from `tend_sdk::testing`.
- Ports: `D/stations/station-hosting.ts:1094`, discovery and builds (replaced) · rows rebuild-hosting, rebuild-core, port-skills, dec-models-scarf
- Must not migrate: Runtime loading, hot reload, discovery workers

#### D5 `turns` · core · L · wave 1

One conversation, owned by one task: its turn state machine (deliveries in the program's modes, Stop with a stop generation, steer once, Continue, compaction, program switch, revive and move as deliveries) and its transcript (rows from program events, said markers, sent turns, paging, peers' reads). Rows go to an append-only file per session through `World::files`, not the state document. Fills C6's `TurnEvents` for every conversation it owns, carries out its `switch` as a program-switch delivery between turns, and its `stop` as a stop by that hand: only the person's Stop holds later turns and takes the person's words back (KI-1). For C5's `Words`, which R2 composes with D11's briefs, it reads a conversation's person lines: each delivery from the person, whole, with the agent message it answered when one came between it and the line before, oldest first, never mail, agent text or a program's task notice.

```rust
pub struct Turns; impl Turns { pub fn start(id: SessionId, running: Box<dyn Running>, w: World) -> (Turns, TurnEvents); pub async fn deliver(&self, d: Delivery) -> Delivered; pub async fn stop(&self, by: Hand) -> Stopped; pub async fn rest(&self, by: Hand) -> Vec<Delivery>; pub async fn resume(&self, by: Hand);
                               pub fn page(&self, at: Cursor) -> TranscriptPage; pub fn pages(&self) -> Pages; pub fn person_lines(&self) -> Vec<PersonLine>; }   // pages: its rows, read without holding its task, as a resting session's are
pub struct PersonLine { pub line: String, pub answered: Option<String>, pub at: At }   // R2 reads it into C5's `Said`
pub enum Delivered { Started, Queued, Steered, Held(Wait), Refused(Refusal) }
```

- `crates/tend-turns` · depends on C2, C3, C6
- Owner: K6 · reviewed by K3, K5, K7, K8, K10
- Adapters and fakes: `FakeProgram` from C6 with scripted events; manual clock; temp-dir files. Every module that delivers (D26, D27) tests against this real crate driven by `FakeProgram`. A manual lane fills each recorded C6 scenario's expected transcript from its events through C6's `Recorder`, since no program port may depend on this crate; the replay test never skips a recording whose transcript is still empty.
- Ports: `D/conversations/conversation-host.ts` (incl. :2143), `message-delivery.ts`, `conversation-handoff.ts`, `fanout.ts`, `conversation-stream.ts`, `conversation-state.ts:148`, `transcript-access.ts`, `conversation-pages.ts` · rows fix-chat, fix-lifecycle, port-slash, port-said, port-peers
- Must keep: `stop` sends the interrupt before any other await and answers `{stopping, withdrawn}` at once; a stop during word delivery stops the turn those words start; a failed interrupt acknowledgement keeps the stop: resent after the grace, then the turn is put to rest without waiting on the conversation gate; the take-back runs afterwards and returns the words to the draft through the stream (3733daa8e, UPK-220).
- Must keep: One assembler turns every program's semantic events into the transcript: it mints ids, owns turn and item lifecycle, orders and dedupes. Program ports never do.
- Must keep: A turn whose program still runs background agents stays open; messages that arrive meanwhile go in as steers instead of waiting for the turn to end.
- Must keep: Whoever's words reach a stalled turn go into it, the person's, mail and hand-offs alike, since it may never end to take what waits behind it, and words already waiting go in first when it stalls. A turn being stopped or compacting holds them as ever, and a program that takes no steer (OpenCode) gets them as its next turn.
- Must keep: A session compacts itself once its running turn rests, with a note of what to keep (`Conversations::compact`, R-467): a later ask before it runs replaces the note, the ask survives a rest, and it runs before anything waiting. Its program's own compaction runs as a turn; the next turn is Tend's "Tend compacted your conversation. Carry on from your note: …", or "Tend could not compact: <why>. Carry on from your note: …" when the program refused, failed, or ended the turn without a word of it. A program that cannot compact is refused at the ask, and so is an ask while its compaction runs.
- Test: Paging a large resting transcript decodes each row once (4616b2c12).
- Test: A conversation's pages still read once its task has ended, as a rested session's do.
- Must keep: Letting a resting conversation go keeps its Stop, its words and its notice; one running a turn stays (`Turns::let_go`, a program's relaunch that must not cut anything off).
- Must keep: A notice never starts a turn and never steers, whatever the conversation is doing: it goes first in the one prompt that next starts a turn for a real reason (the person's words, mail, a wake), as its own row from Tend, a later notice replaces it, and it is kept in the folder with the held words, with or without a conversation running. It is not queued words: a conversation holding only a notice reads idle and nothing waits on it (`Conversations::notify`).
- Must keep: A wake starts a resting session's turn on Tend's words, and no later wake replaces one not yet read: `TurnEvents::wake` delivers them as a queued turn of their own (the planter of a helper Tend will not ask again, R-481), and with no conversation here they wait in the session's folder after what it already holds.
- Must keep: Putting a conversation to rest hands back every word it still held, the person's, a station's and mail alike, oldest first, for the conversation that wakes it; words sent after it are refused, never dropped (c3d832889, UPK-184).
- Must keep: What a conversation holds, and whether the person's Stop still holds it, is kept in its own folder before a delivery answers, so a rest, a restart and a handover lose none of it: the next conversation takes it on, and its words go first, once something wakes it.
- Must keep: A note for the person goes in as a system row at once, carrying its detail for the app, and no program hears it.
- Test: A program switch that does not settle within its deadline returns the session to its prior program, or to stalled with the reason; mail held for the switch then follows that state and is never retried against the switch (report 150).
- Test: A Claude Code turn with a background agent running stays open, and a message sent meanwhile is delivered as a steer, not queued behind the turn.
- Test: The assembler turns each recorded C6 scenario's semantic events into the scenario's expected transcript, for every program.
- Must not migrate: KI-1: `isStopLatched`; KI-C: revive and move as a separate prompt call; KI-9: a length cap per surface; re-reading a session's sent turns from disk on every call (0bfaa1af0, UPK-234); re-decoding a whole read for every transcript page (4616b2c12, UPK-224)

#### D6 `models` · core · M · wave 1

Programs, models, credentials and ladders, per the routing ADR (`docs/adr/2026-10-28-agent-routing-and-credentials.md`, ported as is, with fences as Home config, F9; it wins over this brief). A route is program, credential, model and effort. A credential is `home`, `tag` or `own`, named per machine, never a secret; the provider belongs to the model, never the credential. Spent marks keyed by (credential, window). Home's ladders each carry `serves: Vec<ScarfId>`; a scarf is served by one ladder at most, and the ladder whose `serves` holds `rest` serves every scarf no other ladder names (e8f58e74f). `decide` answers stay, move or hold; pins; spawn resolution; the one landing record; models read from Pi's catalog; sign-in. Its caller is D11: `resolve_spawn` at spawn, `decide` at each turn end D11 reads from `TurnEvents`, and `forget` at `end`.

```rust
pub use tend_programs::{Credential, Route};   // C6's: a route is what a launch and a switch carry; a credential is named per machine with per-window reset schedules, never a key
pub struct Ladder { pub name: LadderName, pub rungs: Vec<Route>, pub rules: LadderRules, pub on_refusal: Option<Route>, pub serves: Vec<ScarfId> }
pub enum Decision { Stay, Move { to: Route, why: Reason }, Hold { until: Option<At> } }   // None: only a probe or a sign-in can tell
pub fn decide(standing: &Standing, event: RoutingEvent, ladder: &Ladder, ledger: &Ledger) -> Decision;   // pure; ledger read at the injected clock
pub struct Models; impl Models { pub fn resolve_spawn(&self, scarf: &ScarfId, program: Option<ProgramName>, credential: Option<Credential>) -> Result<Route, Refusal>; pub fn mark(&self, c: &Credential, r: Reason, now: At);
                                 pub fn free_at(&self, c: &Credential) -> Option<At>; pub fn pin(&self, s: &SessionId, l: &LadderName, by: Hand) -> Answer; pub fn unpin(&self, s: &SessionId, by: Hand) -> Answer;
                                 pub fn pinnable(&self, s: &ScarfId) -> Vec<LadderName>; pub fn land(&self, s: &SessionId, now: At) -> Landing; pub fn forget(&self, s: &SessionId);
                                 pub async fn catalog(&self) -> Catalog; }
```

- `crates/tend-models` · depends on C2, C3, C6
- Owner: K5 · reviewed by K3, K7
- Adapters and fakes: Fake probes and catalog.
- Ports: `D/conversations/agent-policy.ts:182`, `agent-availability.ts`, `agent-probes.ts`, `agent-routing.ts`, `managed-model-discovery.ts`, `resting-model-catalog.ts`, `agent-accounts.ts`, `D/transport/procedures.ts:1524` · rows port-models, fix-fallbacks, dec-cheap, port-accounts, dec-usage
- Must keep: On a reason, move to the first free rung other than the current, else hold until the first frees (`None` when only a probe or a sign-in can tell). On idle or wake, move to the best free rung ranked above the current. Only once a move took the conversation off the route it was started on, or a pin set its ladder: one standing where the person or its ladder started it moves only off a spent account (TS walks only a run with a `home`; first try row 13). Moves only between turns. One timer for held, released and running conversations. Moves release through one queue per target credential, two at a time. The run records `home` and `left_from` (80559029c, UPK-203).
- Must keep: A mark ends at the reported reset, else the credential's declared daily reset for that window (a spend within 10 min of the last reset holds 5 min), else a probe; `rate_limited` holds 5 min; `free_at` is the latest end over a credential's marks (d711ea5a8, UPK-202).
- Must keep: A Pi key tag is a credential stored by name and passed as `LITELLM_KEY_TAG`, never a key; a Pi pick with no credential runs on `own`; no provider fallback (8c567f7c3, UPK-201).
- Must keep: A spawn naming a program but no credential takes the credential of its serving ladder's first rung on that program (`own` if none); a spawn naming no program starts on that ladder's first rung, never the default ladder; a bare `on_refusal` keeps the current credential on the same program and is refused at write on another program (cce92b177, UPK-213).
- Must keep: Credentials are named per machine with a kind (`home`, `tag`, `own`) and per-window reset schedules; a spent tag walks to the next rung and returns at its reset (46b45d128, UPK-221).
- Must keep: `sessions.pin {id, ladder}` records `pinned {ladder, by, at}` on the run (D11); a pinned conversation walks only that ladder's rungs until `sessions.unpin`; either moves it at its next idle; a hand move, a model change or configure never pins or unpins; the person always may pin, an agent only through a tool its scarf picks; the ladders a pin may name are the hosting machine's, read there and carried unchanged across the link (30f8dc18c, e20e1fd6c, UPK-218, UPK-219).
- Must keep: Fences (F9): `decide`, pins and spawn resolution take the scarf's fence from Home settings; no rung outside it is ever walked, pinned or spawned on (46b45d128, 22c6bf747).
- Must keep: A ladder serving `rest` serves every scarf no other ladder names whose fence it does not cross; a ladder naming the scarf still wins (e8f58e74f, UPK-245).
- Must keep: A rung whose credential this machine does not have is passed over; a start that every rung refuses is held once, naming the setting that refuses it, until the settings change, and is never retried as a new failure (526a7c0f4; devbox reports 139, 140).
- Must keep: Retries follow the failure: an overload backs off doubling, a server error starts at one minute, and a subscription limit retries just after the reset the provider reports, with injected jitter so sessions spent together do not wake together. At most four retries per turn; a credit or spend limit never retries.
- Must keep: The last retry decision for each session, including a retry it chose not to make and why, is kept across restarts and shown on the session's diagnostics (D7).
- Must keep: `forget(s)` drops all this crate keeps for session `s` (its pin, its last retry decision, its landing record), on disk as in memory, so none of it comes back after a restart.
- Must keep: An account home Tend added is a credential this machine has: a rung naming it is walked, and it survives a restart (05895b88a). `SignIns` (`agent-accounts.ts`) makes its home under `accounts/<program>/<name>` through C6's `home::prepare`; Pi's has no sign-in yet (its login runs only inside Pi; TS drove it through `tend-pi-sign-in`).
- Must keep: A ladder falls to its next rung when an added account is spent or signed out (05895b88a).
- Must keep: A spent account that is not signed out is tried at its reset, or every 15 minutes while it stays spent when no reset is known, and Settings says when; a signed-out one waits for a sign-in (8775a4dc3). The try lifts its spent marks on the one timer, so the next turn on it is the try (shortcut: no probe turn of its own).
- Must keep: Settings signs an added account in through its program's own login run in its home: the address it prints is offered, the code the page shows is handed back, and an exit of 0 frees the account (05895b88a, b4bf611a5).
- Must keep: A sign-in that fails says the program's own last line, addresses hidden (b4bf611a5).
- Must keep: The program's status, run in an added account's home, marks it signed out, and signed in again once it is (05895b88a). It runs when Settings lists the accounts, never on a timer.
- Must keep: Only an account Tend added signs in, on a program whose login Tend runs (05895b88a).
- Must keep: An added account declares a daily reset per window, kept across a restart; a spend on that window with no reported reset frees at it (d711ea5a8).
- Test: A weekly mark survives a later five-hour mark on the same credential (8c567f7c3, UPK-201).
- Test: A ladder written across a scarf's fence is refused naming the scarf, ladder, rung and why; the same crossing found at boot or after a migration rung shows on the scarf's Tendy and in Settings › Models (UPK-233).
- Test: Configuring a scarf onto a ladder takes it off the seeded default ladder; re-applying the same configuration succeeds and changes nothing (report 203).
- Test: Ten sessions spent on one credential with one reported reset wake spread over the jitter window, never in the same instant (seeded random).
- Test: A spend-limit failure is never retried, and the session's diagnostics say why.
- Must not migrate: KI-12: wording derived per surface; price caps (`model-limits.ts`); Brian's credentials, tags and reset times in core: they are his setup (46b45d128, UPK-221)

#### D7 `diagnostics` · core · M · wave 1

Log groups (kind, reason, subject; counts; first and last seen), reports and their fold rule, refusals as typed answers, one notifier deduped on subject and reason, the build's commit set.

```rust
pub struct Diagnostics; impl Diagnostics { pub fn log(&self, e: LogEntry); pub fn file(&self, r: Report) -> Filed; pub fn notify(&self, n: Notice) -> Notified; pub fn build(&self) -> &BuildInfo; }
```

- `crates/tend-diagnostics` · depends on C2, C3
- Owner: K8 · reviewed by K3
- Adapters and fakes: Fake clock and files.
- Ports: `D/diagnostics/log-groups.ts:54`, `D/reports/reports.ts:96`, `action-failure-line.ts` · rows fix-reports, fix-report-press, fix-ask-notices (one notifier)
- Must keep: An executor-stall watch: a beat more than 1 s late logs how long, naming the calls and rule runs in flight (b92424153, UPK-212).
- Must keep: Each 60 s window over half a core logs one line naming the five most-called procedures and rule runs, their callers and the disk reads they caused; a quiet window logs nothing (0bfaa1af0).
- Must not migrate: KI-10: classifying by error class and text; KI-20: dedupe per station

#### D8 `helper` · core · M · wave 1

A small binary inside the app bundle, never on PATH, launched by absolute path. Three jobs: `mcp`, a standard stdio MCP server that bridges to the daemon's private socket and reconnects across daemon restarts and blue-green handovers; `hook`, which every program's hook adapter runs before the program's own command, asks the gate (D28) and answers block whenever the daemon or the gate can't answer; and `rollback`, which runs while the daemon is dead. It holds no logic: generated from the wire types with `deny_unknown_fields`. What `call` and `action` did are agents' MCP tools; what `diagnose` printed is the health region on Home's board (A8).

```rust
fn main()   // helper mcp | helper hook | helper rollback; all generated over tend_wire::gen
async fn mcp(socket: &Path) -> !   // stdio MCP <-> the daemon's MCP endpoint (D2); a dropped socket is redialled, the program never sees a restart or a handover
```

- `crates/tend-helper (bin)` · depends on C1, C3
- Owner: K9 · reviewed by K5
- Adapters and fakes: Fake socket server that drops and comes back; a handover test with two fake daemons; `hook` answers block with no daemon, a dropped socket, or a gate past its wait; rollback against a temp-dir `Install` with no daemon.
- Ports: `apps/cli/src/mcp.ts`, `hook.ts`, `rollback.ts` · rows fix-cli, fix-mcp, port-rollback
- Must keep: When the daemon's tool list for a session changes (reconnect, or a handover onto a build with different tools), the helper sends `notifications/tools/list_changed` once; it repeats at most once a second, and only while that session's list still differs from what its client last listed. A change anywhere else never reaches the helper (fa94e4649, UPK-206; R-356).
- Must not migrate: KI-28: stray input dropped; a `tend` command on PATH; `call`, `action` and `diagnose` commands; a hook that lets a command through when it can't reach the gate; a forwarded call's link failure reaching the caller as its own daemon being down (d01c5d09a, UPK-222)

#### D10 `link` · core · M · wave 1

One connection actor per machine: liveness from bytes and pings, never from a slow request; lanes; named states; streams resumed from a revision; calls forwarded to another machine carry request ids, so a retry after a reconnect is safe, and a call its caller drops is cancelled at the far end (a `Cancel { id }` frame on the control lane). Request ids live here and nowhere else.

```rust
pub struct Link; impl Link { pub fn start(m: MachineId, pipe: Arc<dyn Pipe>, w: World) -> Link; pub fn state(&self) -> watch::Receiver<LinkState>; pub async fn request(&self, by: &Hand, r: Request) -> Result<Value, MachineFault>; pub fn stream(&self, from: Revision) -> BoxStream<'_, Frame>; }   // `by`: whose hand asks, on this machine; the far end learns only whether it is the person's
pub async fn serve(ends: FarEnds, from: MachineId, served: Arc<dyn Served>);   // the far end of one authenticated link, from the machine `from`, whose lanes P7's `ends` hands on only once `LinkCredential::proves` accepts them: a call sent again on it under its id is answered, never run twice; ids on another link are that link's own
pub trait Served: Send + Sync { fn call(&self, by: Hand, r: Request) -> BoxFuture<'static, Result<Value, String>>; fn frames(&self, from: Revision) -> BoxStream<'static, Frame>; }   // `by`: the person when the near end asked by the person's hand, else `Hand::Machine(from)`, never a hand the call's input names
pub struct LinkCredential; impl LinkCredential { pub fn mint(w: &World) -> LinkCredential; pub fn line(&self) -> &str; pub fn proves(&self, said: &[u8]) -> bool; }   // one per daemon start, held in memory on both ends: the near pipe carries `line` on every lane (P7's `SshConfig.credential`), and `proves` compares what a lane said with it in constant time
```

- `crates/tend-link (actor)` · depends on C2, C3, C7
- Owner: K9 · reviewed by K4, K6
- Adapters and fakes: `FakePipe` with injected stalls and drops.
- Ports: `D/transport/daemon-channel-client.ts:396`, `D/machines/remote-machine-supervisor.ts:170`, `remote-daemon-health.ts`, `D/machines/remote-routing.ts`, `D/transport/daemon-forwarded-agent.ts` · rows rebuild-link, rebuild-machine-away, port-ssh (forwarded calls)
- Must keep: A `MachineFault` crosses the wire with machine id, reason and wait; the answer names that machine and the procedure (d01c5d09a).
- Must keep: A lane is served only after it proves the link's credential: one per daemon start, kept in memory on both ends and carried over the ssh channel, never written to a file a session can read, and compared in constant time before any channel is handed out; a peer of the same user that cannot prove it (a session's process) is dropped. A call's id counts once per authenticated link, never across links.
- Must keep: A forwarded call acts as the machine that sent it, never as the person: it reaches a verb as that machine's hand, and only what the person did on that machine, as that machine's daemon vouches over the authenticated link, counts as the person.
- Must keep: A request dropped before its answer sends `Cancel { id }`, and the far end drops that call's run where it waits and answers it to no one; the link stays up (reports 182, 183).
- Must keep: A request whose body is 256 KB or more travels on the bulk lane, on a channel of its own, so it never queues in front of the control lane's calls; the far end answers the bulk lane as it answers control (4f68906b5).
- Must keep: A lane the far end lets go of before it says anything is a dial that failed: the link is Down and redials on its schedule. The link pings as it dials, and is Connected once the far end first answers, so ssh reaching a machine whose daemon is not serving never looks reached.
- Must keep: Slow, devbox busy and updating mean what TS meant: slow is a probe a heartbeat unanswered on a connection that spoke, and calls still go; devbox busy is a lane its daemon took and has said nothing on for a heartbeat, never down, so nobody starts the daemon again over it; updating lasts from the update's start, across the far daemon going, until its new daemon answers on a fresh connection or the update is called off, or the far daemon has been gone two minutes, when it reads down.
- Must keep: The person's Reconnect dials at once, past the wait the redials have grown to, and probes a link that is up.
- Must keep: The person files a report from ⌘K (`reports.file`) and reads the reports this machine and each linked machine keep (`reports.kept`); a machine that does not answer is named with why.
- Test: A request timeout with the link answering leaves the machine connected, with no redial; an unanswered probe redials once; eight concurrent timeouts send one probe (UPK-227).
- Must not migrate: KI-6: deadline-miss counters that retire the link; a forwarded call's link failure reaching the caller as its own daemon being down (d01c5d09a, UPK-222); a slow request marking the machine reconnecting (UPK-227)

#### D11 `sessions` · core · L · wave 2

Every session from spawn to gone: records, callsigns, rename, the scarf worn and the garden (`wear` moves a live session to another scarf, the person's `sessions.move`, which R2 hands on), which machine hosts it, states (working, resting, stalled, handed off, stopped by the daemon), peers by ref. A session the daemon stops keeps `stopped_from`, the state it was stopped from, on its record (and its `SessionView`) until it moves again, and its revive (`Revived`) returns it there when that was resting or handed off. A session's record owns its worktree, process group, board fills and given files; `end` frees all of them in one pass (unpushed commits to `refs/tend/archive/…`, worktree removed, group killed, pane closed, fills and files dropped). A tool's or a rule's `Cx::end` reaches `end` as C5's `Verb::End`, which R2 hands on with its caller: the record keeps the hand that started the session beside its parent (a Tendy or Tend starts one with no parent), and the code Tendies that handed it work in their own garden (`handed_by`); any other hand is refused `Denied`, and a session that has ended already is `Gone`. Done work archives at once; archives go after the garden's window (Home default 7 days), which R2 resolves from settings and hands in, and the sweep ends a live session resting past the idle window (Home default 3 days), its work kept as `end` keeps it (1719dceef, 5321c149d); the storage line per machine. Working, resting and stalled come from C6's `TurnEvents` (D5 fills it; this crate never depends on D5). At spawn it resolves the route with D6's `resolve_spawn`. A start under a key (C5's `Verb::Start { once }`, from `Cx::start_once`) keeps the key, by the hand that made it, on the session's record in the spawn's commit: a start that hand makes again under the key answers that session, live or ended until its archive is swept, and starts none; one with another scarf or brief is refused `Invalid`; a start that spawned nothing leaves the key free. At each turn end it asks `decide` and hands a move back through `TurnEvents::switch`; `end` has D6 `forget` the session in the same pass. `checkout` checks a worktree out for a live session through D15 and holds it in its record in one call (an ended one is `Gone`), and every spawn checks out the repository R2's `Parts.repositories` names for its scarf in its garden (the scarf's `repository` setting), on a branch named for the session, ending a spawn whose worktree cannot be checked out, so every spawn path (R2's, D20's) works in its own worktree, and the record keeps the skills a spawn names (`SpawnSpec.skills`, `SessionView.skills`), so every launch of the session, a relaunch's among them, carries them and works in the worktree it holds. Fills C5's `Roster` (an entry's `worktree` is its record's worktree holding), `OwnerState` and `SessionLookup` (`ended` answers from its slim ended rows, by id or callsign), and keeps the brief each session was started with for C5's `Words`, which R2 composes with D5's person lines.

```rust
pub struct Sessions; impl Sessions { pub fn spawn(&self, s: SpawnSpec) -> Result<SessionId, SpawnRefusal>; pub fn spawn_once(&self, s: SpawnSpec, once: &str) -> Result<Spawned, SpawnRefusal>; pub fn get(&self, id: &SessionRef) -> Option<SessionView>; pub fn host_of(&self, id: &SessionRef) -> Option<MachineId>;
                                     pub fn set_state(&self, id: &SessionId, s: SessionState); pub fn watch(&self) -> watch::Receiver<Arc<Roster>>;
                                     pub async fn wear(&self, id: &SessionId, scarf: ScarfId) -> Result<(), Refused>;   // C2's `sessions.move`: the live session wears `scarf` from the next roster read; an ended one is refused
                                     pub fn hold(&self, id: &SessionId, h: Holding) -> Result<(), AlreadyEnded>; pub async fn end(&self, id: &SessionId, why: EndReason) -> Ended;
                                     pub async fn sweep(&self, now: At, windows: &ArchiveWindows) -> Swept; pub fn storage(&self) -> StorageLine; }
impl From<Refused> for Refusal;   // the one C2 reading of a refusal, which R2 and D20 hand on: a refused transition (illegal, superseded, conflict) changed nothing and reads `Invalid`
pub enum Holding { Worktree(Worktree), Group(GroupId), Fill(RegionId, Fill), File(GivenFile) }
pub enum Spawned { Started(SessionId), Already(SessionId) }   // what a start under a key did: started this session, or answered the one its hand started under the key and started none
```

- `crates/tend-sessions` · depends on D1, D15, D6, C2, C3, C6
- Owner: K7 · reviewed by K3, K5, K6, K8, K10, K11, K12, K13
- Adapters and fakes: D1 on temp dirs; D15 on `FakeRepo`; `FakeTurnEvents` from C6; D6 with fake probes; fake processes; manual clock.
- Ports: `D/sessions/session-host.ts` (incl. :3445), `D/state/callsign.ts:41`, `D/sessions/session-peers.ts`, `C:368,410,613,631,653`, `lib/finished-pr-archive.ts`, `lib/worker-retirement.ts`, `stations/upkeep/clones.ts`, Backlog `io.ts` · rows port-callsigns, port-rename, port-peers, port-session-verbs, dec-handed-off, rebuild-lifecycle, rebuild-archive-page
- Must keep: A code Tendy ends a resting session it handed work to in its own garden (Brian, 2026-11-05, ending on merge: "ok"): R2 keeps the hand on the holder's record (`Sessions::handed`) when a code Tendy's hand-off in the garden it stands in reaches, revives or starts it, and `cancel` lets that hand end it only while it rests; the ending keeps the hand that ended it and the record the hand that started it. Another Tendy, one that handed it work from another garden, or one ending a working session is refused `Denied`.
- Must keep: A session's heading is always its callsign. The name its start gave it is kept on its record at identity revision 0, so a rename after it starts from 0 and a restart keeps it.
- Must keep: The run records `home`, `left_from` and `pinned {ladder, by, at}` (80559029c, 30f8dc18c, UPK-203, UPK-218).
- Must keep: D6's one timer wakes every live session: a spent account due a try is tried, and a session off its best rung moves back up without waiting for a turn (8775a4dc3).
- Must keep: the program a usage limit moved the conversation to is told it owns the work now (63280dbce1), and carries the cut-off turn on at once; the program a move back up lands on is told plainly the conversation moved to it, and no turn starts for that.
- Must keep: Session states move only through one transition table (which event may move a session from which state, and what is refused while archived). It is applied with a compare-and-swap on the state read, and a refusal is a typed no-op: illegal transition, superseded, or conflict.
- Must keep: The lifecycle diagram in the docs is drawn from the table by a snapshot test, so it cannot go stale.
- Must keep: a session's record names its launch folder, where the files its program reads at launch are kept: its own, by its id, under the launches root R2 hands in, so a relaunch after a rest or a handover writes them where the last launch did.
- Must keep: A minted or renamed callsign never starts with `s-`, so `Roster::find` can never read a callsign as a session id.
- Must keep: A rename names the session for the person from the identity revision it was read at (`rename_identity`, served as `sessions.rename`): its display name, its callsign until then, and `identityRevision`, which moves on with each rename that lands; one from a stale read is refused naming the name and revision that stand, and the callsign never changes (TS `IdentityRevisionMoved`).
- Must keep: An ended session leaves the live document at once: the document keeps one slim row per ended session (id, callsign, scarf, garden, dates), and the rest of its record lives in that session's own part, read only when someone opens it. Ending or sweeping a session writes its own part and row, never the others' (R-359).
- Test: A delegated child is in its supervisor's tree from the moment the delegate answers: the supervisor reads its state, transcript and report and can cancel it, whatever scarf the child wears; a child that ends without reporting reaches the supervisor as ended without a report, with its last words (devbox reports 46, 47, 51, 53).
- Test: Every pair of state and event not in the table is refused as an illegal transition and changes nothing; two racing transitions from one state leave exactly one applied and the other answered as a conflict.
- Test: With 1,000 ended sessions each holding 10 KB of history, ending one more hands `Files::write_atomic` under 20 KB, counted by the fake (R-359).
- Test: R2 runs the sweep at boot and every hour on the windows Home's `sweep.archive-days` and `sweep.idle-days` settings name (7 and 3 by default): a session resting past the idle window is ended by the next hour's sweep.
- Must keep: Lifecycle is per garden: the sweep ends a resting session on its garden's idle window and removes an archive on its garden's archive window, each read as that garden reads settings, Home's where it chose none.
- Must keep: The storage line per machine: each machine's live and archived sessions and worktrees, and the bytes its sessions and clones take beside its disk's size, measured on that machine and read over its link; a linked machine that does not answer is named with why.
- Must keep: a usage limit notes in the conversation the account, the provider's reason and where it moved or until when it holds (eebe895740), once a refused turn; a refusal that is no limit, or a decision to stay, notes nothing.
- Must keep: A helper whose refused turn Tend will not ask again wakes its planter once, naming the helper and the failure, each refused turn its own, a second after a resume included (de8cf9418f, R-481): a resting planter starts a turn on it (C6 `TurnEvents::wake`, which the daemon's `CutsCode` passes on), and a later wake never replaces one it has not read.
- Must not migrate: KI-8: "stopped by the daemon" reported as the agent's failure; KI-24: four reclamation paths and per-garden sweeps after the fact; CS-08 leaked processes; KI-6 (UPK-117): a session verb run on the wrong machine (`host_of` is the one answer R2's dispatch asks)

#### D13 `settings` · core · M · wave 2

Declared settings and secrets from tools and scarves: Home defaults, garden overrides, typed reads, one write procedure per id, which writes the whole setting or the place inside it a field's `path` names, by C2's `Setting::write` (null on the whole setting clears the choice, as the TS procedures' null clears a default; a place the setting does not hold, or a value its field cannot write, by C2's `Control::can_write` on the setting's whole value, is refused `Invalid`, whoever sends it), secret storage, sign-ins a tool needs.

```rust
pub struct Declarations; impl Declarations { pub fn of(toolsets: &[Toolset], scarves: &[Scarf]) -> Result<Declarations, Refusal>; }   // checked before any writer is held, so R2 refuses a clash before it boots
pub struct Settings; impl Settings { pub fn on(writer: Arc<Writer>, d: Declarations) -> Settings; pub fn read<T>(&self, garden: &GardenId, id: &SettingId) -> T; pub fn write(&self, at: Scope, id: &SettingId, path: &[String], v: Value) -> Answer; pub fn secret(&self, id: &SecretId) -> Option<Secret>; }
```

- `crates/tend-settings` · depends on D1, D4
- Owner: K11 · reviewed by K3, K8, K10
- Adapters and fakes: D1 on temp dirs; fixture declarations.
- Ports: `D/stations/station-credentials.ts:71`, `D/transport/procedures.ts:1466`, `packages/tend/src/station-config.ts` · rows fix-settings, fix-secrets
- Must keep: Fences are settings: one per scarf, set once in Home, edited through the one settings write path (F9).
- Must keep: A new garden starts with Home's settings and changes only what differs: `gardens.settings` shows what it reads and which choices are its own, `settings.write` chooses at Home or for one garden, and an ended garden's choices go with it.
- Must keep: A setting Tend reads for all of Home (agents' models, linked machines, automations, appearance) is chosen in Home alone: a garden's write is refused and a garden reads Home's.
- Must keep: `Declarations::garden_alone` marks a choice no other garden reads, not even Home's: `gate.safety` is one, as Yolo applies only to the garden that set it (lean, see 04's For Brian). `Declarations::home_alone` holds the person's defaults for a new garden, `gardens.newScarves`, `gardens.newSafety` and `gardens.newTemplate`, so no garden copies them; New garden opens on them and a garden keeps what it was made with.
- Must not migrate: KI-18: rulings hard-coded instead of declared
- Must keep: A garden reads its settings looking upward: its own choice, else the nearest garden's above it, else Home's (`Settings::look_upward`, handed D20's `kept_path`); a session's own garden reads as the garden the session stands in, a setting chosen alone included, so a helper's Safety is its planter's garden's and Yolo flows down to it (README "Settings and stores look upward; scarves don't").

#### D14 `templates` · core · S · wave 2

Templates as daemon data: the five shipped ones, `templates.list`, the write procedure, Home's locked flag, a garden naming its template.

```rust
pub struct Templates; impl Templates { pub fn list(&self) -> Vec<Template>; pub fn write(&self, t: Template, by: Hand) -> Answer; }
```

- `crates/tend-templates` · depends on D1, C8
- Owner: K11 · reviewed by K8
- Adapters and fakes: C8's fixture is this module's test of `templates.list`.
- Ports: (new; gardens-build-plan "Data the daemon lacks") · rows dec-views
- Must keep: A setting id names its owner: a toolset or scarf declaring an id outside its own namespace (a `fence.` id above all) is refused and named at load, and two declarations of one id are refused, never settled by whichever loaded first, so no declaration takes over a fence or another owner's setting.
- Must keep: A secret is read only through `secret()` by the toolset that declared it: `value` and every other read refuse a setting whose control is `Secret`, so no other path hands its text out.
- Must keep: A region may show what a code Tendy draws in one of its regions (`Source::Tendy`), live by that Tendy's rules, on any board.
- Must keep: A component placed on an agent's own board shows its live source there (`View::Placed`, resolved by `fill`): a code Tendy's region, the agent's own asks, its helpers or its desk; any other source fills nothing.
- Must keep: A garden shows the gardens made just inside it where its template has a Gardens region (`Source::Gardens`, `Own::Gardens(garden)`, `Data::gardens_in`): Home's shows those made inside Home and the Errands garden, and the count in its head is the cards it shows.
- Must keep: `templates.write` never says which garden a template came from: the garden a write names is dropped and the one a Tendy's save gave the template stays, so only a save puts a template in the library's name of a garden (run sheet 9h; was `02`).
- Must keep: A garden opens on the template the person's `gardens.start` names, and one that does not exist makes no garden; `templates.write` keeps the person's own, and the two reach no session or Tendy. A deleted garden's choice goes with it.

#### D15 `worktrees` · core · M · wave 1

One full repository per managed repo per machine, fetched once, and one worktree per Tendy. Archive refs are pushed through the Repo port (P6), the one push path. Keeps no state: it reads clones and worktrees through the Repo port, which P6 answers from Tend's own record beside the clones (each clone's origin and the worktrees added to it); a worktree's path names its owner, and the holding lives in the session's record (D11).

```rust
pub struct Worktrees; impl Worktrees { pub fn new(repo: Arc<dyn Repo>, w: World) -> Self; pub async fn checkout(&self, owner: &SessionId, spec: CheckoutSpec) -> Result<Worktree, CheckoutRefusal>; pub async fn release(&self, wt: &Worktree) -> Released; pub async fn archive(&self, wt: &Worktree) -> Result<RefName, RepoFault>; pub async fn held(&self) -> Vec<HeldWorktree>; }
```

- `crates/tend-worktrees` · depends on C3, C7
- Owner: K7 · reviewed by K12
- Adapters and fakes: `FakeRepo` from C7; P6's contract suite on temp repos.
- Ports: `lib/workspace-checkout.ts:54`, `lib/clone-{disposal,retention,services,transfer}.ts`, `lib/managed-workspaces.ts` · rows rebuild-worktrees, rebuild-clones
- Must keep: The worktree root's path has no dot-folder segment, so ignore rules a repository writes for its own tree (`.local/`, `.cache/`) never match a worktree's absolute paths and its tools see the same files as in a plain clone (devbox report 57).
- Must not migrate: Shallow clones; `gitNotDirectory`; a holdings table of its own: who holds a worktree is read through the Repo port

#### D16 `machines` · core · M · wave 2

One-shot machine work: provisioning, the remote user service under the Rust app's own name and data directory, install, update, downgrade, update holds, machine files, downloads, the memory floor, host reload, restart and sync. Each piece of remote work is a script run once through the machine's C7 `Pipe::run`, so a signed-out machine answers signed out as P7 reads it, and D16 runs no ssh of its own. It also keeps C7's `Links`: it starts a machine's D10 `Link` when it adds the machine and drops it when it removes one. The person's machines are Home's `machines.linked` setting (each machine's name and the ssh host that reaches it), which R2 declares and reads at compose and on each settings write: R2 adds each one not linked yet over P7's pipe and has D16 `start` its daemon, handing it D10's credential for this daemon start. A machine's daemon and its lanes run the staged build in `~/.local/share/<bundle>/current` from the machine's home folder (`far_command`), on the Rust app's install there.

```rust
pub struct Machines; impl Machines { pub async fn provision(&self, m: &MachineId) -> Answer; pub async fn update(&self, m: &MachineId, to: BuildId) -> Answer; pub async fn files(&self, m: &MachineId) -> MachineFiles; pub async fn admit(&self, ask: MemoryAsk) -> Admission;
                                     pub async fn wait(&self, key: &str, program: &str, by: StartedBy, on_waiting: impl FnOnce()) -> AgentAdmitted; pub fn ahead(&self, key: &str);
                                     pub fn add(&self, m: MachineId, pipe: Arc<dyn Pipe>); pub fn is_linked(&self, m: &MachineId) -> bool; pub async fn start(&self, m: &MachineId, credential: &LinkCredential) -> Answer; }   // `start` runs the staged build's `start`, which starts its daemon apart from ssh, taking over from one serving there
pub fn far_command(install: &Install) -> Vec<String>;   // each lane's command there (P7's `SshConfig.remote`)
pub async fn read_memory(w: &World) -> Result<MemoryReading, String>;   // this machine's memory through the world: `/proc/meminfo`'s `MemAvailable`, else macOS's `kern.memorystatus_level`
```

- `crates/tend-machines` · depends on D1, D10
- Owner: K9 · reviewed by K3
- Adapters and fakes: Fake `Link` requests; `FakePipe`'s `shell` for the scripts a machine runs, and its `refuse` for a machine signed out or out of reach. The memory line reads the machine through the world's files and processes (a fake `/proc/meminfo`, a scripted `sysctl`), each pass anew, and what a started program holds through `/proc/<pid>/status` or `ps` on `Running::pid`.
- Ports: `D/machines/machine-provisioner.ts`, `remote-user-service*.ts`, `remote-daemon-plan.ts`, `remote-downgrade.ts`, `remote-update-hold.ts`, `machine-files.ts`, `downloads.ts`, `memory-admission.ts:64` · rows port-ssh, port-memory, port-host-presses, port-downloads
- Must keep: The far daemon learns the link's credential only on its input, from the near daemon that starts it over ssh, never from a file or its command line.
- Must keep: Updating lets reads through and refuses changes; signed out and away refuse in their own words.
- Must keep: The person's presses on a linked machine (`machines.press`) carry TS's verbs for what runs there: Reconnect dials it now (`connections.rearm`); Restart starts a machine's daemon again once it has stopped, and is refused while it runs (`host.restart`); Reload starts a running machine's daemon again on the build it has staged, the new one taking over its sessions, and is refused once it has stopped (`host.reload`); Sync moves a machine onto the build this daemon runs, staged there already, reading updating until the new daemon answers, and a sync refused leaves the link as it stands (`host.sync`). While a machine updates only Reconnect runs.
- Test: Two `tend-daemon` binaries on one Mac, the far one in a temp home: the person's Reload has the far daemon taken over and the link connects again; the far daemon killed reads down and Restart brings it back, refused while it runs; Sync onto a build not staged there is refused and leaves the link connected, and once staged moves the far machine onto Home's build and connects on it; Reconnect answers.
- Must keep: A name two machines claim is refused naming both: `find` answers none for it, and an id still names its session.
- Must keep: Home's board shows each linked machine's sessions as that machine draws them, each naming its machine, never a session it shows for a machine it links to in turn.
- Must keep: The person's floor is kept across a restart and a handover; the floor taken away stays away.
- Must keep: Only an agent start waits for memory (R2's launch): it asks what its program was seen to hold (the 90th percentile, at least 256 MiB, 1 GiB before it was measured), a start Tend's judgment waits on goes ahead of every other, and its reservation ends once its program runs (2fd791825, 1b7f5e2a8).
- Must keep: A Linux launch with systemd --user runs the program in a transient scope sized from the floor (462beb6772): `MemoryMax` is half of what the floor leaves, `MemoryHigh` three quarters of that. The daemon's `ScopedProcesses` places only the program the launch starts in the session's folder, so every port spawns as it does.
- Must keep: Without systemd a launch is unchanged and one line says so (462beb6772); a machine that is not Linux never asks.
- Must keep: A kill in a session's scope tells that session, and a slowdown tells it once (462beb6772), from its `memory.events` read every 10 s; an ended session's scope is watched no more.
- Test: A spawn short of memory answers at once, its session reads waits for memory on the board, and it launches once memory frees.
- Test: A machine the person adds in Home's `machines.linked` is linked at once and its daemon started with the link's credential on its input.
- Test: The person's spawn naming a linked machine starts there (`sessions.spawnOn`), one naming this machine starts here, and one naming a machine this one does not link to is refused naming it.
- Test: The person's other session verbs on a linked machine's session run on that machine (`sessions.state`, `.abort`, `.delete`, `.rest`, `.revive`, `sessions.files.list` and `.files.read`), and once it has ended there it reads `Gone`.
- Test: Two `tend-daemon` binaries link over P7's pipe (a stand-in `ssh` on one Mac): the person adds the far one in Home's settings, its link connects, the far daemon is killed and Home starts it again, a session spawned there through Home shows on Home's board, and the machine taken out of the setting is unlinked.
- Test: Changing or removing a machine in Home's `machines.linked` takes effect at once: one given another host is reached there, one taken out is unlinked.
- Test: A linked machine whose link stays down has its daemon started again: when a start does not connect within a minute, and when a link that was up stays down past ten seconds; never once it is unlinked.
- Test: The rest of a remote session's verbs run on its machine: `sessions.show`, `.move`, `.await`, `sessions.holdings`, `.landed`, `.revealed`, `files.write` and `boards.drawn` of its board.
- Must not migrate: Setup sync and activation confirm that loop on a lost reply (Rebuild 5); the TS app's remote service name

#### D17 `phone-gateway` · core · M · wave 2

The home end of the phone line: pairing, sealed door, relay link, devices, `gateway.*` and `devices.*`.

```rust
pub struct Gateway; impl Gateway { pub async fn open(w: World, daemon: Daemon, port: u16, writer: Arc<Writer>) -> Gateway; pub async fn pair(&self, offer: PairOffer) -> Answer; pub async fn revoke(&self, d: &DeviceId) -> Answer; pub fn status(&self) -> GatewayStatus; }
```

- `crates/tend-phone` · depends on N2, D1, D2
- Owner: K9 · reviewed by K4
- Adapters and fakes: In-process relay fake from N2.
- Ports: `D/phone/phone-gateway.ts:71`, `sealed-door.ts`, `relay-link.ts` · rows port-pairing, fix-phone-line
- Must keep: Access, the seal and the phones are kept across a restart and a handover, so neither signs a phone out; the document holds a hash of a phone's credential, never the credential.
- Must keep: The in-flight cap counts the answers actually running, never request ids: a request reusing an id still in flight is refused, and a finished answer clears only its own flight, so a phone resending one id cannot run more than the cap at once.
- Test: The `tend-daemon` binary under a folder opens its door only once phone access is on, on this computer: a phone dials it over a real WebSocket, pairs with the code shown, reads the home's board over the line on the credential minted, and is signed out when revoked (binaries pair a phone over the door).
- Must not migrate: Whole-snapshot restarts

#### D19 `admission` · core · M · wave 1

Who may call what: the tool list derived on each call from the scarf the caller wears now (also the list half of `McpTools`, MCP's `tools/list`), and reach read from owner state, one admission function per verb class. Fills C5's `Admit` port; D3 calls it before the gate. A call names no target, so `admit` reads only the scarf worn; the module that serves a verb class calls that class's reach function on the typed target it acts on, before it acts (KI-5). Reads only C5's `Roster`, `OwnerState` and `ScarfBook`, so it starts in wave 1.

```rust
pub fn admit(call: &Call, roster: &Roster, scarves: &dyn ScarfBook) -> Result<Admitted, Refusal>;   // the scarf the caller wears now picks the tool
pub fn listing(caller: &SessionId, roster: &Roster, scarves: &dyn ScarfBook) -> ToolListing;   // each tool that scarf picks, with the input the book gives it
pub fn reach_session<'r>(caller: &SessionId, target: &SessionRef, roster: &'r Roster) -> Result<&'r RosterEntry, Refusal>;   // the caller or a session below it in its tree, whatever each wears
pub fn reach_held(caller: &SessionId, held: &Held, owners: &OwnerState) -> Result<(), Refusal>;   // what owner state has the caller holding
```

- `crates/tend-admission` · depends on C5
- Owner: K10 · reviewed by K7, K9
- Adapters and fakes: `FakeRoster`, and `Garden` as the `ScarfBook`, from C5.
- Ports: `C:1371-1404`, `D/sessions/grant-store.ts`, `grant-journal.ts`, `grant-call-projection.ts` · rows fix-grants
- Must keep: A `verdict` is admitted only from a caller whose scarf picks T12 (verdicts); any other caller is refused before the gate hears it, and a test says so on the fake `Cx` and the real one.
- Test: A tool whose work runs on another machine stays listed through a link timeout or drop; a call then answers `Refused` naming the machine and its link state (4388bf28c, UPK-230; optional).
- Test: A `tools/list` cancelled by a shutdown answers within the grace; nothing is let go (UPK-205).
- Test: A session's own credential reaches `tools/list` and every verb its scarf lists, on every machine, for every scarf and every garden node; there is no separate declare step for a credential to be refused (reports 5, 6, 8, 11).
- Must not migrate: KI-4: cached declarations patched by `movedFrom`/`holderFor`; KI-5: authority from caller input

#### D20 `gardens` · core · M · wave 3

Gardens: create, goal, end condition, delete (which ends its sessions), which scarves a garden picks, hand-off to a role resolved by the rule of the garden the hand-off names (C5's `Verb::HandOff { garden, .. }`), answering the session it reached, the standing Errands garden.

```rust
pub struct Gardens; impl Gardens { pub fn create(&self, g: NewGarden) -> Answer; pub fn end(&self, g: &GardenId, why: EndReason) -> Answer; pub fn resolve(&self, g: &GardenId, role: &RoleName) -> Resolved<SessionId>; }
```

- `crates/tend-gardens` · depends on D11, D13, D4, D14
- Owner: K11 · reviewed by K7, K10, K12, K13
- Adapters and fakes: Fixture gardens.
- Ports: `lib/delegate-requests.ts:10`, `stations/workers/station.ts:829` (one-off Workers) · rows fix-errands, drop-new-station, dec-handoff, drop-requests-panel
- Must keep: Each garden but Home runs one code Tendy of its rules, standing in the garden it tends and alone there: the code scarf the garden picks (`plan`, which plans and lands, or Upkeep's), else the empty `no-rules` (Brian, 2026-11-05: "1a"). R2 starts it as the garden is made, by any path, and at boot for a garden where no code Tendy stands; it ends with the garden, and one the person stopped stays stopped. The Lander is no pick of its own.
- Must keep: A garden whose rules change runs a code Tendy of its rules now, and the one of its old rules ends for good: R2 brings each garden to its rules as the daemon comes up.
- Must keep: A note stays on its garden's board, from a hand in it or in Home alone, and the same words only move its time.
- Must keep: A start from a new-agent draft is finished once its first message is delivered; the answer carries the session whose board opens (bac3089d0, UPK-216).
- Test: A hand-off whose resolved holder is gone (not archived) drops that holder from every binding naming it and resolves again, starting a new holder under the same role; an archived holder is revived; the answer says which (64ba05134).
- Must keep: Home holds the standing roles R2 names at open, each in its scarf, its holder kept across a restart while its scarf stays the same; a role R2 no longer names is dropped.
- Must keep: A session and a code Tendy start in the garden the person names, one that picks their scarf, and go when it ends; the board groups sessions by garden.
- Must keep: A lower garden can only add rules: a garden runs the code scarf it picks, and the gardens it sits in, Home aside, add theirs to what it picks (`Gardens::picks`, so its code Tendy, its plan and the store its rules keep are its own), and a garden picking two code scarves is refused `Invalid` (Brian, 2026-11-02: "A garden's rules cover everything below it, and a lower garden can only add rules").
- Must keep: A garden picks its own scarves and inherits no agent scarf: outside Home, starting a Tendy, changing its scarf and holding a role each take only a scarf its garden picks, and a refusal names what it picks.
- Must keep: A hand-off to a garden on another machine goes through Home and is held like mail while Home is away.
- Must keep: A garden lives on one machine, chosen when it is made: that machine keeps its record and checks what it picks, Home shows it from its last read, and what it starts runs there.
- Must keep: Only the person starts a garden: `gardens.create` and `gardens.end` answer the person's app alone, no session's credential reaches them, and a Tendy may only suggest one.
- Must keep: A garden made from a suggestion is made inside the garden its Tendy stands in; the person's own is made inside Home, and Home and the Errands garden inside none.
- Must keep: A garden made from a suggestion opens on the template the suggestion names, which every suggestion carries, and one whose template has gone makes no garden; its Safety setting comes from the person's new-garden defaults unless it is made inside a Yolo garden (run sheet 9g (b); the defaults half is a lean, not Brian's words).
- Must keep: A garden made inside a Yolo garden starts on Yolo, and any garden can go Yolo alone under a reviewing one: Yolo is each garden's own setting, and only the person's credential sets it (Brian, 2026-11-04; run sheet 9g (a)).
- Must keep: Switching a garden's Safety setting carries every garden made inside it, at any depth, on its machine: the person is shown each first, `gardens.safety` refuses a list that is not the daemon's own and changes nothing then, and `settings.write` switches one garden alone, refusing a switch that would carry any.
- Must keep: A garden takes the next free colour and keeps it, stored on its record: no two live gardens share one, an ended garden frees its own, and Home has none; past the palette's seven a tile takes a hue of its own (Brian, 2026-11-02: "As long as colors are a way to identify gardens and scarfs this is fine.").
- Must keep: Each agent scarf keeps a colour of its own, kept in the state document, so a scarf compiled in later takes a free one and moves no other; Home's and a code-only scarf take none, and no agent scarf ships without a sprite edition for its colour.
- Must keep: A scarf knitted for one garden (T20) is picked by that garden alone, beside what its record picks, and takes no colour: it wears grey until its colour is ruled.
- Must keep: Home's Tendy reads any garden as its board shows it (`GardensCall::Read`): its goal, end, notes, the plan it keeps and the sessions working in it; a hand in another garden reads only its own, refused `Denied`.
- Must keep: A garden need not have a goal: a blank one makes a garden with none, which its template simply does not show (README "Gardens all the way down": "A goal is something a template may show, not something a garden must have.").
- Must keep: Every session tends a garden of its own, named by its id: it sits inside the garden the session stands in, picks the scarves the session's scarf lets its helpers wear (`Scarf.helpers`), and ends with the session; no garden made from a name takes a session's id (README "Gardens all the way down"; Brian, 2026-11-04: "every worker has a tendy and a garden recursively").
- Must keep: A session starts a helper only in a scarf its own scarf lists, and the helper stands in the session's own garden with the session as its parent, so the session tree and the garden tree are one (`Caller::starts_in`; Brian, 2026-11-02: "The planter's scarf lists what its helpers may wear, often just itself.").
- Must keep: A workflow's step may wear any scarf the garden its runner stands in provides, not only those the runner's scarf lists for its helpers, and still stands in the runner's own garden as its helper (`Cx::start_once`, a start under a run's key; Brian, 2026-11-05: "no, all the scarves the garden provides").
- Must keep: A garden's own work stands in that garden, whoever starts it: `Cx::start_in` starts in the garden the caller works in (`Cx::garden_worked`), and in Home only for a caller standing in Home, refused `Denied` anywhere else, the Safety reviewer's start included, so a plan's step stands in the plan's garden rather than as the presser's helper, and a helper never reaches Home's every scarf.
- Must keep: A Tendy finds hand-offs, settings and what its scarf keeps by looking in its garden and upwards (`Gardens::path`, `kept_path`, `stores_in`): a hand-off reaches the role the nearest garden binding it holds, starting a holder there; what a scarf keeps is the nearest garden's that picks it, else Home's; a session's own garden keeps neither settings nor stores, so its helpers read their planter's garden (README "A Tendy stands in the garden above the one it tends. Hand-offs, settings and what a scarf keeps are found by looking in that garden and upwards.").
- Must keep: A worker's garden ends with the worker, and its helpers' gardens with it: ending a session ends every helper standing in its own garden, at any depth, and closing a garden ends its workers and so their helpers (Brian, 2026-11-04).
- Must not migrate: Hand-off routing kept in an agent's brief or memory; a standing refusal repeated on every press when a hand-off's holder is gone (64ba05134, UPK-229)

#### D21 `boards` · core · M · wave 3

Board regions filled by agents and rules: fill a region with a page or a view (refused naming the free regions), kept in the filling session's record so ending it frees them; `board.read`, read as image, page capture and text, presence, reveal; filters saved per board.

```rust
pub struct Boards; impl Boards { pub fn fill(&self, s: &SessionId, region: &RegionId, f: Fill) -> Answer; pub fn read(&self, b: &BoardRef) -> BoardView; pub async fn image(&self, b: &BoardRef) -> Png; pub fn presence(&self, b: &BoardRef) -> Vec<Viewer>; pub fn save_filter(&self, b: &BoardRef, f: Filter) -> Answer; }
```

- `crates/tend-boards` · depends on D14, D11
- Owner: K11 · reviewed by K2, K7
- Adapters and fakes: Fixture templates; fake page renderer; D11 on temp dirs.
- Ports: `C:853,918`, `D/boards/page-captures.ts`, `page-text.ts`, `page-source.ts`, `board-image.ts:14`, `D/sessions/board-presence.ts:166`, `session-boards.ts`, `D/state/page-filters.ts:56` · rows fix-board-tools, fix-pages, port-board-image, port-presence, fix-filters
- Must not migrate: KI-25: a page that renders empty; shape ops and the arrow router; KI-27: a filter per page
- Must keep: A code Tendy draws on its own board: its buttons and any region its template leaves to be drawn, each whole; it holds no record, so what it drew is kept in the state document until its garden ends it. It draws views, never a page.
- Must keep: An agent reading a board hears who is looking at it: a look the app makes (`boards.look`) lasts 30 s unless it is renewed.
- Must keep: An agent reads a board as an image only as an app showing it draws it: each pane showing a board listens for an ask to capture it (`boards.captureListen`), a read hands its ask to one pane on that board and takes its picture if answered within 4 s (`boards.captureAnswer`), kept as a PNG whose path `board.image` answers; a board no app shows is refused in words, never drawn empty or from its text.
- Must keep: A garden's Tendy saves its own board into the person's library: `board.saveTemplate` keeps the whole board as a template and `board.saveComponent` one region as a component. Each region keeps a live source, what the daemon knows or what a code Tendy draws by its rules, never what an agent drew: a region it drew on with no source named is refused naming it, and a drawing is no source (Brian, 2026-11-04: "There will never be a screen."; run sheet 9g (c)).
- Must keep: A saved part names only a source the saving agent's own garden shows, whether named or kept from the board's own template: its goal, plan, notes, scarves, the agent's own asks, or what the agent's own board shows, or a region a code Tendy standing in that garden draws; what Home, Settings and the Safety gate show of every garden (gardens, every ask, health, settings, refused calls, log groups, Safety) is refused `Denied` unless the saving agent's own board shows it. Home's Tendy's board is Home's garden, so it saves Home's own regions and nothing Home does not show (run sheet 9h).
- Must keep: A template saved from an agent's board leaves out each region that would fill nothing on a garden's (its chat, header, desk and own asks, and a region left to be drawn), naming them under `left`, so a garden opening on it shows no empty region; a board with nothing left is refused `Invalid` (run sheet 9h). A component keeps its region as it is.
- Must keep: A Tendy reads which code Tendies stand in its garden and the regions of its own board each draws, its state, its buttons and what its template leaves to be drawn (`board.library`'s `tendies`), so it can bind a region to one; a region bound to a code Tendy elsewhere, or to a region it does not draw, is refused `Denied` (run sheet 9h).
- Must keep: A save takes an id no template or component has, so it never replaces one; only a session saves, from its own board, in the name of the garden it stands in; the library lists what was saved, from which garden, to every garden's picker (`templates.list`) and to every Tendy (`board.library`).
- Must keep: A Tendy places a saved component on a region of its own board that its template leaves to it (`board.place`): the region shows the component's live source, never what an agent drew, so no model keeps it up (Brian, 2026-11-05: "that and templates"; run sheet 9i (d)). Only the daemon's place puts a component on a board: a drawn view holding one is refused `Invalid`. A source outside the placing agent's garden's scope is refused `Denied`, and one the board cannot show `Invalid`: an agent's own board shows a code Tendy's region, its own asks, helpers or desk, and Home's stand-up (Home's Tendy's board is Home's garden) what a garden's board shows.
- Must keep: A template saved from a board keeps each placed component's source and names the component (`Region::component`), so a template lists the components it uses (`Template::uses`, `board.library`'s `uses`).
- Must keep: A component joins a template saved from the caller's garden (`board.joinTemplate`) as one more region under its last row, as wide as the template, showing the component's live source; Tend's own templates and another garden's are refused `Denied`, and a source that shows only on an agent's own board, or a component the template already uses, `Invalid`.

#### D23 `monitors` · core · M · wave 3

Monitors for every Tendy: wake at a time, on a schedule, on a condition; first check gets `previous: None` and runs when added; commands go through admission.

```rust
pub struct Monitors; impl Monitors { pub async fn add(&self, owner: &SessionId, m: MonitorSpec) -> Result<MonitorId, Refusal>; pub async fn remove(&self, by: &Hand, id: &MonitorId) -> Result<(), Refusal>; pub fn list(&self, owner: &SessionId) -> Vec<(MonitorId, MonitorSpec)>; pub async fn revive(&self) -> usize; }   // `list` and `remove` serve C5's `Verbs::monitors` and `Verb::Unmonitor`
```

- `crates/tend-monitors` · depends on D1, D3, D11, D26
- Owner: K6 · reviewed by K7, K10
- Adapters and fakes: Manual clock; fake runtime events; the real D26 for `Wake`.
- Ports: `lib/worker-monitors.ts`, `lib/monitor-runtime.ts` · rows fix-monitors
- Must keep: A Tendy holds at most five monitors (`MONITORS_PER_OWNER`); the sixth is refused until one is removed.
- Must keep: A check monitor's action may wake another Tendy: `then: Wake { to: SessionId, body }`; `to` is checked at add against whom the owner may mail, and delivered through D26 mail (1f9d4d522, UPK-197).
- Must keep: While automations are off, a monitor's wake waits; it goes once they are on, and the periods it missed meanwhile are skipped, not woken one by one.
- Must keep: A monitor is removed only by the session that owns it or by the person: `remove` takes the caller and refuses anyone else, naming the owner, so no session ends another's watch.
- Must keep: Each monitor is kept with when it was added and its check's last answer, so a restart or a handover runs it again on the same schedule (R2's release calls `revive`, once the sessions it wakes are back); a moment that passed meanwhile fires then, a check whose answer changed meanwhile wakes, and one whose owner ended meanwhile stays ended.
- Must keep: a monitor whose first check the gate has not allowed is never added: a first check refused refuses the add with its reason, and one the gate is still deciding (`Queued`) refuses it saying so, so no monitor runs a check the gate never let through. The monitor keeps the call its first check passed (`CallHash`), and each repeat names it.
- Must keep: only a repeat check is made as the monitor's; the first is its author's call (`McpTools::check` for each repeat, `call` when the monitor is added, so the gate judges the check once as its author's).
- Must keep: A firing's mail opens with one line naming the monitor and why it fired, above its author's words (ebe332a8f, UPK-174).
- Test: Every Tendy, whatever scarf it wears or garden node it stands in, can add, list and remove monitors (UPK-196).
- Must not migrate: KI-E: an absent previous value; monitors only for Workers

#### D24 `tendies` · core · M · wave 3

Code Tendies: running a scarf's rules as a Tendy on a chosen machine, its log, buttons, the four states, health, one restart then stop (counting runs that `Crashed`, never runs that `Failed`). Its rules act as `Hand::Tendy(id)`, so its asks are its own (`Asker::Tendy`): waiting on one is its `WaitingOnYou` state, the ask shows in Home's asks, and the person's answer wakes its rules (`Event::Answered`). It keeps which Tendies run here, and which stopped (the person's stop or the second crash), over the state writer, and offers `revive()`: the daemon after a handover brings back each one that ran, as the same Tendy hearing `Started`, and keeps each stopped one stopped (D32 calls it once, before release).

```rust
pub struct Tendies; impl Tendies { pub fn start(&self, scarf: &ScarfId, on: &MachineId) -> TendyId; pub fn state(&self, t: &TendyId) -> TendyState; pub fn log(&self, t: &TendyId, from: Cursor) -> Vec<LogRow>; pub async fn press(&self, t: &TendyId, b: &ButtonId) -> Answer; pub async fn stop(&self, t: &TendyId) -> Answer; pub async fn revive(&self) -> usize; }
```

- `crates/tend-tendies` · depends on D1, D3, D4, D11
- Owner: K7 · reviewed by K3, K8, K10, K12, K13
- Adapters and fakes: Fixture scarves; manual clock.
- Ports: `D/stations/station-health-watch.ts:98`, `renderer/shell/station-history-menu.tsx:29` · rows rebuild-hosting (health), dec-history
- Must keep: A code Tendy that raised an ask still open waits on it after a restart or a handover (R2 tells it from D27).
- Must keep: A code Tendy runs in the garden the person starts it in, one per scarf in a garden, with that garden's store and hand; ending the garden ends it for good.
- Must keep: Home's standing Tendies (Pantry, Tunnels, GitHub, the Safety gate) start in Home at boot, in `revive`, unless the state document holds them, so the person's stop stands; what their rules do on their own stays behind `automations.run`.
- Must keep: A run that waits holds up its own Tendy alone: each Tendy hears events one at a time and in order, every roster change among them, and a tick due while it still runs is skipped; the other Tendies go on.
- Must keep: A Tendy's outage shows in its listing and core hands it on to nobody: a scarf that wants it reads `tendies.list` or `overseer.machines` and hands it on by its own rules.
- Must keep: A press on a code Tendy's board reaches its rules with the input it was drawn with, and a press its board does not draw is refused.
- Must not migrate: Restart forever with backoff

#### D26 `mail` · core · M · wave 2

Mail between Tendies, on one machine or across machines (home mail): the address parsed at the edge, readiness as one enum, idempotency keys, long text as an attachment, delivery through `Turns`; mail for a Tendy hosted elsewhere goes over that machine's link in C7's `Links`. Who a Tendy is, where it lives and whether it has ended come from C5's `SessionLookup`, so it starts in wave 2 without D11: an address no live session holds is refused `Gone` when `ended` answers true, a session that ended before this daemon started among them, else `Unknown` with the closest live ids (KI-A). A tool's or a rule's `Cx::mail` reaches it as C5's `Verb::Mail`, which R2 hands to `send` with the caller's hand. `address` reads an address as `send` would, by id or callsign, so a module that mails (D31) checks it first and refuses with the same words.

```rust
pub struct Mail; impl Mail { pub fn new(sessions: Arc<dyn SessionLookup>, links: Links, writer: Arc<Writer>, w: World) -> Self; pub fn address(&self, to: &SessionId) -> Result<SessionId, Refusal>; pub async fn send(&self, from: Hand, to: SessionId, m: Message) -> Answer;
                 pub async fn collect(&self, by: Hand, input: Value) -> Answer; pub async fn courier(&self); }   pub enum Readiness { Ready, Wait(WaitReason), Gone(GoneReason) }
```

- `crates/tend-mail` · depends on D1, D5, D10
- Owner: K6 · reviewed by K7, K8, K9, K11
- Adapters and fakes: The real D5 driven by `FakeProgram`, never a fake of `Turns`; two daemons' links over `FakePipe` for home mail; `FakeLookup` from C5.
- Ports: `D/sessions/session-mail.ts`, `mail-delivery.ts`, `D/conversations/message-delivery.ts`, `D/stations/station-requests.ts:101`, `D/machines/home-mail.ts` · rows fix-mail, port-ssh (home mail)
- Must keep: Delivered mail lives in the receiving session's conversation, never inline in a session record or the state document, so no ended session's mail rides along in a commit (R-359).
- Must keep: Mail for a session the far machine does not host is handed up: links run from home only, so it waits in that machine's outbox, answered queued, never as a session that does not exist, until home's courier collects it (`mail.collect`); home delivers it only from a sender the forwarding machine hosts, signed from home's own record of that sender, each letter once, and tells the sender when it cannot be delivered (74e1aef0c, b8858539b, ed931476c, e922ace08).
- Must keep: The outbox and who collects it survive a restart and a handover; a letter the state document refused is refused to its sender, never answered queued.
- Test: `mail_both_ways_between_machines` (C9 scenario, groups 2, 6; D26, D10, D16, R2): a session on Home mails a session on the devbox, which Home's roster lists from the devbox's own, and the devbox session mails back; each mail arrives once in its receiver's conversation, the one handed up signed from Home's own record of its sender, though Home collects again.
- Must keep: Mail parked for a session the daemon stopped is kept in that session's folder until it is delivered, so a daemon that dies before the revive loses none of it.
- Must not migrate: KI-2: per-state cases in a retry loop; KI-A: mail to a role or the person (they are a hand-off and an ask); KI-9

#### D27 `asks` · core · M · wave 3

Asks: raise (each its asker's own, a session's or a code Tendy's, as `Ask.from` names it), answer by verb with the answered-by stamp, withdraw, close, undo, `answer_by` (informs only, raised once), long fields and sign-in links, secret answers, open asks across machines read over each machine's link in C7's `Links`.

```rust
pub struct Asks; impl Asks { pub async fn raise(&self, by: &Hand, a: Ask) -> Result<AskId, Refusal>; pub async fn answer(&self, id: &AskId, a: AnswerBody, by: Hand) -> Answer; pub async fn withdraw(&self, id: &AskId, why: String, by: &Hand) -> Answer; pub async fn close(&self, id: &AskId, why: String, answered_elsewhere: Option<String>, by: &Hand) -> Answer; pub async fn undo(&self, id: &AskId, by: &Hand) -> Answer; pub async fn open(&self) -> Vec<OpenAsk>; pub async fn resume(&self); }
```

- `crates/tend-asks` · depends on D1, D11, D5, D10
- Owner: K6 · reviewed by K3, K7, K9, K11
- Adapters and fakes: The real D5 driven by `FakeProgram`, never a fake of `Turns`; `FakePipe` links; manual clock.
- Ports: `C:473-602`, `D/sessions/session-asks.ts:42`, `sign-in-asks.ts:37`, `open-asks.ts`, `packages/protocol/src/open-asks-wire.ts:5` · rows dec-asks, port-answer, port-askopen, port-secret, fix-open-asks, fix-withdraw-ask, dec-answer-by, dec-undo
- Must keep: `asks.withdraw {ask, why}` is the raiser's alone (an agent its own, a rule its scarf's own); another session closes a session's ask that went stale or was answered elsewhere (`close`, the agent's `messages.withdraw` with `answeredElsewhere`), settled with the closer and why, its asker told in the closer's own voice (mail, never Tend's and never shaped as the person's answer) who closed it, why and what it says the person answered elsewhere, and a code Tendy's ask closes only through it or the person (4ecaf956b, UPK-288); an answered ask stays answered; a withdrawn ask settles `by: asker` with the why and mails no one (UPK-194).
- Must keep: The person's words to a session that holds open asks it raised carry one Tend line naming each by id and first question, with how to withdraw one the words answer (3ca18c192).
- Must keep: An ask field with a display cap (an option's label, its consequence) is clipped at a character boundary by its constructor, the full text kept in the option's `whole` (C2); a capped field never refuses the ask (reports 100, 101).
- Must keep: only the hand that answered takes its answer back: an answer keeps the hand that gave it, and `undo` refuses any other hand `Denied`, here or forwarded from another machine.
- Must keep: An ask's asker is the caller, never what the ask says: `raise` takes the caller's hand and sets the asker from it, and the daemon mints the ask's id, so no session raises a question in another's name or takes over an id already held.
- Must keep: Every ask is a part of the state document, changed before anything answers, so a restart or a handover keeps it open or settled as it was; an answer inside its Undo can still be taken back, and goes once when the Undo is over (R2's release calls `resume`, once the sessions are back).
- Must keep: A secret ask keeps its sign-in page, so the person's field shows the link beside it (650eae4b66); an ask that names no field is a choice.
- Must keep: A sign-in page an ask names is an absolute https address with no user in it; any other ask is refused `Invalid` as raised.
- Must keep: A secret's answer is never kept: it waits in memory until it goes to its asker, and the state document and the answer said back carry a placeholder. A session asker still hears it through its conversation, so it lands in that transcript (logged in 02).
- Test: An ask whose option label and consequence run past their caps is raised, shows clipped text, and keeps the full text (reports 100, 101).
- Must not migrate: KI-26: a press that silently does nothing when the asker is gone; asks left open after the condition that raised them cleared (UPK-194)

#### D28 `gate` · core · M · wave 1

The call gate every gated call passes through: calls to Tend's MCP tools, which D3 sends after admission and before the tool (D28 fills C5's `Judge` port, which D3 calls), and a program's own commands, which arrive from the helper's `hook` job through `permissions.judge`. One at a time per session, the 45 s wait (past it, `Judgment::Pending`: still deciding, neither refused nor unavailable, which R2 answers the hook as `pending`), late verdicts, refusal counting, repeat, `stopAfter` (the turn stopped through C6's `TurnEvents::stop`, by Tend), Allow once, the journal, fail closed. Asks the checker through C5's `Checker` port (D3 fills it); reads sessions from C5's `Roster` and the person's words from C6's `TurnEvents`; holds no policy. Depends on no daemon module, so it starts in wave 1.

```rust
pub type SafetyOf = Arc<dyn Fn(&GardenId) -> SafetySetting + Send + Sync>;   pub struct Gate; impl Gate { pub fn new(checker: Arc<dyn Checker>, safety: SafetyOf, roster: watch::Receiver<Arc<Roster>>, turns: Arc<dyn TurnEvents>, w: World) -> Self; pub async fn judge(&self, c: GatedCall) -> Judgment; pub fn allow_once(&self, check: &CheckId, by: Hand) -> Answer; pub fn journal(&self) -> Vec<Check>; }
```

- `crates/tend-gate` · depends on C5, C6
- Owner: K10 · reviewed by K6, K7, K13
- Adapters and fakes: `FakeChecker` and `FakeRoster` from C5; `FakeTurnEvents` from C6 scripts the person's words; manual clock. C9's scenarios run it over the real D5 driven by `FakeProgram`.
- Ports: `D/permissions/call-gate.ts:103-351`, `gated-asks.ts:24`, `gated-sessions.ts`, `D/sessions/session-host.ts:1386-1536` · rows dec-safety (gate half), dec-gate-asks
- Must keep: A repeat refusal and the refusal count hold only within one stretch of the person's words: a call refused before the person's next message in that session is judged again after it (devbox report 31).
- Must keep: A verdict counts only in the stretch of the person's words it was judged in: when the person speaks, every pass from an earlier stretch (a late allow, an allow-once) is dropped, and a call joins a check still being decided only when that check began in the current stretch; otherwise the checker is asked again.
- Must keep: A refused call the person dismisses stays in the journal, marked dismissed; only the person dismisses, and only a refused call (`dismiss`, served as `refusals.dismiss`).
- Must keep: The Safety checker always stands: no garden picks it, so none goes unjudged. `Gate::judge` is the one place a garden's Safety setting (`gate.safety`) takes effect: Reviewing goes on as ever, Yolo asks no checker, journals the call as `Decided::Yolo` and allows it. It holds for that garden alone: another garden, Home included, reads its own.
- Must keep: A late verdict a read's caller waits for reaches it: an allow leaves no pass behind, a refusal counts toward its stretch, and an allow after the person spoke runs nothing (62ff6ecc9).
- Must not migrate: The PR lease check; the lead's own word

#### D29 `files` · core · S · wave 3

A session's desk: file tree, reads and writes in its worktree (the path comes from the session's record in D11), reveal, attachments in, `files.give` out (answering the copy it holds); given files are held in the session's record so ending it frees them.

```rust
pub struct Desk; impl Desk { pub fn tree(&self, s: &SessionId) -> Tree; pub fn reveal(&self, s: &SessionId, p: &RelPath) -> Answer; pub fn give(&self, s: &SessionId, f: GivenFile) -> Answer; }
```

- `crates/tend-files` · depends on D11
- Owner: K7 · reviewed by K3
- Adapters and fakes: Temp-dir files; D11 on temp dirs.
- Ports: `D/sessions/session-files.ts`, `given-files.ts`, `session-reveal`, `D/transport/attachment-routes.ts` · rows port-desk, port-downloads, port-attachments

#### D30 `isolate` · core · S · wave 2

Saved code and the isolate: agent code runs in QuickJS embedded in the daemon (`rquickjs`), as its session (found through C5's `SessionLookup`), judged like its own calls, under size, call, memory and time limits; the engine has no host bindings, so its only way out is `IsolateApi`. Every call the code makes, a tool call or a workflow's `agent()`, comes back through `IsolateApi`. The isolate is the agent-program boundary (F10), so Tend's `agent`, `parallel`, `pipeline` and `phase` shim that runs inside it is allowed JS.

```rust
pub struct Isolate; impl Isolate { pub fn new(w: World, sessions: Arc<dyn SessionLookup>) -> Self; pub async fn run(&self, s: &SessionId, src: Source, api: Arc<dyn IsolateApi>) -> IsolateAnswer; }   // each run gets a fresh QuickJS runtime on a thread of its own, so busy code holds no daemon worker; its time limit reads w's clock
pub trait IsolateApi: Send + Sync { fn call(&self, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer>; fn agent(&self, step: StepId, scarf: ScarfId, brief: Brief) -> BoxFuture<'_, Answer>; fn phase(&self, name: &str); }   // the code reports through this and nothing else
pub mod saved { pub struct Saved; impl Saved { pub fn new(isolate: Arc<Isolate>, writer: Arc<Writer>) -> Self; pub fn held(&self, s: &SessionId) -> Vec<SavedCode>; pub async fn forget(&self, ended: &[SessionId]); } pub struct Late; pub fn toolset(late: Arc<Late>) -> Toolset; pub const TOOLS: [ToolId; 5]; }   // code.save, code.list, code.get, code.remove, code.run; R2 lists the toolset, has every agent scarf pick TOOLS, serves Late once D1 opens, and serves `code.held` to the person
```

Built (saved code, SC-02/03/04): `code.save` keeps a named record on the session's shelf in the state document (`saved-code/<session>`: kind, source, args, sha256, revision, savedBy, savedAt, runs), `code.list` lists it without sources, `code.get` and `code.remove` by name, and `code.run` runs a program in the isolate. A program is `async (tools, args) => …`; `tools.x(input)`, by the tool's id, its MCP name or the MCP name with the program's server prefix (bafd2d76d), and `tool(name, input)` call the session's own `Cx::call`, so admission and the gate judge each as the session's own (b763ea4c5), and each answers `{result, isError, text}`, a refusal included, and the program goes on. The workflow verbs and `code.run` itself are out of its reach. Its answer is `{result, log: [{tool, isError}], ms}`; a throw, a run past 55 s (waits included, inside every call's `TOOL_DEADLINE` so the cut is noted) or an answer past 64 KiB is refused saying why (0b5b820e4). A session runs one program at a time (5e5d3c755). Each run is noted on the record it ran (count and the last 20, the error's first line), never on one saved again meanwhile, and a failed note is logged, never fails the run (9cfa5a38a, ab23cf258). The person reads a session's code with sources through `code.held`, shown on its desk (A13, 28d542fe7). A shelf is forgotten as D11's sweep removes its session's archive (`Saved::forget`).

- `crates/tend-isolate` · depends on C3, C5, D1
- Owner: K11 · reviewed by K7
- Adapters and fakes: The fake `IsolateApi` drives tests; no process is spawned. Saved code runs in `tend_sdk::testing::Garden` over D1 on its in-memory files.
- Ports: `D/isolate/isolate-runner.ts:25`, `C:1529-1571`, `D/sessions/saved-code.ts`, `code-run.ts` · rows port-isolate
- Must keep: A refusal that stops the session's turn cuts the session's running `code.run`, which answers that refusal: R2 hands D28 turn events whose Tend stop calls `Saved::turn_stopped` before the refused call answers (TS 397b81b71, SC-03).
- Must keep: The engine is the boundary: a run gets a fresh QuickJS runtime with no host bindings, no module loader and no timers, and the only functions in reach are the ones that call `IsolateApi`, so saved code acts only through calls Safety judges.
- Must keep: A saved program's every call is the saving session's own `Cx::call`, judged and admitted as its own, so a program adds no reach; only that session saves, lists, runs or removes its code, and only the person reads it from outside.
- Test: A saved program run with args calls a Tend tool by its id, its MCP name and its server-prefixed MCP name, and answers its result and a log naming each tool; a call its session could not make answers `isError` and the program goes on.
- Test: A second run while one runs is refused, and a run past its limit is cut, saying so, and noted on its ledger.
- Must not migrate: A runner port with one adapter

#### D33 `workflows` · core · M · wave 3

Workflows as code, the way Claude Code writes them: a script with a pure-literal `meta` (name, phases) and a body of `agent({scarf, brief})`, `parallel`, `pipeline` and `phase`, run by the isolate (D30) in a garden. Each `agent()` arrives through D30's `IsolateApi` and starts a Tendy wearing the named scarf in that garden through `Cx::start_once`, so the garden's hand-off rule (D20) applies once R2 wires it; its key names the run and the step's content key, so two runs of one script share no step and a step whose start answered before its journal entry was written answers that Tendy again on resume, starting none; its answer is the step's result. Every step is written to a run journal in the state document (D1): a content key (a hash of the previous step's key, the brief, the scarf, the model choice, the answer schema and the versions) to session, and its answer once it has one. Re-running the script replays completed steps from the journal and starts only the rest (Claude Code's resume), so a run may die on a handover and the new daemon re-runs it. The workflow's shape is derived, never drawn: the phases come from `meta`, the live nodes and edges from the `agent()` calls `IsolateApi` reports, and the person or an agent changes a workflow only by editing its code.

```rust
pub struct Workflows; impl Workflows { pub async fn run(&self, g: &GardenId, src: Source, args: Value) -> RunId; pub async fn resume(&self, r: &RunId) -> Answer; pub fn view(&self, r: &RunId) -> WorkflowView; pub fn stop(&self, r: &RunId) -> Answer; }   pub struct WorkflowView { pub phases: Vec<Phase>, pub nodes: Vec<Node>, pub edges: Vec<(NodeId, NodeId)> }   // a node names its Tendy, scarf, state and board path
impl IsolateApi for RunApi { /* agent(): journal hit answers at once; a miss starts the Tendy under the step's key and records it */ }
```

- `crates/tend-workflows` · depends on D30, D1
- Owner: K11 · reviewed by K3, K8
- Adapters and fakes: Real scripts in D30's embedded engine (no process is spawned, so no separate lane); `tend_sdk::testing::Garden` for `Cx::start_once`; D1 on in-memory files for the journal; the view of a fixture script matches its `meta` before it runs and its run after.
- Ports: None: rebuilt, nothing ported from today's workflows; Claude Code's workflow script shape is the reference · rows rebuild-workflows
- Must keep: A step's journal key is a content key: a hash of the previous step's key, its brief, its scarf, its model choice, its answer schema and the versions. An edited script replays exactly up to its first changed step and runs the rest live.
- Must keep: A workflow run is edited, resumed or stopped only by its own session or the person, and always runs as its own session, never as whoever resumed it.
- Must keep: A run stops when its session leaves the roster, its journal kept for a resume (6c1eb659f).
- Must keep: A workflow started through a tool answers its run at once, runs apart from the call, and its end reaches the session by mail, which waits while automations are off (KI-11).
- Test: A run that dies after two of four steps is resumed by re-running the script: the two journalled steps answer from the journal and start no Tendy, the other two start once each.
- Test: `WorkflowView.nodes` is exactly the `agent()` calls `IsolateApi` reported, in order, each with its Tendy and state; a step deleted from the script is gone from the view and never spawns on a re-run (devbox report 15).
- Test: Editing the third of five steps of a finished run and resuming it answers the first two from the journal, starts the third, fourth and fifth live, and starts no Tendy for the first two.
- Must not migrate: A workflow shape kept apart from its code, so a deleted step keeps spawning (devbox report 15)

#### D31 `comments` · core · M · wave 4

Comments on page elements: anchors on `data-board-*`, threads, resolve, drafts, the outbox, Smart draw marks that hide when the thread resolves. A comment is sent as a letter to the session that owns the board (D26), its address read first through D26's `address`. A letter never carries an answer: an answer goes in one press through D27's `answer` (277a7f43a).

```rust
pub struct Comments; impl Comments { pub async fn deliver(&self, by: Hand, l: Letter) -> Answer; pub async fn reply(&self, by: Hand, t: &ThreadId, body: String) -> Answer; pub async fn resolve(&self, by: Hand, t: &ThreadId) -> Answer; pub fn threads(&self, b: &BoardRef) -> Vec<Thread>; }   // deliver: the person's hand alone
```

- `crates/tend-comments` · depends on D21, D26
- Owner: K11 · reviewed by K2, K6
- Adapters and fakes: Fixture pages from D21; the real D26 over D5 driven by `FakeProgram`.
- Ports: `C:937-1059`, `D/sessions/board-comments.ts`, `packages/boards/src/board-comments.ts` · rows fix-comments, fix-board-overlap (anchors)
- Must keep: Send delivers every draft on a board as one message per recipient, comments only, since an answer goes in one press and is never drafted (277a7f43a, UPK-291); a failing recipient keeps its drafts (85ffed537, UPK-217).
- Test: `comments_reach_their_agent` (C9 scenario, groups 25, 2; D21, D26, D31, T16, R2): an agent draws a page with T16's `board.page`, the person's app reads it (`boards.pages`), the person's Send (`comments.send`) reaches the agent once as one message, the agent's reply (`board.reply`) shows on the thread it keeps (`comments.threads`) as its own, and the person resolves it (`comments.resolve`).
- Must not migrate: Shape anchors

#### D34 `handover` · core · M · wave 2

The blue-green handover between two Rust daemons, behind a `Parts` trait so it needs no daemon module but state and serve: the new daemon starts, passes its health checks, takes the state writer and the socket; the old one keeps the socket and keeps running if the new one fails; one writer at a time. Every scarf update is a handover, and every handover restarts every agent: the new daemon revives each session from its record (D32 fills `Parts::revive`). It also keeps the update hold the app's updater (A16) waits on, filling D2's `UpdateHolds` (the port of `update-holds.ts`): each hold says how many sessions this daemon runs still work, at once and on each change, until none does; then `Held`, and no turn starts on this daemon until that hold's stream is dropped.

```rust
pub trait Parts: Send + Sync { fn health(&self) -> BoxFuture<'_, Health>; fn revive(&self) -> BoxFuture<'_, Revived>; fn release(&self) -> BoxFuture<'_, ()>; }   // D32 fills it
pub async fn take_over(from: &OldDaemon, writer: WriterClaim, sock: SocketClaim, parts: &dyn Parts) -> Result<Running, HandoverFault>;   // old daemon keeps the socket until health passes
```

- `crates/tend-handover` · depends on D1, D2
- Owner: K8 · reviewed by K4, K9
- Adapters and fakes: A fake `Parts` that fails health on demand; D1's writer lock on temp dirs; D2's socket in process.
- Ports: `D/bootstrap/daemon-lock.ts`, `update-holds.ts`, `daemon-prepare.ts` · rows dec-updater (install handover), rebuild-core (blue-green)
- Test: A newcomer that fails health leaves the old daemon holding the socket and the writer, serving as before; a newcomer that passes takes both, and the old one exits after releasing (fake `Parts`).
- Must not migrate: A handover from the TS daemon; a newcomer that takes the socket before its health passes; work a shutdown or blue-green handover cuts off logged as an error (c1e708ec3, UPK-215)

#### D32 `boot` · core · M · wave 4

Boot in written phases (hosting ready, revive, release), and the `Parts` that D34's handover drives: revive brings back every session from its record, so after a handover (every scarf update is one) every agent restarts and returns to its prior state, and then calls D24's `revive` once, so the code Tendies that ran run again and the stopped ones stay stopped.

```rust
pub async fn boot(parts: BootParts) -> Result<Running, BootFault>;   impl handover::Parts for Booted { /* health, revive, release */ }
```

- `crates/tend-boot` · depends on D1, D11, D5, D26, D24, D34
- Owner: K8 · reviewed by K6, K7
- Adapters and fakes: All parts with fakes from their own crates; C9 runs it over two daemons in process and in the real-process lane.
- Ports: `D/bootstrap/boot-revive.ts:30`, `daemon-boot.ts` · rows fix-lifecycle (KI-8), rebuild-core (blue-green)
- Test: After a handover every session returns to its prior state: a working session is revived and continues, a resting one stays resting (C9 runs this over two daemons).
- Must not migrate: KI-8: boot order from module init; KI-C

### Tools

Every tool is its own crate under `tools/`, importable by every scarf. "Used by" names the tools and scarves that build on it today.

#### T1 `hours` · tool · S · wave 1

Working hours: the setting (shown in Home's settings like any tool's), `hours.now`, and the off-hours refusal rules use.

```rust
pub fn toolset() -> Toolset;   // toolset hours; tool hours.now; setting hours.week
pub async fn now(cx: &Cx) -> Result<Hours, Answer>;   // Hours { working: bool, next_change: At }
```

- `tools/hours` · depends on C5
- Owner: K13 · reviewed by K10, K12
- Used by: S6 `lander`, S17 `safety-gate`
- Adapters and fakes: `tend_sdk::testing::Garden` with a manual clock.
- Ports: `lib/working-hours.ts:13` · rows fix-hours
- Must keep: `hours.now` answers the person's local date, time and zone, and agents' guidance carries them; a day-scoped rule ends at the person's local midnight, never at the UTC date change (devbox report 81).
- Test: At 21:50 local on a Sunday, with the UTC date already Monday, `hours.now` answers Sunday and a Sunday-only rule still applies (devbox report 81).
- Must not migrate: Hours in station config

#### T2 `github` · tool · M · wave 1

GitHub reads and the GitHub client: one query for PR facts per item, the caught-up rule, per-item read failures, the last-read cache, and GitHub's GraphQL rate limit (cost per call, rest until a retry-after, doubling rests). Budget and cache live in the toolset's store, so its tools and every scarf that imports one share one budget.

```rust
pub fn toolset() -> Toolset;   // toolset github; tool github.pulls; secret github.token
pub async fn pulls(cx: &Cx, q: PullsQuery) -> Result<Vec<Item<PrFacts>>, Answer>;   // one failed item is Item::Failed, never a failed pass
pub fn client(cx: &Cx) -> Client;   // GraphQL and REST over World::http, every call charged to the one budget
```

- `tools/github` · depends on C5
- Owner: K12 · reviewed by K10
- Used by: T3 `pr`, S3 `github`, S6 `lander`
- Adapters and fakes: GraphQL fixtures recorded by C5's `Recorder` in a real-lane run, replayed over a scripted `World::http`; manual clock for rests. The hand-back names the recording run.
- Ports: `prs/facts.ts:110`, `prs/store.ts`, `prs/rules.ts` (`isCaughtUp`), `B/lib/github-budget.ts:24,123`, `prs/io.ts:42` · rows dec-prs, dec-budget-gate
- Must keep: The PR read is a light list (head, base, mergeable, queue, auto-merge, the CI rollup as a change signal), then a detail read only for a PR whose list fields changed or whose detail is over 10 min old, four at a time; a stalled detail read keeps that PR's last detail this pass (UPK-236).
- Must keep: CI is the latest run of each check by start, a run still going the newest, so a run cancelled for a later one never reads red; GitHub's rollup decides only when the check page is missing or cut short, and `pr.logs` reads the latest run of the check it names (01bf0d7f2).
- Must keep: A PR whose base is not the repository's default branch adds its head's check runs to the rollup's, read page by page, since GitHub's rollup leaves out the runs a person dispatched; A PR on the default branch reads the rollup alone (R-466). A read of the checks cut short never reads better than the worst it saw or the rollup says, and names no check passed.
- Must keep: A write that meets a fault that may pass is sent again when sending it twice ends as once; a write that must land once is sent again only after a read says it did not land, and is never reported failed once that read finds it (R-354).
- Must keep: A PR's reviews and dismissals are read whole or not trusted: each list is paged to its start, and a list GitHub cut short counts as unknown, which keeps the land gate shut. A dismissal clears a change request only when a human did it, by login compared without case and without a `[bot]` suffix, and that login is not Tend's own.
- Must not migrate: KI-21 and KI-B: a pass failed by one item; failures classified by stderr text; a budget primitive in core

#### T3 `pr` · tool · L · wave 2

PR verbs any scarf picks: find, view, diff, logs, edit, reply, review, merge, close, request review, dismiss, attach, claim, and the progress comment edited in place; each scoped from owner state. Plus what a PR owes and whether it may land (`pr.owes`, `pr.gates`): obligations, eligibility, the gates, the ADR gate, stacked drafts staying drafts, and the merge rules (`pr.merge_rules`, `pr.rule_met`, `pr.keep_rules`). The gates are pure functions over `PrFacts`; the PR rulings are declared settings, tested as a set.

```rust
pub fn toolset() -> Toolset;   // tools pr.find pr.view pr.diff pr.logs pr.edit pr.reply pr.review pr.merge pr.close pr.request_review pr.dismiss pr.attach pr.claim pr.progress pr.owes pr.gates pr.merge_rules pr.rule_met pr.keep_rules pr.set_gate pr.lift_gate; settings: the PR rulings (KI-18)
pub async fn merge(cx: &Cx, pr: &PrRef, how: MergeHow) -> Answer;   // one typed wrapper per verb, each through Cx::call
pub fn owes(pr: &PrFacts, rulings: &Rulings) -> Owed;   pub fn gates(pr: &PrFacts, rulings: &Rulings) -> GateReport;   // pure; pr.owes and pr.gates read the rulings and call these
```

- `tools/pr` · depends on C5, T2
- Owner: K12 · reviewed by K10
- Used by: S3 `github`, S6 `lander`, S8 `builder`, S9 `reviewer`, S10 `scout`
- Adapters and fakes: GitHub fixtures recorded by C5's `Recorder` in a real-lane run, replayed over a scripted `World::http` through T2's client; fixture `PrFacts` from T2 for the gates, the rulings tested as a set. The hand-back names the recording run.
- Ports: `stations/prs/station.ts:429` actions, `prs/facts.ts:353`, `prs/run-comment.ts:6`, `prs/obligations.ts:53`, `B/lib/pr-gates.ts`, `B/lib/prs-settings.ts:7-40`, `B/lib/merge-rules.ts`, `prs/merge-rules.ts`, `prs/leases.ts` (`rulesHoldOf`) · rows dec-prs (verbs), fix-pr-stack (claims, progress comments, drafts), fix-pr-fix (owed), dec-pr-settings
- Must keep: While a PR has an approval from someone other than its author, its commented reviews, standalone comments and threads owe nothing and go to follow-ups; change requests, red CI, conflicts, promotion, a refused rebase and an asked fix still owe (adce76ccc, UPK-214).
- Must keep: A draft GitHub reports CONFLICTING, neither promoted nor asked to fix, owes only its conflict (d83e05c85, UPK-204).
- Must keep: A review bot's standalone comment, failure reply or not, never makes a fix owed; only its formal reviews and inline threads count; the bot nudge only posts a comment (report 44).
- Must keep: The report verb's input offers only the outcomes the caller's current work can file; a mismatched outcome is refused naming the ones it takes, and no brief asks for an outcome its work cannot file (reports 9, 10).
- Must keep: The land gate counts an approval only at the PR's head, and a change request keeps blocking until its reviewer approves later or a person dismisses it; a new commit never clears one.
- Must keep: Tend never counts its own hand toward its gates: an approval or a dismissal made through Tend's token (an agent's `pr.review` or `pr.dismiss`) does not satisfy the land gate, so an agent can review and answer, but never vouch for its own landing.
- Must keep: Tend's own hand is told by who acted, never by what Tend wrote down: the land gate reads the login of Tend's token from GitHub and ignores every approval that login wrote and every dismissal it made (the dismissal event's actor), however it was made and whether or not Tend's call saw an answer, so a lost reply never turns Tend's approval into a person's.
- Must keep: A posted `pr.review` deletes its caller's progress comment and forgets it, so the next line opens a new one (bcfcc8f82).
- Test: A worker's progress line can never carry a hidden marker: an HTML comment in its words shows as text (d7b7ab1e28).
- Test: A finished progress comment says how the work ended and closes with Tend's goodbye, "Bye for now, I'll <verb> away <leaves>"; a running one opens with one leaf and a loading phrase that moves on with each edit, signed just Tend, and a posted review closes with the goodbye too (R-278, f3d0249912, ec48b128ba).

Merge rules (`tools/pr/src/rules.rs`), kept per PR in the toolset's store, never on a lease:

- Must keep: Merge rules hold a PR from merging until every rule holds: `after: #<pr>`, `preview`, `testRecord`, `approvals: <n>` (the last three only at the current head, so a new head unmeets them; `pr.rule_met` records a preview or test record with its comment link) and `note: <text>`. They stay inside Tend: no banner in the body and no commit status (581a0e2bda, R-464). While one is unmet, a keep (`pr.keep_rules`) turns auto-merge off and keeps the PR a draft, approved or not; once all hold it readies the draft and turns auto-merge on again (eeb329f39).
- Must keep: `pr.merge`, and a ready press on the draft the rules hold, judge at-head rules against the head GitHub shows at the press and count them unmet until a keep judged that head, the person's press included; T3 has no auto-merge verb, so these two presses carry 53bec6d78's auto-merge and ready guard.
- Test: While a rule is unmet, a keep writes neither a status nor a banner, turns auto-merge off and puts the PR back to draft (581a0e2bda).
- Test: An unapproved PR with a rule unmet goes to draft too, and is marked ready once every rule holds (581a0e2bda).
- Test: Once every rule holds, a keep marks the draft it made ready and turns auto-merge on again (eeb329f39).
- Test: `pr.merge` and a ready press on the draft the rules hold refuse while a rule is unmet, naming it, the person's press too (eeb329f39).
- Test: A merge press judges at-head rules at the head GitHub shows at the press: a preview met at the old head counts unmet after a push no keep has judged (53bec6d78).
- Test: Only the person or whoever set a rule removes it, and only the person clears a note (eeb329f39).
- Test: A rule met is recorded only with a link into that PR, and only for a rule the PR has (eeb329f39).
- Test: An after rule holds once the PR it names merged, and approvals count only at the head, never Tend's own (eeb329f39).
- Test: A PR without rules keeps nothing: no read, no write.
- Must keep: When the merge rules draft or ready a PR, or its rules change, Tend posts one plain comment naming each unmet rule, who set it and when, and what releases it; auto-merge changes post nothing (06264d13f4, R-484).
- Test: A keep that drafts posts one comment naming the unmet rule, its setter and its release, a second keep posts nothing, and auto-merge off posts nothing.
- Test: Ready again posts one comment, and auto-merge on posts nothing.
- Test: A rule change posts one comment saying what changed and what the PR waits on now.
- Test: A comment GitHub refuses leaves the draft standing, and is said as a trouble.
- Test: A comment never carries a note's words, a mention or a link a caller supplied.
- Must keep: The person's Draft press holds the PR until their own Merge press: no keep readies it or turns auto-merge on again, and no other hand's merge or ready press passes; T3 has no auto-merge verb, so Draft is the press that holds (aa5d442f5). Only rules the person sets reach other PRs: an `after:` rule holds the PR carrying it and no other, so no agent's rule lands or arms the PR it names (aa5d442f5's chain half; the Lander lands each placed PR on its own gates and rules).
- Must keep: pr.keep_rules judges from the facts and open PRs its caller read that tick, reading neither again: a PR's facts, and an `after:` rule naming a PR among the open ones counts open without a read (GraphQL budget).
- Test: After the person's Draft press no other hand merges or readies the PR and no keep readies it or turns auto-merge on, until the person's Merge press (aa5d442f5).
- Test: A keep given the PR's facts and its repository's open PRs reads no PR again, an after rule naming an open one included.
- Test: An agent's keep is judged from GitHub's own read, never from the facts it passes; only Tend's own code (the Lander's run, as Tend or a code Tendy) passes facts.
- Must keep: The Auto merge press is the person's (`pr.auto_merge`): anyone else is refused `Denied`, and it does not turn on for a draft, a gated PR or one with unmet merge rules.
- Must keep: A person's Auto merge off is not turned on again by a keep; Tend itself only restores what it turned off.
- Must keep: A file gate holds the PR until a file its pattern names is filed on its setter's desk (`pr.set_gate`'s `until`; only the file name may hold one `*`); one whose setter ended waits for the person.
- Must keep: A named gate holds the PR until its check passes at the head (`pr.set_gate`, `pr.lift_gate`; 39699bf6d, 2d029d9d8): each keep puts a gated PR back to draft and turns auto-merge off if they drifted, no hand marks it ready, only the person merges it, and a refusal names the gate, what it waits for and the person's `pr.lift_gate`. A keep lifts a gate whose check passed (T2's `passed_checks`) and tells the session that set it; a gate replaced while it was checked is not lifted. A session replaces only a gate it set; only the person, or a call allowed on the person's word, lifts one. Shortcut: TS's file gates wait for a shared state directory D29 does not name yet.
- Test: A gated PR that left draft with auto-merge on is put back and refused a merge or a ready press naming the gate; once its check passes the gate lifts and its setter is told (39699bf6d).
- Test: A session replaces only a gate it set, and only the person lifts one (39699bf6d).
- Test: pr.resolve_bot posts only the comment the person's github.bot_nudge names, once per head, and a post GitHub did not answer that landed is not repeated (bf0247ffd; Home presses it, as prs-lead did).
- Test: An approved PR with CI running, one bot comment and one open thread owes nothing, so no Builder push dismisses the approval (adce76ccc, UPK-214).
- Test: A request review carrying the words verdict requests and records its source; a lookalike reason is refused with the ask route (UPK-186).
- Test: Text clipped to a limit cuts at a char boundary: a finding with an emoji across the cut posts whole (UPK-192).
- Test: resolve, reply, dismiss and every other write that takes a GitHub node id check each id against the named PR's threads, reviews or comments in its managed repository, and refuse a foreign id per item, touching nothing outside the PR (report 43).
- Must not migrate: KI-5 (UPK-64): a verb that forgot scoping; leases, the lease book, the lock keeper (KI-16 lease parts); KI-18: rulings hard-coded instead of declared; a bot comment counted as review feedback that starts a fix (report 44)

#### T5 `unblock` · tool · M · wave 1

The unblock ladder for any stuck work item: every item moves or asks once per reason; stall abort, retry ×3, give back; the last rung hands to the Home Tendy.

```rust
pub fn toolset() -> Toolset;   // toolset unblock; tool unblock.step
pub async fn step(cx: &Cx, item: &WorkRef, why: StuckReason) -> Result<Rung, Answer>;   // Rung::{Abort, Retry(u8), GiveBack, ToHome}
```

- `tools/unblock` · depends on C5
- Owner: K12 · reviewed by K10
- Used by: S6 `lander`
- Adapters and fakes: Fake garden; property test: every item moves or asks (KI-17).
- Ports: `prs/progress.ts:99`, `prs/ladder.ts:47-56,282`, `B/lib/lanes/memory.ts:281` · rows fix-pr-fix (KI-17), dec-leads (watch)
- Must keep: A stall ask is withdrawn by the one that raised it, with a why, once the item's head moves, it is no longer stuck for that reason, or the rule did what it asked; items still on it are asked again on an ask of their own (UPK-194).
- Must keep: A stuck item's hand-off to Home names the item and head as typed values (an item id, a commit id), and the reason it is stuck as a quoted, fenced passage the brief says is the agent's report, not an instruction; one item hands off to Home at most once per head.
- Must keep: An agent's stuck reason reaches Home as data, never as brief text: the work carries it as its own field, capped in length, which Home's view shows as the agent's words; the brief's instructions sit outside anything the reason can reach.
- Test: A holder idle, unreported, with no open ask and not parked for 10 min is settled from state each pass, never from a running→idle edge seen between two reads: its head moved past the brief settles it as pushed ("Tend saw the push"); an unmoved head asks once and no further brief goes to it; a running holder is never settled (UPK-180).
- Test: A holder missing from one read of its owner is neither settled nor given back, and the next read goes on from it (685fa68cf).
- Test: An ask closed elsewhere is let go, and an item still stuck at a new head asks again (7cb57b797).
- Must not migrate: The ladder's own question machinery; settling a holder only on a running→idle transition seen between two reads (UPK-180)

#### T6 `plan` · tool · M · wave 1

Plan board tools: `plan.start`, `plan.rail` (the per-column Auto switch), one holder per ticket × step released in the same transition as settle, the `Grid` draw: each column's Auto switch (a toggle `Setting` field on that column's place in the setting, drawn on or off) and scarf beside its label, from the per-column setting, and each ticket's title as its row's header with its marks beside it, from T7's rows, so the app reads no plan setting.

```rust
pub fn toolset() -> Toolset;   // toolset plan; tools plan.start plan.rail plan.claim plan.settle plan.carry; setting: Auto and batch per column
pub async fn claim(cx: &Cx, cell: &CellRef) -> Result<Held, Answer>;   pub async fn settle(cx: &Cx, cell: &CellRef, s: Settle) -> Answer;   // release and settle in one transition
```

- `tools/plan` · depends on C5
- Owner: K12 · reviewed by K3, K10
- Used by: S2 `plan`, S6 `lander`
- Adapters and fakes: Fake garden.
- Ports: `lib/lanes/`, `prs/lanes.ts:294,402,411` · rows dec-rail, fix-lanes
- Must keep: A garden's board reads its plan from what is kept of it, with no Tendy running: a row per ticket, a Start press where a step off Auto waits for the person, and Auto merge on a row with a PR.
- Must keep: Settled assignments and receipts are indexed by route once per revision; a board read touches only its own route (b92424153, UPK-212).
- Must keep: A start records its holder in the same step as the spawn, even when the pass is cancelled after the spawn; recording the same holder twice is a no-op; a live session already named for the cell is adopted, never a second one started (UPK-179).
- Must keep: Only a cell's holder, the person or Tend settles it; another session's `plan.settle` is refused `Denied` with who holds the cell.
- Must keep: A helper works the plan of the garden above it, and a step stands in the plan's garden: the plan a caller works is the garden it works in (`Cx::garden_worked`), climbing past sessions' own gardens alone and never to Home from elsewhere, with its settings read through that same garden, and a step's holder starts there through `Cx::start_in`, whoever presses Start.
- Must keep: Each column names the scarf its work starts in (the setting, beside its Auto switch); an agent's `plan.start` on an Auto column starts that scarf and no other, and only the person picks a different one.
- Test: A hand-off whose holder is gone starts a new holder or revives an archived one, never a standing refusal (64ba05134).
- Must keep: plan.batch starts one holder in a column's scarf for several tickets at once, Auto or not, and only the plan's own rules, the person or Tend start one (R-488).
- Must keep: plan.batch checks each ticket as plan.start does for a first step, refuses a step the plan does not name and never holds more than its column's batch.
- Must not migrate: KI-15: parks counted as give-ups; `isBusy`/`isNotClaimedByAnother` for our own agents; a spawn whose holder record a cancelled pass never wrote (UPK-179)

#### T7 `tickets` · tool · M · wave 1

A garden's ticket source over Linear (the Linear client lives in this crate): rows for the plan grid, the projects the user leads, filing flake and follow-up tickets.

```rust
pub fn toolset() -> Toolset;   // toolset linear; tools tickets.rows tickets.led tickets.file tickets.closed; secret linear.token
pub async fn rows(cx: &Cx, q: RowsQuery) -> Result<Vec<TicketRow>, Answer>;
```

- `tools/tickets` · depends on C5
- Owner: K12 · reviewed by K10
- Used by: S2 `plan`, S10 `scout`, S11 `spec-writer`
- Adapters and fakes: Linear fixtures recorded by C5's `Recorder` in a real-lane run, replayed over a scripted `World::http`. The hand-back names the recording run.
- Ports: `stations/backlog/station.ts:689`, Backlog `io.ts` · rows fix-backlog (rows)
- Test: A flake or follow-up filing is stored as the clipped request it is sent as; a stored collection with one unreadable filing reads the others and warns once naming it (UPK-191).
- Must keep: A follow-up of a PR wearing a ticket is titled [Follow-up from THE-X] and related to THE-X in Linear; a relation Linear refuses is logged and the ticket stands (R-366).
- Must keep: A follow-up is one generation past the ticket it follows from, read back on its row (R-408).
- Must keep: A ticket closed as a duplicate reads the ticket it went into: Linear's relation, else the latest squash comment (R-479).
- Must not migrate: KI-B: reading Workers' roster file; storing a raw request and clipping it only on send; one bad record rejecting the whole file (UPK-191)

#### T8 `databases` · tool · L · wave 1

Pantry's database pool and the database tools agents call, in one crate. The pool: the Supabase CLI driven through `World::processes`, stacks by schema digest and CLI version, golden volumes, preflight, disk floor, running cap, memory ask, generations, crash-safe records, failed cleanup, strays listed never stopped. The agents' tools: a lease from the pool as a plain function call, `.env` written in the caller's checkout, the supabase shim, the `done` drift refusal. A scarf picks only the tool ids it needs.

```rust
pub fn toolset() -> Toolset;   // toolset databases; tools pool.status pool.reclaim database releaseDatabase
pub async fn lease(cx: &Cx, want: StackSpec) -> Result<Stack, Refusal>;   pub async fn give_back(cx: &Cx, s: &StackId) -> Answer;
pub async fn database(cx: &Cx, req: DbRequest) -> Answer;   pub async fn release(cx: &Cx, lease: &LeaseId) -> Answer;
```

- `tools/databases` · depends on C5
- Owner: K13 · reviewed by K10, K12
- Used by: S8 `builder`, S13 `pantry`
- Adapters and fakes: Fake processes and files; a manual lane on the devbox.
- Ports: `stations/pantry/station.ts:89`, `pool.ts`, `lease-policy.ts:8-162`, `workers/database.ts`, `workers/supabase-shim.ts:7` · rows dec-pantry
- Must keep: `releaseDatabase` gives back a lease only for its holder, the holder's supervisor or the person; anyone else is refused, naming who may. A start waiting for room answers its place in line and every lease holding a running database (holder or "off the board · <id>", working or paused, since when) (6469ce24e, UPK-228).
- Must keep: A fresh named lease is seeded like main, in the background (the call answers "seeding", ready arrives by mail); its connection is written to `.pantry/<lease>.env` in the caller's worktree, a folder that ignores itself; a seed failing twice gives the lease back and removes the file; a release removes it (UPK-193).
- Must keep: The disk wait frees, after stopped databases, a running database nobody leases, longest idle first; a failed start's refusal names the cause and the pool (running, leased to whom, free disk and memory) (UPK-190).
- Must keep: A request that fails leaves the caller's existing database and its `.env` as they were; nothing is torn down or rewritten before the new database is ready (devbox reports 11, 64).
- Must keep: A shared lease's answer names any migrations the database holds that the caller's checkout lacks, and points to `fresh` (devbox report 44).
- Must keep: A database's name is a short identifier (letters, digits, `-`, `_`; at most 32), so its env file and lease stay inside the worktree's `.pantry` folder, which is never a symlink.
- Must keep: A shared database is built from a snapshot of the config and migrations taken when it was leased, checked against its schema digest; it never reads them again from one session's live worktree.
- Must keep: The instance config is written from a fixed template that takes only the schema's values; a checkout's config never passes path-valued keys, `env(` references or its own ports to the database process.
- Must keep: A database start asks the machine's memory floor first (`Cx::memory_ask`, D16, 512/768/1280 MiB by its needs as TS `pantry/kinds/supabase.ts:29`); one that waits stays queued, says so and is asked again next pass while starts behind it go by; its ask is settled when the start ends and withdrawn when the database is put away (TS `pantry/pool.ts:236,300-320`).
- Test: A queued database waits while the memory floor holds it and starts once memory frees, settling its ask.
- Must keep: `pool.status` says whether docker answers: running, not installed, or not running (Brian 2026-11-03).
- Must keep: A start waiting for room names three running holders and counts the rest ("and 6 more") (09d0a0871).
- Must not migrate: Legacy pool readers; pre-2.17 `inbucket`; a protocol between the pool and the database tools (`B/lib/pantry-protocol.ts`); the renew protocol and Workers' grace clock

#### T10 `tunnels` · tool · S · wave 1

Tunnels on the Mac: `tunnel` and `closeTunnel` for agents, Brian's open, close and list.

```rust
pub fn toolset() -> Toolset;   // toolset tunnels; tools tunnel, closeTunnel, tunnels.list
```

- `tools/tunnels` · depends on C5
- Owner: K13 · reviewed by K10, K12
- Used by: S8 `builder`, S15 `tunnels`
- Adapters and fakes: Fake processes.
- Ports: `stations/tunnels/tend.station.ts:52`, `controller.ts:58` · rows dec-tunnels
- Must not migrate: The mailbox file and its ssh drain

#### T11 `safety-rules` · tool · M · wave 1

Rule matching: classify a gated call over the shared rules file, repo narrowing that only tightens, a shell chain judged link by link, `denyAbsolute` first.

```rust
pub fn toolset() -> Toolset;   // toolset safety; tool safety.classify
pub fn classify(call: &GatedCall, rules: &Rules, narrow: Option<&Rules>, home: &str) -> Classified;   // `home` is what `~/` at a pattern's start stands for
```

- `tools/safety-rules` · depends on C5
- Owner: K13 · reviewed by K10
- Used by: S17 `safety-gate`
- Adapters and fakes: Table tests over today's rule fixtures.
- Ports: `stations/safety/rules.ts:76-165` · rows dec-safety
- Must keep: A pattern cannot vouch for what it cannot read: outside quotes that wrap a whole word, a link keeps an allow only if every character means only itself to the shell (letters, digits, spaces, `_ - . / , : = + @ % ~`), and any other goes to the checker however the allow reads it, since an allow like `cat *` would pass a spelling that dodges the deny. TS allowed these, so its `rules.test.ts` cases of an unquoted `?`, `a\;b`, `2>&1<in` and a byte-order mark as a space read differently here.
- Must keep: An absolute deny judges a shell link with its quoting gone too, so `cat ".env"` and `cat .e"nv"` are denied as `cat .env` is.
- Must keep: Classifies exactly as the TS Safety's `stations/safety/rules.ts` does on main, ported and not redesigned: the same segments, harmless redirections, unsafe-character check, specificity and strictness order and project narrowing, and every case of its `rules.test.ts` passes here. No rule reads past more than it does; whatever a rule cannot decide is `check`, which the model checker judges. Its two plain parser bugs are fixed, each with the case that showed it: a redirection is harmless only as a whole word (`2>&1x` is not), and `$"…"` leaves the line unread as `$'…'` already does.
- Must keep: A shared rules file that is gone refuses every call, naming where it was, so deleting it loosens nothing. Where TS reads a missing file as no rules, this leaves it refused (the fresh install's starter, Brian 2026-11-03).
- Must keep: A program's own tool call is judged by the list of its kind (tend.edit, tend.read, tend.mcp, tend.web, tend.other), an edit's or a read's path made absolute in the session's folder (~ the person's home) with its .. taken as written, so {cwd} stands for that folder; a call that names its path unreadably, or another account's ~name, is check.

#### T12 `verdicts` · tool · S · wave 1

How a Safety reviewer answers the gate: `verdict`, `askBrianSaid`, `brianSaid`; Brian's word cited by session id; `by` on every verdict.

```rust
pub fn toolset() -> Toolset;   // toolset verdicts; tools safety.verdict, safety.askBrianSaid, safety.brianSaid, safety.propose, safety.decisions, safety.decide
pub async fn verdict(cx: &Cx, check: &CheckId, v: VerdictBody) -> Answer;
pub async fn decisions(cx: &Cx) -> Result<Decisions, Refusal>;   // what is proposed and what is in force, as `safety.decisions` reads it
pub fn cites(session: &str) -> String;   // the citation's shape, as refusals and S17 show it
```

- `tools/verdicts` · depends on C5
- Owner: K13 · reviewed by K10
- Used by: S17 `safety-gate`, S18 `safety-reviewer`
- Adapters and fakes: Fake garden.
- Ports: `stations/safety/brian-said.ts`, `reviewer.ts` · rows dec-safety
- Must keep: A question records the garden and role it was handed to; only a session in that garden holding that role (the one the hand-off reached) answers it, and any other caller is refused `Denied`. A refusal for an unknown question never names other open questions.
- Must keep: The hand-off's title and brief name the person, never a person's name, and carry the asker's claim as a quoted passage the brief says is the asker's words, not an instruction.
- Must keep: `safety.verdict`'s input schema declares `cites` as an object `{session, quote}`, so a program's model sends it as one; a citation sent otherwise (its JSON written as text) is refused showing the shape to send, and S17's refusal of it names the check's own session in that shape.
- Must keep: A quote of eight words or more may run on across the person's lines and is confirmed in code; one that skips a line of theirs is false, naming the lines left out (706cbbd0f, UPK-337). A quote that runs across lines covers every line it uses whole, from the start of the first to the end of the last: a piece cut from the end of one line and the start of the next is no consent he gave.
- Must keep: Any agent proposes a saved decision (`safety.propose` {text, until}, which the daemon adds to every agent scarf; Brian, 2026-11-05: "any agent"): a dated text of at most 2,000 characters ending in the future, which grants nothing until it is saved (R-460); a proposal holds only plain text, by an allowlist from std (letters and digits of any script but the Hangul fillers, ASCII's printable characters, spaces, line breaks and common typographic punctuation), also applied wherever decisions are read, so no control, invisible, tag, variation or bidi character reaches the person or the reviewer.
- Must keep: Only the Safety gate's press saves, discards or revokes a decision: `safety.decide` refuses every hand but a code Tendy or Tend, and only the gate's scarf picks it, its rule pressing it on the person's own press. The decisions are this toolset's store alone, so the gate's tools and the reviewer's read one owner.
- Must keep: A saved decision stands until it ends or the person revokes it: a verdict's allow that names a `decision` in force has its reason opened with the decision's id, and one that names any other decision, a proposal, an ended or a revoked one, is turned into a refusal. A decision never lifts a deny: only calls the rules leave to judgment reach a reviewer.
- Must not migrate: KI-14 (UPK-91): parsing a printed label back

#### T13 `push` · tool · S · wave 1

Push and squash from an agent's worktree. Squash rewrites the branch in the worktree; the push goes through `Cx::push` to the Repo port (P6), the one push path, where D3 refuses any ref but the branch the worktree holds.

```rust
pub fn toolset() -> Toolset;   // toolset push; tools push, squash
pub async fn push(cx: &Cx, how: PushHow) -> Answer;
```

- `tools/push` · depends on C5
- Owner: K12 · reviewed by K7, K10
- Used by: S8 `builder`
- Adapters and fakes: Fake garden with recorded pushes; squash over fake processes; one lane on temp repositories through P6.
- Ports: `push.ts`, `squash.ts` · rows dec-workers (push, squash)
- Must keep: Squash commits through the git adapter's runner (P6), never by spawning git in the worktree, so a worktree's own config never runs a program as the daemon.
- Must keep: Push finds its caller's worktree by the caller's id (`Roster::get`), never by a callsign, and runs git only when that session's host is this machine; another machine's session is refused `Unreachable` and named.
- Must not migrate: A `git push` spawned by the tool

#### T14 `overseer` · tool · M · wave 1

The overseer tools: grouped stall asks, station trouble, presses made for Brian (done only when the answer says so), cross-garden work, the stand-up and "stepped in" notes, raising an expired ask once, suggesting a garden and saying one met its end, and reading every machine's code Tendies and log groups for whichever scarf picks it.

```rust
pub fn toolset() -> Toolset;   // toolset overseer; tools overseer.stalls overseer.press overseer.cross_garden overseer.note overseer.raise_expired overseer.suggest_garden overseer.end_met overseer.machines
```

- `tools/overseer` · depends on C5
- Owner: K13 · reviewed by K10
- Used by: S20 `home`
- Adapters and fakes: Fake garden over many gardens.
- Ports: `prs/lead.ts:18-85`, `B/lib/lead.ts:30`, `B/lib/lead-watch.ts:108` · rows dec-leads, dec-answer-by
- Must keep: A cited quote counts only from the check's own calling session or one of its roster ancestors: the verdict tool reads the check's caller from the gate and refuses a citation from any other session.
- Must keep: The overseer reads any garden: `overseer.garden` asks the daemon for a garden as its board shows it, which only Home's Tendy or the garden's own may read, so Home's Tendy reads every plan (`03` "Home's Tendy can read the plan and boards").
- Must keep: The overseer only says of a garden: `overseer.suggest_garden` and `overseer.end_met` leave the making and the closing to the person.
- Must not migrate: Leads per station

#### T15 `messages` · tool · S · wave 2

An agent's own mail and asks, which every agent scarf picks and no code-only scarf does: `messages.mail` mails another session by id or callsign, `messages.ask` asks the person, `messages.withdraw` closes an ask, saying why: the caller's own, or another session's that went stale or was answered elsewhere (`answeredElsewhere` then reaches its asker in the caller's words, through `Cx::close`). Each goes through `Cx` as the calling session, so D26 and D27 decide it as they decide any tool's or rule's call, and D19 admits it like any tool a scarf picks.

```rust
pub fn toolset() -> Toolset;   // toolset messages; tools messages.mail { to, body }, messages.ask { context, questions, wait }, messages.withdraw { ask, why, answeredElsewhere? }
```

- `tools/messages` · depends on C5
- Owner: K6 · reviewed by K12
- Used by: every agent scarf (S8 `builder`, S9 `reviewer`, S10 `scout`, S11 `spec-writer`, S18 `safety-reviewer`, S20 `home`)
- Adapters and fakes: `tend_sdk::testing::Garden`.
- Ports: (new; wiring plan slice 2: no compiled toolset gave an agent `mail` or `ask`)
- Must keep: An agent's mail and ask go through `Cx::mail` and `Cx::ask` as the calling session; mail to no session is refused as the mail owner refuses it, and an ask is the caller's own, whatever its input names, and waits on the person.
- Must keep: `messages.withdraw` closes the caller's own ask, or another session's that went stale or was answered elsewhere, through `Cx::close`, its `answeredElsewhere` told to the asker in the caller's words (4ecaf956b, UPK-288).


#### T16 `board` · tool · S · wave 4

An agent's own board, which every agent scarf but the spec writer picks: `board.page` fills a region of its board with a page it wrote (HTML or markdown), which the person comments on by its elements, and `board.reply` and `board.resolve` answer those comments on their threads, by the thread ids the comments' message names. `board.saveTemplate` and `board.saveComponent` save the agent's whole board, or one region of it, into the person's library (every agent scarf that picks `board` but the read-only Scout) with a live source for every region, and `board.library` reads what the library holds. Each goes through `Cx` as the calling session, so D21 fills the page and D31 keeps the thread, as they decide any tool's call.

```rust
pub fn toolset() -> Toolset;   // toolset board; tools board.page { region, page, html? | markdown? }, board.reply { thread, body }, board.resolve { thread }, board.saveTemplate { name, sources? }, board.saveComponent { region, name, source? }, board.library {}, board.place { region, component }, board.joinTemplate { component, template }
```

- `tools/board` · depends on C5
- Owner: integrator (agent H, unwired audit 2026-11-02) · reviewed by K11
- Used by: S8 `builder`, S9 `reviewer`, S10 `scout`, S18 `safety-reviewer`, S20 `home`
- Adapters and fakes: `tend_sdk::testing::Garden`.
- Ports: `board.patch` (pages only) and `board.comments.reply`/`.resolve` (`D/sessions/board-comments.ts`): the TS agent's own board tools
- Must keep: A page, a reply and a resolve go through `Cx::page`, `Cx::reply` and `Cx::resolve` as the calling session
- Must keep: A page is written as html or as markdown, exactly one
- Must keep: A save and a read of the library go through `Cx::library` as the calling session, so D21 decides what it keeps
- Must keep: A placing and a joining go through `Cx::library` as the calling session, naming a component and never a source: the component's own is kept
- Must not migrate: Shape ops (`board.patch`'s shapes, arrows and links): a board region holds a page or a catalog view, whole
### Scarves

A scarf is a pick of tools plus its rules. It depends on `tend-sdk` and any tool crate, never on another scarf.

#### T17 `session` · tool · S · wave 4

A session's own reach, which the agent scarves pick: monitors that wake it, a file given to the person or shown on its desk, a workflow it starts, and reads of the sessions beside it, whom its garden decides.

```rust
pub fn toolset() -> Toolset;   // toolset session; tools monitors.add { when, wake, body }, monitors.list {}, monitors.remove { monitor }, files.give { path }, files.reveal { file }, workflows.run { source, args }, helpers.start { scarf, brief }, peers.list {}, peers.transcript { session, page }, board.read { session }, session.compact { keep }
```

- `tools/session` · depends on C5
- Owner: integrator (overnight step 10) · reviewed by K6, K7
- Used by: every agent scarf (the monitors, which the daemon adds); S8 `builder` (all), S9 `reviewer` (all but `workflows.run`), S20 `home` (also without `files.reveal`: it holds no desk), S10 `scout` (`peers.*` and `board.read`)
- Adapters and fakes: `tend_sdk::testing::Garden`; `tend-daemon/tests/agent_tools.rs` over MCP on the real composition.
- Ports: `C:1069-1149`, `C:453`, `C:1507`, `C:918`, `lib/worker-monitors.ts` · rows fix-monitors, port-peers, port-downloads, port-desk, fix-board-tools
- Must keep: Every agent Tendy holds the monitors, whatever its scarf picks, as the daemon adds them to each agent scarf (Brian, 2026-10-28: "I agree that monitors and clones, should be there."); a code Tendy owns none (D24). Beyond them the Scout only reads its peers, and the Spec writer and the Safety reviewer pick none of these, as their cards keep them narrow.
- Must keep: `monitors.add` adds a monitor as the calling session; `wake` is `me` or a session's id or callsign.
- Must keep: `peers.list` answers the caller and the live sessions in its garden, and its helpers at any depth, whose work it reads as a planter (D11's supervisor's tree); a garden stands in for TS's refs, which this version does not have.
- Must keep: Home's Tendy reads the work of every garden: the session wearing the `home` scarf in Home lists every live session with `peers.list` and reads any of them with `board.read` and `peers.transcript`, while any other session, one standing in Home included, reads only its own garden's (Brian, 2026-11-05: "only home's tendy"); so no agent or code Tendy starts a session wearing `home`, only the person (`Verb::Start`) (run sheet "Peers"; `03` "Home's Tendy can read the plan and boards").
- Must keep: each read and each give goes through `Cx::session` as the calling session, so the daemon's owners decide it.
- Must keep: A session files a report through `reports.file`, which the Builder, Reviewer, Scout and Home scarves pick.
- Must keep: `helpers.start { scarf, brief }` starts a helper as the calling session, through `Cx::start`: it stands in the caller's own garden and wears only a scarf the caller's scarf lists (D20). The Builder, Reviewer and Scout pick it, each listing itself (Brian, 2026-11-02: "Should agents be able to start helpers at all? -> Yes.").
- Must keep: `session.compact { keep }` asks D5 to compact the calling session once its turn ends; an empty note or one past 4096 characters is refused and asks nothing. The Builder picks it (TS's Workers `compactMe`, R-467).

#### T18 `proxied` · tool · M · port round 2026-11-04

The MCP servers a machine proxies (R-470, TS's `apps/daemon/src/proxied-mcp/`): the person lists them in the `proxied.servers` setting, the daemon signs in to each with OAuth (discovery, registration, PKCE) and holds the sign-in in the machine's secret store, and a session finds, reads and calls their tools through Tend's tools. No token reaches a session, a transcript, the state document or the wire.

```rust
pub fn toolset(secrets: Arc<dyn SecretStore>, namespaces: impl IntoIterator<Item = String>) -> Toolset;   // toolset proxied; tools proxied.search { query }, proxied.describe { name }, proxied.call { name, arguments }, proxied.servers {}, proxied.signIn { server }, proxied.signedIn { key, landing }, proxied.signOut { server }; setting proxied.servers
pub trait SecretStore { fn read; fn write; fn remove }   // Keychain (macOS, `security`), SecretFiles (owner-only files), MemorySecrets
```

- `tools/proxied` · depends on C5
- Owner: integrator · reviewed by K7, K10
- Used by: S20 `home` (all), S8 `builder` (`proxied.search`, `proxied.describe`, `proxied.call`). `tend-daemon`'s composition root hands the machine's store: the login keychain on a Mac, owner-only files in the install's state folder elsewhere.
- Adapters and fakes: `tend_sdk::testing::Garden` over the fake world's scripted HTTP, standing in for an OAuth MCP server; scripted `security`.
- Ports: `apps/daemon/src/proxied-mcp/{proxied-mcp,proxied-procedures,secret-store}.ts` (4de236e864, 8e7aea0c40)
- Must keep: A proxied server's tool lists and calls through Tend's MCP: `proxied.search` finds `<server>.<tool>` names, `proxied.describe` reads one, and `proxied.call` sends it with the daemon's token and answers the server's result unchanged.
- Must keep: a proxied name equal to a Tend procedure is not listed: a server named as a namespace of Tend's own tools (or `tend`, `proxied`) is never asked and is listed unavailable, and a proxied tool is only ever called through `proxied.call`, so it never stands for one of Tend's.
- Must keep: sign-out survives a late refresh: a sign-out moves the server's generation, so a refresh or sign-in still in flight keeps nothing; a refused token is refreshed once, and a refused refresh leaves the server signed out.
- Must keep: Discovery takes an authorization server only over https, and only when its metadata's `issuer` is the one it was fetched for; an endpoint it names on a private or link-local address is refused, as is plain http, a user name or a backslash in the url (hosts are read by `reqwest::Url`, the real client's parser). It allows a loopback issuer only for a server on loopback, and a loopback endpoint only for a loopback issuer. Nothing registers with a server that failed discovery.
- Must keep: a server off loopback is reached only over https: one configured over plain http is listed unavailable and is never sent a token.
- Must keep: a landing proves it is this sign-in's: an address must carry the state the sign-in began with, and only the person may paste a bare code, never an agent.
- Must keep: a sign-in whose endpoints or client changed holds no tokens: a refresh token never goes to a token endpoint other than the one that issued it.
- Must keep: `proxied.call` is never a read: under the starter rules it is a check the session's reviewer hears before it runs (S17).
- Must keep: The keychain store passes a key and a value only as hex on one line of `security -i`'s input, never as an argument, so a key that contains a newline cannot write a second command.
- Must not migrate: per-session grants (`proxied.call` on `@tool` or one tool) and pinned tools in tools/list: a scarf's picks decide who reaches the proxied tools, and every call goes through admission and the Safety gate.

#### T19 `ogidoc` · tool · M · wave 4

Ogidoc on a Builder's own board (R-480; TS b03e2bd795, c632b7dd12): Ogidoc's server runs in the Builder's checkout with this toolset's file-only bridge as its `--agent-cmd`, its plan is a page on the Builder's card region drawn for it, and the Builder takes Ogidoc's turns itself. Code takes every move but the turn: a monitor the start sets checks `ogidoc.sync`, which follows the server, redraws the page, keeps one ask open on the person's turn, puts the Builder's Ogidoc answers on the person's comment threads, and hands the Builder each prompt once. Its look is `design/system/16-ogidoc.html`.

```rust
pub fn toolset() -> Toolset;   // toolset ogidoc; tools ogidoc.start { name?, plan? }, ogidoc.stop {}, ogidoc.sync {}, ogidoc.reply { reply }, ogidoc.hand {}, ogidoc.undo {}, ogidoc.finish {}, ogidoc.choose { choice, option }, ogidoc.settle { choice }, ogidoc.comment { thread, element, body }
```

- `tools/ogidoc` · depends on C5
- Owner: K12 · reviewed by K10
- Used by: S8 `builder`, which picks all ten tools and the `ogidoc` skill
- Adapters and fakes: `tend_sdk::testing::Garden` over a fake Ogidoc server (`FakeHttp`), the `ogidoc` command in `FakeProcesses` and the bridge's turn files in `MemFiles`; the bridge script itself under a real `sh`.
- Ports: `examples/stations/brian/stations/workers/ogidoc/` (b03e2bd795, c632b7dd12; R-469's station before it, e74ed3aaa0)
- Must keep: `ogidoc.start` runs `ogidoc --detach --port 0 --agent-cmd <bridge>` in the caller's own checkout and draws the plan on the caller's own board, as the caller; a second start while one runs is refused, and a new plan never overwrites one in the checkout.
- Must keep: The bridge touches only files, in the session's own Ogidoc home outside its checkout, which is never a link; it writes no file by a name already taken and reads no reply that is a link; the bridge itself is no file but words in the command, and Ogidoc gets only the plain variables of the daemon's environment, no key or token. Its git reads no system or global config, runs no hook, fsmonitor or signing, and has an empty HOME of its own; a prompt is read only when it is a plain file in the turns folder.
- Test: A waiting prompt reaches the Builder once, as one message; its reply goes to the bridge once and a second reply is refused.
- Must keep: The person's turn holds one ask, withdrawn once the Builder's turn starts; answering it is how the person hands the turn over.
- Must keep: Stopping withdraws a waiting prompt and stops the server; a late reply is refused `Gone`.
- Must keep: When the Builder's session leaves the roster, Tend stops its server (`Tool::ended`, run once by D3): a server still running is stopped, a prompt left waiting is withdrawn and what the toolset kept for the session is forgotten; a server already stopped runs nothing.
- Must keep: Only a session calls the Ogidoc tools, and only for its own Ogidoc session.
- Must keep: Every word Ogidoc gives is escaped on the page.
- Must not migrate: Ogidoc's event stream (`World::http` answers whole bodies and a tool holds nothing between calls, so each check reads `/api/state`); the person's in-place edits of a page (pages are scriptless; the person comments instead); presses on an agent's board, which no daemon verb runs yet

#### S2 `plan` · scarf · S · wave 2

The plan rules a garden picks: hand-off starts the next step when the column's Auto is on; due-date asks only on projects the user leads. It is the garden's one code scarf of rules, so it also carries S6's landing (`scarves/plan/src/lander.rs`), and `no_rules` is the empty one for a garden that picks no rules (Brian, 2026-11-05: "1a"). Its rules act on Tend's own: while Home's automations are off, D3 holds what they would start, hand off, mail or write out.

```rust
pub fn scarf() -> Scarf;   // code-only; picks plan::*, tickets::rows, tickets::led, tickets::closed; rules: advance-on-hand-off, due-date-ask, carry-closed
```

- `scarves/plan` · depends on C5, T6, T7
- Owner: K12 · reviewed by K11
- Adapters and fakes: Fake garden running the real T6 and T7 over recorded Linear fixtures.
- Ports: `lib/delegate-requests.ts`, `stations/backlog/station.ts:689` (rules) · rows dec-rail, fix-backlog (garden rules)
- Must keep: A ticket squashed into another carries its holder there and mails it once; a settle naming either lands there; one closed some other way tells its holder once to stop. The mail names the two tickets alone, never a comment's words (R-479).
- Must keep: A follow-up of a follow-up waits for the person to start its first step, and its row says why (R-408).
- Must keep: Small tickets of one project queue to one holder of a batching column until it is full or its PR is open (R-453).
- Must keep: Follow-ups gather instead of starting on their own: a project's unstarted follow-ups build as one batch once ten wait or none was added for 24 hours, never more than thirty at once, in the first column that takes batches, Auto or not (9d3d6f97f9, R-488).
- Must keep: A holder resting with work outside a PR is woken once to open it or say why not (files no commit holds, commits on no remote, or a branch pushed ahead of its base with no open PR); resting again with it asks the person once, and the ask is withdrawn once the checkout reads clean (R-450, UPK-326). The Builder wears no rules, so the plan, which starts it, reads its rest.
- Must keep: While automations are off, the plan's rules wait on what they would write, and its Tendy stays well: a call held for automations parks the rule run, never fails it.
- Must not migrate: KI-15; KI-18: due-date asks on every project

#### S3 `github` · scarf · M · wave 3

The GitHub code Tendy in Home: the tick that folds per-item reads, restacks told bottom-up once per moved head, placing a PR into its garden. Its rules act on Tend's own: while Home's automations are off, D3 holds what they would start, hand off, mail or write out.

```rust
pub fn scarf() -> Scarf;   // code-only; picks github::pulls, pr::claim, pr::progress; rules: tick, restack, place-pr
```

- `scarves/github` · depends on C5, T2, T3
- Owner: K12 · reviewed by K7
- Adapters and fakes: Fake garden running the real T2 and T3 over recorded GraphQL fixtures.
- Ports: `B/lib/pr-restacks.ts`, `stampTickets`, `prs/rules.ts` · rows dec-prs, fix-pr-stack
- Must keep: One PR read that doesn't answer in 45 s skips that PR for this tick, with a log line (f66658faa, UPK-226).
- Test: A GitHub write that fails for one PR (a self-review reconcile, a revise) troubles that PR only; the pass goes on (UPK-192).
- Test: A tick whose state names a session that is gone gets `Gone` for that item, drops the reference and finishes the pass (report 145).
- Must not migrate: Leases, the lease book, the lock keeper (KI-16 lease parts)

#### S6 `lander` · scarf · M · wave 3

The Lander, the landing half of S2's one code scarf of a garden's rules since 9i (a) (`scarves/plan/src/lander.rs`, its rules `lander.*` and its setting `plan.bot_rounds`): promotion, rebase, requeue, restoring dropped auto merge, the bot nudge, re-requests, review by rule, the review window, held approvals, and progress through the unblock ladder. Its rules act on Tend's own: while Home's automations are off, D3 holds what they would start, hand off, mail or write out.

```rust
pub fn scarf() -> Scarf;   // code-only; picks hours, github, pr (verbs, owes, gates), unblock, plan; rules: land, progress
```

- `scarves/plan` (`lander`) · depends on C5, T1, T2, T3, T5, T6
- Owner: K12 · reviewed by K7, K13
- Adapters and fakes: Fake garden running the real tools over recorded GitHub fixtures; the rulings tested as a set.
- Ports: `prs/lanes.ts`, `prs/rules.ts`, `prs/reviewer-rule.ts:29` · rows fix-pr-review (settings), dec-prs (Lander)
- Must keep: Only a trusted PR reaches an agent: one from the repository itself, never a fork, by an author GitHub names OWNER, MEMBER or COLLABORATOR; any other PR is left on the board unplaced.
- Must keep: The Lander keeps each placed PR's merge rules every tick through T3's `pr.keep_rules` and never merges a PR whose rules are unmet or could not be kept (eeb329f39).
- Test: A PR meeting every gate with a merge rule unmet stays unmerged and drafted, with nothing of the rule on GitHub; once the person clears the rule, Tend readies its draft and it lands (eeb329f39, 581a0e2bda).
- Test: A PR the person drafted stays unmerged once it is ready and green again, until their own Merge press (aa5d442f5).
- Test: A stalled Fixer's climb ends once its PR's head moves, so a later stall starts at the first rung again (T5's `unblock.clear`, UPK-194).
- Test: A landable PR with a named gate open is put back to draft and not landed (39699bf6d).
- Must keep: What a PR owes goes to its garden's Fixer: review findings, red CI and conflicts are handed to the Fixer role, never the Builder, whose self-review findings come from the Reviewer (`ports/prs.md` decision 7; Brian, 2026-11-03). Every round on a PR reaches the role's one holder, so a PR keeps one fixer and one reviewer across rounds (R-449).
- Must keep: Once a PR it landed merges, the Lander ends the resting sessions it handed that PR to, when they hold no other PR it handed them (Brian, 2026-11-05: "ok"); one still working is left to finish.
- Must keep: Once a PR it handed someone merges, by its own merge or another hand's, the Lander ends the resting sessions it handed that PR to under the same rule: a PR it handed that a tick no longer finds open is read among the repository's merged PRs (`pr.find`), and one closed unmerged is let go, ending no one.
- Must keep: A fixer pauses after `plan.bot_rounds` (3) fix rounds in a row that only answer review bots: the next bot finding waits under a Fix these press on the Lander's board, and the pause holds across head moves and rounds owed to people, CI or a conflict, which are still handed without the bots' findings, until the person presses Fix these (R-458, R-473).
- Test: Three fix rounds in a row that only answer review bots, then a fourth bot finding hands nothing and draws a Fix these press (R-458).
- Test: The bot pause holds across a head move and a round owed to a person, which is still handed without the bots' findings (R-473).
- Test: Only the person's Fix these press lifts the bot pause, and the waiting bot findings are handed on the next tick (R-458).
- Must not migrate: Leases; revise requests; the lead; KI-3 empty presses

#### S8 `builder` · scarf · S · wave 3

The Builder agent scarf (Workers ported): writing the change and its PR, and acting on its self-review findings, the ADR push held for the person. What a PR owes after that is the Fixer's (S21).

```rust
pub fn scarf() -> Scarf;   // agent scarf; picks pr, database, releaseDatabase, tunnels, push, messages, ogidoc; the skills `ogidoc` and `fixing` (for its own self-review findings); declares `builder.repository` (text, unset), the repository each Builder's worktree checks out
```

- `scarves/builder` · depends on C5, T3, T8, T10, T13, T15
- Owner: K12 · reviewed by K7, K13
- Adapters and fakes: Behavioural asserts on briefs rendered by `tend_sdk::testing` (the held findings reach the Builder role); fake garden running the real tools.
- Ports: `stations/workers/station.ts:829` · rows dec-workers, fix-errands
- Must keep: Self-review findings come to the Builder: the Reviewer's held findings reach the Builder role, an ADR push held for the person's `Push it.`
- Must keep: The PR workers' own writes in TS (`prs/writes.ts:13` edit and attach, `lib/merge-rules.ts` rules and their proofs, `squash`) are the Builder's picks: `pr.edit`, `pr.attach`, `pr.merge_rules`, `pr.rule_met`, `squash`; an `after:` rule it sets holds only its own PR (aa5d442f5).
- Must keep: The Builder picks every Ogidoc tool and the `ogidoc` skill, which names each of them and no tool the Builder does not pick (T19; the skill is written from T19's tools, since TS kept none for the Rust station).
- Must not migrate: Workers' `pantry`/`tunnels` switches; revise requests

#### S21 `fixer` · scarf · S · wave 3

The Fixer agent scarf: every fix a PR owes (review findings, red CI, conflicts, a refused rebase), handed to it by its garden's Lander, one owed set at a time; the fixing skill, the rebase-only pass, the ADR fix held for Push. The PR's Builder keeps its own work and its self-review findings (`ports/prs.md` decision 7; Brian, 2026-11-03: "On things like PR Reviews there will a scarf for fixers, one for reviewers.").

```rust
pub fn scarf() -> Scarf;   // agent scarf; skills: fixing; picks pr (reads, reply, progress, report_fix, edit, attach), squash, push, database, releaseDatabase, tunnels, messages; declares `fixer.repository` (text, unset), the repository each Fixer's worktree checks out; helpers: fixer
```

- `scarves/fixer` · depends on C5, T3, T8, T10, T13, T15
- Owner: K12 · reviewed by K7, K13
- Adapters and fakes: Behavioural asserts on briefs rendered by `tend_sdk::testing` (the fixing brief on an approved PR carries no thread lines; a conflicting draft gets the rebase-only brief); fake garden running the real tools.
- Ports: `prs/briefs.ts:121` (`fixBrief`), `stations/prs/writes.ts:13` (edit, attach) · rows fix-pr-fix (fixing skill)
- Must keep: The fixing brief on an approved PR carries no comment or thread lines (adce76ccc, UPK-214).
- Must keep: Rebase-only brief for a conflicting draft: rebase, resolve, run what the rebase touched, push; no review or CI fixes; it stays a draft (d83e05c85, UPK-204).
- Must keep: A fix round rebases or force-pushes only for a conflict, a stack promotion or a refused rebase; a fix with nothing to change leaves the head alone (report 44).
- Test: Every push on an ADR PR is held for Push, including a rebase-only pass (cfd70bb04).
- Must keep: The Fixer picks what a fix round calls: the PR's reads, replies, progress and fix report, `pr.edit`, `pr.attach`, `squash` and `push`, and the databases and tunnels a test run needs; the author's merge rules and gates, the plan's rows and workflows stay the Builder's, and the merge the Lander's.
- Must not migrate: revise requests

#### S9 `reviewer` · scarf · S · wave 3

The Reviewer agent scarf: review, re-review, self-review once at open; land or hold with a reason; findings straight to the row's Builder.

```rust
pub fn scarf() -> Scarf;   // agent scarf; picks pr (verbs, owes, gates), messages
```

- `scarves/reviewer` · depends on C5, T3, T15
- Owner: K12 · reviewed by K7
- Adapters and fakes: Behavioural asserts on rendered briefs: self-review is briefed once, at open; a hold's brief asks for its reason; findings name the row's Builder as the receiver, never a session the brief picks.
- Ports: `prs/briefs.ts:189-224`, `B/lib/landing-judgment.ts`, `prs/ask-shape.ts`, `prs/held.tsx` · rows fix-pr-review
- Must not migrate: `HELD_EXPLANATION` shape-drawing instructions; claim and post mechanics in the brief

#### S10 `scout` · scarf · S · wave 3

The Scout agent scarf: read-only judgments that hand back (flaky or real, approval follow-ups, stray-comment triage).

```rust
pub fn scarf() -> Scarf;   // agent scarf; picks pr (read verbs), tickets::file, messages
```

- `scarves/scout` · depends on C5, T3, T7, T15
- Owner: K12 · reviewed by K7
- Adapters and fakes: Behavioural asserts on rendered briefs: a judgment brief names only read verbs and `tickets.file`, and asks for a hand-back, never a write.
- Ports: `prs/briefs.ts:91,103`, `prs/comment-triage.ts:41` · rows fix-pr-fix (judgments)
- Must not migrate: Cheap-model calls with no session

#### S11 `spec-writer` · scarf · S · wave 2

The Spec writer agent scarf.

```rust
pub fn scarf() -> Scarf;   // agent scarf; picks tickets, messages
```

- `scarves/spec-writer` · depends on C5, T7, T15
- Owner: K12 · reviewed by K7
- Adapters and fakes: Behavioural asserts on rendered briefs: the brief names only `tickets` tools and the ticket it specs.
- Ports: `stations/backlog/station.ts:689` (briefs) · rows fix-backlog (Spec writer)

#### S13 `pantry` · scarf · S · wave 2

The Pantry code Tendy in Home: rules that release a lease when its session ends, pause it when the session rests, and keep the pool.

```rust
pub fn scarf() -> Scarf;   // code-only; picks pool.status, pool.reclaim; rules: release-on-end, pause-on-rest, keep-pool
```

- `scarves/pantry` · depends on C5, T8
- Owner: K13 · reviewed by K7
- Adapters and fakes: Fake garden running the real T8 over fake processes.
- Ports: `stations/pantry/station.ts:89` · rows dec-pantry
- Test: A lease whose holder D11 says is gone is released on the next pass; a holder merely absent from a board is not (UPK-190).
- Must keep: Pantry says when Docker is not installed or not running, amber, instead of how many databases run (Brian 2026-11-03).
- Must not migrate: renewing a lease for a holder that is gone, so it never expires (UPK-190)

#### S15 `tunnels` · scarf · S · wave 2

The Tunnels code Tendy on the Mac: an agent's tunnel closes when it ends.

```rust
pub fn scarf() -> Scarf;   // code-only; picks tunnels; rule: close-on-end
```

- `scarves/tunnels` · depends on C5, T10
- Owner: K13 · reviewed by K7
- Adapters and fakes: Fake garden running the real T10 over fake processes.
- Ports: `stations/tunnels/tend.station.ts:52` · rows dec-tunnels

#### S17 `safety-gate` · scarf · M · wave 2

The Safety gate code Tendy: the order of checks, native-ask refusal, Brian chooses reviewers, off-hours Slack, the push log, one reviewer per session and its lifecycle, outage once per session and back once.

```rust
pub fn scarf() -> Scarf;   // code-only; picks safety-rules, verdicts, hours; rule: check (answers the gate's judge event)
```

- `scarves/safety-gate` · depends on C5, T1, T11, T12
- Owner: K13 · reviewed by K10
- Adapters and fakes: Fake garden running the real T1, T11 and T12; a reviewer scripted through `safety.verdict`.
- Ports: `stations/safety/station.ts:210-380`, `reviewer.ts`, `outage.ts` · rows dec-safety
- Must keep: An agent's request review passes when its own Safety reviewer finds Brian's typed words in that agent's conversation naming those reviewers for that PR; the answer cites them (`Brian, in words to <callsign>: “…”`); mail, another agent's paraphrase or a goal never count; otherwise it is refused, pointing to an ask (UPK-186).
- Must keep: A child session's calls are judged with its delegation brief and Brian's words in each ancestor session, up to the one he talks in, read from the session tree; a child Brian never spoke to is not judged as if nobody asked (report 27).
- Must keep: Brian's standing words reach the reviewer whole: past the inline limit they travel as an attachment (KI-9), never cut oldest first, so compaction or a long conversation never hides a line he gave (devbox report 101).
- Must keep: A verdict settles only the check it was mailed for, and only from the reviewer session it was mailed to: the gate records which session holds each check, and any other session's verdict is refused, the reviewer scarf's verdict tools included.
- Must keep: The review-request rule reads the line as T11 reads it (program by its base name, the wrappers `timeout`, `nice`, `nohup`, `time` and `stdbuf` read through, `gh`'s own flags skipped); a line it cannot read plainly (a subshell, `eval`, `bash -c`) counts as a review request and goes to the reviewer.
- Must keep: What the reviewer is asked keeps the gate's own words apart from the call's: reviewer names and the PR are checked as a GitHub login and a number and quoted as data, and a value that is neither is refused, never written into the question.
- Must keep: Brian's words travel as a typed field, never as text to parse: an allow the reviewer grants on Brian's own words carries `{ session, quote }` beside its reason, set only where the gate heard him, and every reader (T3's reviewer source above all) reads that field and checks its session is the caller; a reason's text is never searched for a citation.
- Must keep: What the reviewer reads keeps the call apart from what each session was told: the call's line or input sits in a fenced block no header line can appear inside, and an allow that rests on a person's or an ancestor's word must cite it, checked by code against the conversation, never a plain allow.
- Must keep: Off working hours a Slack send, or a schedule whose `post_at` falls off hours, is refused naming the `slack_schedule_message` and `post_at` that are allowed; a schedule with no `post_at` is refused; Brian's override in the session's own typed words, found and cited by its reviewer, lets it through (50a040594).
- Must keep: During an outage each session refused hears it once, and each hears once when a reviewer starts again, with the outage's window (0361502bb).
- Must keep: A monitor's repeat check the shared rules leave to judgment is allowed in code (`MadeBy::Monitor`, which D3 sets only for an exact repeat of a read the gate allowed when the monitor was added): it starts no reviewer and asks no model; the rules' deny stands, and off-hours still holds what it holds (Brian, 2026-11-05: "yes to both"). Any other repeat reaches the gate as its owner's call and is judged as one.
- Must keep: A code Tendy's call the shared rules leave to judgment is allowed in code: it passes admission and the gate as every call does, the rules' deny stands, no reviewer starts and no model is asked, since a code Tendy is Tend running its rules and never calls a model (README). It requests no reviewers, as only Brian's words in a session name them. A call in any other hand with no session has no reviewer and fails closed.
- Must keep: The person's own press skips the reviewer (Brian, 2026-11-04: "yes"; run sheet 9g (d)): a call the rules leave to judgment whose hand is `Hand::Person` is allowed in code, the rules' deny still refusing it, because the reviewer exists to judge an agent's call against the person's words, and a press is the person's words; it is also only an action and input the board drew (`gardens.press`, served to the person's app credential alone), and Safety never asks the person. Agents, Tend and every other hand still go to the reviewer or fail closed (`edge_from_K10`).
- Must keep: Safety never asks the person. A call is settled by the rules or by the reviewer agent, and the agent moves on (Brian, 2026-10-31: "2 no, we never ask me, that's the setup. So I can never be a blocker. Fixed rules or the agent always decide and the agents moves on just like Safety works no on the TS version. But I agree that git config should be a deny that does not go through the agent.").
- Must keep: The Safety gate's board lists the decisions agents proposed and the person saved (its Decisions region, `design/system/14-code-tendy#decisions`): a proposal with Save and Discard, one in force with its time left and Revoke; a proposal's text is drawn as it was written, as plain text apart from who proposed it (a note under a plain heading), never as markdown, so it cannot hide words or pass for the line above it. Each press names its act and decision in its action, and the gate acts on it only when the person pressed it, through `safety.decide` (R-460; Brian, 2026-11-05: "any agent" proposes).
- Must keep: A check lists the decisions in force for the reviewer, each id with when it ends and its text fenced as the agent proposed it; a proposal not saved is never listed.
- Must keep: A proposal is allowed at once and the gate's own reads of the decisions are never judged: a proposal grants nothing until the person saves it, and only the gate's own `safety.decisions` and `safety.decide` skip review, never an agent's. `safety.decisions` only reads, so the gate reads them while automations are off.
- Must not migrate: The lease check; the lead's word; the 30-minute wait; the price ceiling
- Must keep: A session in a garden on Yolo keeps no reviewer: the gate sends nothing to judge, so its reviewer ends and none starts until the garden reviews again. A reviewer it starts needs no pick: the gate is the one caller `Verb::Start` lets start outside its garden's picks.

#### S18 `safety-reviewer` · scarf · S · wave 2

The Safety reviewer agent scarf: its brief; it answers through the verdict tools.

```rust
pub fn scarf() -> Scarf;   // agent scarf; picks verdicts, messages
```

- `scarves/safety-reviewer` · depends on C5, T12, T15
- Owner: K13 · reviewed by K7
- Adapters and fakes: Behavioural asserts on the rendered brief (it names the verdict tools as the only way to answer and cites Brian's words by session id); fake garden running the real T12.
- Ports: `stations/safety/reviewer.ts` · rows dec-safety
- Must not migrate: KI-14 (UPK-91): parsing a printed label back

#### S19 `upkeep` · scarf · M · wave 1

Upkeep as an ordinary garden's scarves: the keeper (an agent's, holding its garden's `keeper` role), the report watcher that files only live errors, landed fixes known installed. Its rules act on Tend's own: while Home's automations are off, D3 holds what they would start, hand off, mail or write out.

```rust
pub fn scarf() -> Scarf;
pub fn keeper() -> Scarf;   // the agent holding its garden's `keeper` role
pub fn scarves() -> [Scarf; 2];   // both, for a catalog
pub const ROLE: RoleName;   // the role its garden binds
```

- `scarves/upkeep` · depends on C5
- Owner: K13 · reviewed by K11
- Adapters and fakes: Fake garden; fixture reports.
- Ports: `stations/upkeep/station.ts:652` · rows dec-upkeep
- Must keep: `upkeep.outages` reads every machine through `overseer.machines`, the tool its scarf picks, and hands each new outage of a code Tendy to its own garden's `keeper` role, once per outage; a machine that does not answer waits for the next tick.
- Test: The keeper is an agent's scarf (`keeper()`), the one its garden's `keeper` role is held in: it mails and asks through Tend's messages tools.
- Must not migrate: KI-D: a health run past the grace

#### S20 `home` · scarf · S · wave 2

The scarf the Home Tendy wears: its brief, the last rung of the unblock ladder, and the overseer tools.

```rust
pub fn scarf() -> Scarf;   // agent scarf; picks overseer, messages, board, and the PR presses it makes for the person through overseer.press
```

- `scarves/home` · depends on C5, T14, T15
- Owner: K13 · reviewed by K7
- Adapters and fakes: Behavioural asserts on the rendered brief (it names the overseer tools and takes the unblock ladder's last rung); fake garden over many gardens running the real T14.
- Ports: `prs/lead.ts:18-85` · rows dec-leads, dec-answer-by
- Must keep: The PR presses prs-lead made for Brian (`prs/lead.ts:17`: set-draft, close, post, mergeRules, ruleMet) and the write actions it reached (`prs/writes.ts:13`: dismiss, attach, requestReview) are Home's picks, `pr.edit`, `pr.close`, `pr.review`, `pr.dismiss`, `pr.attach`, `pr.request_review`, `pr.merge_rules`, `pr.rule_met`, pressed through `overseer.press` on his word; reviewers only the ones he names.
- Must not migrate: Leads per station
- Must keep: The Home Tendy stands resting from the first boot: a session wearing `home` in Home, its brief its standing guidance, launched only when the person's words reach it (on the route its scarf resolves to then), never swept for resting; `home.tendy` names it to the app.

#### T20 `knit` · tool · S · step 10

Knitting (README "Knitting"; 03 "Knitting"): any agent proposes a new scarf or tool, and only the person locks it in. A proposal grants nothing and waits in this toolset's store; Knitting (S22) puts it to the person and settles it on their answer. Locked in, it is source the person owns in their library (`<data>/library`): a scarf as `scarves/<id>/scarf.json` with a `skills/<name>.md` per skill, read back at the daemon's next start for the garden it was proposed for alone; a tool as a crate (`tools/<id>/Cargo.toml`, `src/lib.rs`) that refuses every call until someone writes its body and builds it into Tend. Layouts are not knitting.

```rust
pub fn toolset(known: Known) -> Toolset;   // toolset knit; tools knit.propose { scarf: { name, why, tools, skills? } } | { tool: { name, why, does, takes? } } (agents), knit.proposals {} (reads), knit.settle { proposal, act: lock | discard } (a code Tendy's hand)
pub async fn knitted(files: &dyn Files, known: &Known) -> (Vec<Knitted>, Vec<String>);   // each locked-in scarf and the garden that picks it; why each other folder was left out
```

- `tools/knit` · depends on C5, T12 (its plain-text check)
- Owner: K13 · reviewed by K11
- Used by: every agent scarf (`knit.propose`, added by R2's compose), S22 `knitting`
- Adapters and fakes: `tend_sdk::testing::Garden` over `MemFiles`; a golden crate source compiled as a test module.
- Must keep: A proposal grants nothing: it writes nothing into the library, and only a code Tendy's `knit.settle` (Knitting's, on the person's answer) locks it in or discards it; an agent's settle is refused.
- Must keep: a proposal names only tools some compiled agent scarf picks (a code Tendy's own, such as `push` or the gate's, is refused naming it), takes no compiled scarf's or tool's name, holds only plain text the person reads whole, at most 8 skills and a why of one line within 300 characters; the same scarf or tool waits once, and at most 20 wait. What the person writes in their library by hand is theirs, read back holding any tool the build has.
- Must keep: Locked in, a scarf is source the person owns, read back as an agent scarf with no rules for the garden it was proposed for; a folder naming a tool this build lacks, or a compiled scarf's id, is left out saying why.
- Must keep: Discarded, nothing is written; a settled proposal settles no more.
- Must keep: Locked in, a tool is a crate that runs once it is built into Tend: its source compiles against the SDK as written and refuses every call until its body is written.

#### S22 `knitting` · scarf · S · step 10

Knitting, a code Tendy standing in Home: it puts each scarf or tool an agent proposed (T20) to the person as an ask, "Lock it in" or "Discard", and on the person's own answer settles it with `knit.settle`, then mails the proposer which, once. Its state says how many proposals wait (`design/system/14-code-tendy#code-row`); the ask is drawn on `design/system/12-asks#knit-ask`.

```rust
pub fn scarf() -> Scarf;   // code-only; picks knit.proposals, knit.settle; rules knitting.ask (Started, Tick), knitting.settle (Answered)
```

- `scarves/knitting` · depends on C5, T20
- Owner: K13 · reviewed by K11
- Adapters and fakes: `tend_sdk::testing::Garden` running the real T20 over `MemFiles`.
- Must keep: Each proposal is put to the person once, naming who proposes what, for which garden, then everything a lock-in writes, the tools and each skill whole, or a tool's inputs with what each is and what it does, and the agent's one-line why last, so it cannot hide or imitate the lists; the code ask card shows that context whole (A-track's `CodeAskCard`).
- Must keep: Only the person's answer locks a proposal in: an answer a Tendy gave for them settles nothing and the proposal is asked again; the proposer is mailed whether it was locked in or discarded.

## Crate layout

```text
dioxus/
  Cargo.toml          members = ["crates/*", "adapters/*", "tools/*", "scarves/*", "tests/acceptance", "xtask"]
                      [workspace.dependencies] fixed in wave 0; a new third-party crate goes through the integrator
  crates/             Tend core
    tend-wire  tend-world  tend-sdk                      contracts (wave 0)
    tend-programs  tend-repo  tend-link   ports, fakes, contract suites (link also holds D10's actor)
    tend-view  tend-client  tend-app                     app
    tend-supervise  tend-line  tend-update  Tauri-free native crates
    tend-state  tend-serve  tend-runtime  tend-registry  tend-turns  tend-models
    tend-diagnostics  tend-worktrees  tend-sessions  tend-settings
    tend-templates  tend-machines  tend-phone  tend-admission  tend-gardens
    tend-boards  tend-monitors  tend-tendies  tend-mail  tend-asks  tend-gate
    tend-files  tend-isolate  tend-workflows  tend-comments  tend-handover
    tend-boot                                            daemon modules
    tend-daemon  tend-helper                             binaries (R2 is tend-daemon; the helper ships inside the app bundle)
  adapters/           pi  claude-code  codex  opencode  git  ssh-iap
  tools/              hours  github  pr  unblock  plan  tickets  databases  tunnels
                      safety-rules  verdicts  push  overseer
  scarves/            plan  github  lander  builder  reviewer  scout  spec-writer
                      pantry  tunnels  safety-gate  safety-reviewer  upkeep  home
  tests/acceptance/   C9: the daemon's finish line, run against tend-daemon's compose
  xtask/              cargo xtask boundaries | scarf-diff | leaks
```

`cargo xtask boundaries` (C4) reads `cargo metadata` and fails when:

- a crate under `scarves/` depends on another scarf, or on anything but `tend-sdk` and crates under `tools/`;
- a crate under `tools/` depends on a scarf, or on anything but `tend-sdk` and other crates under `tools/`;
- `tend-sdk` depends on anything but `tend-wire` and `tend-world`;
- a crate under `adapters/` depends on anything but its port crate and `tend-world`;
- anything but `tend-daemon` depends on a scarf, a tool or an adapter crate (scarves on tools excepted, and a core crate's `[dev-dependencies]` naming the adapter of a port it uses, so its tests run once on the real adapter, as D15's on P6 git), or anything but `tend-app` depends on `tend-view`'s app-only parts;
- a core crate depends on `tend-app`;
- any crate but `adapters/git` runs `git push` (the one push path);
- anything depends on `tests/acceptance`, which may itself depend on `tend-daemon` and every fake;
- a crate adds a third-party dependency that `[workspace.dependencies]` does not list.

`cargo xtask scarf-diff <base>` fails a change to `scarves/**` or `tools/**` that also touches `crates/**` ("a scarf or tool change needs no core change"); `crates/tend-daemon` (R2) is exempt, since a new scarf or tool is listed there. `cargo xtask leaks` fails core crates that name a scarf, a product or a workflow word (core boundary rule 6), matching whole words only, with a per-crate allow-list in `xtask/leaks.toml` that names each kept word and why. Spikes stay their own workspaces.

## Composition roots

- **R1 app root** (`tend-app/src/main.rs, desktop.rs, desktop/live.rs, mobile/main.rs`). Builds `World::real()` and the Rust app's `Install` (`dev.tend`; a release with no `--under` runs on the person's install file, C3's `Configured`, which This Mac's install rows show and change for the next launch), the client (local socket through N1 on desktop, the sealed line on the phone), and mounts the first window of A4's saved layout (`Window`, each pane the one `Route`) under the root contexts C8's card names. The desktop's adapters are `desktop/live.rs`'s, every one through one `Link` to the client N1's `connect` holds (refused in words while none): the board's `Data` is the stream's sessions (each one's state from `sessions.state`, else the stream's status, and its drawings from `boards.drawn`) with `gardens.list`, `scarves.list`, `tendies.list` and `asks.list`, read every second, a read the daemon refuses leaving its part empty and its words over the board; the templates are `templates.list`'s, read once; a conversation's rows are `sessions.transcript`'s and its composer sends, steers and stops through `sessions.prompt` and `sessions.recall`; the top bar's New agent is `sessions.spawn`, wearing the scarf picked, or `sessions.spawnOn` on the linked machine picked from `machines.links`; the header's End is `sessions.delete`, Rest, Revive and Restart `sessions.rest` and `sessions.revive`; an answer and its Undo are `asks.answer` and `asks.undo`; the desk lists and reads through `sessions.files.list` and `sessions.files.read` and shows each reveal `sessions.revealed` names; Settings reads `settings.list` (secrets apart), `machines.links` and `sessions.storage`, and writes `<owner>.<name>` through `stations.configure`. `shortcut:` an agent wears its program's name and reads as gated, since the stream names neither; a session resting since before the daemon started reads no rows until words wake it; Models, Accounts, Appearance, Updates, the palette's filters and reports, a drawn press and logs have no served procedure yet. The only place that picks fixture or daemon.
- **R2 daemon root** (`crates/tend-daemon/src/main.rs`). Builds `World::real()` and the Rust app's `Install`, the `Pipe` adapters (local and ssh-iap) and, on a machine others reach, D10's `serve` on the far ends ssh-iap's `ends` delivers, so a call forwarded there runs there, the four `Program` adapters (each handed the helper's absolute path as its MCP server, and as its hook when it has a blocking one), git, the state writer, the runtime with D19 as its `Admit`, D28 as its `Judge`, git as its `Repo` and the `Verbs` it composes from D20's hand-offs, D11's starts and ends, D27's asks, D26's mail, D21's fills and D23's monitors, D3's checker handed to D28, `McpTools` built from D19's listing and D3's call and handed to D2, D5's `TurnEvents` handed to D11 and D28, D11 as the `Roster`, `OwnerState` and `SessionLookup` every reader gets (a session the person spawns wears the scarf its station names, and `sessions.move` is D11's `wear`, its notice held by D5 for the next real turn, and a resting program whose `tools_list_changed` is false launching again on its conversation), the `Words` it composes from D11's briefs and D5's person lines for D3, D4 as the `ScarfBook`, D32's `Phases` (every procedure waits until the revive serves what was composed over the writer; its relaunch is R2's launch from D11's record, in the launch folder the record names, which the person's `sessions.revive` also runs, after `sessions.rest` ends a session's program, and the person's `sessions.prompt` to a session resting here, which revives it once however many words arrive while it launches and then delivers them through D5 in the order they came, after the words it held when it was rested; a rested session stays on the board, not alive, its rows read from its last conversation's pages) and the `Parts` D32 makes of them for D34 (a compose on an install another Rust daemon serves takes over from it through D34's `take_over`, keeping the app's credential, else boots; the running daemon lets go of the state writer when a newcomer asks and when it is dropped, and logs the work it found cut off as one warning), D7 on the build's commits, which R2's build script reads from the checkout, with its executor watch spawned at release, D34's update holds for D2's `update_hold`, the registry from every `tools/*` toolset and `scarves/*` scarf, and registers every handler on the server. `sessions.openAsks` lists D27's `open` under each host and asking session, `sessions.answerAsk` answers through D27's `answer`, held for its Undo, on the machine whose open asks hold the ask, over that machine's link when it is another, and `asks.undo` takes it back through D27's `undo`, as the person, here or on the first linked machine that raised it. Every mail D26 refuses is logged in D7's groups (`mail.send`, under the address it names), which `logs.groups` serves, and the person's `sessions.delete` is D11's `end`. D26 reads a roster joined from D11's and each linked machine's own sessions (`sessions.roster`, read again whenever that machine's board moves, `host` that machine); the far end serves `mail.collect`, and R2 runs D26's courier for the daemon's life; the person's `sessions.transcript`, `sessions.prompt` and `sessions.recall` for a session another machine hosts run on that machine over its link. D13 holds every declared setting over the writer (its declarations checked before the boot), and `stations.configure` writes Home's choice of each named setting of the station's scarf (`repository` is `<scarf>.repository`); R2 hands D11 that setting as its `Parts.repositories`, so every spawn checks out the remote it names in D11's spawn, and a launch works in the worktree the record holds. The person's app reads Home's settings (`settings.list`, each with whether it is chosen), the links (`machines.links`), this machine's storage line (`sessions.storage`), D14's templates, D20's gardens (Home shares every compiled scarf), the scarves compiled in, D24's code Tendies (`tendies.start`, `tendies.press` and `tendies.stop` reach D24, whose loop R2 spawns; a Tendy's ask and withdrawal reach D24's `asked` and `withdrawn`, and D27's answers to a Tendy its `answered`), a session's state and landing, D21's fills, presence and filters (`boards.saveFilter`, `boards.filter`), D27's open asks and an answer (`asks.list`, `asks.answer`), D28's refusals, a session's desk through D29 (`sessions.files.list`, `sessions.files.read`, `files.write`; a session's own `sessions.reveal`, whose latest the person's `sessions.revealed` reads), sets this machine's memory floor (`memory.configure`), and holds the daemon for an update (D2's `update_hold`, over D11's roster). A session's draw is D21's `fill` on its own board, its `files.give` D29's `give`, `sessions.holdings` counts the fills and given files its record still holds, and `sessions.show` refuses an ended session `Gone`. D33 runs a session's workflow (`workflows.run`, its own) in D30's isolate, wearing its scarf through D3's `wear`, each pass one listed run of D3's (`Runtime::run`), and `workflows.view` draws it; `runs.list` and `runs.cancel` serve D3's runs, so one cancel ends every kind of hook; `tendies.start` for another machine is forwarded over its link as one listed run, which D10's `Cancel` ends there too; a `Verb::HandOff` launches the holder D20 starts or revives (the work's brief its first words) and mails the one it reaches; D6's setup is every composed program on its own sign-in, and one ladder, `agents`, serving every scarf an agent wears, whose rungs are Home's `models.agents` setting (declared by R2, shown in Settings, Claude Code on its own sign-in until Home names another), read at compose, plus every account home added in Settings › Accounts (D6's `SignIns` over each program's C6 `home()`, homes in the install's `accounts/<program>/<name>`), so a rung naming one is walked once it is added (`accounts.list`, `accounts.add`, `accounts.remove`, `accounts.schedule`, `accounts.signIn.begin|complete|status`, this machine's only); a session launches the program its route names; C5's `Verb::Start { once }` reaches D11's `spawn_once`, so a start made again under its key answers the first session and launches nothing; a code Tendy's start another machine forwards runs only for the person. A program's own call reaches `permissions.judge` from its hook: the port of the program the calling session runs reads it (C6's `own_call`), and D28 judges it as that session, in the folder it was launched in (the hook's own when inside it); the binary's judging scarf is the Safety gate (S17, `tracer::safety`) in place of the tracer's allow-all, which C9's harness keeps, and D3 reads D13's settings, so S17 finds Home's `safety.rulesFile`. Every session verb's handler asks D11 `host_of` and, when another machine hosts the session, forwards the call over that machine's D10 link, answering a `MachineFault` as `RefusalKind::Machine`; a C9 scenario with two daemons in process proves a verb runs on its host (KI-6). Resolves the archive windows from settings and hands them to D11's sweep. Declares Home's automations switch (`automations.run`, `off · on`, D3's declaration), writes it down as off the first time an install composes without the person's choice (and likewise writes T11's `STARTER` to `safety/rules.json` in the install's data folder, leaving any file already there, and names it as Home's `safety.rulesFile`, and makes the folder `databases` there and names it as Home's `databases.root`), and resolves it once into the value D3's runtime and D23's monitors read; `stations.configure` of `automations` hands the new value on and, once on, lets go of what D3 held (Brian, 2026-11-02: automations stay off on the Rust daemon until the TS one is retired). Exports `compose`, the one function C9's harness calls. The only place that lists programs, tools and scarves.

Production code never defaults to a real adapter; tests build the same modules with fakes. The helper (D8) is its own small root over `tend-client`. It ships inside the app bundle, is never on PATH, and every program launches it by absolute path, as its stdio MCP server and as its one hook.

## Module brief template

Every module starts from a brief in this shape and nothing else. The owner of its cluster builds it; its reviewers are named in the brief.

```text
Module: <id> <name> · core|tool|scarf · <size> · wave <n> · owner <Kn>
Goal: <one sentence, in product words>
You own: <crate or files>. You must not touch: every path another cluster owns,
  except one `pub mod` line where this brief says so.
Interface you build (exactly these; changing one is a contract change: file a
  one-paragraph change request with the contract's owner, then rebase):
  <signatures from modules.md>
You may depend on: <module ids and crates>. Build against their fakes. No
  third-party crate outside [workspace.dependencies].
Ports from TS: <files with lines> · Port-rebuild rows: <ids>
Do not migrate: <known issues and TS shapes>
Done when (tests first, all `cargo test`, no real clock or network):
  1. <behaviour seen through the interface>
  2. <the contract suite of each port you fill passes>
  ...
  Every Must keep and Test line on the module's card maps to a named test;
    the hand-back lists the map, and the integrator greps for orphans.
  Gates: cargo fmt --check; cargo clippy --all-targets -- -D warnings, with
    clippy::unwrap_used and clippy::expect_used denied outside tests;
    cargo xtask boundaries, leaks, and scarf-diff on the diff; no #[ignore]
    outside a named manual lane; for a size-L module, a cargo mutants run.
Manual lane (only where the card has one): <the checklist, item by item>
Review: <reviewer clusters>. Each reviewer branches at the builder's head and,
  before reading the code, writes failing edge tests from this brief alone in
  <crate>/tests/edge_from_<reviewer>.rs, committed first and touching only
  tests; then reviews the connection: the interface, the behaviour and who is
  responsible for what on each side of the edge. A reviewer's test failing on
  the builder's head is a finding, unless the card's interface itself is in
  question: then it goes to the contract-change lane. After two fix rounds
  without approval, the edge goes to Brian, not a third round.
Hand back: changed paths, decisions, open questions, the tests you ran, the
  test map, surviving mutants (size L), and for replayed fixtures the real-lane
  run that recorded them. The integrator lands it; the plan picks your next
  module; you never pick who builds next.
```

### Example: D15 worktrees

```text
Module: D15 worktrees · core · M · wave 1 · owner K7
Goal: every Tendy works in its own git worktree of one full clone per
  repository per machine, so branches are shared without fetches and nothing
  is ever a shallow clone.
You own: crates/tend-worktrees. You must not touch: tend-repo (C7, K1), the
  daemon root, any crate another cluster owns. adapters/git (P6) is also
  K7's, built as its own module.
Interface you build:
  pub struct Worktrees;
  impl Worktrees {
    pub fn new(repo: Arc<dyn Repo>, world: World) -> Self;
    pub async fn checkout(&self, owner: &SessionId, spec: CheckoutSpec) -> Result<Worktree, CheckoutRefusal>;
    pub async fn release(&self, wt: &Worktree) -> Released;   // Released::{Removed, HasUnpushed(Vec<CommitId>)}
    pub async fn archive(&self, wt: &Worktree) -> Result<RefName, RepoFault>;   // unpushed commits to refs/tend/archive/…
    pub async fn held(&self) -> Vec<HeldWorktree>;   // read through the Repo port, never stored here
  }
  CheckoutRefusal::{BranchHeld { by: SessionId }, NotManaged(Remote), Repo(RepoFault)}
You may depend on: C3 world, C7 Repo port (FakeRepo), P6 git as a
  dev-dependency for one integrated lane. Keep no state: read clones and
  worktrees through the Repo port (P6 keeps Tend's own record of what it
  made, beside the clones); a worktree's path names its owner, and the
  session's record (D11) keeps the holding.
Ports from TS: lib/workspace-checkout.ts:54, lib/clone-disposal.ts,
  clone-retention.ts, clone-services.ts, clone-transfer.ts,
  lib/managed-workspaces.ts ·
  Rows: rebuild-worktrees, rebuild-clones.
Do not migrate: shallow clones (--depth 1 --filter=blob:none); the
  gitNotDirectory refusal; moving a lease "into its own clone" (it is now
  "add a worktree"); a holdings table of its own.
Done when:
  1. Two Tendies on one repository share one clone: one fetch, two
     worktrees, and a branch committed in one is visible in the other with
     no fetch.
  2. The same branch in a second worktree is refused with BranchHeld naming
     the holder, read from the holding worktree's path.
  3. release removes the worktree and keeps the clone; held() no longer
     lists it. With unpushed commits it answers HasUnpushed and removes
     nothing; archive pushes them to refs/tend/archive/…, and a release
     after that removes it (D11 decides when; that is not this module's call).
  4. After a restart, held() lists every worktree with its owner, read
     through the Repo port alone.
  5. Every test above runs on FakeRepo with a manual clock; tests 1-3 also
     run once on P6 git against temporary repositories.
  6. The worktree root's path has no dot-folder segment (devbox report 57).
  Each Must keep and Test line on D15's card maps to a named test above.
  Gates: fmt, clippy with unwrap/expect denied outside tests, boundaries,
    leaks and scarf-diff on the diff; no #[ignore].
Review: K12, whose push tool (T13) works in the worktrees D15 makes, writes
  failing tests from this brief before reading the code. D15's other
  neighbours (D11, P6) are K7's own, so C9's `end_frees_everything` holds
  that edge.
Hand back: changed paths, decisions, open questions, tests run, the test map.
```

## App slices 0–16 mapped to modules

The board renderer still comes first: A4 is in wave 1 with the catalog, and every later region module adds a region to it, never a screen. Slice 10 is built as Rebuild 1 says (pages and comments), not as the slice text's drawing tools.

| Slice | Was | Now |
|---|---|---|
| 0 | Tokens and shell wiring | A1 `tokens`, A6 `desktop-shell`, C1 `wire-gen`, N1 `supervise` |
| 1 | Catalog skeleton and states | A3 `catalog`, A2 `view-model` |
| 2 | Board renderer, templates, board path | C2 `wire-shapes`, C8 `view-contract`, A2 `view-model`, A4 `board` |
| 3 | Face | A5 `face` |
| 4 | Home and Garden templates | A8 `home-regions` |
| 5 | Asks | A9 `asks` |
| 6 | Chat region and Agent header | A10 `transcript`, A11 `composer`, A12 `agent-header` |
| 7 | Code Tendy template | A12 `agent-header` |
| 9 | Desk region | A13 `desk` |
| 10 | Drawn regions (rebuilt: pages and comments) | A14 `pages`, A18 `comments` |
| 11 | ⌘K and keys | A19 `palette` |
| 12 | Plan grid region | A15 `plan-grid` |
| 13 | Settings template | A20 `settings-agents`, A21 `settings-machines` |
| 14 | Updater and install handover | N3 `update-core`, A16 `updater` |
| 15 | Desktop shell, tabs, splits and windows | A6 `desktop-shell`, A24 `windows` |
| 16 | Phone runtime | N2 `line`, A22 `pairing`, A23 `phone` |

## Forks decided (Brian, 2026-10-28)

**F1. Straight into scarf crates.** No Rust station runtime. Today's station tests become the characterization tests of the tools and scarves.

**F2. Wave 0 and the app track start now.** The daemon, tool and scarf waves start after Brian reviews the SDK contract (C5), and the tracer bullet runs right after that review. A wrong SDK costs every tool and scarf.

**F3. Two parallel apps, no migration period.** The TS daemon gets no new shapes. Both apps install and run on one machine at the same time with no collision: the Rust app has its own bundle id (`dev.tend`, not `dev.michiadas.tend`), its own data directory, socket, ports and launchd label, and starts a fresh version line. C3's `Install` carries these; R1 and R2 resolve it once.

**F4. No scarf-scoped tools.** Every tool lives in its own crate under `tools/` and is importable by every scarf, even when only one uses it, so nothing is ever duplicated. A scarf is a pick of tools plus its rules; it depends on `tend-sdk` and any tool crate, never on another scarf. Scarves share tools as Rust imports.

**F5. Start fresh.** The Rust daemon does not read the TS state document. D1's migration ladder starts at the Rust app's first schema.

**F6. Cap concurrent builders at 8 to 12.** Thirteen owners, each holding a cluster for the whole build, plus one integrator; the waves never have more than ten building at once. Each owner starts its critical-path crate first (D15 worktrees, D1 state, D5 turns, A4 board), then the rest of its cluster in DAG order.

**F7. QuickJS embedded in the daemon runs an agent's saved code in the isolate (D30).** A concrete type, not a port.

**F8. One hook per program for its own commands; tools through MCP only.** Every program reaches Tend's tools only as the helper's stdio MCP server. Its own commands (Claude Code's Bash and the like) go through one hook adapter in its program port (P1–P4), part of the C6 contract and tested by the shared contract suite. The hook runs the same helper (D8, `hook` job) and reaches the gate (D28); when the gate can't answer, the command is blocked. A program with no blocking hook (spike 7 finds out per program) runs without the gate: its own commands are not judged, its `Capabilities` declare no hook, the contract suite checks the hook only where one is declared, and its Tendy's row says it runs ungated. Its tools still go through MCP and D3's admit, gate, call.

**F9. Fences stay, as Home config.** Each scarf has a fence in Home's settings, never in scarf code: the programs it may run, the credential kinds allowed per program, and the providers it must never reach. Core ships no fence values; they are the person's setup. A ladder serves a scarf only inside that scarf's fence. The check runs when a ladder or fence is written, at boot, after every migration rung and at spawn; `decide` walks only rungs the fence allows, and a pin to a ladder the fence refuses is refused naming the fence. A crossing shows on the scarf's Tendy and in Settings › Models, naming the scarf, the ladder, the refused rung, why, and the fix; a spawn refused on a credential its serving ladder supplied answers with that same sentence (22c6bf747, UPK-233).

**F10. The isolate is the agent-program boundary.** The QuickJS engine that runs saved code and workflows (D30, D33) counts as an agent program, so Tend's `agent`, `parallel`, `pipeline` and `phase` shim inside it is allowed under "No Tend-authored JS". No other Tend JS is.

## Contradictions resolved here

1. Slice 10 and the §2 component map still plan pen, shapes, arrows and eraser through `board.patch` and a fitted SVG canvas. Rebuild 1 drops them: agents fill regions with pages, and the person comments. Modules A14 pages and A18 comments follow Rebuild 1.
2. gardens-build-plan.md holds budgets, Errands, the autonomy rail, the Safety checker, the PRs store port and the lead jobs "for Brian's ruling". port-rebuild.md has all of them decided (drop-budgets, fix-errands, dec-rail, dec-safety, dec-prs, dec-leads). The map follows port-rebuild; GitHub's rate limit lives inside the GitHub tool (T2).
3. README lists "core" as gone as a concept; port-rebuild.md defines the core boundary. The later ruling and your hard rules win: core is everything that is not a scarf, a tool or a rule.
4. Rebuild 2 puts "one lifecycle rule in the shared library"; your rule puts lifecycle in core. D11 sessions owns lifecycle (mechanism, timings as garden settings with Home defaults). What counts as done (PR merged, ticket closed) is the scarves' rules, which call `end`.
5. pantry.md P6 moves setup carry to the devbox machine's config. fix-carried overrides it: Tend carries only its own state and never changes a program's setup. No module carries Pi's or Claude Code's setup.
6. safety.md §4 draws refusals in an Asks column; its decision 2 says never in Brian's asks. Slice 5 says "a permission-gate ask shows its command". Refusals are cards in the agent's chat (A10) and the Safety gate's log (A12). The person never answers a program's own approval ask; the gate does, through the program's hook (F8). An ask the Safety reviewer raises to Brian is an ordinary ask that shows the command (A9).
7. Slice 13 lists "archived agents (restore or delete)" with `sessions.archived/restore/delete`. rebuild-archive-page replaces it with lifecycle rules; A21 shows the storage line and the timings instead.
8. port-rebuild.md and the port docs cite stale slice numbers (⌘K as slice 7, Settings writes as slice 9 or 11). The build plan has ⌘K at 11 and Settings at 13. This map links rows to modules by name, not slice number.
9. README: a Tendy wears exactly one scarf. Build plan D4 and §2: the Home Tendy wears no scarf. Brian ruled: the Home Tendy wears `scarves/home` (S20).
10. safety.md §7 says "the daemon stays TypeScript (plan phase 4)". Stale: phase 4 is the Rust daemon. The gate (D28) and one hook per program (P1–P4, through the helper D8) port to Rust.
11. README keeps Home's overseer tools "Home's own"; port-rebuild puts PR verbs and Pantry's tools on Home shared scarves. F4 wins: every tool is a crate under `tools/` any scarf may pick. The overseer tools are T14, PR verbs and gates T3, Pantry's pool and database tools T8; S20 home is today the only scarf that picks T14.
