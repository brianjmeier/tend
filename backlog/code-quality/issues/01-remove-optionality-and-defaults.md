# CQ-01 — Audit and remove unnecessary optionality and default values

ID: CQ-01
Status: ready-for-agent
Type: refactor
Priority: alpha
Created: 2026-10-01
Blocked by: none (land after tend#455 to cover its actions)

## Problem

Brian (2026-10-01): "Every input is optional — that is a really bad practice. We
should avoid optionality as much as possible because it causes these runtime
uncertainties … audit all unnecessary optionality or even remove it completely
together with default values, those are worse."

Found while auditing ⌘K on tend#455: Workers' `archive` had every input field
optional (`workerId`, `sessionId`, `slot`), so ⌘K ran it with `{}`; Workers'
`cleanupClones` with `{}` sweeps every removed Worker's clone. Optional fields and
default values let callers — the person through ⌘K, an agent through a tool —
invoke an action with nothing and get behaviour nobody chose.

## Outcome and acceptance

- An inventory of optional fields and default values across action inputs,
  station state shapes, SDK/handle inputs, protocol types and function
  parameters (packages/, apps/, examples/), each classed as: needed (a true
  absence with meaning, modelled explicitly), replaceable by a required field,
  or replaceable by a discriminated union (alternatives such as
  `workerId | sessionId | slot`).
- Remove the unnecessary ones; replace default parameter values and `??`
  fallbacks on inputs with explicit values or null objects. Behaviour changes
  that follow are listed for Brian.
- A gate (lint or test) that refuses a new action input whose fields are all
  optional, and flags new default parameter values in station code.
- Tests first; no behaviour change except where the inventory says so.

## Comments

2026-10-03 — G2 continuation, local source checkpoint `fa6b4d403` from the
isolated QA base `10217e7b3`. **CQ-01 remains incomplete.** Required choices now
replace these additional silent defaults:

| Owner | Completed choice | Checkpoint |
| --- | --- | --- |
| Kit HourRail | `firstHourAt` is required; aligned callers name `bounds.start`; Day retains its zone-derived anchor. | `673673ad0` |
| Delivery workflow/coordinator state and station owners | `DeliveryFiles` is required, including the exact generated acceptance constructors/readers. | `4e75729ca` |
| Worker/PR authority | Profile Workers namespace, archive requester and PR fix/push caller are explicit. Backlog cleanup retains its existing trusted owner-service policy; its person-policy value is not authenticated user intent. | `de6910c11` |
| Day private roots | Report, apply and double roots require the resolved namespace; `team-day` remains distinct from `day`. | `38cfaebf9` |
| Monitor admission | Deadline and notification policy are required; missing choices refuse without storing a monitor. Both action and runner use the real compiler, not an optional owned-code override. | `2265f79ba` |
| Database admission | Mode is required and missing/unknown values refuse before Pantry; adapters, report sink and wait policy are required owner inputs. | `ddf12c370` |
| Completion ownership | Clock/wait/process/environment are required; supplied native process facts govern the unchanged platform predicate. LSP absence remains meaningful absence. | `fa6b4d403` |

Behavior changes are the intended refusal of omitted monitor deadline/notify
and database mode. Accepted launch choices, native unknown/not-offered facts,
wire/persisted inheritance and absent capabilities were not blanket-required.

The untracked `tooling/check-clock.ts` and its six passing behavioral tests
remain a **draft**, excluded from source commits and not wired into
`check-deps`. There is no approved allowance manifest. Read-only inventory at
this checkpoint finds **180 authored parameter defaults in 95 files** and
**13 all-optional input candidates in eight files**. These are detection
counts requiring classification, not approved debts.
The input paths are `brian/lib/delegation-inputs.ts` (2),
`brian/lib/recovery-actions.ts` (1), `brian/stations/backlog/action-inputs.ts`
(1), `brian/stations/day/action-inputs.ts` (5),
`brian/stations/workers/action-inputs.ts` (1),
`brian/stations/workers/station.ts` (1), `delivery-workflow/station.ts` (1),
and `station-builder/tend.station.ts` (1), all under `examples/stations/`.
Read filters, authenticated-parent scope and named-versus-created destinations
need individual classification; they are not silently approved mutations.

Remaining constructor/implementation questions include `ProfileWorkersOptions`
reader/service overrides and `workspaceTypeScript` availability probing,
`DaySeams` reader fallbacks, reviewer repository/station defaults, BoardCanvas
capability/instrumentation bags, and pure recursion/formatting seeds versus
caller choices. Draft gate checks miss transitive input aliases, imported clock
aliases, destructured timer aliases and optional IO properties; a named
`startsAt` constant is currently falsely counted as an absolute date. These
prevent gate/whole-audit closure even though source checkpoint tests pass.
Exact path/line findings and default owner/parameter/value rows remain in the
G2 worktree's `.cache/g2/{owned-clock-findings-final,station-default-sites-final}.json`.
No blanket allowances or new broad rewrite followed the coordinator's build
freeze. Verification and the remaining IO/test inventory are recorded under
CQ-02 and REL-16.

2026-10-03 — Daemon/CLI private-dependency phase, local only, parked for the
required release unblock. Four owner slices were characterized first and kept
behavioral assertions stable:

| Owner | Classification and change | Local checkpoints |
| --- | --- | --- |
| `runtime/liveness.ts` | Replaceable: implicit `now`/optional reaper bags and default `heard`/`expire` instants. Callers now pass instants and choose `{kind:"caller"}` or `{kind:"timer",clock,onExpired}`; periodic sweeps require `again`. Missing ledger entries remain genuine absence. | `e988f1daa`, `c42ac4806` |
| `phone/device-sessions.ts` | Replaceable: optional `now`/`timers`/`random` silently selected real IO. Requires `OwnerClock` and `RandomBytes`; proof, audience and cookie compatibility is unchanged. | `bbb227fea`, `f24df8f97` |
| `phone/relay-url.ts` | Replaceable: the environment parameter defaulted to `process.env`. It is required at roots. Needed: absent/blank override inherits the stored relay, and absent/blank stored choice keeps the product relay; those defaults remain deliberately. | `e1e21bf87`, `4e72bc4a4` |
| `state/state-writer.ts` | Replaceable: optional migration/quarantine `now` silently selected the wall clock. It is required; all owned test callers use controlled clocks. Stored version ladders, decoder compatibility and migration results remain unchanged. | `c8e8a2d54` |

Types, dependencies and runtime ownership pass. The full daemon/CLI plus
mandatory changed-caller suites report **3,747 pass, 96 guarded Linux/tool
contract skips, zero failures**, 25,161 assertions, 189 files, 339.50 seconds
(`.cache/cq02-daemon/writer-full.log` in the IO worktree). This is not completion
of the area's optionality inventory or of CQ-02: 52 grouped ambient IO/default
sites remain, listed under CQ-02. No remote writes, new branch, installation,
power change or live-state access was used. Active launch-preview/policy owners
and accepted-account forwarding remain with the New worker owner; this pass
only changed mandatory bootstrap environment/clock wiring, not their behavior.

2026-10-01 — Filed from Brian's ruling during the DAY-05 review.

2026-10-03 — Shared packages (`kit`, `renderer`, `protocol`, `boards`, `tend`): published module slices through `f34c84798` require clocks/ids for sidebar, palette, device credentials, crumbs, board comments, composer usage, ask follow-through, authored view runtime, browser popups, React roots and program polling. The root-provider change found and fixed the SSR toast gate's missing provider; the real Chromium gate now passes. A two-shape/real-patch test exposed 24-bit minted-ID truncation; the full identity is retained. A real opaque-frame gate proves the authored view's shell minute advances without losing a draft or parent isolation. Remaining local-only slices `15341f5f2`, `18db9983d`, `670ece40e`, `c80dae516`, `4d171b180` share the one kit ID owner with authored views, require phone/presence IO, remove the test-only SessionSurface clock override and require the board name. None is published after the external-write denial.

Classification: required inputs replaced silent IO/defaults at the owners above. Optional `view`/presentation data, absent sessions/boards, wire fields accepted from older app/daemon builds, and optional navigation/drawing capabilities have meaningful absence or compatibility semantics; they were not blanket-rewritten. The ticket-wide action-input and station-default gate and the remaining app/SDK default sweep belong to other slices and remain open. `AgentSettings` consumes the daemon's resolved launch-preview union (local-only `93052eb3e`) rather than treating catalog order as a native default; raw overrides still go to writes. The actual New worker policy/admission path is a separate local dependency; preview display alone was not counted as proof of launch.

Verification at local candidate `93052eb3e` (published package head `f34c84798`): frozen-lockfile install checked unchanged; `bun run check-types`, `bun run check-deps`, and `CLAUDECODE= /opt/homebrew/bin/bun test packages` pass (**3,737 pass, 18 todo, 0 fail**, 237 files). The 18 todos are explicit drawing-scorecard targets: BD-27 label placement (1), BD-38 rank (1), BD-29 orthogonal routing (11), BD-33 phone Fit legibility (5); the scorecard asserts they remain unmet. `CLAUDECODE= /opt/homebrew/bin/bun test ./packages/kit/src/toast-wrap.gate.ts ./packages/renderer/src/stations/isolated-view-clock.gate.ts` passes **12** real-Chromium cases. The earlier full examples/mobile/phone and walking-skeleton slice passed 3,452 tests with 5 justified skips: 1 unsupported-platform negative test on supported Darwin, 3 read-only Linear smoke tests and 1 external-write Linear smoke test behind `BACKLOG_SMOKE`. No live configuration or installed app was touched.
