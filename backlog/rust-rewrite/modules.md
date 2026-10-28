# Rewrite modules: who builds what, in what order

This file owns the rewrite's build order and parallelism. It splits the plan ([gardens-build-plan.md](gardens-build-plan.md)) and every port verdict ([port-rebuild.md](port-rebuild.md)) into modules that separate agents build at the same time. The model is [README "The model"](README.md#the-model-decided-by-brian-2026-10-28); the shape rules are the module-design skill. Nothing here re-decides a verdict.

**95 modules** in six waves, plus two composition roots. Up to **43 agents** can run in wave 1. The critical path is C2 → D1 → D11 → D26 → D32 → R2 (state, sessions, mail, boot and handover, then the Rust daemon passing `tests/acceptance`).

## How agents build this

- **Contracts first.** Wave 0 writes every interface that crosses an agent's boundary: the wire, the world ports, the SDK, the program and machine ports, the app's view contract, and the cross-scarf tool contracts. Each comes with its fake and its contract suite, so every later module builds against fakes from day one.
- **One agent, one module, end to end.** A module is the files or crate its brief names. The agent writes its tests first, builds the inside, and passes the contract suites of the ports it fills. It never edits another module's files.
- **Shared files are append-only.** Two places are shared: `tend-wire/src/lib.rs` (each agent adds its own `pub mod` line) and the catalog's `Show` match, which C8 writes with one stub file per entry; the app module that builds an entry owns that one file.
- **Integration is the roots' job.** Each binary has one composition root (R1, R2). At the end of each wave one integrator agent wires that wave's modules into the roots and runs the contract and acceptance suites. Modules never wire each other.
- **The plan picks the next agent.** The DAG and the waves decide who starts when. An agent that finishes hands back to the plan ("wave 2, done"), never to a named agent.
- **Integrated and fast tests.** Each module's tests run its real code wired together and fake only the world's edge: clock, timers, ids, processes, files, network, programs, git, ssh. Each real adapter runs the same contract suite as its fake. Real installs (a program, the devbox) are a separate manual lane.
- **Two tracks, one seam.** The app track talks to today's TS daemon over the wire (C1) and renders new shapes from C2 fixtures. The daemon track serves the same wire. The TS/Tauri app stays the product until the Dioxus app on the Rust daemon is stable.

## Waves

| Wave | What | Modules | Agents at once |
|---|---|---|---|
| 0a | Bottom contracts: the wire, the world ports, the boundary checks | C1, C2, C3, C4 | 4 (4 contract) |
| 0b | The SDK, program and machine ports, the app's view contract, the scarf tool contracts | C5, C6, C7, C8, C9 | 5 (5 contract) |
| 1 | Everything that needs only contracts: app foundation, native crates, adapters, the first core modules, nearly every scarf | A1, A2, A3, A4, A5, A6, N1, N2, N3, N4, P1, P2, P3, P4, P5, P6, P7, D1, D2, D3, D4, D5, D6, D7, D8, D9, D10, S1, S2, S3, S5, S6, S8, S9, S10, S11, S12, S13, S15, S16, S18, S19, S20 | 43 (6 app, 4 native crate, 7 adapter, 10 core, 16 scarf) |
| 2 | App regions, sessions and the stores built on state, the second half of the split scarves | A7, A8, A9, A10, A11, A12, A13, A14, A15, A16, D11, D12, D13, D14, D15, D16, D17, D18, S4, S7, S14, S17 | 22 (10 app, 8 core, 4 scarf) |
| 3 | App screens that sit on regions, the core that sits on sessions | A17, A18, A19, A20, A21, A22, A23, D19, D20, D21, D22, D23, D24, D25, D26, D27, D28, D29, D30 | 19 (7 app, 12 core) |
| 4 | Comments, and boot with the blue-green handover | D31, D32 | 2 (2 core) |
| roots | One integrator per wave edits only R1 and R2 | R1, R2 | 1 |

Wave 0 runs in two steps because the SDK re-exports the wire's shared values (`View`, `Answer`, `Address`) and the world ports.

**Critical path.** C2 → D1 → D11 → D26 → D32 → R2. A second path of the same length runs through D5 turns, which is the largest core module; start it first in wave 1. The app's longest path is C2 → C8 → A4 → A14 → A18 → R1.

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
    C9["C9 scarf-contracts"]
  end
  subgraph W1["Wave 1"]
    direction TB
    A1["A1 tokens"]
    A2["A2 view-model"]
    A3["A3 catalog"]
    A4["A4 board"]
    A5["A5 face"]
    A6["A6 desktop-shell"]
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
    D8["D8 cli"]
    D9["D9 budgets"]
    D10["D10 link"]
    S1["S1 hours"]
    S2["S2 plan"]
    S3["S3 github-read"]
    S5["S5 pr-tools"]
    S6["S6 lander-land"]
    S8["S8 builder"]
    S9["S9 reviewer"]
    S10["S10 scout"]
    S11["S11 spec-writer"]
    S12["S12 tickets"]
    S13["S13 pantry-pool"]
    S15["S15 tunnels"]
    S16["S16 safety-rules"]
    S18["S18 safety-reviewer"]
    S19["S19 upkeep"]
    S20["S20 home"]
  end
  subgraph W2["Wave 2"]
    direction TB
    A7["A7 shell-wiring"]
    A8["A8 home-regions"]
    A9["A9 asks"]
    A10["A10 transcript"]
    A11["A11 composer"]
    A12["A12 agent-header"]
    A13["A13 desk"]
    A14["A14 pages"]
    A15["A15 plan-grid"]
    A16["A16 updater"]
    D11["D11 sessions"]
    D12["D12 transcript"]
    D13["D13 settings"]
    D14["D14 templates"]
    D15["D15 worktrees"]
    D16["D16 machines"]
    D17["D17 phone-gateway"]
    D18["D18 search"]
    S4["S4 github-protocol"]
    S7["S7 lander-ladder"]
    S14["S14 pantry-leases"]
    S17["S17 safety-gate"]
  end
  subgraph W3["Wave 3"]
    direction TB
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
    D22["D22 lifecycle"]
    D23["D23 monitors"]
    D24["D24 tendies"]
    D25["D25 routing"]
    D26["D26 mail"]
    D27["D27 asks"]
    D28["D28 gate"]
    D29["D29 files"]
    D30["D30 isolate"]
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
  C2 --> C9
  N1 --> A7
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
  D1 --> D12
  D1 --> D13
  D4 --> D13
  D1 --> D14
  D1 --> D15
  D10 --> D16
  N2 --> D17
  D2 --> D17
  D1 --> D18
  D3 --> D18
  D4 --> D19
  D11 --> D19
  D11 --> D20
  D13 --> D20
  D4 --> D20
  D14 --> D20
  D14 --> D21
  D11 --> D21
  D15 --> D22
  D11 --> D22
  D13 --> D22
  D3 --> D23
  D11 --> D23
  D3 --> D24
  D4 --> D24
  D11 --> D24
  D10 --> D25
  D2 --> D25
  D11 --> D25
  D11 --> D26
  D5 --> D26
  D11 --> D27
  D5 --> D27
  D3 --> D28
  D5 --> D28
  D11 --> D28
  D11 --> D29
  D15 --> D29
  D11 --> D30
  D21 --> D31
  D1 --> D32
  D11 --> D32
  D5 --> D32
  D26 --> D32
  D24 --> D32
  S3 --> S4
  S6 --> S7
  S13 --> S14
  S16 --> S17
  A18 --> R1
  A17 --> R1
  D32 --> R2
  D31 --> R2
  classDef c fill:#e8f1fb,stroke:#4280b2,color:#292430
  classDef a fill:#efebf5,stroke:#7a6fb1,color:#292430
  classDef p fill:#e5f4f3,stroke:#238b8b,color:#292430
  classDef k fill:#f4eee4,stroke:#9d712d,color:#292430
  classDef s fill:#edf1e9,stroke:#668644,color:#292430
  classDef r fill:#f6e8e6,stroke:#a64743,color:#292430
  class C1,C2,C3,C4,C5,C6,C7,C8,C9 c
  class A1,A2,A3,A4,A5,A6,A7,A8,A9,A10,A11,A12,A13,A14,A15,A16,A17,A18,A19,A20,A21,A22,A23 a
  class N1,N2,N3,N4 a
  class P1,P2,P3,P4,P5,P6,P7 p
  class D1,D2,D3,D4,D5,D6,D7,D8,D9,D10,D11,D12,D13,D14,D15,D16,D17,D18,D19,D20,D21,D22,D23,D24,D25,D26,D27,D28,D29,D30,D31,D32 k
  class S1,S2,S3,S4,S5,S6,S7,S8,S9,S10,S11,S12,S13,S14,S15,S16,S17,S18,S19,S20 s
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
| C9 | `scarf-contracts` | Contract | S | 0b | C2 |
| A1 | `tokens` | App | S | 1 | – |
| A2 | `view-model` | App | M | 1 | C2, C3, C8 |
| A3 | `catalog` | App | M | 1 | C2, C8 |
| A4 | `board` | App | M | 1 | C2, C8 |
| A5 | `face` | App | M | 1 | C8 |
| A6 | `desktop-shell` | App | M | 1 | C3 |
| A7 | `shell-wiring` | App | S | 2 | N1, C1 |
| A8 | `home-regions` | App | M | 2 | A2, A3, A4, A5 |
| A9 | `asks` | App | L | 2 | A2, A3, A4, C1 |
| A10 | `transcript` | App | M | 2 | A3, A4, C1 |
| A11 | `composer` | App | M | 2 | A4, C1, C3 |
| A12 | `agent-header` | App | M | 2 | A3, A4, A5, C1 |
| A13 | `desk` | App | M | 2 | A4, C1 |
| A14 | `pages` | App | M | 2 | A4, C2 |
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
| D3 | `runtime` | Core | L | 1 | C5, C3 |
| D4 | `registry` | Core | M | 1 | C5 |
| D5 | `turns` | Core | L | 1 | C2, C3, C6 |
| D6 | `models` | Core | M | 1 | C2, C3, C6 |
| D7 | `diagnostics` | Core | M | 1 | C2, C3 |
| D8 | `cli` | Core | M | 1 | C1, C3 |
| D9 | `budgets` | Core | S | 1 | C5, C3 |
| D10 | `link` | Core | M | 1 | C2, C3, C7 |
| D11 | `sessions` | Core | M | 2 | D1, C2 |
| D12 | `transcript` | Core | M | 2 | D1, C6 |
| D13 | `settings` | Core | M | 2 | D1, D4 |
| D14 | `templates` | Core | S | 2 | D1, C8 |
| D15 | `worktrees` | Core | M | 2 | C7, D1 |
| D16 | `machines` | Core | M | 2 | D10 |
| D17 | `phone-gateway` | Core | M | 2 | N2, D2 |
| D18 | `search` | Core | S | 2 | D1, D3 |
| D19 | `admission` | Core | M | 3 | D4, D11 |
| D20 | `gardens` | Core | M | 3 | D11, D13, D4, D14 |
| D21 | `boards` | Core | M | 3 | D14, D11 |
| D22 | `lifecycle` | Core | M | 3 | D15, D11, D13 |
| D23 | `monitors` | Core | M | 3 | D3, D11 |
| D24 | `tendies` | Core | M | 3 | D3, D4, D11 |
| D25 | `routing` | Core | M | 3 | D10, D2, D11 |
| D26 | `mail` | Core | M | 3 | D11, D5 |
| D27 | `asks` | Core | M | 3 | D11, D5 |
| D28 | `gate` | Core | M | 3 | D3, D5, D11 |
| D29 | `files` | Core | S | 3 | D11, D15 |
| D30 | `isolate` | Core | S | 3 | D11, C3 |
| D31 | `comments` | Core | M | 4 | D21 |
| D32 | `boot` | Core | M | 4 | D1, D11, D5, D26, D24 |
| S1 | `hours` | Scarf | S | 1 | C5, C9 |
| S2 | `plan` | Scarf | M | 1 | C5, C9 |
| S3 | `github-read` | Scarf | M | 1 | C5, C9 |
| S4 | `github-protocol` | Scarf | M | 2 | S3 |
| S5 | `pr-tools` | Scarf | M | 1 | C5, C9 |
| S6 | `lander-land` | Scarf | M | 1 | C5, C9 |
| S7 | `lander-ladder` | Scarf | M | 2 | S6 |
| S8 | `builder` | Scarf | M | 1 | C5, C9 |
| S9 | `reviewer` | Scarf | M | 1 | C5, C9 |
| S10 | `scout` | Scarf | S | 1 | C5, C9 |
| S11 | `spec-writer` | Scarf | S | 1 | C5, C9 |
| S12 | `tickets` | Scarf | M | 1 | C5, C9 |
| S13 | `pantry-pool` | Scarf | M | 1 | C5, C9 |
| S14 | `pantry-leases` | Scarf | M | 2 | S13 |
| S15 | `tunnels` | Scarf | S | 1 | C5, C9 |
| S16 | `safety-rules` | Scarf | M | 1 | C5 |
| S17 | `safety-gate` | Scarf | M | 2 | S16, C9 |
| S18 | `safety-reviewer` | Scarf | S | 1 | C5, C9 |
| S19 | `upkeep` | Scarf | M | 1 | C5, C9 |
| S20 | `home` | Scarf | M | 1 | C5, C9 |

Sizes: **S** is a day or less for one agent, **M** a few days, **L** a week. Nothing is over L; anything bigger is split (GitHub, Lander, Pantry and the Safety gate are each split in two inside their one crate).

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
pub struct Landing { pub requested: ModelChoice, pub landed: ModelChoice, pub reason: LandingReason, pub until: Option<At> }
```

- `crates/tend-wire (src/next/)` · depends on nothing · old app slice 2
- Adapters and fakes: Hand-written JSON fixtures per shape; later the Rust daemon's served output is checked against them.
- Ports: `backlog/rust-rewrite/gardens-build-plan.md` §1, §2, §5, "Data the daemon lacks"; `ports/safety.md` §7; `ports/prs.md` §7 · rows dec-views, dec-asks, dec-answer-by, dec-undo, dec-handed-off, dec-handoff, fix-fallbacks (landing record), rebuild-link (states)
- Must not migrate: KI-3 (no unit-like success), KI-A (no stringly address), KI-12 (no per-surface wording)

#### C3 `world` · core · M · wave 0a

The world's edge: clock, timers, ids, processes and process groups, files, HTTP. Ports, fakes, real tokio adapters, one contract suite run against both.

```rust
pub trait Clock: Send + Sync { fn now(&self) -> Instant; fn wall(&self) -> At; }
pub trait Timers: Send + Sync { fn sleep_until(&self, at: Instant) -> BoxFuture<'static, ()>; }
pub trait Ids: Send + Sync { fn mint(&self) -> Id; }
pub trait Processes: Send + Sync { fn run(&self, cmd: Command) -> BoxFuture<'_, Output>; fn group(&self, cmd: Command) -> BoxFuture<'_, Result<Group, SpawnFault>>; }
pub trait Files: Send + Sync { fn read(&self, p: &Path) -> BoxFuture<'_, io::Result<Bytes>>; fn write_atomic(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>>; /* list, rename, remove */ }
pub trait Http: Send + Sync { fn send(&self, req: HttpRequest) -> BoxFuture<'_, Result<HttpResponse, HttpFault>>; }
pub struct World { pub clock: Arc<dyn Clock>, pub timers: Arc<dyn Timers>, pub ids: Arc<dyn Ids>, pub processes: Arc<dyn Processes>, pub files: Arc<dyn Files>, pub http: Arc<dyn Http> }
```

- `crates/tend-world` · depends on nothing
- Adapters and fakes: `World::real()` (tokio) and `World::fake()` (manual clock, recorded processes, temp-dir or in-memory files, scripted HTTP). Same contract suite for both.
- Ports: `D/runtime/timers.ts`, `D/conversations/process-groups.ts`
- Must not migrate: Every real-clock or global `sleep` call site in TS (inject-io-interfaces)

#### C4 `boundaries` · core · S · wave 0a

The checks that keep the shape: scarves depend only on `tend-sdk`; a change that touches `scarves/**` and a core crate fails; core names no product or workflow word; adapters are reached only from a root.

```rust
cargo xtask boundaries          // cargo metadata: dependency rules below
cargo xtask scarf-diff <base>   // git diff: scarves/** and crates/** in one change fails
cargo xtask leaks               // core crates: no GitHub|Linear|Supabase|gcloud|PR|ticket|lane|lead|review|fix words
```

- `xtask/` · depends on nothing
- Adapters and fakes: Runs on fixture workspaces in its own tests (a scarf with a second path dependency must fail).
- Ports: `tooling/` check-deps (`bun run check-deps`) as the model · rows rebuild-core ("a check fails any scarf change that touches a core crate")

#### C5 `sdk` · core · L · wave 0b

Everything a scarf can see: tools, rules, events, the context a rule or tool runs in, scarf declarations (settings, secrets, skills, ladder, template), stores, budgets, monitors, hand-off, asks and draws. Plus `tend_sdk::testing`, the fakes every scarf tests against.

```rust
pub fn contribution() -> Contribution;   // the one item every scarf crate exports
pub struct Contribution { pub scarves: Vec<Scarf>, pub tools: Vec<Arc<dyn Tool>>, pub rules: Vec<Arc<dyn Rule>> }
pub struct Scarf { pub id: ScarfId, pub code_only: bool, pub tools: Vec<ToolId>, pub rules: Vec<RuleId>, pub skills: Vec<SkillName>, pub ladder: LadderName, pub settings: Vec<SettingDecl>, pub secrets: Vec<SecretDecl>, pub template: TemplateId }
pub trait Tool: Send + Sync { fn id(&self) -> ToolId; fn input(&self) -> Schema; fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer>; }
pub trait Rule: Send + Sync { fn id(&self) -> RuleId; fn wakes_on(&self) -> &[EventKind]; fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome>; }
pub enum Outcome { Settled, Parked(Condition), Failed(Refusal) }
impl Cx { pub async fn call(&self, tool: &ToolId, input: Value) -> Answer; pub async fn hand_off(&self, to: RoleName, work: Work) -> Answer;
          pub async fn start(&self, scarf: &ScarfId, brief: Brief) -> Answer; pub async fn ask(&self, ask: Ask) -> Answer; pub async fn draw(&self, region: RegionId, view: View) -> Answer;
          pub fn setting<T: DeserializeOwned>(&self, id: &SettingId) -> T; pub fn store(&self) -> &dyn Store; pub fn budget(&self, b: &BudgetName) -> &dyn Budget; pub async fn monitor(&self, m: MonitorSpec) -> Answer; pub fn world(&self) -> &World; }
pub mod testing { pub struct Garden; /* a fake garden: fake Cx, fake tools by id, recorded asks/draws/hand-offs, manual clock */ }
```

- `crates/tend-sdk` · depends on C2, C3
- Adapters and fakes: `tend_sdk::testing::Garden` is the fake every scarf and the rule runtime's contract suite use. The real `Cx` is built by D3.
- Ports: `packages/tend/src/` (handle.ts, station-config.ts, skills.ts, request-rules.ts), `lib/rules-engine/`, `lib/lanes/` · rows rebuild-core (the capability list), fix-grants, fix-secrets, fix-lanes (park outcome), dec-handoff, dec-models-scarf
- Must not migrate: KI-3 `{}` success; KI-7 opt-in `ctx.signal`; KI-11 actions that block; KI-15 parks counted as failures; KI-B reading another scarf's files

#### C6 `program-ports` · core · M · wave 0b

The port every agent program fills (Pi, Claude Code, Codex, OpenCode) and the terminal host port, each with a fake and a contract suite every adapter must pass.

```rust
pub trait Program: Send + Sync { fn name(&self) -> ProgramName; fn can(&self) -> Capabilities; fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>>; }
pub struct Capabilities { pub steer: bool, pub queue: bool, pub follow_up: bool, pub own_approval_asks: bool, pub hook_door: bool }
pub struct LaunchPlan { pub cwd: PathBuf, pub guidance: Guidance, pub skills: Vec<Skill>, pub model: ModelChoice, pub door: GateDoor, pub resume: Option<ResumeToken> }  // the program's own setup is read, never written
pub trait Running: Send { fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>>; fn events(&mut self) -> BoxStream<'_, ProgramEvent>; fn stop(&mut self) -> BoxFuture<'_, ()>; }
pub trait Terminal: Send + Sync { fn open(&self, spec: PaneSpec) -> BoxFuture<'_, Result<PaneId, PaneFault>>; fn attach(&self, pane: &PaneId) -> BoxFuture<'_, Result<Attach, PaneFault>>; fn close(&self, pane: &PaneId) -> BoxFuture<'_, ()>; }
pub mod contract { pub async fn program(p: &dyn Program, w: &World); pub async fn terminal(t: &dyn Terminal, w: &World); }
```

- `crates/tend-programs, crates/tend-terminal` · depends on C2, C3
- Adapters and fakes: `FakeProgram` (scripted events, records deliveries), `FakeTerminal`.
- Ports: `packages/tend/src/programs/*.ts`, `D/conversations/transport-client.ts`, `D/sessions/terminal-runtime.ts` · rows port-skills, fix-mcp (guidance through one seam), fix-carried (never change a program's setup)
- Must not migrate: KI-F: guidance only in MCP server instructions; the carry rewiring Pi's and Claude Code's setup

#### C7 `machine-ports` · core · M · wave 0b

The repository port (full clones, worktrees, archive refs) and the byte-pipe port a machine link runs over, with fakes and contract suites.

```rust
pub trait Repo: Send + Sync { fn ensure(&self, r: &Remote) -> BoxFuture<'_, Result<RepoDir, RepoFault>>; fn add_worktree(&self, d: &RepoDir, b: &Branch, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>>;
    fn remove_worktree(&self, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>>; fn unpushed(&self, at: &Path) -> BoxFuture<'_, Result<Vec<CommitId>, RepoFault>>; fn push_ref(&self, at: &Path, to: &RefName) -> BoxFuture<'_, Result<(), RepoFault>>; }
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

#### C9 `scarf-contracts` · core · S · wave 0b

The JSON schema and example calls of every tool one scarf calls on another (PR facts, PR verbs, databases, tunnels, hours, plan cells, ticket rows, verdicts). Data, not a crate, so no scarf imports another.

```rust
scarves/contracts/<tool-id>.json   // { input: Schema, answers: { done, queued?, refused[] }, examples: [...] }
tend_sdk::testing::Garden::with_contract("github.pulls")  // a fake tool that answers from the examples
```

- `scarves/contracts/*.json` · depends on C2
- Adapters and fakes: Each owning scarf has a test that its real tool matches its contract; each calling scarf tests against the contract's fake.
- Ports: `B/lib/pantry-protocol.ts`, `prs/facts.ts`, `B/lib/tunnel-requests.ts`, `lib/working-hours.ts`
- Must not migrate: KI-B: no scarf parses another scarf's state file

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
- Ports: `renderer/shell/Sidebar.tsx:259`, `PaneTree.tsx:224`, `renderer/app/DetachedBoardWindow.tsx:75` (all replaced) · rows rebuild-canvas, dec-camera, drop-panes, drop-detached

#### A5 `face` · core · M · wave 1

Sprite atlas, generated keyframes, reduced motion, scarf ring in its slot colour, the state dot, the accessible name.

```rust
#[component] pub fn Face(callsign: String, scarf_slot: u8, resolved: Resolved) -> Element;
```

- `tend-app/src/face/, assets/` · depends on C8 · old app slice 3
- Adapters and fakes: Keyframe test against `manifest.json`; contrast pairs added to the kit's test first.
- Ports: `pack-sprites.py`, kit `token-contrast.ts` · rows (design D2, D3)

#### A6 `desktop-shell` · core · M · wave 1

Single instance, window state, close-to-hide, Dock reopen, external links, traffic lights on Dioxus/wry/tao.

```rust
pub fn desktop_config(store: Arc<dyn Files>) -> dioxus::desktop::Config;
```

- `tend-app/src/desktop/shell.rs` · depends on C3 · old app slice 15
- Adapters and fakes: Fake `Files` for window state.
- Ports: `native/tend-shell/src/desktop/mod.rs` · rows dec-desktop

#### A7 `shell-wiring` · core · S · wave 2

Wires the supervision crate into the app and shows the build-skew warning from the stream's `hello`.

```rust
pub async fn connect(sup: &Supervisor, build: BuildId) -> Result<Client, Skew>;
```

- `tend-app/src/desktop/daemon.rs` · depends on N1, C1 · old app slice 0
- Adapters and fakes: Fake supervisor; a skewed build id shows the warning.
- Ports: `apps/desktop/src/tauri-client.ts:46` · rows port-skew, dec-supervision

#### A8 `home-regions` · core · M · wave 2

Home's garden cards, the code Tendies card, the stand-up, "N working"; the Garden template's roster and notes. Stations stand in for gardens (D8) and draw no colour.

```rust
#[component] pub fn GardenCard(card: GardenCardView) -> Element;   #[component] pub fn CodeTendies(rows: Vec<TendyRow>) -> Element;
```

- `tend-app/src/catalog/{garden_card,code_tendies,standup}.rs` · depends on A2, A3, A4, A5 · old app slice 4
- Adapters and fakes: Fixture data from C8.
- Ports: `renderer/shell/new-station-request.ts:59` (replaced) · rows drop-new-station, dec-spend (no cost shown)

#### A9 `asks` · core · L · wave 2

`AskCard`, `TimeLeft`, the agent's asks region, Home's asks region, optimistic answers with rollback, Undo, secret fields, Read the whole ask, withdrawn or gone askers, the new-ask notice.

```rust
#[component] pub fn AskCard(ask: AskView, on_answer: EventHandler<Answer>) -> Element;   #[component] pub fn AsksRegion(scope: AskScope) -> Element;
```

- `tend-app/src/catalog/{ask,time_left,asks_region}.rs` · depends on A2, A3, A4, C1 · old app slice 5
- Adapters and fakes: Wire fixtures per ask shape; a daemon test against the isolated TS daemon.
- Ports: `renderer/shell/QuestionsPage.tsx:218`, `renderer/shell/AskNotices.tsx:28`, `kit/secret-field.tsx:44`, `apps/desktop/src/adapters/ask-notifier.ts:5` · rows dec-asks, port-answer, port-askopen, port-secret, fix-open-asks, fix-withdraw-ask, fix-ask-notices, dec-answer-by, dec-undo, dec-gate-asks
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
- Must not migrate: KI-1: a Stop latch in the client; KI-26 lost drafts

#### A12 `agent-header` · core · M · wave 2

The Agent header (state, Take over, Revive, Rest, Restart now, Rename, downloads) and the Code Tendy template's state, log and buttons regions.

```rust
#[component] pub fn Header(h: HeaderView) -> Element;   #[component] pub fn TendyLog(rows: Vec<LogRow>) -> Element;
```

- `tend-app/src/catalog/{header,code_tendy}.rs` · depends on A3, A4, A5, C1 · old app slice 6, 7
- Adapters and fakes: Fixture code Tendy; daemon test presses a stand-in Pantry button.
- Ports: `C:613`, `C:737-817`, `renderer/sessions/downloads.tsx:104`, `renderer/shell/station-history-menu.tsx:29` · rows port-session-verbs, port-rename, port-downloads, port-callsigns, fix-lifecycle (presses), dec-history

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

#### A15 `plan-grid` · core · M · wave 2

`Grid`, `Note` and `Press` entries: a `role=grid` with roving tabindex, a sticky first column, the per-column Auto switch, and the stacked `StepTrack` under 640 px.

```rust
#[component] pub fn Grid(grid: GridView) -> Element;
```

- `tend-app/src/catalog/grid.rs` · depends on A3, A5 · old app slice 12
- Adapters and fakes: Fixture plan grid draw.
- Ports: `stations/prs/region.tsx:42`, `prs/page.ts` (replaced) · rows dec-rail, fix-backlog (rows)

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
- Must not migrate: Shape anchors; the other 10 drawing tools

#### A19 `palette` · core · M · wave 3

⌘K: search gardens, agents, code Tendies and asks; Enter opens the board; verbs and scarf actions; filters saved per board; the keyboard map; a verb that files a report.

```rust
#[component] pub fn Palette(index: PaletteIndex) -> Element;   pub fn keymap() -> &'static [Binding];
```

- `tend-app/src/palette/` · depends on A2, A4, C1 · old app slice 11
- Adapters and fakes: Fixture index; fake `filters.*`.
- Ports: `renderer/shell/palette-index.ts:122`, `questions-filter.ts:13`, `keys.ts:40`, `kit/filters.ts:35` · rows dec-palette, dec-questions, port-keys, fix-filters, fix-report-press
- Must not migrate: KI-27: a filter per page

#### A20 `settings-agents` · core · M · wave 3

Settings board and band; sections for programs and fallback, ladders, models per scarf, accounts, credentials and scarf secrets, per-scarf settings, appearance. Optimistic writes with rollback.

```rust
#[component] pub fn SettingsSection(section: SettingsSection) -> Element;   #[component] pub fn Setting(s: SettingView) -> Element;
```

- `tend-app/src/catalog/settings/{agents,models,accounts,secrets,appearance}.rs` · depends on A3, A4, C1 · old app slice 13
- Adapters and fakes: Fixture per section; a daemon test per write.
- Ports: `renderer/shell/SettingsPage.tsx`, `AccountSettings.tsx:44`, `CredentialSettings.tsx:25`, `kit/provider-model-menu.tsx`, `kit/usage-limit.tsx:21` · rows fix-settings, port-models, port-accounts, fix-secrets, dec-models-scarf, dec-usage, port-appearance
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

The phone runtime: dx iOS and Android builds, deep links that open a board path, the native edit menu, the same-version rule, a save path for downloads, signed IPA and APK with every install.

```rust
pub fn mobile_launch(line: Line, build: BuildId) -> LaunchConfig;
```

- `tend-app/src/mobile/` · depends on N2, A4 · old app slice 16
- Adapters and fakes: Simulator check by hand; same-version refusal as a unit test.
- Ports: `native/tend-shell/src/mobile.rs:27`, `apps/mobile/web/src/PairedRoot.tsx:187`, `native-edit-menu.ts:30`, `docs/releases.md:247` · rows port-phone-version, port-phone-menu, port-phone-release, dec-deeplinks, port-downloads

### Native crates

#### N1 `supervise` · core · M · wave 1

Daemon supervision, LaunchAgent, rearm. Moved from `native/tend-shell`, trimmed, its tests kept.

```rust
pub struct Supervisor; impl Supervisor { pub async fn ensure(&self) -> Result<SocketPath, SuperviseFault>; pub fn health(&self) -> watch::Receiver<Health>; }
```

- `crates/tend-supervise` · depends on C3
- Adapters and fakes: Fake `Processes` and `Files` from C3.
- Ports: `native/tend-shell/src/desktop/daemon.rs:443` · rows dec-supervision

#### N2 `line` · core · M · wave 1

The phone's sealed line: seal, connection state, heartbeat, local proxy, uds bridge. Shares Rebuild 5's link state names.

```rust
pub struct Line; impl Line { pub async fn open(cfg: LineConfig, w: &World) -> Result<Line, LineFault>; pub fn state(&self) -> watch::Receiver<LinkState>; }
```

- `crates/tend-line` · depends on C2, C3
- Adapters and fakes: In-process relay fake.
- Ports: `native/tend-shell/src/connection/{seal,state,line,proxy,trusted_app}.rs` · rows fix-phone-line, port-pairing

#### N3 `update-core` · core · M · wave 1

Updater core: feed, signature, staged swap, hold until idle, version floor.

```rust
pub struct UpdateCore; impl UpdateCore { pub async fn check(&self) -> Option<Release>; pub async fn stage(&self, r: &Release) -> Result<Staged, UpdateFault>; pub async fn swap(&self, s: Staged, hold: &dyn Hold) -> SwapOutcome; }
```

- `crates/tend-update` · depends on C3
- Adapters and fakes: Fake feed over C3 `Http`; temp-dir installs.
- Ports: `native/tend-shell/src/updater.rs:77`, `update_hold.rs:152` · rows dec-updater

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

The pi adapter of `Program`: launch from the program's own setup, deliver in the modes it supports, its events, guidance rendered so the model sees it, skills written into the conversation's own folder, its gate door.

```rust
pub fn program(w: World) -> impl Program;   // passes tend_programs::contract::program
```

- `adapters/pi` · depends on C6
- Adapters and fakes: Contract suite from C6 against a real install in a manual lane; recorded event fixtures in the fast lane.
- Ports: `packages/tend/src/programs/pi.ts`, `D/agents/pi-extension.ts` · rows port-skills, fix-mcp, fix-carried, dec-gate-asks, port-models (launch)
- Must not migrate: KI-F: guidance only in MCP instructions; any write into the program's own setup (`scripts/link-carried-setup.sh`)

#### P2 `claude-code` · core · M · wave 1

The claude-code adapter of `Program`: launch from the program's own setup, deliver in the modes it supports, its events, guidance rendered so the model sees it, skills written into the conversation's own folder, its gate door.

```rust
pub fn program(w: World) -> impl Program;   // passes tend_programs::contract::program
```

- `adapters/claude-code` · depends on C6
- Adapters and fakes: Contract suite from C6 against a real install in a manual lane; recorded event fixtures in the fast lane.
- Ports: `packages/tend/src/programs/claude-code.ts:66,146`, `apps/cli/src/hook.ts` · rows port-skills, fix-mcp, fix-carried, dec-gate-asks, port-models (launch)
- Must not migrate: KI-F: guidance only in MCP instructions; any write into the program's own setup (`scripts/link-carried-setup.sh`)

#### P3 `codex` · core · M · wave 1

The codex adapter of `Program`: launch from the program's own setup, deliver in the modes it supports, its events, guidance rendered so the model sees it, skills written into the conversation's own folder, its gate door.

```rust
pub fn program(w: World) -> impl Program;   // passes tend_programs::contract::program
```

- `adapters/codex` · depends on C6
- Adapters and fakes: Contract suite from C6 against a real install in a manual lane; recorded event fixtures in the fast lane.
- Ports: `packages/tend/src/programs/codex.ts`, `D/permissions/gated-asks.ts:24` · rows port-skills, fix-mcp, fix-carried, dec-gate-asks, port-models (launch)
- Must not migrate: KI-F: guidance only in MCP instructions; any write into the program's own setup (`scripts/link-carried-setup.sh`)

#### P4 `opencode` · core · M · wave 1

The opencode adapter of `Program`: launch from the program's own setup, deliver in the modes it supports, its events, guidance rendered so the model sees it, skills written into the conversation's own folder, its gate door.

```rust
pub fn program(w: World) -> impl Program;   // passes tend_programs::contract::program
```

- `adapters/opencode` · depends on C6
- Adapters and fakes: Contract suite from C6 against a real install in a manual lane; recorded event fixtures in the fast lane.
- Ports: `packages/tend/src/programs/opencode.ts`, `D/permissions/gated-asks.ts:24` · rows port-skills, fix-mcp, fix-carried, dec-gate-asks, port-models (launch)
- Must not migrate: KI-F: guidance only in MCP instructions; any write into the program's own setup (`scripts/link-carried-setup.sh`)

#### P5 `zellij` · core · M · wave 1

The zellij adapter of `Terminal`.

```rust
pub fn terminal(w: World) -> impl Terminal;
```

- `adapters/zellij` · depends on C6
- Adapters and fakes: Contract suite from C6.
- Ports: `D/sessions/terminal-runtime.ts`, `terminal-attachments.ts:58` · rows port-takeover

#### P6 `git` · core · S · wave 1

The git CLI adapter of `Repo`: one full clone per managed repo, `git worktree add/remove`, unpushed commits, push to `refs/tend/archive/…`.

```rust
pub fn repo(w: World) -> impl Repo;
```

- `adapters/git` · depends on C7
- Adapters and fakes: Contract suite from C7 against temp repositories.
- Ports: `lib/workspace-checkout.ts:54`, `lib/clone-transfer.ts` · rows rebuild-worktrees
- Must not migrate: `--depth 1 --filter=blob:none` clones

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

The state document, its one writer, kept generations, quarantine, and the migration ladder, including a rung that reads today's TS document.

```rust
pub struct Writer; impl Writer { pub async fn open(dir: &Path, w: &World) -> Result<(Writer, Doc), OpenRefusal>; pub async fn commit(&self, f: impl FnOnce(&mut Doc) -> Change) -> Revision; pub fn watch(&self) -> watch::Receiver<Arc<Doc>>; }
```

- `crates/tend-state` · depends on C2, C3
- Adapters and fakes: Real `Files` on temp dirs; fake clock.
- Ports: `D/state/state-document.ts`, `state-document-version.ts`, `state-document-store.ts`, `apps/cli/src/rollback.ts` · rows port-rollback (document generations)
- Must not migrate: Ad hoc backfills outside the ladder

#### D2 `serve` · core · M · wave 1

The daemon side of the wire: the private socket, `hello` and build id, the board stream resumed from a revision, procedure dispatch to handlers the root registers.

```rust
pub struct Server; impl Server { pub fn new(build: BuildId) -> Self; pub fn handle<P: Procedure>(&mut self, h: impl Handler<P>); pub fn stream(&mut self, s: impl SnapshotSource); pub async fn serve(self, sock: &Path) -> Result<(), ServeFault>; }
```

- `crates/tend-serve` · depends on C1, C3
- Adapters and fakes: `tend-client` (existing) as the test caller.
- Ports: `D/transport/daemon-server.ts`, `answer-frames.ts`, `encoded-events.ts` · rows port-skew, fix-phone-line (resume from a revision)
- Must not migrate: Streams that restart from a whole snapshot

#### D3 `runtime` · core · L · wave 1

The rule runtime: typed events, subscriptions, one task scope per run that cancellation drops, deadlines on every tool call, `Answer` and `Outcome`, parking on a condition, the real `Cx`.

```rust
pub struct Runtime; impl Runtime { pub fn new(w: World, tools: ToolTable, rules: RuleTable) -> Self; pub fn emit(&self, e: Event); pub async fn call(&self, caller: Caller, tool: &ToolId, input: Value) -> Answer; pub async fn cancel(&self, run: RunId); }
```

- `crates/tend-runtime` · depends on C5, C3
- Adapters and fakes: Runs `tend_sdk::testing` scenarios as its contract: the same scenario passes on the fake `Cx` and the real one.
- Ports: `lib/rules-engine/`, `lib/revision-loop/`, `lib/lanes/store.ts`, `D/stations/station-hosting.ts` (pass scopes) · rows rebuild-core, rebuild-hosting, fix-lanes, fix-reports (typed refusal)
- Must not migrate: KI-7 and KI-D: opt-in cancellation; KI-11: calls past the tool timeout; KI-3: empty success

#### D4 `registry` · core · M · wave 1

The compiled scarves: their contributions, the tool and rule tables, each scarf's declared settings, secrets, skills, ladder and template, and the tool list for a scarf.

```rust
pub struct Registry; impl Registry { pub fn new(cs: Vec<Contribution>) -> Result<Self, Clash>; pub fn tools_for(&self, s: &ScarfId) -> &[ToolId]; pub fn scarf(&self, s: &ScarfId) -> Option<&Scarf>; }
```

- `crates/tend-registry` · depends on C5
- Adapters and fakes: Contributions from `tend_sdk::testing` fixture scarves.
- Ports: `D/stations/station-hosting.ts:1094`, discovery and builds (replaced) · rows rebuild-hosting, rebuild-core, port-skills, dec-models-scarf
- Must not migrate: Runtime loading, hot reload, discovery workers

#### D5 `turns` · core · L · wave 1

One conversation's turn state machine, owned by one task: deliveries in the program's modes, Stop with a stop generation, steer once, Continue, compaction, program switch, revive and move as deliveries.

```rust
pub struct Turns; impl Turns { pub fn start(id: SessionId, running: Box<dyn Running>, w: World) -> (Turns, TurnEvents); pub async fn deliver(&self, d: Delivery) -> Delivered; pub async fn stop(&self, by: Hand) -> Stopped; pub async fn resume(&self, by: Hand); }
pub enum Delivered { Started, Queued, Steered, Held(Wait), Refused(Refusal) }
```

- `crates/tend-turns` · depends on C2, C3, C6
- Adapters and fakes: `FakeProgram` from C6 with scripted events; manual clock.
- Ports: `D/conversations/conversation-host.ts` (incl. :2143), `message-delivery.ts`, `conversation-handoff.ts`, `fanout.ts` · rows fix-chat, fix-lifecycle, port-slash
- Must not migrate: KI-1: `isStopLatched`; KI-C: revive and move as a separate prompt call; KI-9: a length cap per surface

#### D6 `models` · core · M · wave 1

Programs, models and ladders: Home maps ladder names to rungs, availability and probes, spent marks keyed by program, provider and account, the one landing record, models read from Pi's catalog, accounts and sign-in.

```rust
pub struct Models; impl Models { pub fn land(&self, ask: &LadderName, now: At) -> Landing; pub fn mark_spent(&self, k: SpentKey, until: At); pub async fn catalog(&self) -> Catalog; }
```

- `crates/tend-models` · depends on C2, C3, C6
- Adapters and fakes: Fake probes and catalog.
- Ports: `D/conversations/agent-policy.ts:182`, `agent-availability.ts`, `agent-probes.ts`, `agent-routing.ts`, `managed-model-discovery.ts`, `resting-model-catalog.ts`, `agent-accounts.ts`, `D/transport/procedures.ts:1524` · rows port-models, fix-fallbacks, dec-cheap, port-accounts, dec-usage
- Must not migrate: KI-12: wording derived per surface; price caps (`model-limits.ts`)

#### D7 `diagnostics` · core · M · wave 1

Log groups (kind, reason, subject; counts; first and last seen), reports and their fold rule, refusals as typed answers, one notifier deduped on subject and reason, the build's commit set.

```rust
pub struct Diagnostics; impl Diagnostics { pub fn log(&self, e: LogEntry); pub fn file(&self, r: Report) -> Filed; pub fn notify(&self, n: Notice) -> Notified; pub fn build(&self) -> &BuildInfo; }
```

- `crates/tend-diagnostics` · depends on C2, C3
- Adapters and fakes: Fake clock and files.
- Ports: `D/diagnostics/log-groups.ts:54`, `D/reports/reports.ts:96`, `action-failure-line.ts` · rows fix-reports, fix-report-press, fix-ask-notices (one notifier)
- Must not migrate: KI-10: classifying by error class and text; KI-20: dedupe per station

#### D8 `cli` · core · M · wave 1

`tend call`, `tend action`, `tend diagnose`, `tend mcp`, `tend hook claude-code`, `tend rollback`, generated from the wire types with clap and `deny_unknown_fields`.

```rust
fn main()   // clap derive over tend_wire::gen; the mcp bridge survives a daemon boot
```

- `crates/tend-cli (bin)` · depends on C1, C3
- Adapters and fakes: Fake socket server.
- Ports: `apps/cli/src/cli.ts:61,81`, `mcp.ts`, `hook.ts`, `rollback.ts` · rows fix-cli, fix-mcp, port-rollback
- Must not migrate: KI-28: stray input dropped

#### D9 `budgets` · core · S · wave 1

Shared rate budgets as a primitive: a named budget, its cost per call, rest until a retry-after, doubling rests.

```rust
pub trait Budget { fn take(&self, cost: u32) -> Take; fn rest(&self, until: At); }   pub fn budget(name: BudgetName, cfg: BudgetCfg, clock: Arc<dyn Clock>) -> Arc<dyn Budget>;
```

- `crates/tend-budgets` · depends on C5, C3
- Adapters and fakes: Manual clock.
- Ports: `B/lib/github-budget.ts:24,123` · rows dec-budget-gate (the primitive; GitHub's use stays in the scarf)

#### D10 `link` · core · M · wave 1

One connection actor per machine: liveness from bytes and pings, never from a slow request; lanes; idempotent request ids; named states; streams resumed from a revision.

```rust
pub struct Link; impl Link { pub fn start(m: MachineId, pipe: Arc<dyn Pipe>, w: World) -> Link; pub fn state(&self) -> watch::Receiver<LinkState>; pub async fn request(&self, r: Request) -> Result<Value, LinkFault>; pub fn stream(&self, from: Revision) -> BoxStream<'_, Frame>; }
```

- `crates/tend-link (actor)` · depends on C2, C3, C7
- Adapters and fakes: `FakePipe` with injected stalls and drops.
- Ports: `D/transport/daemon-channel-client.ts:396`, `D/machines/remote-machine-supervisor.ts:170`, `remote-daemon-health.ts` · rows rebuild-link, rebuild-machine-away
- Must not migrate: KI-6: deadline-miss counters that retire the link

#### D11 `sessions` · core · M · wave 2

The session registry: records, callsigns, rename, the scarf worn and the garden, which machine hosts it, states (working, resting, stalled, handed off, stopped by the daemon), peers by ref.

```rust
pub struct Sessions; impl Sessions { pub fn spawn(&self, s: SpawnSpec) -> Result<SessionId, SpawnRefusal>; pub fn get(&self, id: &SessionRef) -> Option<SessionView>; pub fn set_state(&self, id: &SessionId, s: SessionState); pub fn watch(&self) -> watch::Receiver<Arc<Roster>>; }
```

- `crates/tend-sessions` · depends on D1, C2
- Adapters and fakes: D1 on temp dirs.
- Ports: `D/sessions/session-host.ts`, `D/state/callsign.ts:41`, `D/sessions/session-peers.ts`, `C:368,410,613,631,653` · rows port-callsigns, port-rename, port-peers, port-session-verbs, dec-handed-off
- Must not migrate: KI-8: "stopped by the daemon" reported as the agent's failure

#### D12 `transcript` · core · M · wave 2

Conversation streams and transcript reads: rows from program events, said markers, sent turns, paging, peers' transcript reads.

```rust
pub struct Transcript; impl Transcript { pub fn record(&self, s: &SessionId, e: ProgramEvent, said: Said); pub fn page(&self, s: &SessionId, at: Cursor) -> TranscriptPage; }
```

- `crates/tend-transcript` · depends on D1, C6
- Adapters and fakes: `FakeProgram` events.
- Ports: `D/conversations/conversation-stream.ts`, `conversation-state.ts:148`, `transcript-access.ts`, `conversation-pages.ts` · rows port-said, port-peers, fix-chat (stream)

#### D13 `settings` · core · M · wave 2

Declared settings and secrets: Home defaults, garden overrides, typed reads, one write procedure per id, secret storage, sign-ins a scarf needs.

```rust
pub struct Settings; impl Settings { pub fn read<T>(&self, garden: &GardenRef, id: &SettingId) -> T; pub fn write(&self, at: Scope, id: &SettingId, v: Value) -> Answer; pub fn secret(&self, id: &SecretId) -> Option<Secret>; }
```

- `crates/tend-settings` · depends on D1, D4
- Adapters and fakes: D1 on temp dirs; fixture declarations.
- Ports: `D/stations/station-credentials.ts:71`, `D/transport/procedures.ts:1466`, `packages/tend/src/station-config.ts` · rows fix-settings, fix-secrets
- Must not migrate: KI-18: rulings hard-coded instead of declared

#### D14 `templates` · core · S · wave 2

Templates as daemon data: the five shipped ones, `templates.list`, the write procedure, Home's locked flag, a garden naming its template.

```rust
pub struct Templates; impl Templates { pub fn list(&self) -> Vec<Template>; pub fn write(&self, t: Template, by: Hand) -> Answer; }
```

- `crates/tend-templates` · depends on D1, C8
- Adapters and fakes: C8's fixture is this module's test of `templates.list`.
- Ports: (new; gardens-build-plan "Data the daemon lacks") · rows dec-views

#### D15 `worktrees` · core · M · wave 2

One full repository per managed repo per machine, fetched once, and one worktree per Tendy, owned by its record.

```rust
pub struct Worktrees; impl Worktrees { pub async fn checkout(&self, owner: &SessionId, spec: CheckoutSpec) -> Result<Worktree, CheckoutRefusal>; pub async fn release(&self, owner: &SessionId) -> Released; pub fn held(&self) -> Vec<Holding>; }
```

- `crates/tend-worktrees` · depends on C7, D1
- Adapters and fakes: `FakeRepo` from C7; P6's contract suite on temp repos.
- Ports: `lib/workspace-checkout.ts:54`, `lib/clone-{disposal,retention,services,transfer}.ts`, `lib/managed-workspaces.ts`, `stations/upkeep/clones.ts` · rows rebuild-worktrees, rebuild-clones
- Must not migrate: KI-24: per-station sweeps after the fact; shallow clones; `gitNotDirectory`

#### D16 `machines` · core · M · wave 2

One-shot machine work: provisioning, the remote user service, install, update, downgrade, update holds, machine files, downloads, the memory floor, host reload, restart and sync.

```rust
pub struct Machines; impl Machines { pub async fn provision(&self, m: &MachineId) -> Answer; pub async fn update(&self, m: &MachineId, to: BuildId) -> Answer; pub async fn files(&self, m: &MachineId) -> MachineFiles; pub fn admit(&self, ask: MemoryAsk) -> Admission; }
```

- `crates/tend-machines` · depends on D10
- Adapters and fakes: Fake `Link` requests; fake processes.
- Ports: `D/machines/machine-provisioner.ts`, `remote-user-service*.ts`, `remote-daemon-plan.ts`, `remote-downgrade.ts`, `remote-update-hold.ts`, `machine-files.ts`, `downloads.ts`, `memory-admission.ts:64` · rows port-ssh, port-memory, port-host-presses, port-downloads
- Must not migrate: Setup sync and activation confirm that loop on a lost reply (Rebuild 5)

#### D17 `phone-gateway` · core · M · wave 2

The home end of the phone line: pairing, sealed door, relay link, devices, `gateway.*` and `devices.*`.

```rust
pub struct Gateway; impl Gateway { pub async fn pair(&self, offer: PairOffer) -> Answer; pub async fn revoke(&self, d: &DeviceId) -> Answer; pub fn status(&self) -> GatewayStatus; }
```

- `crates/tend-phone` · depends on N2, D2
- Adapters and fakes: In-process relay fake from N2.
- Ports: `D/phone/phone-gateway.ts:71`, `sealed-door.ts`, `relay-link.ts` · rows port-pairing, fix-phone-line
- Must not migrate: Whole-snapshot restarts

#### D18 `search` · core · S · wave 2

One search and filter feed scarves publish into ⌘K; filters saved per board.

```rust
pub struct Search; impl Search { pub fn publish(&self, from: &ScarfId, items: Vec<Findable>); pub fn query(&self, q: &str) -> Vec<Hit>; pub fn save_filter(&self, board: &BoardRef, f: Filter); }
```

- `crates/tend-search` · depends on D1, D3
- Adapters and fakes: D1 on temp dirs.
- Ports: `D/state/page-filters.ts:56`, `renderer/shell/palette-index.ts:122` · rows fix-filters, dec-palette
- Must not migrate: KI-27

#### D19 `admission` · core · M · wave 3

Who may call what: the tool list derived on each call from the scarf the caller wears now, and reach read from owner state, one admission function per verb class.

```rust
pub fn admit(call: &Call, roster: &Roster, reg: &Registry, owners: &OwnerState) -> Result<Admitted, Refusal>;
```

- `crates/tend-admission` · depends on D4, D11
- Adapters and fakes: Fixture roster and registry.
- Ports: `C:1371-1404`, `D/sessions/grant-store.ts`, `grant-journal.ts`, `grant-call-projection.ts` · rows fix-grants
- Must not migrate: KI-4: cached declarations patched by `movedFrom`/`holderFor`; KI-5: authority from caller input

#### D20 `gardens` · core · M · wave 3

Gardens: create, goal, end condition, delete (which ends its sessions), Home with shared scarves, which scarves a garden picks, hand-off to a role resolved by the garden's rule, the standing Errands garden.

```rust
pub struct Gardens; impl Gardens { pub fn create(&self, g: NewGarden) -> Answer; pub fn end(&self, g: &GardenRef, why: EndReason) -> Answer; pub fn resolve(&self, g: &GardenRef, role: &RoleName) -> Resolved<SessionId>; }
```

- `crates/tend-gardens` · depends on D11, D13, D4, D14
- Adapters and fakes: Fixture gardens.
- Ports: `lib/delegate-requests.ts:10`, `stations/workers/station.ts:829` (one-off Workers) · rows fix-errands, drop-new-station, dec-handoff, drop-requests-panel
- Must not migrate: Hand-off routing kept in an agent's brief or memory

#### D21 `boards` · core · M · wave 3

Board regions filled by agents and rules: fill a region with a page or a view (refused naming the free regions), `board.read`, read as image, page capture and text, presence, reveal.

```rust
pub struct Boards; impl Boards { pub fn fill(&self, s: &SessionId, region: &RegionId, f: Fill) -> Answer; pub fn read(&self, b: &BoardRef) -> BoardView; pub async fn image(&self, b: &BoardRef) -> Png; pub fn presence(&self, b: &BoardRef) -> Vec<Viewer>; }
```

- `crates/tend-boards` · depends on D14, D11
- Adapters and fakes: Fixture templates; fake page renderer.
- Ports: `C:853,918`, `D/boards/page-captures.ts`, `page-text.ts`, `page-source.ts`, `board-image.ts:14`, `D/sessions/board-presence.ts:166`, `session-boards.ts` · rows fix-board-tools, fix-pages, port-board-image, port-presence
- Must not migrate: KI-25: a page that renders empty; shape ops and the arrow router

#### D22 `lifecycle` · core · M · wave 3

A Tendy's record owns its worktree, process group, boards and files; ending it frees all of them; done work archives at once, unpushed commits go to `refs/tend/archive/…`, archives are deleted after the garden's window (Home default 7 days); the storage line per machine.

```rust
pub struct Lifecycle; impl Lifecycle { pub async fn end(&self, s: &SessionId, why: EndReason) -> Ended; pub async fn sweep(&self, now: At) -> Swept; pub fn storage(&self, m: &MachineId) -> StorageLine; }
```

- `crates/tend-lifecycle` · depends on D15, D11, D13
- Adapters and fakes: `FakeRepo`, fake processes, manual clock.
- Ports: `D/sessions/session-host.ts:3445`, `lib/finished-pr-archive.ts`, `lib/worker-retirement.ts`, `stations/upkeep/clones.ts`, Backlog `io.ts` · rows rebuild-lifecycle, rebuild-archive-page
- Must not migrate: KI-24: four reclamation paths; CS-08 leaked processes

#### D23 `monitors` · core · M · wave 3

Monitors for every Tendy: wake at a time, on a schedule, on a condition; first check gets `previous: None` and runs when added; commands go through admission.

```rust
pub struct Monitors; impl Monitors { pub async fn add(&self, owner: &SessionId, m: MonitorSpec) -> Result<MonitorId, Refusal>; pub fn remove(&self, id: &MonitorId); }
```

- `crates/tend-monitors` · depends on D3, D11
- Adapters and fakes: Manual clock; fake runtime events.
- Ports: `lib/worker-monitors.ts`, `lib/monitor-runtime.ts` · rows fix-monitors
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

#### D25 `routing` · core · M · wave 3

Calls routed to the machine that hosts the session or the code Tendy, home mail between machines, idempotent request ids so a retry after a reconnect is safe.

```rust
pub struct Routing; impl Routing { pub async fn route(&self, call: Call) -> Answer; }
```

- `crates/tend-routing` · depends on D10, D2, D11
- Adapters and fakes: Two fake links, in process.
- Ports: `D/machines/remote-routing.ts`, `home-mail.ts`, `D/transport/daemon-forwarded-agent.ts` · rows port-ssh (routing, home mail)
- Must not migrate: KI-6 (UPK-117): session verbs that run on the wrong machine

#### D26 `mail` · core · M · wave 3

Mail between Tendies: the address parsed at the edge, readiness as one enum, idempotency keys, long text as an attachment, delivery through `Turns`.

```rust
pub struct Mail; impl Mail { pub async fn send(&self, from: Hand, to: Address, m: Message) -> Answer; }   pub enum Readiness { Ready, Wait(WaitReason), Gone(GoneReason) }
```

- `crates/tend-mail` · depends on D11, D5
- Adapters and fakes: Fake `Turns` handles; fixture roster.
- Ports: `D/sessions/session-mail.ts`, `mail-delivery.ts`, `D/conversations/message-delivery.ts`, `D/stations/station-requests.ts:101` · rows fix-mail
- Must not migrate: KI-2: per-state cases in a retry loop; KI-A: a role looked up as a session; KI-9

#### D27 `asks` · core · M · wave 3

Asks: raise, answer by verb with the answered-by stamp, withdraw, undo, `answer_by` (informs only, raised once), long fields and sign-in links, secret answers, open asks across machines.

```rust
pub struct Asks; impl Asks { pub fn raise(&self, s: &SessionId, a: Ask) -> AskId; pub async fn answer(&self, id: &AskId, a: AnswerBody, by: Hand) -> Answer; pub fn withdraw(&self, id: &AskId) -> Answer; pub fn undo(&self, id: &AskId) -> Answer; pub fn open(&self) -> Vec<OpenAsk>; }
```

- `crates/tend-asks` · depends on D11, D5
- Adapters and fakes: Fake `Turns`; manual clock.
- Ports: `C:473-602`, `D/sessions/session-asks.ts:42`, `sign-in-asks.ts:37`, `open-asks.ts`, `packages/protocol/src/open-asks-wire.ts:5` · rows dec-asks, port-answer, port-askopen, port-secret, fix-open-asks, fix-withdraw-ask, dec-answer-by, dec-undo
- Must not migrate: KI-26: a press that silently does nothing when the asker is gone

#### D28 `gate` · core · M · wave 3

The call gate every gated call passes through: one at a time per session, the 45 s wait, late verdicts, refusal counting, repeat, `stopAfter`, Allow once, the journal, `judgeCommand`, the doors, fail closed. Asks the checker through the runtime; holds no policy.

```rust
pub struct Gate; impl Gate { pub async fn judge(&self, c: GatedCall) -> Verdict; pub fn allow_once(&self, check: &CheckId, by: Hand) -> Answer; pub fn journal(&self) -> Vec<Check>; }
```

- `crates/tend-gate` · depends on D3, D5, D11
- Adapters and fakes: A fake checker rule from `tend_sdk::testing`; manual clock.
- Ports: `D/permissions/call-gate.ts:103-351`, `gated-asks.ts:24`, `gated-sessions.ts`, `D/sessions/session-host.ts:1386-1536` · rows dec-safety (gate half), dec-gate-asks
- Must not migrate: The PR lease check; the lead's own word

#### D29 `files` · core · S · wave 3

A session's desk: file tree, reads and writes in its worktree, reveal, attachments in, `files.give` out.

```rust
pub struct Desk; impl Desk { pub fn tree(&self, s: &SessionId) -> Tree; pub fn reveal(&self, s: &SessionId, p: &RelPath) -> Answer; pub fn give(&self, s: &SessionId, f: GivenFile) -> Answer; }
```

- `crates/tend-files` · depends on D11, D15
- Adapters and fakes: Temp-dir files.
- Ports: `D/sessions/session-files.ts`, `given-files.ts`, `session-reveal`, `D/transport/attachment-routes.ts` · rows port-desk, port-downloads, port-attachments

#### D30 `isolate` · core · S · wave 3

Saved code and the isolate: agent code runs as its session, judged like its own calls, under size, call and time limits.

```rust
pub trait CodeRunner { fn run(&self, src: Source, api: IsolateApi) -> BoxFuture<'_, IsolateAnswer>; }   // one adapter: a Bun child process
```

- `crates/tend-isolate` · depends on D11, C3
- Adapters and fakes: Fake runner; the Bun adapter's contract test in a manual lane.
- Ports: `D/isolate/isolate-runner.ts:25`, `C:1529-1571`, `D/sessions/saved-code.ts`, `code-run.ts` · rows port-isolate

#### D31 `comments` · core · M · wave 4

Comments on page elements: anchors on `data-board-*`, threads, resolve, drafts, the outbox, Smart draw marks that hide when the thread resolves.

```rust
pub struct Comments; impl Comments { pub fn post(&self, b: &BoardRef, c: NewComment) -> Answer; pub fn resolve(&self, t: &ThreadId) -> Answer; pub fn threads(&self, b: &BoardRef) -> Vec<Thread>; }
```

- `crates/tend-comments` · depends on D21
- Adapters and fakes: Fixture pages from D21.
- Ports: `C:937-1059`, `D/sessions/board-comments.ts`, `packages/boards/src/board-comments.ts` · rows fix-comments, fix-board-overlap (anchors)
- Must not migrate: Shape anchors

#### D32 `boot` · core · M · wave 4

Boot in written phases (hosting ready, revive, release) and the blue-green handover: the new daemon starts, passes its health checks, takes over state; the old one keeps running if the new one fails; one writer at a time.

```rust
pub async fn boot(parts: Parts) -> Result<Running, BootFault>;   pub async fn take_over(from: &OldDaemon, parts: Parts) -> Result<Running, HandoverFault>;
```

- `crates/tend-boot` · depends on D1, D11, D5, D26, D24
- Adapters and fakes: All parts with fakes from their own crates; a two-daemon test in process.
- Ports: `D/bootstrap/boot-revive.ts:30`, `daemon-boot.ts`, `daemon-lock.ts`, `update-holds.ts`, `daemon-prepare.ts` · rows fix-lifecycle (KI-8), dec-updater (install handover), rebuild-core (blue-green)
- Must not migrate: KI-8: boot order from module init; KI-C

### Scarves

#### S1 `hours` · scarf · S · wave 1

Working hours as a shared rule in Home: the setting, `hours.now`, and the refusal other rules use (off-hours Slack, review windows).

```rust
pub fn contribution() -> Contribution;   // tool hours.now -> { working: bool, next_change: At }
```

- `scarves/hours` · depends on C5, C9
- Adapters and fakes: `tend_sdk::testing::Garden` with a manual clock.
- Ports: `lib/working-hours.ts:13` · rows fix-hours
- Must not migrate: Hours in station config

#### S2 `plan` · scarf · M · wave 1

Plan board rules any garden picks: one holder per ticket × step, released in the same transition as settle; hand-off starts the next step when the column's Auto is on; the `Grid` draw.

```rust
pub fn contribution() -> Contribution;   // rules: claim-cell, advance-on-hand-off; tools: plan.start, plan.rail
```

- `scarves/plan` · depends on C5, C9
- Adapters and fakes: Fake garden; C9 contracts for `tickets.rows`.
- Ports: `lib/lanes/`, `prs/lanes.ts:294,402,411`, `lib/delegate-requests.ts` · rows dec-rail, fix-lanes
- Must not migrate: KI-15: parks counted as give-ups; `isBusy`/`isNotClaimedByAnother` for our own agents

#### S3 `github-read` · scarf · M · wave 1

The GitHub code Tendy's read: one query, the caught-up rule, the GraphQL budget, per-item read failures, the last-read cache.

```rust
pub fn contribution() -> Contribution;   // tool github.pulls -> PrFacts per item; rule: tick folds per-item results
```

- `scarves/github (src/read/)` · depends on C5, C9
- Adapters and fakes: Recorded GraphQL fixtures over `World::http`; C9 contract `github.pulls`.
- Ports: `prs/facts.ts:110`, `prs/store.ts`, `prs/rules.ts` (`isCaughtUp`), `B/lib/github-budget.ts:123`, `prs/io.ts:42` · rows dec-prs, dec-budget-gate
- Must not migrate: KI-21 and KI-B: a pass failed by one item; failures classified by stderr text

#### S4 `github-protocol` · scarf · M · wave 2

The GitHub Tendy's shared protocol: claims, restacks told bottom-up once per moved head, progress comments edited in place, placing a PR into its garden.

```rust
// rules: restack, place-pr; tools: github.claim, github.progress
```

- `scarves/github (src/protocol/)` · depends on S3
- Adapters and fakes: Fake garden over S3's read.
- Ports: `B/lib/pr-restacks.ts`, `prs/facts.ts:353`, `prs/run-comment.ts:6`, `stampTickets` · rows fix-pr-stack, dec-prs
- Must not migrate: Leases, the lease book, the lock keeper (KI-16 lease parts)

#### S5 `pr-tools` · scarf · M · wave 1

The Home shared scarf of PR verbs: find, view, diff, logs, edit, reply, review, merge, close, request review, dismiss, attach, each scoped from owner state.

```rust
pub fn contribution() -> Contribution;   // tools pr.* call github.* by id
```

- `scarves/pr-tools` · depends on C5, C9
- Adapters and fakes: C9 contracts for `github.*`.
- Ports: `stations/prs/station.ts:429` actions · rows dec-prs (verbs)
- Must not migrate: KI-5 (UPK-64): a verb that forgot scoping

#### S6 `lander-land` · scarf · M · wave 1

The Lander's PR rules: what a PR owes, eligibility, gates, the ADR gate and Push, stacked drafts staying drafts, promotion, rebase, requeue, restoring dropped auto merge, the bot nudge, re-requests, review by rule, the review window, held approvals.

```rust
pub fn contribution() -> Contribution;   // code-only scarf "lander"
```

- `scarves/lander (src/land/)` · depends on C5, C9
- Adapters and fakes: C9 contracts for `github.*`, `pr.*`, `hours.now`, `plan.*`; KI-18 rulings as settings tested as a set.
- Ports: `prs/lanes.ts`, `prs/obligations.ts:53`, `prs/rules.ts`, `B/lib/pr-gates.ts`, `B/lib/prs-settings.ts:7-40`, `prs/reviewer-rule.ts:29` · rows fix-pr-fix (owed), fix-pr-review (settings), dec-pr-settings, fix-pr-stack (drafts)
- Must not migrate: Leases; revise requests; the lead; KI-3 empty presses

#### S7 `lander-ladder` · scarf · M · wave 2

Progress and the unblock ladder: every PR moves or asks once per reason; stall abort, retry ×3, give back; the last rung to the Home Tendy.

```rust
// rule: progress-ladder; property test: every PR moves or asks (KI-17)
```

- `scarves/lander (src/ladder/)` · depends on S6
- Adapters and fakes: Fake garden over S6's rules.
- Ports: `prs/progress.ts:99`, `prs/ladder.ts:47-56,282`, `B/lib/lanes/memory.ts:281` · rows fix-pr-fix (KI-17), dec-leads (watch)
- Must not migrate: The ladder's own question machinery

#### S8 `builder` · scarf · M · wave 1

The Builder agent scarf (Workers ported): its brief, the fixing skill, revise, push and squash, the ADR fix held for Push.

```rust
pub fn contribution() -> Contribution;   // agent scarf; skills: fixing
```

- `scarves/builder` · depends on C5, C9
- Adapters and fakes: Brief snapshot tests; fake garden for its tools.
- Ports: `stations/workers/station.ts:829`, `prs/briefs.ts:121` (`fixBrief`), `push.ts`, `squash.ts` · rows dec-workers, fix-pr-fix (fixing skill), fix-errands
- Must not migrate: Workers' `pantry`/`tunnels` switches; revise requests

#### S9 `reviewer` · scarf · M · wave 1

The Reviewer agent scarf: review, re-review, self-review once at open; land or hold with a reason; findings straight to the row's Builder.

```rust
pub fn contribution() -> Contribution;
```

- `scarves/reviewer` · depends on C5, C9
- Adapters and fakes: Brief snapshot tests.
- Ports: `prs/briefs.ts:189-224`, `B/lib/landing-judgment.ts`, `prs/ask-shape.ts`, `prs/held.tsx` · rows fix-pr-review
- Must not migrate: `HELD_EXPLANATION` shape-drawing instructions; claim and post mechanics in the brief

#### S10 `scout` · scarf · S · wave 1

The Scout agent scarf: read-only judgments that hand back (flaky or real, approval follow-ups, stray-comment triage).

```rust
pub fn contribution() -> Contribution;
```

- `scarves/scout` · depends on C5, C9
- Adapters and fakes: Brief snapshot tests.
- Ports: `prs/briefs.ts:91,103`, `prs/comment-triage.ts:41` · rows fix-pr-fix (judgments)
- Must not migrate: Cheap-model calls with no session

#### S11 `spec-writer` · scarf · S · wave 1

The Spec writer agent scarf.

```rust
pub fn contribution() -> Contribution;
```

- `scarves/spec-writer` · depends on C5, C9
- Adapters and fakes: Brief snapshot tests.
- Ports: `stations/backlog/station.ts:689` (briefs) · rows fix-backlog (Spec writer)

#### S12 `tickets` · scarf · M · wave 1

A garden's ticket source over Linear (the Linear adapter lives in this crate): the rows of the plan grid, due-date asks only on projects the user leads, flake and follow-up tickets as rows.

```rust
pub fn contribution() -> Contribution;   // tool tickets.rows; rule: due-date-ask
```

- `scarves/tickets` · depends on C5, C9
- Adapters and fakes: Recorded Linear fixtures over `World::http`.
- Ports: `stations/backlog/station.ts:689`, Backlog `io.ts` · rows fix-backlog
- Must not migrate: KI-B: reading Workers' roster file; KI-15

#### S13 `pantry-pool` · scarf · M · wave 1

Pantry's pool: stacks by schema digest and CLI version, golden volumes, preflight, disk floor, running cap, memory ask, generations, crash-safe records, failed cleanup, strays listed never stopped.

```rust
// code Tendy "pantry"; Supabase adapter inside the crate over World::processes
```

- `scarves/pantry (src/pool/)` · depends on C5, C9
- Adapters and fakes: Fake processes and files; a manual lane on the devbox.
- Ports: `stations/pantry/station.ts:89`, `pool.ts`, `lease-policy.ts:8-162` · rows dec-pantry
- Must not migrate: Legacy pool readers; pre-2.17 `inbucket`

#### S14 `pantry-leases` · scarf · M · wave 2

The `database` and `releaseDatabase` tools, lease rules, session-state subscription, `.env` written in the caller's checkout, the supabase shim and the `done` drift refusal.

```rust
// tools database, releaseDatabase; rules: release-on-end, pause-on-rest, drift-refusal
```

- `scarves/pantry (src/leases/)` · depends on S13
- Adapters and fakes: Fake garden over S13.
- Ports: `B/lib/pantry-protocol.ts:22`, `workers/database.ts`, `workers/supabase-shim.ts:7` · rows dec-pantry
- Must not migrate: The renew protocol and Workers' grace clock

#### S15 `tunnels` · scarf · S · wave 1

Tunnels on the Mac: `tunnel` and `closeTunnel` for agents, Brian's open, close and list; an agent's tunnel closes when it ends.

```rust
pub fn contribution() -> Contribution;
```

- `scarves/tunnels` · depends on C5, C9
- Adapters and fakes: Fake processes.
- Ports: `stations/tunnels/tend.station.ts:52`, `controller.ts:58` · rows dec-tunnels
- Must not migrate: The mailbox file and its ssh drain

#### S16 `safety-rules` · scarf · M · wave 1

Rule matching: classify over the shared rules file, repo narrowing that only tightens, a shell chain judged link by link, `denyAbsolute` first.

```rust
pub fn classify(call: &GatedCall, rules: &Rules, narrow: Option<&Rules>) -> Classified;
```

- `scarves/safety-gate (src/rules/)` · depends on C5
- Adapters and fakes: Table tests over today's rule fixtures.
- Ports: `stations/safety/rules.ts:76-165` · rows dec-safety

#### S17 `safety-gate` · scarf · M · wave 2

The Safety gate code Tendy: the order of checks, native-ask refusal, Brian chooses reviewers, off-hours Slack, the push log, one reviewer per session and its lifecycle, outage once, `by` on every verdict.

```rust
// code-only scarf; rule: check (answers the gate's judge event)
```

- `scarves/safety-gate (src/gate/)` · depends on S16, C9
- Adapters and fakes: Fake garden; fake reviewer through C9 `safety.verdict`.
- Ports: `stations/safety/station.ts:210-380`, `reviewer.ts`, `outage.ts` · rows dec-safety
- Must not migrate: The lease check; the lead's word; the 30-minute wait; the price ceiling

#### S18 `safety-reviewer` · scarf · S · wave 1

The Safety reviewer agent scarf: `verdict`, `askBrianSaid`, `brianSaid`; Brian's word cited by session id.

```rust
pub fn contribution() -> Contribution;
```

- `scarves/safety-reviewer` · depends on C5, C9
- Adapters and fakes: Brief snapshot tests; C9 contract `safety.verdict`.
- Ports: `stations/safety/brian-said.ts`, `reviewer.ts` · rows dec-safety
- Must not migrate: KI-14 (UPK-91): parsing a printed label back

#### S19 `upkeep` · scarf · M · wave 1

Upkeep as an ordinary garden's scarves: the keeper, the report watcher that files only live errors, landed fixes known installed.

```rust
pub fn contribution() -> Contribution;
```

- `scarves/upkeep` · depends on C5, C9
- Adapters and fakes: Fake garden; fixture reports.
- Ports: `stations/upkeep/station.ts:652` · rows dec-upkeep
- Must not migrate: KI-D: a health run past the grace

#### S20 `home` · scarf · M · wave 1

The Home Tendy's overseer tools and brief: grouped stall asks, station trouble, presses made for Brian (done only when the answer says so), cross-garden work, the last ladder rung, the stand-up and "stepped in" notes, raising an expired ask once.

```rust
pub fn contribution() -> Contribution;
```

- `scarves/home` · depends on C5, C9
- Adapters and fakes: Fake garden over many gardens.
- Ports: `prs/lead.ts:18-85`, `B/lib/lead.ts:30`, `B/lib/lead-watch.ts:108` · rows dec-leads, dec-answer-by
- Must not migrate: Leads per station

## Crate layout

```text
dioxus/
  Cargo.toml          members = ["crates/*", "adapters/*", "scarves/*", "xtask"]
  crates/             Tend core
    tend-wire  tend-world  tend-sdk                      contracts (wave 0)
    tend-programs  tend-terminal  tend-repo  tend-link   ports, fakes, contract suites (link also holds D10's actor)
    tend-view  tend-client  tend-app                     app
    tend-supervise  tend-line  tend-update  tend-attach  Tauri-free native crates
    tend-state  tend-serve  tend-runtime  tend-registry  tend-turns  tend-models
    tend-diagnostics  tend-budgets  tend-sessions  tend-transcript  tend-settings
    tend-templates  tend-worktrees  tend-machines  tend-phone  tend-search
    tend-admission  tend-gardens  tend-boards  tend-lifecycle  tend-monitors
    tend-tendies  tend-routing  tend-mail  tend-asks  tend-gate  tend-files
    tend-isolate  tend-comments  tend-boot             daemon modules
    tend-daemon  tend-cli                                binaries (R2 is tend-daemon)
  adapters/           pi  claude-code  codex  opencode  zellij  git  ssh-iap
  scarves/            hours  plan  github  pr-tools  lander  builder  reviewer  scout
                      spec-writer  tickets  pantry  tunnels  safety-gate  safety-reviewer
                      upkeep  home
    contracts/        cross-scarf tool schemas and examples (C9), data only
  xtask/              cargo xtask boundaries | scarf-diff | leaks
```

`cargo xtask boundaries` (C4) reads `cargo metadata` and fails when:

- a crate under `scarves/` has any path dependency other than `tend-sdk`;
- `tend-sdk` depends on anything but `tend-wire` and `tend-world`;
- a crate under `adapters/` depends on anything but its port crate and `tend-world`;
- anything but `tend-daemon` depends on a scarf or an adapter crate, or anything but `tend-app` depends on `tend-view`'s app-only parts;
- a core crate depends on `tend-app`.

`cargo xtask scarf-diff <base>` fails a change that touches `scarves/**` and `crates/**` together ("a scarf change needs no core change"). `cargo xtask leaks` fails core crates that name a scarf, a product or a workflow word (core boundary rule 6). Spikes stay their own workspaces.

## Composition roots

- **R1 app root** (`tend-app/src/main.rs, desktop.rs, mobile/main.rs`). Builds `World::real()`, the client (local socket through N1 on desktop, the sealed line on the phone), the template source (daemon, or C8's fixture until `templates.list` exists), and mounts the route that renders `Board`. The only place that picks fixture or daemon.
- **R2 daemon root** (`crates/tend-daemon/src/main.rs`). Builds `World::real()`, the `Pipe` adapters (local and ssh-iap), the four `Program` adapters, zellij, git, the state writer, the runtime, the registry from every `scarves/*` contribution, and registers every handler on the server. The only place that lists programs and scarves.

Production code never defaults to a real adapter; tests build the same modules with fakes. The CLI (D8) is its own small root over `tend-client`.

## Module brief template

Every agent starts from a brief in this shape and nothing else.

```text
Module: <id> <name> · core|scarf · <size> · wave <n>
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
Module: D15 worktrees · core · M · wave 2
Goal: every Tendy works in its own git worktree of one full clone per
  repository per machine, so branches are shared without fetches and nothing
  is ever a shallow clone.
You own: crates/tend-worktrees. You must not touch: any other crate,
  adapters/git (P6), tend-repo (C7), the daemon root.
Interface you build:
  pub struct Worktrees;
  impl Worktrees {
    pub fn new(repo: Arc<dyn Repo>, state: Writer, world: World) -> Self;
    pub async fn checkout(&self, owner: &SessionId, spec: CheckoutSpec) -> Result<Worktree, CheckoutRefusal>;
    pub async fn release(&self, owner: &SessionId) -> Released;   // Released::{Removed, HasUnpushed(Vec<CommitId>), NotHeld}
    pub fn held(&self) -> Vec<Holding>;
  }
  CheckoutRefusal::{BranchHeld { by: SessionId }, NotManaged(Remote), Repo(RepoFault)}
You may depend on: C3 world, C7 Repo port (FakeRepo), D1 state (holdings
  are recorded in the state document through its one writer), P6 git for
  one integrated lane.
Ports from TS: lib/workspace-checkout.ts:54, lib/clone-disposal.ts,
  clone-retention.ts, clone-services.ts, clone-transfer.ts,
  lib/managed-workspaces.ts, stations/upkeep/clones.ts ·
  Rows: rebuild-worktrees, rebuild-clones.
Do not migrate: shallow clones (--depth 1 --filter=blob:none); per-station
  sweeps after the fact (KI-24); the gitNotDirectory refusal; moving a lease
  "into its own clone" (it is now "add a worktree").
Done when:
  1. Two Tendies on one repository share one clone: one fetch, two
     worktrees, and a branch committed in one is visible in the other with
     no fetch.
  2. The same branch in a second worktree is refused with BranchHeld naming
     the holder.
  3. release removes the worktree and keeps the clone; held() no longer
     lists it. With unpushed commits it answers HasUnpushed and removes
     nothing (D22 lifecycle archives them; that is not this module's call).
  4. After a restart, holdings come back from the state document; a
     worktree with no owner record is removed and named in the result once.
  5. Every test above runs on FakeRepo with a manual clock; tests 1-3 also
     run once on P6 git against temp repositories.
Hand back: changed paths, decisions, open questions, tests run.
```

## App slices 0–16 mapped to modules

The board renderer still comes first: A4 is in wave 1 with the catalog, and every later region module adds a region to it, never a screen. Slice 10 is built as Rebuild 1 says (pages and comments), not as the slice text's drawing tools.

| Slice | Was | Now |
|---|---|---|
| 0 | Tokens and shell wiring | A1 `tokens`, A7 `shell-wiring`, C1 `wire-gen`, N1 `supervise` |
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
| 15 | Desktop shell | A6 `desktop-shell` |
| 16 | Phone runtime | N2 `line`, A22 `pairing`, A23 `phone` |

## Open forks

**F1. Port Workers, PRs and Pantry as stations first, or straight into scarf crates?** README (2026-10-27) says port them as they are, then turn them into scarves. Port-rebuild (2026-10-28) replaces station hosting with compiled scarf crates on the SDK, so a Rust station runtime would be built and then thrown away. *Recommend:* Straight into scarf crates, behaviour first: today's station tests become the scarves' characterization tests. No Rust station runtime.

**F2. When do the daemon and scarf tracks start?** README phases put the app (3) before the daemon (4) and scarves (5). This map lets all three run from wave 1. *Recommend:* Wave 0 and the app track start now. Daemon and scarf waves start after you review the SDK contract (C5) and the scarf contracts (C9), the one checkpoint. A wrong SDK costs every scarf.

**F3. Do the new wire shapes (gardens, templates, scarves, answers) also go into the TS daemon?** The build plan adds no daemon features; the app uses fixtures. The new shapes then exist only once the Rust daemon serves them. *Recommend:* No. The TS daemon stays as it is; the app renders the new regions from C2 fixtures until the Rust daemon serves them. The switch-over is when both are true.

**F4. How do scarves share tools when each depends only on tend-sdk?** Rules and tools in other scarves cannot be imported. *Recommend:* By tool id through `Cx::call`, the same route agents use, with the schema and examples in `scarves/contracts/` (C9) as the contract both sides test against.

**F5. Does the Rust daemon read today's state document at switch-over?** Blue-green handover passes state between daemons. The first handover is TS to Rust. *Recommend:* Yes: D1's ladder gets a rung that reads the current TS schema, so sessions, asks and mail survive the switch. Starting empty loses every resting conversation.

**F6. How many agents run at once?** Wave 1 has 43 modules that could all start together. *Recommend:* Cap concurrent builders (8 to 12 is a sane start) and start the critical path first: D1 state, D5 turns, A4 board, then the rest of the wave in DAG order.

**F7. What runs an agent's saved code in the isolate?** Today the isolate is a Bun child running agent JavaScript. "No Tend-authored JS" does not cover agent-authored code. *Recommend:* Keep a Bun child behind the `CodeRunner` port (D30), as the agent-program boundary. Revisit if a Rust host for agent code appears.

## Contradictions resolved here

1. Slice 10 and the §2 component map still plan pen, shapes, arrows and eraser through `board.patch` and a fitted SVG canvas. Rebuild 1 drops them: agents fill regions with pages, and the person comments. Modules A14 pages and A18 comments follow Rebuild 1.
2. gardens-build-plan.md holds budgets, Errands, the autonomy rail, the Safety checker, the PRs store port and the lead jobs "for Brian's ruling". port-rebuild.md has all of them decided (drop-budgets, fix-errands, dec-rail, dec-safety, dec-prs, dec-leads). The map follows port-rebuild.
3. README lists "core" as gone as a concept; port-rebuild.md defines the core boundary. The later ruling and your hard rules win: core is everything that is not a scarf, a tool or a rule.
4. Rebuild 2 puts "one lifecycle rule in the shared library"; your rule puts lifecycle in core. D22 lifecycle is core (mechanism, timings as garden settings with Home defaults). What counts as done (PR merged, ticket closed) is the scarves' rules, which call `end`.
5. pantry.md P6 moves setup carry to the devbox machine's config. fix-carried overrides it: Tend carries only its own state and never changes a program's setup. No module carries Pi's or Claude Code's setup.
6. safety.md §4 draws refusals in an Asks column; its decision 2 says never in Brian's asks. Slice 5 says "a permission-gate ask shows its command". Refusals are cards in the agent's chat (A10) and the Safety gate's log (A12). The person never answers a program's own approval ask; the gate does. An ask the Safety reviewer raises to Brian is an ordinary ask that shows the command (A9).
7. Slice 13 lists "archived agents (restore or delete)" with `sessions.archived/restore/delete`. rebuild-archive-page replaces it with lifecycle rules; A21 shows the storage line and the timings instead.
8. port-rebuild.md and the port docs cite stale slice numbers (⌘K as slice 7, Settings writes as slice 9 or 11). The build plan has ⌘K at 11 and Settings at 13. This map links rows to modules by name, not slice number.
9. README: a Tendy wears exactly one scarf. Build plan D4 and §2: the Home Tendy wears no scarf. The Home Tendy's tools sit in `scarves/home` (S20); D4 is read as "no scarf colour". Worth a one-word ruling.
10. safety.md §7 says "the daemon stays TypeScript (plan phase 4)". Stale: phase 4 is the Rust daemon. The gate (D28) and the hook (D8) port to Rust.
