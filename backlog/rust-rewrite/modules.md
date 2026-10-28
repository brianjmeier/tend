# Rewrite modules: who builds what, in what order

This file owns the rewrite's build order and parallelism. It splits the plan ([gardens-build-plan.md](gardens-build-plan.md)) and every port verdict ([port-rebuild.md](port-rebuild.md)) into modules that separate agents build at the same time. The model is [README "The model"](README.md#the-model-decided-by-brian-2026-10-28); the shape rules are the module-design skill. Nothing here re-decides a verdict.

**96 modules** in six waves, plus two composition roots. Up to **38 agents** can run in wave 1. The critical path is C3 → C7 → D15 → D11 → D26 → D32 → R2 (the world, the repository port, worktrees, sessions, mail, boot and handover, then the Rust daemon passing `tests/acceptance`).

## How agents build this

- **Contracts first.** Wave 0 writes every interface that crosses an agent's boundary: the wire, the world ports, the SDK, the program and machine ports, and the app's view contract. Each comes with its fake and its contract suite, so every later module builds against fakes from day one.
- **One agent, one module, end to end.** A module is the files or crate its brief names. The agent writes its tests first, builds the inside, and passes the contract suites of the ports it fills. It never edits another module's files.
- **Shared files are append-only.** Two places are shared: `tend-wire/src/lib.rs` (each agent adds its own `pub mod` line) and the catalog's `Show` match, which C8 writes with one stub file per entry; the app module that builds an entry owns that one file.
- **Integration is the roots' job.** Each binary has one composition root (R1, R2). At the end of each wave one integrator agent wires that wave's modules into the roots and runs the contract and acceptance suites. Modules never wire each other.
- **The plan picks the next agent.** The DAG and the waves decide who starts when. An agent that finishes hands back to the plan ("wave 2, done"), never to a named agent.
- **Integrated and fast tests.** Each module's tests run its real code wired together and fake only the world's edge: clock, timers, ids, processes, files, network, programs, git, ssh. Each real adapter runs the same contract suite as its fake. Real installs (a program, the devbox) are a separate manual lane.
- **Two tracks, one seam.** The app track talks to today's TS daemon over the wire (C1) and renders new shapes from C2 fixtures. The daemon track serves the same wire. The TS/Tauri app stays the product until the Dioxus app on the Rust daemon is stable; the two install side by side (F3).

## Waves

| Wave | What | Modules | Agents at once |
|---|---|---|---|
| 0a | Bottom contracts: the wire, the world ports, the boundary checks | C1, C2, C3, C4 | 4 (4 contract) |
| 0b | The SDK, program and machine ports, the app's view contract | C5, C6, C7, C8 | 4 (4 contract) |
| 1 | Everything that needs only contracts: app foundation, native crates, adapters, the first core modules, most tools | A1, A2, A3, A4, A5, N1, N2, N3, N4, P1, P2, P3, P4, P5, P6, P7, D1, D2, D3, D4, D5, D6, D7, D8, D10, D15, T1, T2, T5, T6, T7, T8, T10, T11, T12, T13, T14, S19 | 38 (5 app, 4 native crate, 7 adapter, 10 core, 11 tool, 1 scarf) |
| 2 | App regions and the desktop shell, sessions and the stores built on state, the PR tool, the scarves whose tools are ready | A6, A8, A9, A10, A11, A12, A13, A14, A25, A15, A16, D11, D13, D14, D16, D17, T3, S2, S11, S13, S15, S17, S18, S20 | 24 (11 app, 5 core, 1 tool, 7 scarf) |
| 3 | App screens that sit on regions, the core that sits on sessions, the scarves that pick wave 2 tools | A24, A17, A18, A19, A20, A21, A22, A23, D19, D20, D21, D24, D26, D27, D28, D29, D30, S3, S6, S8, S9, S10 | 22 (8 app, 9 core, 5 scarf) |
| 4 | Monitors (they wake through mail), comments, and boot with the blue-green handover | D23, D33, D31, D32 | 4 (4 core) |
| roots | One integrator per wave edits only R1 and R2 | R1, R2 | 1 |

Wave 0 runs in two steps because the SDK re-exports the wire's shared values (`View`, `Answer`, `Address`) and the world ports.

**Critical path.** C3 → C7 → D15 → D11 → D26 → D32 → R2. Paths one step shorter run through D1 state into D11 and through D5 turns, the largest core module, into D26; start D15, D1 and D5 first in wave 1. The app's longest path is C2 → C8 → A4 → A14 → A18 → R1.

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
    N4["N4 attach"]
    P1["P1 pi"]
    P2["P2 claude-code"]
    P3["P3 codex"]
    P4["P4 opencode"]
    P5["P5 zellij"]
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
    A17["A17 take-over"]
    A18["A18 comments"]
    A19["A19 palette"]
    A20["A20 settings-agents"]
    A21["A21 settings-machines"]
    A22["A22 pairing"]
    A23["A23 phone"]
    D19["D19 admission"]
    D20["D20 gardens"]
    D21["D21 boards"]
    D24["D24 tendies"]
    D26["D26 mail"]
    D27["D27 asks"]
    D28["D28 gate"]
    D29["D29 files"]
    D30["D30 isolate"]
    S3["S3 github"]
    S6["S6 lander"]
    S8["S8 builder"]
    S9["S9 reviewer"]
    S10["S10 scout"]
  end
  subgraph W4["Wave 4"]
    direction TB
    D23["D23 monitors"]
    D33["D33 workflows"]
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
  N4 --> A17
  A10 --> A17
  A11 --> A17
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
  D1 --> D13
  D4 --> D13
  D1 --> D14
  D10 --> D16
  N2 --> D17
  D2 --> D17
  D3 --> D19
  D4 --> D19
  D11 --> D19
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
  D11 --> D26
  D5 --> D26
  D10 --> D26
  D11 --> D27
  D5 --> D27
  D10 --> D27
  D3 --> D28
  D5 --> D28
  D11 --> D28
  D11 --> D29
  D11 --> D30
  D30 --> D33
  D20 --> D33
  D11 --> D33
  D21 --> D31
  D26 --> D31
  D27 --> D31
  D1 --> D32
  D11 --> D32
  D5 --> D32
  D26 --> D32
  D24 --> D32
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
  A17 --> R1
  D32 --> R2
  D31 --> R2
  classDef c fill:#e8f1fb,stroke:#4280b2,color:#292430
  classDef a fill:#efebf5,stroke:#7a6fb1,color:#292430
  classDef p fill:#e5f4f3,stroke:#238b8b,color:#292430
  classDef k fill:#f4eee4,stroke:#9d712d,color:#292430
  classDef s fill:#edf1e9,stroke:#668644,color:#292430
  classDef t fill:#f4e9eb,stroke:#ac606d,color:#292430
  classDef r fill:#f6e8e6,stroke:#a64743,color:#292430
  class C1,C2,C3,C4,C5,C6,C7,C8 c
  class A1,A2,A3,A4,A5,A6,A24,A8,A9,A10,A11,A12,A13,A14,A25,A15,A16,A17,A18,A19,A20,A21,A22,A23 a
  class N1,N2,N3,N4 a
  class P1,P2,P3,P4,P5,P6,P7 p
  class D1,D2,D3,D4,D5,D6,D7,D8,D10,D11,D13,D14,D15,D16,D17,D19,D20,D21,D23,D24,D26,D27,D28,D29,D30,D33,D31,D32 k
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
| A16 | `updater` | App | M | 2 | N3 |
| A17 | `take-over` | App | M | 3 | N4, A10, A11 |
| A18 | `comments` | App | M | 3 | A14, C1 |
| A19 | `palette` | App | M | 3 | A2, A4, C1 |
| A20 | `settings-agents` | App | M | 3 | A3, A4, C1 |
| A21 | `settings-machines` | App | M | 3 | A3, A4, C1, C2 |
| A22 | `pairing` | App | M | 3 | N2, A4 |
| A23 | `phone` | App | M | 3 | N2, A4 |
| N1 | `supervise` | Native crate | M | 1 | C3 |
| N2 | `line` | Native crate | M | 1 | C2, C3 |
| N3 | `update-core` | Native crate | M | 1 | C3 |
| N4 | `attach` | Native crate | S | 1 | C3 |
| P1 | `pi` | Adapter | M | 1 | C6 |
| P2 | `claude-code` | Adapter | M | 1 | C6 |
| P3 | `codex` | Adapter | M | 1 | C6 |
| P4 | `opencode` | Adapter | M | 1 | C6 |
| P5 | `zellij` | Adapter | M | 1 | C6 |
| P6 | `git` | Adapter | S | 1 | C7 |
| P7 | `ssh-iap` | Adapter | M | 1 | C7 |
| D1 | `state` | Core | L | 1 | C2, C3 |
| D2 | `serve` | Core | M | 1 | C1, C3 |
| D3 | `runtime` | Core | L | 1 | C5, C3, C7 |
| D4 | `registry` | Core | M | 1 | C5 |
| D5 | `turns` | Core | L | 1 | C2, C3, C6 |
| D6 | `models` | Core | M | 1 | C2, C3, C6 |
| D7 | `diagnostics` | Core | M | 1 | C2, C3 |
| D8 | `helper` | Core | M | 1 | C1, C3 |
| D10 | `link` | Core | M | 1 | C2, C3, C7 |
| D11 | `sessions` | Core | L | 2 | D1, D15, C2, C3 |
| D13 | `settings` | Core | M | 2 | D1, D4 |
| D14 | `templates` | Core | S | 2 | D1, C8 |
| D15 | `worktrees` | Core | M | 1 | C3, C7 |
| D16 | `machines` | Core | M | 2 | D10 |
| D17 | `phone-gateway` | Core | M | 2 | N2, D2 |
| D19 | `admission` | Core | M | 3 | D3, D4, D11 |
| D20 | `gardens` | Core | M | 3 | D11, D13, D4, D14 |
| D21 | `boards` | Core | M | 3 | D14, D11 |
| D23 | `monitors` | Core | M | 4 | D3, D11, D26 |
| D24 | `tendies` | Core | M | 3 | D3, D4, D11 |
| D26 | `mail` | Core | M | 3 | D11, D5, D10 |
| D27 | `asks` | Core | M | 3 | D11, D5, D10 |
| D28 | `gate` | Core | M | 3 | D3, D5, D11 |
| D29 | `files` | Core | S | 3 | D11 |
| D30 | `isolate` | Core | S | 3 | D11, C3 |
| D33 | `workflows` | Core | M | 4 | D30, D20, D11 |
| D31 | `comments` | Core | M | 4 | D21, D26, D27 |
| D32 | `boot` | Core | M | 4 | D1, D11, D5, D26, D24 |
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
| S2 | `plan` | Scarf | S | 2 | C5, T6, T7 |
| S3 | `github` | Scarf | M | 3 | C5, T2, T3 |
| S6 | `lander` | Scarf | M | 3 | C5, T1, T2, T3, T5, T6 |
| S8 | `builder` | Scarf | S | 3 | C5, T3, T8, T10, T13 |
| S9 | `reviewer` | Scarf | S | 3 | C5, T3 |
| S10 | `scout` | Scarf | S | 3 | C5, T3, T7 |
| S11 | `spec-writer` | Scarf | S | 2 | C5, T7 |
| S13 | `pantry` | Scarf | S | 2 | C5, T8 |
| S15 | `tunnels` | Scarf | S | 2 | C5, T10 |
| S17 | `safety-gate` | Scarf | M | 2 | C5, T1, T11, T12 |
| S18 | `safety-reviewer` | Scarf | S | 2 | C5, T12 |
| S19 | `upkeep` | Scarf | M | 1 | C5 |
| S20 | `home` | Scarf | S | 2 | C5, T14 |

Sizes: **S** is a day or less for one agent, **M** a few days, **L** a week. Nothing is over L; anything bigger is split into crates of its own (GitHub into `github` and `pr`).

### Contracts (wave 0)

#### C1 `wire-gen` · core · M · wave 0a

Today's wire, generated: every procedure in the catalogue and the app procedures, with TS-written fixtures and a drift test.

```rust
// generated; one module per procedure family
pub mod gen { pub mod sessions; pub mod board; pub mod stations; pub mod settings; /* … */ }
pub trait Procedure { const NAME: &'static str; type Input: Serialize; type Output: DeserializeOwned; }
```

- `crates/tend-wire (src/gen/, fixtures/)` · depends on nothing · old app slice 0
- Adapters and fakes: Fixtures written by `write-fixtures.ts` from the TS protocol code; the drift test is the fake's contract.
- Ports: `packages/tend/src/catalogue.ts`, `D/transport/procedures.ts:425-1631`, `packages/protocol/src/installation-view.ts:20`, `dioxus/crates/tend-wire` · rows fix-cli (the generated shapes), fix-open-asks (`sessions.openAsks` into the catalogue)
- Must keep: The daemon's health answer is a generated wire shape with a fixture both the supervisor and the stager decode (d697b7e3f, UPK-231).
- Must not migrate: KI-28: no hand-written shapes that drop stray input

#### C2 `wire-shapes` · core · M · wave 0a

The new shapes the Gardens model adds to the wire, before any daemon serves them: templates, the catalog `View`, `WorkState`, gardens, scarves, addresses, answers, asks with `answer_by` and `lean`, refusal records, link states, the landing record, code Tendy states.

```rust
pub struct Template { pub id: TemplateId, pub locked: bool, pub regions: Vec<Region> }
pub enum View { Stack(..), Card(..), Prose(..), Grid(..), Ask(..), Face(..), Press(..), Page(..), Conversation(..), /* §5 */ Unknown(Value) }
pub enum WorkState { Working { verb: String }, Stalled { silent_for: Duration }, WaitingOnYou { ask: AskId, since: At }, Done { handed_to: Option<RoleName> }, Waits { for_step: String }, Idle }
pub enum Answer { Done(Value), Queued(Condition), Refused(Refusal) }
pub enum Address { Session(SessionId), Role(RoleName), Person }
pub enum LinkState { Connected, Slow, DevboxBusy, SignedOut, Updating, Down { since: At } }
pub struct Landing { pub requested: ModelChoice, pub landed: ModelChoice, pub reason: LandingReason, pub until: Until }
pub enum Until { At(At), Checking, SignIn }   // an at-time, "checking until it answers", "until you sign in"
```

- `crates/tend-wire (src/next/)` · depends on nothing · old app slice 2
- Adapters and fakes: Hand-written JSON fixtures per shape; later the Rust daemon's served output is checked against them.
- Ports: `backlog/rust-rewrite/gardens-build-plan.md` §1, §2, §5, "Data the daemon lacks"; `ports/safety.md` §7; `ports/prs.md` §7 · rows dec-views, dec-asks, dec-answer-by, dec-undo, dec-handed-off, dec-handoff, fix-fallbacks (landing record), rebuild-link (states)
- Must keep: `Landing.until` tells an at-time from "checking until it answers" and "until you sign in"; an at-time renders on the person's clock (d711ea5a8, UPK-202).
- Must not migrate: KI-3 (no unit-like success), KI-A (no stringly address), KI-12 (no per-surface wording)

#### C3 `world` · core · M · wave 0a

The world's edge: clock, timers, ids, processes and process groups, files, HTTP. Ports, fakes, real tokio adapters, one contract suite run against both. Also the install's identity, resolved once in each root: the Rust app is `dev.tend` with its own data directory, socket, ports, launchd label and a fresh version line, so it installs beside the TS app.

```rust
pub trait Clock: Send + Sync { fn now(&self) -> Instant; fn wall(&self) -> At; }
pub trait Timers: Send + Sync { fn sleep_until(&self, at: Instant) -> BoxFuture<'static, ()>; }
pub trait Ids: Send + Sync { fn mint(&self) -> Id; }
pub trait Processes: Send + Sync { fn run(&self, cmd: Command) -> BoxFuture<'_, Output>; fn group(&self, cmd: Command) -> BoxFuture<'_, Result<Group, SpawnFault>>; }
pub trait Files: Send + Sync { fn read(&self, p: &Path) -> BoxFuture<'_, io::Result<Bytes>>; fn write_atomic(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>>; /* list, rename, remove */ }
pub trait Http: Send + Sync { fn send(&self, req: HttpRequest) -> BoxFuture<'_, Result<HttpResponse, HttpFault>>; }
pub struct World { pub clock: Arc<dyn Clock>, pub timers: Arc<dyn Timers>, pub ids: Arc<dyn Ids>, pub processes: Arc<dyn Processes>, pub files: Arc<dyn Files>, pub http: Arc<dyn Http> }
pub struct Install { pub bundle_id: BundleId, pub data_dir: PathBuf, pub socket: PathBuf, pub ports: Ports, pub launchd_label: String, pub version: Version }   // dev.tend; never a dev.michiadas.tend path
```

- `crates/tend-world` · depends on nothing
- Adapters and fakes: `World::real()` (tokio) and `World::fake()` (manual clock, recorded processes, temp-dir or in-memory files, scripted HTTP). Same contract suite for both. A test `Install` points every path into a temp dir.
- Ports: `D/runtime/timers.ts`, `D/conversations/process-groups.ts`
- Must not migrate: Every real-clock or global `sleep` call site in TS (inject-io-interfaces); any path, label or port shared with the TS app

#### C4 `boundaries` · core · S · wave 0a

The checks that keep the shape: a scarf depends on `tend-sdk` and tool crates, never on another scarf; a tool never depends on a scarf; a change to `scarves/**` or `tools/**` touches no core crate; core names no product or workflow word; adapters are reached only from a root; only `adapters/git` runs `git push`.

```rust
cargo xtask boundaries          // cargo metadata: dependency rules below
cargo xtask scarf-diff <base>   // git diff: a change to scarves/** or tools/** that also touches crates/** fails
cargo xtask leaks               // core crates: no GitHub|Linear|Supabase|gcloud|PR|ticket|lane|lead|review|fix words; no `git push` outside adapters/git
```

- `xtask/` · depends on nothing
- Adapters and fakes: Runs on fixture workspaces in its own tests (a scarf that depends on another scarf, a tool that depends on a scarf, and a tool that runs `git push`, must fail).
- Ports: `tooling/` check-deps (`bun run check-deps`) as the model · rows rebuild-core ("a check fails any scarf change that touches a core crate")
- Must not migrate: KI-B: a scarf that reaches into another scarf

#### C5 `sdk` · core · L · wave 0b

Everything a tool or a scarf can see: tools, rules, events, the context a rule or tool runs in, tool and scarf declarations (settings, secrets, skills, template; a scarf never names a ladder), stores, monitors, hand-off, asks and draws. Plus `tend_sdk::testing`, the fake garden every tool and scarf tests in.

```rust
pub struct Toolset { pub tools: Vec<Arc<dyn Tool>>, pub settings: Vec<SettingDecl>, pub secrets: Vec<SecretDecl> }   // every tools/* crate exports `pub fn toolset() -> Toolset`
pub struct Scarf { pub id: ScarfId, pub code_only: bool, pub tools: Vec<ToolId>, pub rules: Vec<Arc<dyn Rule>>, pub skills: Vec<SkillName>, pub settings: Vec<SettingDecl>, pub secrets: Vec<SecretDecl>, pub template: TemplateId }   // every scarves/* crate exports `pub fn scarf() -> Scarf`; no ladder: Home's ladders name the scarves they serve (D6)
pub trait Tool: Send + Sync { fn id(&self) -> ToolId; fn input(&self) -> Schema; fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer>; }
pub trait Rule: Send + Sync { fn id(&self) -> RuleId; fn wakes_on(&self) -> &[EventKind]; fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome>; }
pub enum Outcome { Settled, Parked(Condition), Failed(Refusal) }
impl Cx { pub async fn call(&self, tool: &ToolId, input: Value) -> Answer; pub async fn hand_off(&self, to: RoleName, work: Work) -> Answer;
          pub async fn start(&self, scarf: &ScarfId, brief: Brief) -> Answer; pub async fn ask(&self, ask: Ask) -> Answer; pub async fn draw(&self, region: RegionId, view: View) -> Answer;
          pub fn setting<T: DeserializeOwned>(&self, id: &SettingId) -> T; pub fn store(&self) -> &dyn Store; pub async fn monitor(&self, m: MonitorSpec) -> Answer; pub fn world(&self) -> &World;
          pub async fn push(&self, p: Push) -> Answer; }   // the caller's worktree, through the Repo port; the only way a tool pushes
// store(): scoped to the calling tool's id, so every scarf that imports a tool shares its state (one GitHub budget, one pool)
// tool crates also export typed wrappers (`hours::now(cx)`) that go through Cx::call: same deadline, admission and journal as an agent's call
pub mod testing { pub struct Garden; /* a fake garden: fake Cx running real tool crates over a scripted World, recorded asks/draws/hand-offs/pushes, manual clock */ }
```

- `crates/tend-sdk` · depends on C2, C3
- Adapters and fakes: `tend_sdk::testing::Garden` is the fake every tool, scarf and the rule runtime's contract suite use. The real `Cx` is built by D3.
- Ports: `packages/tend/src/` (handle.ts, station-config.ts, skills.ts, request-rules.ts), `lib/rules-engine/`, `lib/lanes/` · rows rebuild-core (the capability list), fix-grants, fix-secrets, fix-lanes (park outcome), dec-handoff, dec-models-scarf
- Test: `tend_sdk::testing` renders every brief a scarf sends and fails when a brief names a tool the receiving session's scarf does not pick (devbox reports 24, 42, 45).
- Must not migrate: KI-3 `{}` success; KI-7 opt-in `ctx.signal`; KI-11 actions that block; KI-15 parks counted as failures; KI-B reading another scarf's files; a budget primitive

#### C6 `program-ports` · core · M · wave 0b

The port every agent program fills (Pi, Claude Code, Codex, OpenCode) and the terminal host port, each with a fake and a contract suite every adapter must pass. Every program reaches Tend's tools one way: the helper (D8) as a standard stdio MCP server, launched by absolute path. The port has no other tool path. The program's own commands (Claude Code's Bash and the like) go through exactly one hook per program, also the helper (its `hook` job), which asks the gate (D28) and blocks the command whenever the gate can't answer.

```rust
pub trait Program: Send + Sync { fn name(&self) -> ProgramName; fn can(&self) -> Capabilities; fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>>; }
pub struct Capabilities { pub steer: bool, pub queue: bool, pub follow_up: bool, pub own_approval_asks: bool }
pub struct LaunchPlan { pub cwd: PathBuf, pub guidance: Guidance, pub skills: Vec<Skill>, pub model: ModelChoice, pub mcp: McpServer, pub hook: Hook, pub resume: Option<ResumeToken> }  // the program's own setup is read, never written
pub struct McpServer { pub command: PathBuf, pub args: Vec<String> }   // the helper inside the app bundle, by absolute path; the same for every program
pub struct Hook { pub command: PathBuf, pub args: Vec<String> }        // the same helper, `hook` job; every program command waits on it, and no answer means blocked
pub trait Running: Send { fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>>; fn events(&mut self) -> BoxStream<'_, ProgramEvent>; fn stop(&mut self) -> BoxFuture<'_, ()>; }
pub trait Terminal: Send + Sync { fn open(&self, spec: PaneSpec) -> BoxFuture<'_, Result<PaneId, PaneFault>>; fn attach(&self, pane: &PaneId) -> BoxFuture<'_, Result<Attach, PaneFault>>; fn close(&self, pane: &PaneId) -> BoxFuture<'_, ()>; }
pub mod contract { pub async fn program(p: &dyn Program, w: &World); pub async fn terminal(t: &dyn Terminal, w: &World); }
```

- `crates/tend-programs, crates/tend-terminal` · depends on C2, C3
- Adapters and fakes: `FakeProgram` (scripted events, records deliveries, reaches tools only through the MCP server in its plan, runs its own commands only past the hook in its plan), `FakeTerminal`. The contract suite fails an adapter that offers tools any other way, that lets a command run without the hook's answer, or that runs one when the hook can't reach the gate.
- Ports: `packages/tend/src/programs/*.ts`, `D/conversations/transport-client.ts`, `D/sessions/terminal-runtime.ts` · rows port-skills, fix-mcp (guidance through one seam), fix-carried (never change a program's setup), dec-gate-asks
- Must keep: Each adapter's launch guidance names where that program's MCP client puts the helper's tools, read from the program's own setup, never hard-coded; Pi's code-mode tool is Brian's setup, not core (f146f7ca7, UPK-232).
- Must keep: Every adapter's launch carries Tend's guidance where its model reads it (Pi through an appended system prompt file); `files.give` names its trigger: whenever you would point the person at a path on your machine, give the file instead (UPK-195).
- Test: Contract: the guidance names the tools' place as the program's own setup reports it, for every adapter (f146f7ca7, UPK-232).
- Test: Contract: each adapter's delivered launch carries every guidance item, including the `files.give` trigger (UPK-195).
- Test: Contract: a launch carries the same MCP server whatever model or provider the session runs on, and a relaunch after a first turn that never started carries it again (devbox reports 133, 137).
- Must not migrate: KI-F: guidance only in MCP server instructions; the carry rewiring Pi's and Claude Code's setup; a tool path or transport particular to one program; more than one hook per program

#### C7 `machine-ports` · core · M · wave 0b

The repository port (full clones, worktrees, every push: archive refs and branches) and the byte-pipe port a machine link runs over, with fakes and contract suites.

```rust
pub trait Repo: Send + Sync { fn ensure(&self, r: &Remote) -> BoxFuture<'_, Result<RepoDir, RepoFault>>; fn add_worktree(&self, d: &RepoDir, b: &Branch, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>>;
    fn worktrees(&self, d: &RepoDir) -> BoxFuture<'_, Result<Vec<(PathBuf, Branch)>, RepoFault>>; fn remove_worktree(&self, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>>;
    fn unpushed(&self, at: &Path) -> BoxFuture<'_, Result<Vec<CommitId>, RepoFault>>; fn push(&self, at: &Path, p: &Push) -> BoxFuture<'_, Result<(), RepoFault>>; }   // archive refs (D15) and branches (T13 through Cx::push)
pub trait Pipe: Send + Sync { fn open(&self, m: &MachineId, lane: Lane) -> BoxFuture<'_, Result<Channel, LinkFault>>; }
pub enum Lane { Control, Streams, Bulk }
pub enum LinkFault { SignedOut, Unreachable, Refused(String) }
```

- `crates/tend-repo, crates/tend-link (port half)` · depends on C3
- Adapters and fakes: `FakeRepo` (in-memory branches and worktrees), `FakePipe` (in-process duplex with injectable stalls and drops).
- Ports: `lib/workspace-checkout.ts`, `D/machines/machine-ssh.ts:347-486` · rows rebuild-worktrees, rebuild-link
- Must not migrate: KI-6: liveness from a slow request

#### C8 `view-contract` · core · S · wave 0b

The app's internal contract: the subject, the filled board, the resolved face values, the five shipped templates as a fixture, and one stub component file per catalog entry so app agents each own one file.

```rust
pub enum Subject { Home, Garden(GardenRef), Agent(SessionId), CodeTendy(TendyRef), Settings }
pub struct Filled { pub template: Template, pub views: Vec<(RegionId, View)> }
pub struct Resolved { pub dot: Dot, pub pose: Pose, pub word: String }
pub fn fill(subject: &Subject, template: &Template, data: &Data, now: Instant) -> Filled;   // signature only; A2 builds it
#[component] pub fn Show(view: View) -> Element;                                         // match with one arm per entry; each arm calls a stub in its own file
```

- `crates/tend-view (types), tend-app/src/catalog/ stubs, fixtures/templates.json` · depends on C2 · old app slice 2
- Adapters and fakes: `fixtures/templates.json` (Home locked) and `Data::fixture()`; these are the fakes app modules render against.
- Ports: `backlog/rust-rewrite/gardens-build-plan.md` §1 type sketch · rows dec-views

### App track

#### A1 `tokens` · core · S · wave 1

The kit's token layer copied with markers, Nix `tailwindcss`, the fonts, and the drift test.

```rust
cargo test -p tend-app tokens_match_kit   // fails naming the first token that differs
```

- `tend-app/tailwind.css, src/tokens_test.rs` · depends on nothing · old app slice 0
- Adapters and fakes: Reads both sheets as text; no fake needed.
- Ports: `packages/kit/src/design-system.css` · rows port-appearance (system/light/dark)

#### A2 `view-model` · core · M · wave 1

`fill`, `Templates::for_subject`, `WorkState` to dot, pose and word, the roll-up cell to garden to Home, and the board path. Pure, clock injected.

```rust
impl Templates { pub fn for_subject(&self, s: &Subject) -> &Template; }
pub fn fill(subject: &Subject, template: &Template, data: &Data, now: Instant) -> Filled;
pub fn resolve(state: &WorkState) -> Resolved;  pub fn roll_up(cells: &[WorkState]) -> Attention;
pub struct BoardPath(Vec<Subject>); impl BoardPath { pub fn open(&mut self, s: Subject); pub fn rise(&mut self); }
```

- `crates/tend-view` · depends on C2, C3, C8 · old app slice 1, 2
- Adapters and fakes: Fixture templates and `Data` from C8; manual clock from C3.
- Ports: `kit/` state words, `renderer/shell/` navigation · rows dec-camera (breadcrumb, no zoom), dec-views

#### A3 `catalog` · core · M · wave 1

The `Show` match and the generic entries: `Stack`, `Row`, `Card`, `Heading`, `Prose` (comrak HTML), `Chip`, `List`, `Progress`, `Opens`, toasts, and the visible "can't show this" box.

```rust
#[component] pub fn Show(view: View) -> Element;   // unknown kind: the box, logged, never a blank board
```

- `tend-app/src/catalog/{mod,layout,prose,chip,list,unknown}.rs` · depends on C2, C8 · old app slice 1
- Adapters and fakes: SSR render of JSON fixtures.
- Ports: `kit/overlays.tsx:791-941`, `kit/markdown-preview.tsx:194` · rows dec-views, dec-toasts, dec-markdown
- Must not migrate: KI-27: a page drawing its own primitive

#### A4 `board` · core · M · wave 1

The one renderer: grid areas from each region, a container query that stacks under 640 px, empty regions dropped, the top bar with breadcrumb, the one route component.

```rust
#[component] pub fn Board(board: Filled) -> Element;   #[component] pub fn TopBar(path: BoardPath, asks: u32, working: u32) -> Element;
```

- `tend-app/src/board/` · depends on C2, C8 · old app slice 2
- Adapters and fakes: Fixture `Filled` boards; WebKit at 1280 and 390 px.
- Ports: `kit/board.tsx` (replaced) · rows rebuild-canvas, dec-camera

#### A5 `face` · core · M · wave 1

Sprite atlas, generated keyframes, reduced motion, scarf ring in its slot colour, the state dot, the accessible name.

```rust
#[component] pub fn Face(callsign: String, scarf_slot: u8, resolved: Resolved) -> Element;
```

- `tend-app/src/face/, assets/` · depends on C8 · old app slice 3
- Adapters and fakes: Keyframe test against `manifest.json`; contrast pairs added to the kit's test first.
- Ports: `pack-sprites.py`, kit `token-contrast.ts` · rows (design D2, D3)

#### A6 `desktop-shell` · core · M · wave 2

Single instance keyed on `dev.tend`, window state in the Rust app's own data directory, close-to-hide, Dock reopen, external links, traffic lights on Dioxus/wry/tao; the supervision crate wired into the app, and the build-skew warning from the stream's `hello`.

```rust
pub fn desktop_config(install: &Install, store: Arc<dyn Files>) -> dioxus::desktop::Config;
pub async fn connect(sup: &Supervisor, build: BuildId) -> Result<Client, Skew>;
```

- `tend-app/src/desktop/{shell,daemon}.rs` · depends on N1, C1, C3 · old app slice 0, 15
- Adapters and fakes: Fake `Files` and a temp-dir `Install` from C3; fake supervisor; a skewed build id shows the warning.
- Ports: `native/tend-shell/src/desktop/mod.rs`, `apps/desktop/src/tauri-client.ts:46` · rows dec-desktop, port-skew, dec-supervision

#### A24 `windows` · core · M · wave 3

Tabs, splits and windows, and every window equally powerful. A window holds tabs; a tab holds a split tree of panes; each pane shows one board (Home, a garden, an agent's board with its chat region). Opening a board replaces the pane, or opens it as a new split, tab or window. Any tab, split or pane can be dragged to another window, into a new window, or back; no window is a lesser "detached" kind. Each window's tabs and splits are saved in the Rust app's own data directory and restored at launch. The phone shows one pane at a time, with tabs as the switcher.

```rust
pub struct Layout { pub windows: Vec<WindowLayout> }   pub struct WindowLayout { pub tabs: Vec<Tab>, pub active: usize }   pub enum Split { Pane(BoardPath), Row(Vec<(Split, f32)>), Column(Vec<(Split, f32)>) }
#[component] pub fn Window(id: WindowId) -> Element;   pub fn move_to(layout: &mut Layout, what: Piece, to: Target);
```

- `tend-app/src/windows/` · depends on A4, A6 · old app slice 15
- Adapters and fakes: Pure layout tests for open, split, close and move between windows; fake `Files` for save and restore; WebKit at 1280 px with two windows and a split.
- Ports: `renderer/shell/PaneTree.tsx:224`, `kit/panes.tsx:14`, `renderer/app/DetachedBoardWindow.tsx:75` (rebuilt so every window is equal) · rows rebuild-windows
- Must not migrate: A detached window that can hold only one tab; the tab strip snapping back to the active tab while scrolled (report 50)

#### A8 `home-regions` · core · M · wave 2

Home's garden cards, the code Tendies card, the stand-up, "N working", the health region (the daemon's build, link states and log groups from D7, which `tend diagnose` used to print); the Garden template's roster and notes. Stations stand in for gardens (build plan D8) and draw no colour.

```rust
#[component] pub fn GardenCard(card: GardenCardView) -> Element;   #[component] pub fn CodeTendies(rows: Vec<TendyRow>) -> Element;   #[component] pub fn Health(h: HealthView) -> Element;
```

- `tend-app/src/catalog/{garden_card,code_tendies,standup,health}.rs` · depends on A2, A3, A4, A5 · old app slice 4
- Adapters and fakes: Fixture data from C8.
- Ports: `renderer/shell/new-station-request.ts:59` (replaced), `apps/cli/src/cli.ts` (`diagnose`) · rows drop-new-station, dec-spend (no cost shown)
- Must not migrate: A diagnose command

#### A9 `asks` · core · L · wave 2

`AskCard`, `TimeLeft`, the agent's asks region, Home's asks region, optimistic answers with rollback, Undo, secret fields, Read the whole ask, withdrawn or gone askers, the new-ask notice.

```rust
#[component] pub fn AskCard(ask: AskView, on_answer: EventHandler<Answer>) -> Element;   #[component] pub fn AsksRegion(scope: AskScope) -> Element;
```

- `tend-app/src/catalog/{ask,time_left,asks_region}.rs` · depends on A2, A3, A4, C1 · old app slice 5
- Adapters and fakes: Wire fixtures per ask shape; a daemon test against the isolated TS daemon.
- Ports: `renderer/shell/QuestionsPage.tsx:218`, `renderer/shell/AskNotices.tsx:28`, `kit/secret-field.tsx:44`, `apps/desktop/src/adapters/ask-notifier.ts:5` · rows dec-asks, port-answer, port-askopen, port-secret, fix-open-asks, fix-withdraw-ask, fix-ask-notices, dec-answer-by, dec-undo, dec-gate-asks
- Must keep: Answers drafted on a board send with its comments in one Send (D31); sign-in and secret answers send at once, never drafted (85ffed537, UPK-217).
- Must not migrate: KI-26 (UPK-132): swapping the surface to `failed` on a read error; KI-20 per-surface notices

#### A10 `transcript` · core · M · wave 2

Chat rows: tool output, thinking, compaction, subagent cards, said markers, mail rows, refusal cards.

```rust
#[component] pub fn Rows(session: SessionId, rows: Vec<RowView>) -> Element;
```

- `tend-app/src/catalog/conversation/rows.rs` · depends on A3, A4, C1 · old app slice 6
- Adapters and fakes: Transcript fixtures from C1.
- Ports: `renderer/sessions/Transcript.tsx:282-474`, `kit/chat.tsx:125`, `kit/conversation.tsx` · rows fix-chat (rows), port-said

#### A11 `composer` · core · M · wave 2

The composer: `sessions.prompt` as the person's turn, Stop and Continue, steer and queue, withdraw and recall, attachments, drafts that survive a drop, slash commands, the program and model menu.

```rust
#[component] pub fn Composer(session: SessionId) -> Element;   pub fn draft_store(files: Arc<dyn Files>) -> Drafts;
```

- `tend-app/src/catalog/conversation/composer.rs` · depends on A4, C1, C3 · old app slice 6
- Adapters and fakes: Fake client calls; fake `Files` for drafts.
- Ports: `renderer/chat/chat-draft.ts:3`, `chat-session.ts:140`, `sessions/stash.ts:21`, `composer-keys.ts:72`, `renderer/sessions/attachments.ts:4`, `kit/program-menu.tsx:223` · rows fix-chat, fix-drafts, port-attachments, port-slash, port-models (menu)
- Must keep: "Stopping…" clears on the stop's answer; "Still stopping…" shows if the turn outlives the grace (3733daa8e, UPK-220).
- Must keep: A new-agent draft is finished once its first message is delivered: the agent's board opens and the draft clears in one step; the next New press always starts a new agent; the draft never renders a started agent's conversation; an unsent draft reopens with its words (bac3089d0, UPK-216).
- Must not migrate: KI-1: a Stop latch in the client; KI-26 lost drafts

#### A12 `agent-header` · core · M · wave 2

The Agent header (state, Take over, Revive, Rest, Restart now, Rename, downloads) and the Code Tendy template's state, log and buttons regions.

```rust
#[component] pub fn Header(h: HeaderView) -> Element;   #[component] pub fn TendyLog(rows: Vec<LogRow>) -> Element;
```

- `tend-app/src/catalog/{header,code_tendy}.rs` · depends on A3, A4, A5, C1 · old app slice 6, 7
- Adapters and fakes: Fixture code Tendy; daemon test presses a stand-in Pantry button.
- Ports: `C:613`, `C:737-817`, `renderer/sessions/downloads.tsx:104`, `renderer/shell/station-history-menu.tsx:29` · rows port-session-verbs, port-rename, port-downloads, port-callsigns, fix-lifecycle (presses), dec-history
- Must keep: The header shows a pin with Unpin, or a Pin press listing the hosting machine's ladders (30f8dc18c, e20e1fd6c, UPK-218, UPK-219).

#### A13 `desk` · core · M · wave 2

The desk region: file tree, one open file in CodeMirror, the reveal chip.

```rust
#[component] pub fn Desk(session: SessionId) -> Element;
```

- `tend-app/src/catalog/desk.rs` · depends on A4, C1 · old app slice 9
- Adapters and fakes: Fixture `sessions.desk` answers.
- Ports: `kit/desk.tsx:73`, `kit/desk-files.tsx:60`, `kit/file-editor.tsx:385` · rows port-desk

#### A14 `pages` · core · M · wave 2

A region filled with a sandboxed HTML page or markdown, Mermaid inside a page through merman, fitted to the region with no pan or zoom.

```rust
#[component] pub fn Page(page: PageView) -> Element;   // sandboxed; data-board-* anchors exposed for comments
```

- `tend-app/src/catalog/page.rs` · depends on A4, C2 · old app slice 10
- Adapters and fakes: Fixture pages; WebKit fills the region at both widths.
- Ports: `renderer/boards/HtmlShape.tsx:168`, `page-bridge-script.ts`, `packages/boards/src/page-policy.ts`, `renderer/boards/MermaidShape.tsx:97`, `renderer/chat/DiffAnnotation.tsx:92` · rows fix-pages, rebuild-mermaid, rebuild-diff-notes, rebuild-canvas
- Must not migrate: The SVG shape canvas, `board.patch` shape ops, the arrow router

#### A25 `workflow` · core · M · wave 2

The workflow region: the phases as columns, each node a Tendy face in its scarf's ring with its state, edges for hand-offs, ticket dependencies, PR reviews and fix rounds. A press on a node opens that Tendy's board, by the open rules of A24. Drawn only from `WorkflowView`; nothing on it is edited by hand.

```rust
#[component] pub fn Workflow(view: WorkflowView) -> Element;
```

- `tend-app/src/catalog/workflow.rs` · depends on A3, A4, A5 · old app slice 9
- Adapters and fakes: Fixture `WorkflowView`s from C8 at 1280 and 390 px; a node press yields the Tendy's board path.
- Ports: None: rebuilt · rows rebuild-workflows

#### A15 `plan-grid` · core · M · wave 2

`Grid`, `Note` and `Press` entries: a `role=grid` with roving tabindex, a sticky first column, the per-column Auto switch, and the stacked `StepTrack` under 640 px.

```rust
#[component] pub fn Grid(grid: GridView) -> Element;
```

- `tend-app/src/catalog/grid.rs` · depends on A3, A5 · old app slice 12
- Adapters and fakes: Fixture plan grid draw.
- Ports: `stations/prs/region.tsx:42`, `prs/page.ts` (replaced) · rows dec-rail, fix-backlog (rows)
- Must keep: At about 740 px the first column keeps at least 12ch and its title truncates with an ellipsis; chips, tags and author shrink and drop whole before the title; column labels never wrap; the row press and ⋯ never run off the right edge; under 640 px the row stacks with an icon-only press and ⋯ (9f4ab043d, UPK-209).

#### A16 `updater` · core · M · wave 2

Updater glue on Dioxus: signing check, staged swap, hold until idle, version floor, install handover, over the update-core crate.

```rust
pub async fn run_updates(core: &UpdateCore, ui: UpdateUi) -> UpdateOutcome;
```

- `tend-app/src/desktop/updater.rs` · depends on N3 · old app slice 14
- Adapters and fakes: Fake feed and fake swap from N3.
- Ports: `native/tend-shell/src/updater.rs:77`, `update_hold.rs:152` · rows dec-updater

#### A17 `take-over` · core · M · wave 3

Take over: a dxterm terminal over `sessions.attach`, drawn in the chat region in place of the conversation.

```rust
#[component] pub fn Terminal(session: SessionId) -> Element;
```

- `tend-app/src/catalog/terminal.rs` · depends on N4, A10, A11 · old app slice 8
- Adapters and fakes: Fake attach stream from N4.
- Ports: `renderer/platform/TerminalAttachmentPanel.tsx:154` · rows port-takeover

#### A18 `comments` · core · M · wave 3

Comments on page elements: pins, threads, resolve, drafts, the outbox, the Smart draw mark that rides on a comment, pins and marks that never cover each other.

```rust
#[component] pub fn Comments(region: RegionId, anchors: Vec<Anchor>) -> Element;   pub fn place(pins: &[Pin], bounds: &[Rect]) -> Vec<Placed>;
```

- `tend-app/src/catalog/comments/` · depends on A14, C1 · old app slice 10
- Adapters and fakes: Fixture threads; fake outbox store.
- Ports: `packages/boards/src/board-comments.ts`, `renderer/boards/BoardComments.tsx`, `comment-outbox.ts`, `renderer/boards/pen.ts:369` (`recognizeSmartStroke`), `board-comment-layout.ts` · rows fix-comments, fix-board-overlap, drop-drawing-tools (Smart draw stays)
- Must keep: Send delivers every draft on the board at once: answers to the asker first, then comments; a failing recipient keeps its drafts (85ffed537, UPK-217).
- Must not migrate: Shape anchors; the other 10 drawing tools

#### A19 `palette` · core · M · wave 3

⌘K: search gardens, agents, code Tendies and asks, indexed from the roster, gardens and asks the app already streams; Enter opens the board; verbs and scarf actions; filters saved per board through D21; the keyboard map; a verb that files a report.

```rust
#[component] pub fn Palette(index: PaletteIndex) -> Element;   pub fn index(data: &Data) -> PaletteIndex;   pub fn keymap() -> &'static [Binding];
```

- `tend-app/src/palette/` · depends on A2, A4, C1 · old app slice 11
- Adapters and fakes: Fixture `Data` from C8; fake `boards.saveFilter`.
- Ports: `renderer/shell/palette-index.ts:122`, `questions-filter.ts:13`, `keys.ts:40`, `kit/filters.ts:35` · rows dec-palette, dec-questions, port-keys, fix-filters, fix-report-press
- Must not migrate: KI-27: a filter per page; a daemon search feed

#### A20 `settings-agents` · core · M · wave 3

Settings board and band; sections for programs and fallback, ladders, models per scarf, accounts, credentials and scarf secrets, per-scarf settings, appearance. Optimistic writes with rollback.

```rust
#[component] pub fn SettingsSection(section: SettingsSection) -> Element;   #[component] pub fn Setting(s: SettingView) -> Element;
```

- `tend-app/src/catalog/settings/{agents,models,accounts,secrets,appearance}.rs` · depends on A3, A4, C1 · old app slice 13
- Adapters and fakes: Fixture per section; a daemon test per write.
- Ports: `renderer/shell/SettingsPage.tsx`, `AccountSettings.tsx:44`, `CredentialSettings.tsx:25`, `kit/provider-model-menu.tsx`, `kit/usage-limit.tsx:21` · rows fix-settings, port-models, port-accounts, fix-secrets, dec-models-scarf, dec-usage, port-appearance
- Must keep: Settings › Accounts lets a credential declare a daily reset per window (d711ea5a8, UPK-202).
- Must keep: Each ladder lists the scarves it serves; a scarf never names a ladder (ADR).
- Must keep: Settings › Models edits each scarf's fence beside the ladders, and shows any crossing with its fix (F9).
- Must not migrate: KI-28: a press with no daemon verb

#### A21 `settings-machines` · core · M · wave 3

Machines (link state, reload, restart, sync, sign in again), memory floor, updates (install, switch), the storage line and lifecycle timings.

```rust
#[component] pub fn Machines(m: Vec<MachineView>) -> Element;
```

- `tend-app/src/catalog/settings/{machines,updates,storage}.rs` · depends on A3, A4, C1, C2 · old app slice 13
- Adapters and fakes: Fixture link states from C2.
- Ports: `renderer/shell/machine-recovery.tsx:56`, `renderer/shell/ArchivePage.tsx:8` (replaced) · rows port-host-presses, port-memory, fix-settings (updates), rebuild-machine-away, rebuild-archive-page, fix-gcloud
- Must not migrate: "Reconnecting" as the only link word (Rebuild 5)

#### A22 `pairing` · core · M · wave 3

Pairing on Dioxus: QR display, scanner, relay, device keys and rekey, the "Pair another phone" dialog.

```rust
pub async fn pair(line: &Line, scan: Arc<dyn Scanner>) -> Result<Paired, PairRefusal>;
```

- `tend-app/src/pairing/` · depends on N2, A4 · old app slice 16
- Adapters and fakes: Fake scanner; fake relay from N2.
- Ports: `native/tend-shell/src/mobile.rs:169`, `docs/mobile-connections.md` · rows port-pairing, fix-phone-line

#### A23 `phone` · core · M · wave 3

The phone runtime: dx iOS and Android builds under `dev.tend`, deep links that open a board path, the native edit menu, the same-version rule, a save path for downloads, signed IPA and APK with every install.

```rust
pub fn mobile_launch(line: Line, build: BuildId) -> LaunchConfig;
```

- `tend-app/src/mobile/` · depends on N2, A4 · old app slice 16
- Adapters and fakes: Simulator check by hand; same-version refusal as a unit test.
- Ports: `native/tend-shell/src/mobile.rs:27`, `apps/mobile/web/src/PairedRoot.tsx:187`, `native-edit-menu.ts:30`, `docs/releases.md:247` · rows port-phone-version, port-phone-menu, port-phone-release, dec-deeplinks, port-downloads

### Native crates

#### N1 `supervise` · core · M · wave 1

Daemon supervision, the LaunchAgent under the Rust app's own launchd label, rearm. Moved from `native/tend-shell`, trimmed, its tests kept.

```rust
pub struct Supervisor; impl Supervisor { pub fn new(install: Install, w: World) -> Self; pub async fn ensure(&self) -> Result<SocketPath, SuperviseFault>; pub fn health(&self) -> watch::Receiver<Health>; }
```

- `crates/tend-supervise` · depends on C3
- Adapters and fakes: Fake `Processes` and `Files` and a temp-dir `Install` from C3.
- Ports: `native/tend-shell/src/desktop/daemon.rs:443` · rows dec-supervision
- Must not migrate: The TS app's LaunchAgent label

#### N2 `line` · core · M · wave 1

The phone's sealed line: seal, connection state, heartbeat, local proxy, uds bridge. Shares Rebuild 5's link state names.

```rust
pub struct Line; impl Line { pub async fn open(cfg: LineConfig, w: &World) -> Result<Line, LineFault>; pub fn state(&self) -> watch::Receiver<LinkState>; }
```

- `crates/tend-line` · depends on C2, C3
- Adapters and fakes: In-process relay fake.
- Ports: `native/tend-shell/src/connection/{seal,state,line,proxy,trusted_app}.rs` · rows fix-phone-line, port-pairing

#### N3 `update-core` · core · M · wave 1

Updater core: the Rust app's own feed and fresh version line, signature, staged swap, hold until idle, version floor.

```rust
pub struct UpdateCore; impl UpdateCore { pub async fn check(&self) -> Option<Release>; pub async fn stage(&self, r: &Release) -> Result<Staged, UpdateFault>; pub async fn swap(&self, s: Staged, hold: &dyn Hold) -> SwapOutcome; }
```

- `crates/tend-update` · depends on C3
- Adapters and fakes: Fake feed over C3 `Http`; temp-dir installs.
- Ports: `native/tend-shell/src/updater.rs:77`, `update_hold.rs:152` · rows dec-updater
- Must keep: The stager's read of the running build is a typed failure (connect, timeout, unanswered, status, decode, identity, no build) that the update line names; a refused prepare of the same build is retried at the next scheduled check, and the line says when (d697b7e3f, UPK-231).
- Must not migrate: The TS app's feed and alpha numbers

#### N4 `attach` · core · S · wave 1

PTY attach for Take over, client side: one write per frame, resize, detach.

```rust
pub async fn attach(socket: &SocketPath, session: &SessionId) -> Result<AttachStream, AttachFault>;
```

- `crates/tend-attach` · depends on C3
- Adapters and fakes: Fake socket.
- Ports: `native/tend-shell` PTY attach, spike 4 (`dioxus/spikes/terminal`) · rows port-takeover

### Adapters

#### P1 `pi` · core · M · wave 1

The pi adapter of `Program`: launch from the program's own setup, deliver in the modes it supports, its events, guidance rendered so the model sees it, skills written into the conversation's own folder, the helper (D8) named as its stdio MCP server by absolute path, and its one hook adapter: the program's own commands wait on the helper's `hook` job and are blocked whenever the gate can't answer. Tend's tools reach the program through the MCP server and nothing else.

```rust
pub fn program(w: World) -> impl Program;   // passes tend_programs::contract::program
```

- `adapters/pi` · depends on C6
- Adapters and fakes: Contract suite from C6 against a real install in a manual lane; recorded event fixtures in the fast lane.
- Ports: `packages/tend/src/programs/pi.ts` · rows port-skills, fix-mcp, fix-carried, dec-gate-asks, port-models (launch)
- Must keep: LiteLLM's budget 429 decodes as a spent window, any other 429 as `rate_limited`, a 401 or an expired key as `signed_out` (d711ea5a8, UPK-202).
- Test: Pi's "already processing" refusal decodes as `Busy`, and the prompt is sent again once the turn ends (b0b5a77ab, UPK-198; optional).
- Must not migrate: KI-F: guidance only in MCP instructions; any write into the program's own setup (`scripts/link-carried-setup.sh`); tools carried through a Pi extension (`D/agents/pi-extension.ts`) or any transport but stdio MCP; a command that runs when the hook gets no answer

#### P2 `claude-code` · core · M · wave 1

The claude-code adapter of `Program`: launch from the program's own setup, deliver in the modes it supports, its events, guidance rendered so the model sees it, skills written into the conversation's own folder, the helper (D8) named as its stdio MCP server by absolute path, and its one hook adapter: the program's own commands wait on the helper's `hook` job and are blocked whenever the gate can't answer. Tend's tools reach the program through the MCP server and nothing else.

```rust
pub fn program(w: World) -> impl Program;   // passes tend_programs::contract::program
```

- `adapters/claude-code` · depends on C6
- Adapters and fakes: Contract suite from C6 against a real install in a manual lane; recorded event fixtures in the fast lane.
- Ports: `packages/tend/src/programs/claude-code.ts:66,142`, `apps/cli/src/hook.ts` · rows port-skills, fix-mcp, fix-carried, dec-gate-asks, port-models (launch)
- Must not migrate: KI-F: guidance only in MCP instructions; any write into the program's own setup (`scripts/link-carried-setup.sh`); tools carried through a Pi extension (`D/agents/pi-extension.ts`) or any transport but stdio MCP; a command that runs when the hook gets no answer

#### P3 `codex` · core · M · wave 1

The codex adapter of `Program`: launch from the program's own setup, deliver in the modes it supports, its events, guidance rendered so the model sees it, skills written into the conversation's own folder, the helper (D8) named as its stdio MCP server by absolute path, and its one hook adapter: the program's own commands wait on the helper's `hook` job and are blocked whenever the gate can't answer. Tend's tools reach the program through the MCP server and nothing else.

```rust
pub fn program(w: World) -> impl Program;   // passes tend_programs::contract::program
```

- `adapters/codex` · depends on C6
- Adapters and fakes: Contract suite from C6 against a real install in a manual lane; recorded event fixtures in the fast lane.
- Ports: `packages/tend/src/programs/codex.ts`, `D/permissions/gated-asks.ts:24` · rows port-skills, fix-mcp, fix-carried, dec-gate-asks, port-models (launch)
- Must not migrate: KI-F: guidance only in MCP instructions; any write into the program's own setup (`scripts/link-carried-setup.sh`); tools carried through a Pi extension (`D/agents/pi-extension.ts`) or any transport but stdio MCP; a command that runs when the hook gets no answer

#### P4 `opencode` · core · M · wave 1

The opencode adapter of `Program`: launch from the program's own setup, deliver in the modes it supports, its events, guidance rendered so the model sees it, skills written into the conversation's own folder, the helper (D8) named as its stdio MCP server by absolute path, and its one hook adapter: the program's own commands wait on the helper's `hook` job and are blocked whenever the gate can't answer. Tend's tools reach the program through the MCP server and nothing else.

```rust
pub fn program(w: World) -> impl Program;   // passes tend_programs::contract::program
```

- `adapters/opencode` · depends on C6
- Adapters and fakes: Contract suite from C6 against a real install in a manual lane; recorded event fixtures in the fast lane.
- Ports: `packages/tend/src/programs/opencode.ts`, `D/permissions/gated-asks.ts:24` · rows port-skills, fix-mcp, fix-carried, dec-gate-asks, port-models (launch)
- Must not migrate: KI-F: guidance only in MCP instructions; any write into the program's own setup (`scripts/link-carried-setup.sh`); tools carried through a Pi extension (`D/agents/pi-extension.ts`) or any transport but stdio MCP; a command that runs when the hook gets no answer

#### P5 `zellij` · core · M · wave 1

The zellij adapter of `Terminal`.

```rust
pub fn terminal(w: World) -> impl Terminal;
```

- `adapters/zellij` · depends on C6
- Adapters and fakes: Contract suite from C6.
- Ports: `D/sessions/terminal-runtime.ts`, `terminal-attachments.ts:58` · rows port-takeover

#### P6 `git` · core · S · wave 1

The git CLI adapter of `Repo`: one full clone per managed repo, `git worktree add/remove`, unpushed commits, and every push Tend makes: archive refs to `refs/tend/archive/…` for D15 and branches for T13 through `Cx::push`. Nothing else spawns git to push.

```rust
pub fn repo(w: World) -> impl Repo;
```

- `adapters/git` · depends on C7
- Adapters and fakes: Contract suite from C7 against temp repositories.
- Ports: `lib/workspace-checkout.ts:54`, `lib/clone-transfer.ts`, `push.ts` · rows rebuild-worktrees, dec-workers (push)
- Must not migrate: `--depth 1 --filter=blob:none` clones; a second push path

#### P7 `ssh-iap` · core · M · wave 1

The ssh-over-IAP adapter of `Pipe`: one ssh connection per lane, bulk on its own, gcloud signed out as a `LinkFault`, not parsed text upstream.

```rust
pub fn pipe(w: World, cfg: SshConfig) -> impl Pipe;
```

- `adapters/ssh-iap` · depends on C7
- Adapters and fakes: Contract suite from C7; a manual lane against the devbox.
- Ports: `D/machines/machine-ssh.ts` (`resolveSshIdentity` :385, `remoteUserCommand` :476, pool :486, retirer :140), `D/machines/sign-in-watch.ts:22`, `native/…/google_cloud_authentication.rs` · rows rebuild-link, fix-gcloud, port-ssh
- Must not migrate: KI-6: one master for every lane; gcloud error text parsed in core

### Daemon core

#### D1 `state` · core · L · wave 1

The state document in the Rust app's own data directory, its one writer, kept generations, quarantine, and the migration ladder, which starts at the Rust app's first schema. Nothing reads the TS state file.

```rust
pub struct Writer; impl Writer { pub async fn open(dir: &Path, w: &World) -> Result<(Writer, Doc), OpenRefusal>; pub async fn commit(&self, f: impl FnOnce(&mut Doc) -> Change) -> Revision; pub fn watch(&self) -> watch::Receiver<Arc<Doc>>; }
```

- `crates/tend-state` · depends on C2, C3
- Adapters and fakes: Real `Files` on temp dirs; fake clock.
- Ports: `D/state/state-document.ts`, `state-document-version.ts`, `state-document-store.ts`, `apps/cli/src/rollback.ts` · rows port-rollback (document generations)
- Test: A commit re-serializes only what changed: on a fixture with 300 PRs and 3,300 settled assignments, a commit and a board read each stay under 200 ms on a manual clock (b92424153, UPK-212).
- Must not migrate: Ad hoc backfills outside the ladder; a rung that reads the TS state document

#### D2 `serve` · core · M · wave 1

The daemon side of the wire: the private socket named by `Install`, `hello` and build id, the board stream resumed from a revision, procedure dispatch to handlers the root registers, and the MCP endpoint the helper (D8) bridges: `tools/list` answered from the caller's scarf through D19, `tools/call` through D3.

```rust
pub struct Server; impl Server { pub fn new(build: BuildId) -> Self; pub fn handle<P: Procedure>(&mut self, h: impl Handler<P>); pub fn stream(&mut self, s: impl SnapshotSource); pub fn mcp(&mut self, tools: impl McpTools); pub async fn serve(self, sock: &Path) -> Result<(), ServeFault>; }
```

- `crates/tend-serve` · depends on C1, C3
- Adapters and fakes: `tend-client` (existing) as the test caller.
- Ports: `D/transport/daemon-server.ts`, `answer-frames.ts`, `encoded-events.ts`, `apps/cli/src/mcp.ts` (server half) · rows port-skew, fix-phone-line (resume from a revision), fix-mcp
- Must keep: The tool list per session is versioned; a change (reconnect, or a handover onto a build with other tools) reaches the helper as `tools/list_changed`; the daemon's own reads of a listing are peeks, never a client's listing; a session whose last listing lacks its scarf's tools shows "can't reach its tools" on its row (fa94e4649, UPK-206).
- Must not migrate: Streams that restart from a whole snapshot

#### D3 `runtime` · core · L · wave 1

The rule runtime: typed events, subscriptions, one task scope per run that cancellation drops, deadlines on every tool call, `Answer` and `Outcome`, parking on a condition, the real `Cx`. It owns the order of every call, from an agent over MCP or from a rule through `Cx::call`: admit, then gate, then call. Admission and the gate stay their own modules (D19, D28); this crate declares the `Admit` and `Judge` ports they fill and R2 hands them in. `Cx::push` goes to the Repo port.

```rust
pub trait Admit: Send + Sync { fn admit(&self, call: &Call) -> Result<Admitted, Refusal>; }   pub trait Judge: Send + Sync { fn judge(&self, call: GatedCall) -> BoxFuture<'_, Verdict>; }
pub struct Runtime; impl Runtime { pub fn new(w: World, tools: ToolTable, rules: RuleTable, admit: Arc<dyn Admit>, judge: Arc<dyn Judge>, repo: Arc<dyn Repo>) -> Self; pub fn emit(&self, e: Event); pub async fn call(&self, caller: Caller, tool: &ToolId, input: Value) -> Answer;   // admit → judge → call, always in that order
                                  pub async fn cancel(&self, run: RunId); }
```

- `crates/tend-runtime` · depends on C5, C3, C7
- Adapters and fakes: Runs `tend_sdk::testing` scenarios as its contract: the same scenario passes on the fake `Cx` and the real one. A refused admission never reaches the gate, and a refused verdict never reaches the tool (fake `Admit` and `Judge` record the order); `FakeRepo` for `Cx::push`.
- Ports: `lib/rules-engine/`, `lib/revision-loop/`, `lib/lanes/store.ts`, `D/stations/station-hosting.ts` (pass scopes) · rows rebuild-core, rebuild-hosting, fix-lanes, fix-reports (typed refusal)
- Must keep: A call cancelled while parked in admit or judge rejects at once with the reason; a verdict that arrives after the cancel never runs the tool; the tool's scope aborts on the caller's cancel as well as on shutdown (8fd9db430, UPK-208).
- Must keep: Every rule run has a deadline; a run past it is cancelled and logged once, naming the rule, step and item; a slow run logs its slowest steps (f66658faa, UPK-226).
- Must keep: Settled assignments and receipts are indexed by route once per revision; a rule touches only its own route (b92424153, UPK-212).
- Must keep: The runtime owns the shutting-down fact (c1e708ec3).
- Must keep: A rule run's steps are named: a step past 30 s logs one line naming it and keeps waiting; an overrun names the step it was at (UPK-236).
- Test: The cancel table includes a call forwarded from another machine: the cancel crosses the link and the remote call's scope ends within the grace, as a local call's does (reports 182, 183).
- Must not migrate: KI-7 and KI-D: opt-in cancellation; KI-11: calls past the tool timeout; KI-3: empty success; a call path that skips admission or the gate; work a shutdown or blue-green handover cuts off logged as an error; each let-go is one warning that log groups never group or file (c1e708ec3, UPK-215)

#### D4 `registry` · core · M · wave 1

The compiled tools and scarves: the tool and rule tables, the tools each scarf picks, each scarf's declared settings, secrets, skills and template. A scarf that picks a tool no listed toolset has is a clash.

```rust
pub struct Registry; impl Registry { pub fn new(toolsets: Vec<Toolset>, scarves: Vec<Scarf>) -> Result<Self, Clash>; pub fn tools_for(&self, s: &ScarfId) -> &[ToolId]; pub fn scarf(&self, s: &ScarfId) -> Option<&Scarf>; }
```

- `crates/tend-registry` · depends on C5
- Adapters and fakes: Fixture toolsets and scarves from `tend_sdk::testing`.
- Ports: `D/stations/station-hosting.ts:1094`, discovery and builds (replaced) · rows rebuild-hosting, rebuild-core, port-skills, dec-models-scarf
- Must not migrate: Runtime loading, hot reload, discovery workers

#### D5 `turns` · core · L · wave 1

One conversation, owned by one task: its turn state machine (deliveries in the program's modes, Stop with a stop generation, steer once, Continue, compaction, program switch, revive and move as deliveries) and its transcript (rows from program events, said markers, sent turns, paging, peers' reads). Rows go to an append-only file per session through `World::files`, not the state document.

```rust
pub struct Turns; impl Turns { pub fn start(id: SessionId, running: Box<dyn Running>, w: World) -> (Turns, TurnEvents); pub async fn deliver(&self, d: Delivery) -> Delivered; pub async fn stop(&self, by: Hand) -> Stopped; pub async fn resume(&self, by: Hand);
                               pub fn page(&self, at: Cursor) -> TranscriptPage; }
pub enum Delivered { Started, Queued, Steered, Held(Wait), Refused(Refusal) }
```

- `crates/tend-turns` · depends on C2, C3, C6
- Adapters and fakes: `FakeProgram` from C6 with scripted events; manual clock; temp-dir files. Every module that delivers (D26, D27, D28) tests against this real crate driven by `FakeProgram`.
- Ports: `D/conversations/conversation-host.ts` (incl. :2143), `message-delivery.ts`, `conversation-handoff.ts`, `fanout.ts`, `conversation-stream.ts`, `conversation-state.ts:148`, `transcript-access.ts`, `conversation-pages.ts` · rows fix-chat, fix-lifecycle, port-slash, port-said, port-peers
- Must keep: `stop` sends the interrupt before any other await and answers `{stopping, withdrawn}` at once; a stop during word delivery stops the turn those words start; a failed interrupt acknowledgement keeps the stop: resent after the grace, then the turn is put to rest without waiting on the conversation gate; the take-back runs afterwards and returns the words to the draft through the stream (3733daa8e, UPK-220).
- Test: Paging a large resting transcript decodes each row once (4616b2c12).
- Test: A program switch that does not settle within its deadline returns the session to its prior program, or to stalled with the reason; mail held for the switch then follows that state and is never retried against the switch (report 150).
- Must not migrate: KI-1: `isStopLatched`; KI-C: revive and move as a separate prompt call; KI-9: a length cap per surface; re-reading a session's sent turns from disk on every call (0bfaa1af0, UPK-234); re-decoding a whole read for every transcript page (4616b2c12, UPK-224)

#### D6 `models` · core · M · wave 1

Programs, models, credentials and ladders, per the routing ADR (`docs/adr/2026-10-28-agent-routing-and-credentials.md`, ported as is, with fences as Home config, F9; it wins over this brief). A route is program, credential, model and effort. A credential is `home`, `tag` or `own`, named per machine, never a secret; the provider belongs to the model, never the credential. Spent marks keyed by (credential, window). Home's ladders each carry `serves: Vec<ScarfId>`; a scarf is served by one ladder at most, and a scarf no ladder serves has no fallback. `decide` answers stay, move or hold; pins; spawn resolution; the one landing record; models read from Pi's catalog; sign-in.

```rust
pub enum Credential { Home(CredName), Tag(CredName), Own }   // named per machine with per-window reset schedules; never a key
pub struct Route { pub program: ProgramName, pub credential: Credential, pub model: Option<ModelId>, pub effort: Option<Effort> }
pub struct Ladder { pub name: LadderName, pub rungs: Vec<Route>, pub rules: LadderRules, pub on_refusal: Option<Route>, pub serves: Vec<ScarfId> }
pub enum Decision { Stay, Move { to: Route, why: Reason }, Hold { until: Option<At> } }   // None: only a probe or a sign-in can tell
pub fn decide(standing: &Standing, event: RoutingEvent, ladder: &Ladder, ledger: &Ledger) -> Decision;   // pure; ledger read at the injected clock
pub struct Models; impl Models { pub fn resolve_spawn(&self, scarf: &ScarfId, program: Option<ProgramName>, credential: Option<Credential>) -> Result<Route, Refusal>; pub fn mark(&self, c: &Credential, r: Reason, now: At);
                                 pub fn free_at(&self, c: &Credential) -> Option<At>; pub fn pin(&self, s: &SessionId, l: &LadderName, by: Hand) -> Answer; pub fn unpin(&self, s: &SessionId, by: Hand) -> Answer;
                                 pub fn pinnable(&self, s: &ScarfId) -> Vec<LadderName>; pub fn land(&self, s: &SessionId, now: At) -> Landing; pub async fn catalog(&self) -> Catalog; }
```

- `crates/tend-models` · depends on C2, C3, C6
- Adapters and fakes: Fake probes and catalog.
- Ports: `D/conversations/agent-policy.ts:182`, `agent-availability.ts`, `agent-probes.ts`, `agent-routing.ts`, `managed-model-discovery.ts`, `resting-model-catalog.ts`, `agent-accounts.ts`, `D/transport/procedures.ts:1524` · rows port-models, fix-fallbacks, dec-cheap, port-accounts, dec-usage
- Must keep: On a reason, move to the first free rung other than the current, else hold until the first frees (`None` when only a probe or a sign-in can tell). On idle or wake, move to the best free rung ranked above the current. Moves only between turns. One timer for held, released and running conversations. Moves release through one queue per target credential, two at a time. The run records `home` and `left_from` (80559029c, UPK-203).
- Must keep: A mark ends at the reported reset, else the credential's declared daily reset for that window (a spend within 10 min of the last reset holds 5 min), else a probe; `rate_limited` holds 5 min; `free_at` is the latest end over a credential's marks (d711ea5a8, UPK-202).
- Must keep: A Pi key tag is a credential stored by name and passed as `LITELLM_KEY_TAG`, never a key; a Pi pick with no credential runs on `own`; no provider fallback (8c567f7c3, UPK-201).
- Must keep: A spawn naming a program but no credential takes the credential of its serving ladder's first rung on that program (`own` if none); a spawn naming no program starts on that ladder's first rung, never the default ladder; a bare `on_refusal` keeps the current credential on the same program and is refused at write on another program (cce92b177, UPK-213).
- Must keep: Credentials are named per machine with a kind (`home`, `tag`, `own`) and per-window reset schedules; a spent tag walks to the next rung and returns at its reset (46b45d128, UPK-221).
- Must keep: `sessions.pin {id, ladder}` records `pinned {ladder, by, at}` on the run (D11); a pinned conversation walks only that ladder's rungs until `sessions.unpin`; either moves it at its next idle; a hand move, a model change or configure never pins or unpins; the person always may pin, an agent only through a tool its scarf picks; the ladders a pin may name are the hosting machine's, read there and carried unchanged across the link (30f8dc18c, e20e1fd6c, UPK-218, UPK-219).
- Must keep: Fences (F9): `decide`, pins and spawn resolution take the scarf's fence from Home settings; no rung outside it is ever walked, pinned or spawned on (46b45d128, 22c6bf747).
- Must keep: A rung whose credential this machine does not have is passed over; a start that every rung refuses is held once, naming the setting that refuses it, until the settings change, and is never retried as a new failure (526a7c0f4; devbox reports 139, 140).
- Test: A weekly mark survives a later five-hour mark on the same credential (8c567f7c3, UPK-201).
- Test: A ladder written across a scarf's fence is refused naming the scarf, ladder, rung and why; the same crossing found at boot or after a migration rung shows on the scarf's Tendy and in Settings › Models (UPK-233).
- Test: Configuring a scarf onto a ladder takes it off the seeded default ladder; re-applying the same configuration succeeds and changes nothing (report 203).
- Must not migrate: KI-12: wording derived per surface; price caps (`model-limits.ts`); Brian's credentials, tags and reset times in core: they are his setup (46b45d128, UPK-221)

#### D7 `diagnostics` · core · M · wave 1

Log groups (kind, reason, subject; counts; first and last seen), reports and their fold rule, refusals as typed answers, one notifier deduped on subject and reason, the build's commit set.

```rust
pub struct Diagnostics; impl Diagnostics { pub fn log(&self, e: LogEntry); pub fn file(&self, r: Report) -> Filed; pub fn notify(&self, n: Notice) -> Notified; pub fn build(&self) -> &BuildInfo; }
```

- `crates/tend-diagnostics` · depends on C2, C3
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
- Adapters and fakes: Fake socket server that drops and comes back; a handover test with two fake daemons; `hook` answers block with no daemon, a dropped socket, or a gate past its wait; rollback against a temp-dir `Install` with no daemon.
- Ports: `apps/cli/src/mcp.ts`, `hook.ts`, `rollback.ts` · rows fix-cli, fix-mcp, port-rollback
- Must keep: When the daemon's tool list for a session changes (reconnect, or a handover onto a build with different tools), the helper sends `notifications/tools/list_changed`, and again on each change until the client calls `tools/list` (fa94e4649, UPK-206).
- Must not migrate: KI-28: stray input dropped; a `tend` command on PATH; `call`, `action` and `diagnose` commands; a hook that lets a command through when it can't reach the gate; a forwarded call's link failure reaching the caller as its own daemon being down (d01c5d09a, UPK-222)

#### D10 `link` · core · M · wave 1

One connection actor per machine: liveness from bytes and pings, never from a slow request; lanes; named states; streams resumed from a revision; calls forwarded to another machine carry request ids, so a retry after a reconnect is safe. Request ids live here and nowhere else.

```rust
pub struct Link; impl Link { pub fn start(m: MachineId, pipe: Arc<dyn Pipe>, w: World) -> Link; pub fn state(&self) -> watch::Receiver<LinkState>; pub async fn request(&self, r: Request) -> Result<Value, LinkFault>; pub fn stream(&self, from: Revision) -> BoxStream<'_, Frame>; }
```

- `crates/tend-link (actor)` · depends on C2, C3, C7
- Adapters and fakes: `FakePipe` with injected stalls and drops.
- Ports: `D/transport/daemon-channel-client.ts:396`, `D/machines/remote-machine-supervisor.ts:170`, `remote-daemon-health.ts`, `D/machines/remote-routing.ts`, `D/transport/daemon-forwarded-agent.ts` · rows rebuild-link, rebuild-machine-away, port-ssh (forwarded calls)
- Must keep: A `LinkFault` crosses the wire with machine id, reason and wait; the answer names that machine and the procedure (d01c5d09a).
- Test: A request timeout with the link answering leaves the machine connected, with no redial; an unanswered probe redials once; eight concurrent timeouts send one probe (UPK-227).
- Must not migrate: KI-6: deadline-miss counters that retire the link; a forwarded call's link failure reaching the caller as its own daemon being down (d01c5d09a, UPK-222); a slow request marking the machine reconnecting (UPK-227)

#### D11 `sessions` · core · L · wave 2

Every session from spawn to gone: records, callsigns, rename, the scarf worn and the garden, which machine hosts it, states (working, resting, stalled, handed off, stopped by the daemon), peers by ref. A session's record owns its worktree, process group, board fills and given files; `end` frees all of them in one pass (unpushed commits to `refs/tend/archive/…`, worktree removed, group killed, fills and files dropped). Done work archives at once; archives go after the garden's window (Home default 7 days), which R2 resolves from settings and hands in; the storage line per machine.

```rust
pub struct Sessions; impl Sessions { pub fn spawn(&self, s: SpawnSpec) -> Result<SessionId, SpawnRefusal>; pub fn get(&self, id: &SessionRef) -> Option<SessionView>; pub fn host_of(&self, id: &SessionRef) -> Option<MachineId>;
                                     pub fn set_state(&self, id: &SessionId, s: SessionState); pub fn watch(&self) -> watch::Receiver<Arc<Roster>>;
                                     pub fn hold(&self, id: &SessionId, h: Holding) -> Result<(), AlreadyEnded>; pub async fn end(&self, id: &SessionId, why: EndReason) -> Ended;
                                     pub async fn sweep(&self, now: At, windows: &ArchiveWindows) -> Swept; pub fn storage(&self) -> StorageLine; }
pub enum Holding { Worktree(Worktree), Group(GroupId), Fill(RegionId, Fill), File(GivenFile) }
```

- `crates/tend-sessions` · depends on D1, D15, C2, C3
- Adapters and fakes: D1 on temp dirs; D15 on `FakeRepo`; fake processes; manual clock.
- Ports: `D/sessions/session-host.ts` (incl. :3445), `D/state/callsign.ts:41`, `D/sessions/session-peers.ts`, `C:368,410,613,631,653`, `lib/finished-pr-archive.ts`, `lib/worker-retirement.ts`, `stations/upkeep/clones.ts`, Backlog `io.ts` · rows port-callsigns, port-rename, port-peers, port-session-verbs, dec-handed-off, rebuild-lifecycle, rebuild-archive-page
- Must keep: The run records `home`, `left_from` and `pinned {ladder, by, at}` (80559029c, 30f8dc18c, UPK-203, UPK-218).
- Test: A delegated child is in its supervisor's tree from the moment the delegate answers: the supervisor reads its state, transcript and report and can cancel it, whatever scarf the child wears; a child that ends without reporting reaches the supervisor as ended without a report, with its last words (devbox reports 46, 47, 51, 53).
- Must not migrate: KI-8: "stopped by the daemon" reported as the agent's failure; KI-24: four reclamation paths and per-station sweeps after the fact; CS-08 leaked processes; KI-6 (UPK-117): a session verb run on the wrong machine (`host_of` is the one answer R2's dispatch asks)

#### D13 `settings` · core · M · wave 2

Declared settings and secrets from tools and scarves: Home defaults, garden overrides, typed reads, one write procedure per id, secret storage, sign-ins a tool needs.

```rust
pub struct Settings; impl Settings { pub fn read<T>(&self, garden: &GardenRef, id: &SettingId) -> T; pub fn write(&self, at: Scope, id: &SettingId, v: Value) -> Answer; pub fn secret(&self, id: &SecretId) -> Option<Secret>; }
```

- `crates/tend-settings` · depends on D1, D4
- Adapters and fakes: D1 on temp dirs; fixture declarations.
- Ports: `D/stations/station-credentials.ts:71`, `D/transport/procedures.ts:1466`, `packages/tend/src/station-config.ts` · rows fix-settings, fix-secrets
- Must keep: Fences are settings: one per scarf, set once in Home, edited through the one settings write path (F9).
- Must not migrate: KI-18: rulings hard-coded instead of declared

#### D14 `templates` · core · S · wave 2

Templates as daemon data: the five shipped ones, `templates.list`, the write procedure, Home's locked flag, a garden naming its template.

```rust
pub struct Templates; impl Templates { pub fn list(&self) -> Vec<Template>; pub fn write(&self, t: Template, by: Hand) -> Answer; }
```

- `crates/tend-templates` · depends on D1, C8
- Adapters and fakes: C8's fixture is this module's test of `templates.list`.
- Ports: (new; gardens-build-plan "Data the daemon lacks") · rows dec-views

#### D15 `worktrees` · core · M · wave 1

One full repository per managed repo per machine, fetched once, and one worktree per Tendy. Archive refs are pushed through the Repo port (P6), the one push path. Keeps no state: a worktree's path names its owner, and the holding lives in the session's record (D11).

```rust
pub struct Worktrees; impl Worktrees { pub fn new(repo: Arc<dyn Repo>, w: World) -> Self; pub async fn checkout(&self, owner: &SessionId, spec: CheckoutSpec) -> Result<Worktree, CheckoutRefusal>; pub async fn release(&self, wt: &Worktree) -> Released; pub async fn archive(&self, wt: &Worktree) -> Result<RefName, RepoFault>; pub async fn held(&self) -> Vec<HeldWorktree>; }
```

- `crates/tend-worktrees` · depends on C3, C7
- Adapters and fakes: `FakeRepo` from C7; P6's contract suite on temp repos.
- Ports: `lib/workspace-checkout.ts:54`, `lib/clone-{disposal,retention,services,transfer}.ts`, `lib/managed-workspaces.ts` · rows rebuild-worktrees, rebuild-clones
- Must keep: The worktree root's path has no dot-folder segment, so ignore rules a repository writes for its own tree (`.local/`, `.cache/`) never match a worktree's absolute paths and its tools see the same files as in a plain clone (devbox report 57).
- Must not migrate: Shallow clones; `gitNotDirectory`; a holdings table beside the repositories

#### D16 `machines` · core · M · wave 2

One-shot machine work: provisioning, the remote user service under the Rust app's own name and data directory, install, update, downgrade, update holds, machine files, downloads, the memory floor, host reload, restart and sync.

```rust
pub struct Machines; impl Machines { pub async fn provision(&self, m: &MachineId) -> Answer; pub async fn update(&self, m: &MachineId, to: BuildId) -> Answer; pub async fn files(&self, m: &MachineId) -> MachineFiles; pub fn admit(&self, ask: MemoryAsk) -> Admission; }
```

- `crates/tend-machines` · depends on D10
- Adapters and fakes: Fake `Link` requests; fake processes.
- Ports: `D/machines/machine-provisioner.ts`, `remote-user-service*.ts`, `remote-daemon-plan.ts`, `remote-downgrade.ts`, `remote-update-hold.ts`, `machine-files.ts`, `downloads.ts`, `memory-admission.ts:64` · rows port-ssh, port-memory, port-host-presses, port-downloads
- Must not migrate: Setup sync and activation confirm that loop on a lost reply (Rebuild 5); the TS app's remote service name

#### D17 `phone-gateway` · core · M · wave 2

The home end of the phone line: pairing, sealed door, relay link, devices, `gateway.*` and `devices.*`.

```rust
pub struct Gateway; impl Gateway { pub async fn pair(&self, offer: PairOffer) -> Answer; pub async fn revoke(&self, d: &DeviceId) -> Answer; pub fn status(&self) -> GatewayStatus; }
```

- `crates/tend-phone` · depends on N2, D2
- Adapters and fakes: In-process relay fake from N2.
- Ports: `D/phone/phone-gateway.ts:71`, `sealed-door.ts`, `relay-link.ts` · rows port-pairing, fix-phone-line
- Must not migrate: Whole-snapshot restarts

#### D19 `admission` · core · M · wave 3

Who may call what: the tool list derived on each call from the scarf the caller wears now (also the answer to MCP's `tools/list`), and reach read from owner state, one admission function per verb class. Fills D3's `Admit` port; D3 calls it before the gate.

```rust
pub fn admit(call: &Call, roster: &Roster, reg: &Registry, owners: &OwnerState) -> Result<Admitted, Refusal>;
```

- `crates/tend-admission` · depends on D3, D4, D11
- Adapters and fakes: Fixture roster and registry.
- Ports: `C:1371-1404`, `D/sessions/grant-store.ts`, `grant-journal.ts`, `grant-call-projection.ts` · rows fix-grants
- Test: A tool whose work runs on another machine stays listed through a link timeout or drop; a call then answers `Refused` naming the machine and its link state (4388bf28c, UPK-230; optional).
- Test: A `tools/list` cancelled by a shutdown answers within the grace; nothing is let go (UPK-205).
- Test: A session's own credential reaches `tools/list` and every verb its scarf lists, on every machine, for every scarf and every garden node; there is no separate declare step for a credential to be refused (reports 5, 6, 8, 11).
- Must not migrate: KI-4: cached declarations patched by `movedFrom`/`holderFor`; KI-5: authority from caller input

#### D20 `gardens` · core · M · wave 3

Gardens: create, goal, end condition, delete (which ends its sessions), Home with shared scarves, which scarves a garden picks, hand-off to a role resolved by the garden's rule, the standing Errands garden.

```rust
pub struct Gardens; impl Gardens { pub fn create(&self, g: NewGarden) -> Answer; pub fn end(&self, g: &GardenRef, why: EndReason) -> Answer; pub fn resolve(&self, g: &GardenRef, role: &RoleName) -> Resolved<SessionId>; }
```

- `crates/tend-gardens` · depends on D11, D13, D4, D14
- Adapters and fakes: Fixture gardens.
- Ports: `lib/delegate-requests.ts:10`, `stations/workers/station.ts:829` (one-off Workers) · rows fix-errands, drop-new-station, dec-handoff, drop-requests-panel
- Must keep: A start from a new-agent draft is finished once its first message is delivered; the answer carries the session whose board opens (bac3089d0, UPK-216).
- Test: A hand-off whose resolved holder is gone (not archived) drops that holder from every binding naming it and resolves again, starting a new holder under the same role; an archived holder is revived; the answer says which (64ba05134).
- Must not migrate: Hand-off routing kept in an agent's brief or memory; a standing refusal repeated on every press when a hand-off's holder is gone (64ba05134, UPK-229)

#### D21 `boards` · core · M · wave 3

Board regions filled by agents and rules: fill a region with a page or a view (refused naming the free regions), kept in the filling session's record so ending it frees them; `board.read`, read as image, page capture and text, presence, reveal; filters saved per board.

```rust
pub struct Boards; impl Boards { pub fn fill(&self, s: &SessionId, region: &RegionId, f: Fill) -> Answer; pub fn read(&self, b: &BoardRef) -> BoardView; pub async fn image(&self, b: &BoardRef) -> Png; pub fn presence(&self, b: &BoardRef) -> Vec<Viewer>; pub fn save_filter(&self, b: &BoardRef, f: Filter) -> Answer; }
```

- `crates/tend-boards` · depends on D14, D11
- Adapters and fakes: Fixture templates; fake page renderer; D11 on temp dirs.
- Ports: `C:853,918`, `D/boards/page-captures.ts`, `page-text.ts`, `page-source.ts`, `board-image.ts:14`, `D/sessions/board-presence.ts:166`, `session-boards.ts`, `D/state/page-filters.ts:56` · rows fix-board-tools, fix-pages, port-board-image, port-presence, fix-filters
- Must not migrate: KI-25: a page that renders empty; shape ops and the arrow router; KI-27: a filter per page

#### D23 `monitors` · core · M · wave 4

Monitors for every Tendy: wake at a time, on a schedule, on a condition; first check gets `previous: None` and runs when added; commands go through admission.

```rust
pub struct Monitors; impl Monitors { pub async fn add(&self, owner: &SessionId, m: MonitorSpec) -> Result<MonitorId, Refusal>; pub fn remove(&self, id: &MonitorId); }
```

- `crates/tend-monitors` · depends on D3, D11, D26
- Adapters and fakes: Manual clock; fake runtime events; the real D26 for `Wake`.
- Ports: `lib/worker-monitors.ts`, `lib/monitor-runtime.ts` · rows fix-monitors
- Must keep: A check monitor's action may wake another Tendy: `then: Wake { to: Address, body }`; `to` is checked at add against whom the owner may mail, and delivered through D26 mail (1f9d4d522, UPK-197).
- Test: Every Tendy, whatever scarf it wears or garden node it stands in, can add, list and remove monitors (UPK-196).
- Must not migrate: KI-E: an absent previous value; monitors only for Workers

#### D24 `tendies` · core · M · wave 3

Code Tendies: running a scarf's rules as a Tendy on a chosen machine, its log, buttons, the four states, health, one restart then stop.

```rust
pub struct Tendies; impl Tendies { pub fn start(&self, scarf: &ScarfId, on: &MachineId) -> TendyRef; pub fn state(&self, t: &TendyRef) -> TendyState; pub fn log(&self, t: &TendyRef, from: Cursor) -> Vec<LogRow>; pub async fn press(&self, t: &TendyRef, b: &ButtonId) -> Answer; }
```

- `crates/tend-tendies` · depends on D3, D4, D11
- Adapters and fakes: Fixture scarves; manual clock.
- Ports: `D/stations/station-health-watch.ts:98`, `renderer/shell/station-history-menu.tsx:29` · rows rebuild-hosting (health), dec-history
- Must not migrate: Restart forever with backoff

#### D26 `mail` · core · M · wave 3

Mail between Tendies, on one machine or across machines (home mail): the address parsed at the edge, readiness as one enum, idempotency keys, long text as an attachment, delivery through `Turns`; mail for a Tendy hosted elsewhere goes over that machine's link.

```rust
pub struct Mail; impl Mail { pub async fn send(&self, from: Hand, to: Address, m: Message) -> Answer; }   pub enum Readiness { Ready, Wait(WaitReason), Gone(GoneReason) }
```

- `crates/tend-mail` · depends on D11, D5, D10
- Adapters and fakes: The real D5 driven by `FakeProgram`, never a fake of `Turns`; two daemons' links over `FakePipe` for home mail; fixture roster.
- Ports: `D/sessions/session-mail.ts`, `mail-delivery.ts`, `D/conversations/message-delivery.ts`, `D/stations/station-requests.ts:101`, `D/machines/home-mail.ts` · rows fix-mail, port-ssh (home mail)
- Must not migrate: KI-2: per-state cases in a retry loop; KI-A: a role looked up as a session; KI-9

#### D27 `asks` · core · M · wave 3

Asks: raise, answer by verb with the answered-by stamp, withdraw, undo, `answer_by` (informs only, raised once), long fields and sign-in links, secret answers, open asks across machines read over each machine's link.

```rust
pub struct Asks; impl Asks { pub fn raise(&self, s: &SessionId, a: Ask) -> AskId; pub async fn answer(&self, id: &AskId, a: AnswerBody, by: Hand) -> Answer; pub fn withdraw(&self, id: &AskId) -> Answer; pub fn undo(&self, id: &AskId) -> Answer; pub async fn open(&self) -> Vec<OpenAsk>; }
```

- `crates/tend-asks` · depends on D11, D5, D10
- Adapters and fakes: The real D5 driven by `FakeProgram`, never a fake of `Turns`; `FakePipe` links; manual clock.
- Ports: `C:473-602`, `D/sessions/session-asks.ts:42`, `sign-in-asks.ts:37`, `open-asks.ts`, `packages/protocol/src/open-asks-wire.ts:5` · rows dec-asks, port-answer, port-askopen, port-secret, fix-open-asks, fix-withdraw-ask, dec-answer-by, dec-undo
- Must keep: `asks.withdraw {ask, why}` is the raiser's alone (an agent its own, a rule its scarf's own); an answered ask stays answered; a withdrawn ask settles `by: asker` with the why and mails no one (UPK-194).
- Must keep: An ask field with a display cap (an option's label, its consequence) is clipped at a character boundary by its constructor, the full text kept in the ask's detail; a capped field never refuses the ask (reports 100, 101).
- Test: An ask whose option label and consequence run past their caps is raised, shows clipped text, and keeps the full text (reports 100, 101).
- Must not migrate: KI-26: a press that silently does nothing when the asker is gone; asks left open after the condition that raised them cleared (UPK-194)

#### D28 `gate` · core · M · wave 3

The call gate every gated call passes through: calls to Tend's MCP tools, which D3 sends after admission and before the tool (D28 fills D3's `Judge` port), and a program's own commands, which arrive from the helper's `hook` job through `judgeCommand`. One at a time per session, the 45 s wait, late verdicts, refusal counting, repeat, `stopAfter`, Allow once, the journal, fail closed. Asks the checker through the runtime; holds no policy.

```rust
pub struct Gate; impl Gate { pub async fn judge(&self, c: GatedCall) -> Verdict; pub fn allow_once(&self, check: &CheckId, by: Hand) -> Answer; pub fn journal(&self) -> Vec<Check>; }
```

- `crates/tend-gate` · depends on D3, D5, D11
- Adapters and fakes: The real D5 driven by `FakeProgram`, never a fake of `Turns`; a checker rule from `tend_sdk::testing`; manual clock.
- Ports: `D/permissions/call-gate.ts:103-351`, `gated-asks.ts:24`, `gated-sessions.ts`, `D/sessions/session-host.ts:1386-1536` · rows dec-safety (gate half), dec-gate-asks
- Must keep: A repeat refusal and the refusal count hold only within one stretch of the person's words: a call refused before the person's next message in that session is judged again after it (devbox report 31).
- Must not migrate: The PR lease check; the lead's own word

#### D29 `files` · core · S · wave 3

A session's desk: file tree, reads and writes in its worktree (the path comes from the session's record in D11), reveal, attachments in, `files.give` out; given files are held in the session's record so ending it frees them.

```rust
pub struct Desk; impl Desk { pub fn tree(&self, s: &SessionId) -> Tree; pub fn reveal(&self, s: &SessionId, p: &RelPath) -> Answer; pub fn give(&self, s: &SessionId, f: GivenFile) -> Answer; }
```

- `crates/tend-files` · depends on D11
- Adapters and fakes: Temp-dir files; D11 on temp dirs.
- Ports: `D/sessions/session-files.ts`, `given-files.ts`, `session-reveal`, `D/transport/attachment-routes.ts` · rows port-desk, port-downloads, port-attachments

#### D30 `isolate` · core · S · wave 3

Saved code and the isolate: agent code runs in a Bun child process as its session, judged like its own calls, under size, call and time limits. The Bun child is a concrete type, not a port.

```rust
pub struct Isolate; impl Isolate { pub fn new(w: World, bun: PathBuf) -> Self; pub async fn run(&self, s: &SessionId, src: Source, api: IsolateApi) -> IsolateAnswer; }   // spawns Bun through World::processes
```

- `crates/tend-isolate` · depends on D11, C3
- Adapters and fakes: Fake `Processes` from C3 scripts the Bun child; a manual lane runs real Bun.
- Ports: `D/isolate/isolate-runner.ts:25`, `C:1529-1571`, `D/sessions/saved-code.ts`, `code-run.ts` · rows port-isolate
- Must not migrate: A runner port with one adapter

#### D33 `workflows` · core · M · wave 4

Workflows as code, the way Claude Code writes them: a script with a pure-literal `meta` (name, phases) and a body of `agent({scarf, brief})`, `parallel`, `pipeline` and `phase`, run by the isolate (D30) in a garden. Each `agent()` starts a Tendy wearing the named scarf in that garden, through the garden's hand-off rule (D20); its answer is the step's result. The workflow's shape is derived, never drawn: the phases come from `meta`, the live nodes and edges from the run, and the person or an agent changes a workflow only by editing its code.

```rust
pub struct Workflows; impl Workflows { pub async fn run(&self, g: &GardenId, src: Source, args: Value) -> RunId; pub fn view(&self, r: &RunId) -> WorkflowView; pub fn stop(&self, r: &RunId) -> Answer; }   pub struct WorkflowView { pub phases: Vec<Phase>, pub nodes: Vec<Node>, pub edges: Vec<(NodeId, NodeId)> }   // a node names its Tendy, scarf, state and board path
```

- `crates/tend-workflows` · depends on D30, D20, D11
- Adapters and fakes: Fake isolate scripts from D30; a real garden (D20) over sessions driven by `FakeProgram`; the view of a fixture script matches its `meta` before it runs and its run after.
- Ports: None: rebuilt, nothing ported from today's workflows; Claude Code's workflow script shape is the reference · rows rebuild-workflows
- Must not migrate: A workflow shape kept apart from its code, so a deleted step keeps spawning (devbox report 15)

#### D31 `comments` · core · M · wave 4

Comments on page elements: anchors on `data-board-*`, threads, resolve, drafts, the outbox, Smart draw marks that hide when the thread resolves. A comment is sent as a letter to the session that owns the board (D26), and a comment drafted as an answer is checked against the asker's open asks and sent as that ask's answer (D27).

```rust
pub struct Comments; impl Comments { pub fn post(&self, b: &BoardRef, c: NewComment) -> Answer; pub fn resolve(&self, t: &ThreadId) -> Answer; pub fn threads(&self, b: &BoardRef) -> Vec<Thread>; }
```

- `crates/tend-comments` · depends on D21, D26, D27
- Adapters and fakes: Fixture pages from D21; the real D26 and D27 over D5 driven by `FakeProgram`.
- Ports: `C:937-1059`, `D/sessions/board-comments.ts`, `packages/boards/src/board-comments.ts` · rows fix-comments, fix-board-overlap (anchors)
- Must keep: Send delivers every draft on a board as one message per recipient, answers to the asker first, then comments, with one state write marking each ask answered; a failing recipient keeps its drafts; sign-in and secret answers are never drafted or written down, they send at once (85ffed537, UPK-217).
- Must not migrate: Shape anchors

#### D32 `boot` · core · M · wave 4

Boot in written phases (hosting ready, revive, release) and the blue-green handover between two Rust daemons: the new daemon starts, passes its health checks, takes over state; the old one keeps running if the new one fails; one writer at a time.

```rust
pub async fn boot(parts: Parts) -> Result<Running, BootFault>;   pub async fn take_over(from: &OldDaemon, parts: Parts) -> Result<Running, HandoverFault>;
```

- `crates/tend-boot` · depends on D1, D11, D5, D26, D24
- Adapters and fakes: All parts with fakes from their own crates; a two-daemon test in process.
- Ports: `D/bootstrap/boot-revive.ts:30`, `daemon-boot.ts`, `daemon-lock.ts`, `update-holds.ts`, `daemon-prepare.ts` · rows fix-lifecycle (KI-8), dec-updater (install handover), rebuild-core (blue-green)
- Must not migrate: KI-8: boot order from module init; KI-C; a handover from the TS daemon; work a shutdown or blue-green handover cuts off logged as an error (c1e708ec3, UPK-215)

### Tools

Every tool is its own crate under `tools/`, importable by every scarf. "Used by" names the tools and scarves that build on it today.

#### T1 `hours` · tool · S · wave 1

Working hours: the setting (shown in Home's settings like any tool's), `hours.now`, and the off-hours refusal rules use.

```rust
pub fn toolset() -> Toolset;   // tool hours.now; setting hours.week
pub async fn now(cx: &Cx) -> Result<Hours, Refusal>;   // Hours { working: bool, next_change: At }
```

- `tools/hours` · depends on C5
- Used by: S6 `lander`, S17 `safety-gate`
- Adapters and fakes: `tend_sdk::testing::Garden` with a manual clock.
- Ports: `lib/working-hours.ts:13` · rows fix-hours
- Must keep: `hours.now` answers the person's local date, time and zone, and agents' guidance carries them; a day-scoped rule ends at the person's local midnight, never at the UTC date change (devbox report 81).
- Test: At 21:50 local on a Sunday, with the UTC date already Monday, `hours.now` answers Sunday and a Sunday-only rule still applies (devbox report 81).
- Must not migrate: Hours in station config

#### T2 `github` · tool · M · wave 1

GitHub reads and the GitHub client: one query for PR facts per item, the caught-up rule, per-item read failures, the last-read cache, and GitHub's GraphQL rate limit (cost per call, rest until a retry-after, doubling rests). Budget and cache live in the tool's store, so every scarf that imports it shares one budget.

```rust
pub fn toolset() -> Toolset;   // tool github.pulls; secret github.token
pub async fn pulls(cx: &Cx, q: PullsQuery) -> Result<Vec<Item<PrFacts>>, Refusal>;   // one failed item is Item::Failed, never a failed pass
pub fn client(cx: &Cx) -> Client;   // GraphQL and REST over World::http, every call charged to the one budget
```

- `tools/github` · depends on C5
- Used by: T3 `pr`, S3 `github`, S6 `lander`
- Adapters and fakes: Recorded GraphQL fixtures over a scripted `World::http`; manual clock for rests.
- Ports: `prs/facts.ts:110`, `prs/store.ts`, `prs/rules.ts` (`isCaughtUp`), `B/lib/github-budget.ts:24,123`, `prs/io.ts:42` · rows dec-prs, dec-budget-gate
- Must keep: The PR read is a light list (head, base, mergeable, queue, auto-merge, CI rollup), then a detail read only for a PR whose list fields changed or whose detail is over 10 min old, four at a time; a stalled detail read keeps that PR's last detail this pass (UPK-236).
- Must not migrate: KI-21 and KI-B: a pass failed by one item; failures classified by stderr text; a budget primitive in core

#### T3 `pr` · tool · L · wave 2

PR verbs any scarf picks: find, view, diff, logs, edit, reply, review, merge, close, request review, dismiss, attach, claim, and the progress comment edited in place; each scoped from owner state. Plus what a PR owes and whether it may land (`pr.owes`, `pr.gates`): obligations, eligibility, the gates, the ADR gate, stacked drafts staying drafts. The gates are pure functions over `PrFacts`; the PR rulings are declared settings, tested as a set.

```rust
pub fn toolset() -> Toolset;   // tools pr.find pr.view pr.diff pr.logs pr.edit pr.reply pr.review pr.merge pr.close pr.request_review pr.dismiss pr.attach pr.claim pr.progress pr.owes pr.gates; settings: the PR rulings (KI-18)
pub async fn merge(cx: &Cx, pr: &PrRef, how: MergeHow) -> Answer;   // one typed wrapper per verb, each through Cx::call
pub fn owes(pr: &PrFacts, rulings: &Rulings) -> Owed;   pub fn gates(pr: &PrFacts, rulings: &Rulings) -> GateReport;   // pure; pr.owes and pr.gates read the rulings and call these
```

- `tools/pr` · depends on C5, T2
- Used by: S3 `github`, S6 `lander`, S8 `builder`, S9 `reviewer`, S10 `scout`
- Adapters and fakes: Recorded GitHub fixtures over a scripted `World::http`, through T2's client; fixture `PrFacts` from T2 for the gates, the rulings tested as a set.
- Ports: `stations/prs/station.ts:429` actions, `prs/facts.ts:353`, `prs/run-comment.ts:6`, `prs/obligations.ts:53`, `B/lib/pr-gates.ts`, `B/lib/prs-settings.ts:7-40` · rows dec-prs (verbs), fix-pr-stack (claims, progress comments, drafts), fix-pr-fix (owed), dec-pr-settings
- Must keep: While a PR has an approval from someone other than its author, its commented reviews, standalone comments and threads owe nothing and go to follow-ups; change requests, red CI, conflicts, promotion, a refused rebase and an asked fix still owe (adce76ccc, UPK-214).
- Must keep: A draft GitHub reports CONFLICTING, neither promoted nor asked to fix, owes only its conflict (d83e05c85, UPK-204).
- Must keep: A review bot's standalone comment, failure reply or not, never makes a fix owed; only its formal reviews and inline threads count; the bot nudge only posts a comment (report 44).
- Must keep: The report verb's input offers only the outcomes the caller's current work can file; a mismatched outcome is refused naming the ones it takes, and no brief asks for an outcome its work cannot file (reports 9, 10).
- Test: An approved PR with CI running, one bot comment and one open thread owes nothing, so no Builder push dismisses the approval (adce76ccc, UPK-214).
- Test: A request review carrying the words verdict requests and records its source; a lookalike reason is refused with the ask route (UPK-186).
- Test: Text clipped to a limit cuts at a char boundary: a finding with an emoji across the cut posts whole (UPK-192).
- Test: resolve, reply, dismiss and every other write that takes a GitHub node id check each id against the named PR's threads, reviews or comments in its managed repository, and refuse a foreign id per item, touching nothing outside the PR (report 43).
- Must not migrate: KI-5 (UPK-64): a verb that forgot scoping; leases, the lease book, the lock keeper (KI-16 lease parts); KI-18: rulings hard-coded instead of declared; a bot comment counted as review feedback that starts a fix (report 44)

#### T5 `unblock` · tool · M · wave 1

The unblock ladder for any stuck work item: every item moves or asks once per reason; stall abort, retry ×3, give back; the last rung hands to the Home Tendy.

```rust
pub fn toolset() -> Toolset;   // tool unblock.step
pub async fn step(cx: &Cx, item: &WorkRef, why: StuckReason) -> Result<Rung, Refusal>;   // Rung::{Abort, Retry(u8), GiveBack, ToHome}
```

- `tools/unblock` · depends on C5
- Used by: S6 `lander`
- Adapters and fakes: Fake garden; property test: every item moves or asks (KI-17).
- Ports: `prs/progress.ts:99`, `prs/ladder.ts:47-56,282`, `B/lib/lanes/memory.ts:281` · rows fix-pr-fix (KI-17), dec-leads (watch)
- Must keep: A stall ask is withdrawn by the one that raised it, with a why, once the item's head moves, it is no longer stuck for that reason, or the rule did what it asked; items still on it are asked again on an ask of their own (UPK-194).
- Test: A holder idle, unreported, with no open ask and not parked for 10 min is settled from state each pass, never from a running→idle edge seen between two reads: its head moved past the brief settles it as pushed ("Tend saw the push"); an unmoved head asks once and no further brief goes to it; a running holder is never settled (UPK-180).
- Must not migrate: The ladder's own question machinery; settling a holder only on a running→idle transition seen between two reads (UPK-180)

#### T6 `plan` · tool · M · wave 1

Plan board tools: `plan.start`, `plan.rail` (the per-column Auto switch), one holder per ticket × step released in the same transition as settle, the `Grid` draw.

```rust
pub fn toolset() -> Toolset;   // tools plan.start plan.rail plan.claim plan.settle; setting: Auto per column
pub async fn claim(cx: &Cx, cell: &CellRef) -> Result<Held, Refusal>;   pub async fn settle(cx: &Cx, cell: &CellRef, s: Settle) -> Answer;   // release and settle in one transition
```

- `tools/plan` · depends on C5
- Used by: S2 `plan`, S6 `lander`
- Adapters and fakes: Fake garden.
- Ports: `lib/lanes/`, `prs/lanes.ts:294,402,411` · rows dec-rail, fix-lanes
- Must keep: Settled assignments and receipts are indexed by route once per revision; a board read touches only its own route (b92424153, UPK-212).
- Must keep: A start records its holder in the same step as the spawn, even when the pass is cancelled after the spawn; recording the same holder twice is a no-op; a live session already named for the cell is adopted, never a second one started (UPK-179).
- Test: A hand-off whose holder is gone starts a new holder or revives an archived one, never a standing refusal (64ba05134).
- Must not migrate: KI-15: parks counted as give-ups; `isBusy`/`isNotClaimedByAnother` for our own agents; a spawn whose holder record a cancelled pass never wrote (UPK-179)

#### T7 `tickets` · tool · M · wave 1

A garden's ticket source over Linear (the Linear client lives in this crate): rows for the plan grid, the projects the user leads, filing flake and follow-up tickets.

```rust
pub fn toolset() -> Toolset;   // tools tickets.rows tickets.led tickets.file; secret linear.token
pub async fn rows(cx: &Cx, q: RowsQuery) -> Result<Vec<TicketRow>, Refusal>;
```

- `tools/tickets` · depends on C5
- Used by: S2 `plan`, S10 `scout`, S11 `spec-writer`
- Adapters and fakes: Recorded Linear fixtures over a scripted `World::http`.
- Ports: `stations/backlog/station.ts:689`, Backlog `io.ts` · rows fix-backlog (rows)
- Test: A flake or follow-up filing is stored as the clipped request it is sent as; a stored collection with one unreadable filing reads the others and warns once naming it (UPK-191).
- Must not migrate: KI-B: reading Workers' roster file; storing a raw request and clipping it only on send; one bad record rejecting the whole file (UPK-191)

#### T8 `databases` · tool · L · wave 1

Pantry's database pool and the database tools agents call, in one crate. The pool: the Supabase CLI driven through `World::processes`, stacks by schema digest and CLI version, golden volumes, preflight, disk floor, running cap, memory ask, generations, crash-safe records, failed cleanup, strays listed never stopped. The agents' tools: a lease from the pool as a plain function call, `.env` written in the caller's checkout, the supabase shim, the `done` drift refusal. A scarf picks only the tool ids it needs.

```rust
pub fn toolset() -> Toolset;   // tools pool.status pool.reclaim database releaseDatabase
pub async fn lease(cx: &Cx, want: StackSpec) -> Result<Stack, Refusal>;   pub async fn give_back(cx: &Cx, s: &StackId) -> Answer;
pub async fn database(cx: &Cx, req: DbRequest) -> Answer;   pub async fn release(cx: &Cx, lease: &LeaseId) -> Answer;
```

- `tools/databases` · depends on C5
- Used by: S8 `builder`, S13 `pantry`
- Adapters and fakes: Fake processes and files; a manual lane on the devbox.
- Ports: `stations/pantry/station.ts:89`, `pool.ts`, `lease-policy.ts:8-162`, `workers/database.ts`, `workers/supabase-shim.ts:7` · rows dec-pantry
- Must keep: `releaseDatabase` gives back a lease only for its holder, the holder's supervisor or the person; anyone else is refused, naming who may. A start waiting for room answers its place in line and every lease holding a running database (holder or "off the board · <id>", working or paused, since when) (6469ce24e, UPK-228).
- Must keep: A fresh named lease is seeded like main, in the background (the call answers "seeding", ready arrives by mail); its connection is written to `.pantry/<lease>.env` in the caller's worktree, a folder that ignores itself; a seed failing twice gives the lease back and removes the file; a release removes it (UPK-193).
- Must keep: The disk wait frees, after stopped databases, a running database nobody leases, longest idle first; a failed start's refusal names the cause and the pool (running, leased to whom, free disk and memory) (UPK-190).
- Must keep: A request that fails leaves the caller's existing database and its `.env` as they were; nothing is torn down or rewritten before the new database is ready (devbox reports 11, 64).
- Must keep: A shared lease's answer names any migrations the database holds that the caller's checkout lacks, and points to `fresh` (devbox report 44).
- Must not migrate: Legacy pool readers; pre-2.17 `inbucket`; a protocol between the pool and the database tools (`B/lib/pantry-protocol.ts`); the renew protocol and Workers' grace clock

#### T10 `tunnels` · tool · S · wave 1

Tunnels on the Mac: `tunnel` and `closeTunnel` for agents, Brian's open, close and list.

```rust
pub fn toolset() -> Toolset;   // tools tunnel, closeTunnel, tunnels.list
```

- `tools/tunnels` · depends on C5
- Used by: S8 `builder`, S15 `tunnels`
- Adapters and fakes: Fake processes.
- Ports: `stations/tunnels/tend.station.ts:52`, `controller.ts:58` · rows dec-tunnels
- Must not migrate: The mailbox file and its ssh drain

#### T11 `safety-rules` · tool · M · wave 1

Rule matching: classify a gated call over the shared rules file, repo narrowing that only tightens, a shell chain judged link by link, `denyAbsolute` first.

```rust
pub fn toolset() -> Toolset;   // tool safety.classify
pub fn classify(call: &GatedCall, rules: &Rules, narrow: Option<&Rules>) -> Classified;
```

- `tools/safety-rules` · depends on C5
- Used by: S17 `safety-gate`
- Adapters and fakes: Table tests over today's rule fixtures.
- Ports: `stations/safety/rules.ts:76-165` · rows dec-safety

#### T12 `verdicts` · tool · S · wave 1

How a Safety reviewer answers the gate: `verdict`, `askBrianSaid`, `brianSaid`; Brian's word cited by session id; `by` on every verdict.

```rust
pub fn toolset() -> Toolset;   // tools safety.verdict, safety.askBrianSaid, safety.brianSaid
pub async fn verdict(cx: &Cx, check: &CheckId, v: VerdictBody) -> Answer;
```

- `tools/verdicts` · depends on C5
- Used by: S17 `safety-gate`, S18 `safety-reviewer`
- Adapters and fakes: Fake garden.
- Ports: `stations/safety/brian-said.ts`, `reviewer.ts` · rows dec-safety
- Must not migrate: KI-14 (UPK-91): parsing a printed label back

#### T13 `push` · tool · S · wave 1

Push and squash from an agent's worktree. Squash rewrites the branch in the worktree; the push goes through `Cx::push` to the Repo port (P6), the one push path.

```rust
pub fn toolset() -> Toolset;   // tools push, squash
pub async fn push(cx: &Cx, how: PushHow) -> Answer;
```

- `tools/push` · depends on C5
- Used by: S8 `builder`
- Adapters and fakes: Fake garden with recorded pushes; squash over fake processes; one lane on temp repositories through P6.
- Ports: `push.ts`, `squash.ts` · rows dec-workers (push, squash)
- Must not migrate: A `git push` spawned by the tool

#### T14 `overseer` · tool · M · wave 1

The overseer tools: grouped stall asks, station trouble, presses made for Brian (done only when the answer says so), cross-garden work, the stand-up and "stepped in" notes, raising an expired ask once.

```rust
pub fn toolset() -> Toolset;   // tools overseer.stalls overseer.press overseer.cross_garden overseer.note overseer.raise_expired
```

- `tools/overseer` · depends on C5
- Used by: S20 `home`
- Adapters and fakes: Fake garden over many gardens.
- Ports: `prs/lead.ts:18-85`, `B/lib/lead.ts:30`, `B/lib/lead-watch.ts:108` · rows dec-leads, dec-answer-by
- Must not migrate: Leads per station

### Scarves

A scarf is a pick of tools plus its rules. It depends on `tend-sdk` and any tool crate, never on another scarf.

#### S2 `plan` · scarf · S · wave 2

The plan rules a garden picks: hand-off starts the next step when the column's Auto is on; due-date asks only on projects the user leads.

```rust
pub fn scarf() -> Scarf;   // code-only; picks plan::*, tickets::rows, tickets::led; rules: advance-on-hand-off, due-date-ask
```

- `scarves/plan` · depends on C5, T6, T7
- Adapters and fakes: Fake garden running the real T6 and T7 over recorded Linear fixtures.
- Ports: `lib/delegate-requests.ts`, `stations/backlog/station.ts:689` (rules) · rows dec-rail, fix-backlog (garden rules)
- Must not migrate: KI-15; KI-18: due-date asks on every project

#### S3 `github` · scarf · M · wave 3

The GitHub code Tendy in Home: the tick that folds per-item reads, restacks told bottom-up once per moved head, placing a PR into its garden.

```rust
pub fn scarf() -> Scarf;   // code-only; picks github::pulls, pr::claim, pr::progress; rules: tick, restack, place-pr
```

- `scarves/github` · depends on C5, T2, T3
- Adapters and fakes: Fake garden running the real T2 and T3 over recorded GraphQL fixtures.
- Ports: `B/lib/pr-restacks.ts`, `stampTickets`, `prs/rules.ts` · rows dec-prs, fix-pr-stack
- Must keep: One PR read that doesn't answer in 45 s skips that PR for this tick, with a log line (f66658faa, UPK-226).
- Test: A GitHub write that fails for one PR (a self-review reconcile, a revise) troubles that PR only; the pass goes on (UPK-192).
- Test: A tick whose state names a session that is gone gets `Gone` for that item, drops the reference and finishes the pass (report 145).
- Must not migrate: Leases, the lease book, the lock keeper (KI-16 lease parts)

#### S6 `lander` · scarf · M · wave 3

The Lander, the code Tendy that wears a garden's PR rules: promotion, rebase, requeue, restoring dropped auto merge, the bot nudge, re-requests, review by rule, the review window, held approvals, and progress through the unblock ladder.

```rust
pub fn scarf() -> Scarf;   // code-only; picks hours, github, pr (verbs, owes, gates), unblock, plan; rules: land, progress
```

- `scarves/lander` · depends on C5, T1, T2, T3, T5, T6
- Adapters and fakes: Fake garden running the real tools over recorded GitHub fixtures; the rulings tested as a set.
- Ports: `prs/lanes.ts`, `prs/rules.ts`, `prs/reviewer-rule.ts:29` · rows fix-pr-review (settings), dec-prs (Lander)
- Must not migrate: Leases; revise requests; the lead; KI-3 empty presses

#### S8 `builder` · scarf · S · wave 3

The Builder agent scarf (Workers ported): its brief, the fixing skill, revise, the ADR fix held for Push.

```rust
pub fn scarf() -> Scarf;   // agent scarf; skills: fixing; picks pr, database, releaseDatabase, tunnels, push
```

- `scarves/builder` · depends on C5, T3, T8, T10, T13
- Adapters and fakes: Brief snapshot tests; fake garden running the real tools.
- Ports: `stations/workers/station.ts:829`, `prs/briefs.ts:121` (`fixBrief`) · rows dec-workers, fix-pr-fix (fixing skill), fix-errands
- Must keep: The fixing brief on an approved PR carries no comment or thread lines (adce76ccc, UPK-214).
- Must keep: Rebase-only brief for a conflicting draft: rebase, resolve, run what the rebase touched, push; no review or CI fixes; it stays a draft (d83e05c85, UPK-204).
- Must keep: A fix round rebases or force-pushes only for a conflict, a stack promotion or a refused rebase; a fix with nothing to change leaves the head alone (report 44).
- Test: Every push on an ADR PR is held for Push, including a rebase-only pass (cfd70bb04).
- Must not migrate: Workers' `pantry`/`tunnels` switches; revise requests

#### S9 `reviewer` · scarf · S · wave 3

The Reviewer agent scarf: review, re-review, self-review once at open; land or hold with a reason; findings straight to the row's Builder.

```rust
pub fn scarf() -> Scarf;   // agent scarf; picks pr (verbs, owes, gates)
```

- `scarves/reviewer` · depends on C5, T3
- Adapters and fakes: Brief snapshot tests.
- Ports: `prs/briefs.ts:189-224`, `B/lib/landing-judgment.ts`, `prs/ask-shape.ts`, `prs/held.tsx` · rows fix-pr-review
- Must not migrate: `HELD_EXPLANATION` shape-drawing instructions; claim and post mechanics in the brief

#### S10 `scout` · scarf · S · wave 3

The Scout agent scarf: read-only judgments that hand back (flaky or real, approval follow-ups, stray-comment triage).

```rust
pub fn scarf() -> Scarf;   // agent scarf; picks pr (read verbs), tickets::file
```

- `scarves/scout` · depends on C5, T3, T7
- Adapters and fakes: Brief snapshot tests.
- Ports: `prs/briefs.ts:91,103`, `prs/comment-triage.ts:41` · rows fix-pr-fix (judgments)
- Must not migrate: Cheap-model calls with no session

#### S11 `spec-writer` · scarf · S · wave 2

The Spec writer agent scarf.

```rust
pub fn scarf() -> Scarf;   // agent scarf; picks tickets
```

- `scarves/spec-writer` · depends on C5, T7
- Adapters and fakes: Brief snapshot tests.
- Ports: `stations/backlog/station.ts:689` (briefs) · rows fix-backlog (Spec writer)

#### S13 `pantry` · scarf · S · wave 2

The Pantry code Tendy in Home: rules that release a lease when its session ends, pause it when the session rests, and keep the pool.

```rust
pub fn scarf() -> Scarf;   // code-only; picks pool.status, pool.reclaim; rules: release-on-end, pause-on-rest, keep-pool
```

- `scarves/pantry` · depends on C5, T8
- Adapters and fakes: Fake garden running the real T8 over fake processes.
- Ports: `stations/pantry/station.ts:89` · rows dec-pantry
- Test: A lease whose holder D11 says is gone is released on the next pass; a holder merely absent from a board is not (UPK-190).
- Must not migrate: renewing a lease for a holder that is gone, so it never expires (UPK-190)

#### S15 `tunnels` · scarf · S · wave 2

The Tunnels code Tendy on the Mac: an agent's tunnel closes when it ends.

```rust
pub fn scarf() -> Scarf;   // code-only; picks tunnels; rule: close-on-end
```

- `scarves/tunnels` · depends on C5, T10
- Adapters and fakes: Fake garden running the real T10 over fake processes.
- Ports: `stations/tunnels/tend.station.ts:52` · rows dec-tunnels

#### S17 `safety-gate` · scarf · M · wave 2

The Safety gate code Tendy: the order of checks, native-ask refusal, Brian chooses reviewers, off-hours Slack, the push log, one reviewer per session and its lifecycle, outage once.

```rust
pub fn scarf() -> Scarf;   // code-only; picks safety-rules, verdicts, hours; rule: check (answers the gate's judge event)
```

- `scarves/safety-gate` · depends on C5, T1, T11, T12
- Adapters and fakes: Fake garden running the real T1, T11 and T12; a reviewer scripted through `safety.verdict`.
- Ports: `stations/safety/station.ts:210-380`, `reviewer.ts`, `outage.ts` · rows dec-safety
- Must keep: An agent's request review passes when its own Safety reviewer finds Brian's typed words in that agent's conversation naming those reviewers for that PR; the answer cites them (`Brian, in words to <callsign>: “…”`); mail, another agent's paraphrase or a goal never count; otherwise it is refused, pointing to an ask (UPK-186).
- Must keep: A child session's calls are judged with its delegation brief and Brian's words in each ancestor session, up to the one he talks in, read from the session tree; a child Brian never spoke to is not judged as if nobody asked (report 27).
- Must keep: Brian's standing words reach the reviewer whole: past the inline limit they travel as an attachment (KI-9), never cut oldest first, so compaction or a long conversation never hides a line he gave (devbox report 101).
- Must not migrate: The lease check; the lead's word; the 30-minute wait; the price ceiling

#### S18 `safety-reviewer` · scarf · S · wave 2

The Safety reviewer agent scarf: its brief; it answers through the verdict tools.

```rust
pub fn scarf() -> Scarf;   // agent scarf; picks verdicts
```

- `scarves/safety-reviewer` · depends on C5, T12
- Adapters and fakes: Brief snapshot tests; fake garden running the real T12.
- Ports: `stations/safety/reviewer.ts` · rows dec-safety
- Must not migrate: KI-14 (UPK-91): parsing a printed label back

#### S19 `upkeep` · scarf · M · wave 1

Upkeep as an ordinary garden's scarves: the keeper, the report watcher that files only live errors, landed fixes known installed.

```rust
pub fn scarf() -> Scarf;
```

- `scarves/upkeep` · depends on C5
- Adapters and fakes: Fake garden; fixture reports.
- Ports: `stations/upkeep/station.ts:652` · rows dec-upkeep
- Must not migrate: KI-D: a health run past the grace

#### S20 `home` · scarf · S · wave 2

The scarf the Home Tendy wears: its brief, the last rung of the unblock ladder, and the overseer tools.

```rust
pub fn scarf() -> Scarf;   // agent scarf; picks overseer
```

- `scarves/home` · depends on C5, T14
- Adapters and fakes: Brief snapshot tests; fake garden over many gardens running the real T14.
- Ports: `prs/lead.ts:18-85` · rows dec-leads, dec-answer-by
- Must not migrate: Leads per station

## Crate layout

```text
dioxus/
  Cargo.toml          members = ["crates/*", "adapters/*", "tools/*", "scarves/*", "xtask"]
  crates/             Tend core
    tend-wire  tend-world  tend-sdk                      contracts (wave 0)
    tend-programs  tend-terminal  tend-repo  tend-link   ports, fakes, contract suites (link also holds D10's actor)
    tend-view  tend-client  tend-app                     app
    tend-supervise  tend-line  tend-update  tend-attach  Tauri-free native crates
    tend-state  tend-serve  tend-runtime  tend-registry  tend-turns  tend-models
    tend-diagnostics  tend-worktrees  tend-sessions  tend-settings
    tend-templates  tend-machines  tend-phone  tend-admission  tend-gardens
    tend-boards  tend-monitors  tend-tendies  tend-mail  tend-asks  tend-gate
    tend-files  tend-isolate  tend-comments  tend-boot  daemon modules
    tend-daemon  tend-helper                             binaries (R2 is tend-daemon; the helper ships inside the app bundle)
  adapters/           pi  claude-code  codex  opencode  zellij  git  ssh-iap
  tools/              hours  github  pr  unblock  plan  tickets  databases  tunnels
                      safety-rules  verdicts  push  overseer
  scarves/            plan  github  lander  builder  reviewer  scout  spec-writer
                      pantry  tunnels  safety-gate  safety-reviewer  upkeep  home
  xtask/              cargo xtask boundaries | scarf-diff | leaks
```

`cargo xtask boundaries` (C4) reads `cargo metadata` and fails when:

- a crate under `scarves/` depends on another scarf, or on anything but `tend-sdk` and crates under `tools/`;
- a crate under `tools/` depends on a scarf, or on anything but `tend-sdk` and other crates under `tools/`;
- `tend-sdk` depends on anything but `tend-wire` and `tend-world`;
- a crate under `adapters/` depends on anything but its port crate and `tend-world`;
- anything but `tend-daemon` depends on a scarf, a tool or an adapter crate (scarves on tools excepted), or anything but `tend-app` depends on `tend-view`'s app-only parts;
- a core crate depends on `tend-app`;
- any crate but `adapters/git` runs `git push` (the one push path).

`cargo xtask scarf-diff <base>` fails a change to `scarves/**` or `tools/**` that also touches `crates/**` ("a scarf or tool change needs no core change"). `cargo xtask leaks` fails core crates that name a scarf, a product or a workflow word (core boundary rule 6). Spikes stay their own workspaces.

## Composition roots

- **R1 app root** (`tend-app/src/main.rs, desktop.rs, mobile/main.rs`). Builds `World::real()` and the Rust app's `Install` (`dev.tend`), the client (local socket through N1 on desktop, the sealed line on the phone), the template source (daemon, or C8's fixture until `templates.list` exists), and mounts the route that renders `Board`. The only place that picks fixture or daemon.
- **R2 daemon root** (`crates/tend-daemon/src/main.rs`). Builds `World::real()` and the Rust app's `Install`, the `Pipe` adapters (local and ssh-iap), the four `Program` adapters (each handed the helper's absolute path as its MCP server and its hook), zellij, git, the state writer, the runtime with D19 as its `Admit`, D28 as its `Judge` and git as its `Repo`, the registry from every `tools/*` toolset and `scarves/*` scarf, and registers every handler on the server. Every session verb's handler asks D11 `host_of` and, when another machine hosts the session, forwards the call over that machine's D10 link; an acceptance scenario with two daemons in process proves a verb runs on its host (KI-6). Resolves the archive windows from settings and hands them to D11's sweep. The only place that lists programs, tools and scarves.

Production code never defaults to a real adapter; tests build the same modules with fakes. The helper (D8) is its own small root over `tend-client`. It ships inside the app bundle, is never on PATH, and every program launches it by absolute path, as its stdio MCP server and as its one hook.

## Module brief template

Every agent starts from a brief in this shape and nothing else.

```text
Module: <id> <name> · core|tool|scarf · <size> · wave <n>
Goal: <one sentence, in product words>
You own: <crate or files>. You must not touch: every other path, except one
  `pub mod` line where this brief says so.
Interface you build (exactly these; changing one is a contract change, not yours):
  <signatures from modules.md>
You may depend on: <module ids and crates>. Build against their fakes.
Ports from TS: <files with lines> · Port-rebuild rows: <ids>
Do not migrate: <known issues and TS shapes>
Done when (tests first, all `cargo test`, no real clock or network):
  1. <behaviour seen through the interface>
  2. <the contract suite of each port you fill passes>
  ...
Hand back: changed paths, decisions, open questions, the tests you ran.
  The plan starts the next wave; you never pick who builds next.
```

### Example: D15 worktrees

```text
Module: D15 worktrees · core · M · wave 1
Goal: every Tendy works in its own git worktree of one full clone per
  repository per machine, so branches are shared without fetches and nothing
  is ever a shallow clone.
You own: crates/tend-worktrees. You must not touch: any other crate,
  adapters/git (P6), tend-repo (C7), the daemon root.
Interface you build:
  pub struct Worktrees;
  impl Worktrees {
    pub fn new(repo: Arc<dyn Repo>, world: World) -> Self;
    pub async fn checkout(&self, owner: &SessionId, spec: CheckoutSpec) -> Result<Worktree, CheckoutRefusal>;
    pub async fn release(&self, wt: &Worktree) -> Released;   // Released::{Removed, HasUnpushed(Vec<CommitId>)}
    pub async fn archive(&self, wt: &Worktree) -> Result<RefName, RepoFault>;   // unpushed commits to refs/tend/archive/…
    pub async fn held(&self) -> Vec<HeldWorktree>;   // read from the repositories, never stored
  }
  CheckoutRefusal::{BranchHeld { by: SessionId }, NotManaged(Remote), Repo(RepoFault)}
You may depend on: C3 world, C7 Repo port (FakeRepo), P6 git for one
  integrated lane. Keep no state: a worktree's path names its owner, and the
  session's record (D11) keeps the holding.
Ports from TS: lib/workspace-checkout.ts:54, lib/clone-disposal.ts,
  clone-retention.ts, clone-services.ts, clone-transfer.ts,
  lib/managed-workspaces.ts ·
  Rows: rebuild-worktrees, rebuild-clones.
Do not migrate: shallow clones (--depth 1 --filter=blob:none); the
  gitNotDirectory refusal; moving a lease "into its own clone" (it is now
  "add a worktree"); a holdings table beside the repositories.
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
  4. After a restart, held() lists every worktree with its owner, read from
     the repositories alone.
  5. Every test above runs on FakeRepo with a manual clock; tests 1-3 also
     run once on P6 git against temporary repositories.
Hand back: changed paths, decisions, open questions, tests run.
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
| 8 | Take over | N4 `attach`, A17 `take-over` |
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

**F2. Wave 0 and the app track start now.** The daemon, tool and scarf waves start after Brian reviews the SDK contract (C5). A wrong SDK costs every tool and scarf.

**F3. Two parallel apps, no migration period.** The TS daemon gets no new shapes. Both apps install and run on one machine at the same time with no collision: the Rust app has its own bundle id (`dev.tend`, not `dev.michiadas.tend`), its own data directory, socket, ports and launchd label, and starts a fresh version line. C3's `Install` carries these; R1 and R2 resolve it once.

**F4. No scarf-scoped tools.** Every tool lives in its own crate under `tools/` and is importable by every scarf, even when only one uses it, so nothing is ever duplicated. A scarf is a pick of tools plus its rules; it depends on `tend-sdk` and any tool crate, never on another scarf. Scarves share tools as Rust imports.

**F5. Start fresh.** The Rust daemon does not read the TS state document. D1's migration ladder starts at the Rust app's first schema.

**F6. Cap concurrent builders at 8 to 12.** Start the critical path first: D15 worktrees, D1 state, D5 turns, A4 board, then the rest of the wave in DAG order.

**F7. A Bun child process runs an agent's saved code in the isolate (D30).** A concrete type, not a port.

**F8. One hook per program for its own commands; tools through MCP only.** Every program reaches Tend's tools only as the helper's stdio MCP server. Its own commands (Claude Code's Bash and the like) go through one hook adapter in its program port (P1–P4), part of the C6 contract and tested by the shared contract suite. The hook runs the same helper (D8, `hook` job) and reaches the gate (D28); when the gate can't answer, the command is blocked.

**F9. Fences stay, as Home config.** Each scarf has a fence in Home's settings, never in scarf code: the programs it may run, the credential kinds allowed per program, and the providers it must never reach. Core ships no fence values; they are the person's setup. A ladder serves a scarf only inside that scarf's fence. The check runs when a ladder or fence is written, at boot, after every migration rung and at spawn; `decide` walks only rungs the fence allows, and a pin to a ladder the fence refuses is refused naming the fence. A crossing shows on the scarf's Tendy and in Settings › Models, naming the scarf, the ladder, the refused rung, why, and the fix; a spawn refused on a credential its serving ladder supplied answers with that same sentence (22c6bf747, UPK-233).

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
