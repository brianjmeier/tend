# Advocate: implement candidate 2 in full and a bounded slice of candidate 1

Read against `778123d`. Every claim below was checked in the code.

## Why these two

The `Host` seam has two full implementations: the daemon (`apps/daemon/src/runtime/index.ts:554-643`) and the fake garden (`packages/tend/src/testing/garden.ts:1026+`). The contract runs against both (`runtime/contract.test.ts:10`). Each piece of meaning written twice has drifted, or will. Both changes are plain TypeScript in `packages/tend`, a package the daemon already imports from (`runtime/index.ts:2-53`). Neither touches compose, the roster, the protocol or the app.

**Drift that already happened, and that the candidate list missed.** The daemon refuses `push` and `squash` for a supervisor or toolkit caller: `asTendy(tend.caller, noWorktree(tend.caller), …)` at `runtime/index.ts:626-627`, with the words at `:213`. The fake has no guard at all (`garden.ts:1251-1261`). It records the push and answers `pushed`. No contract test covers this, because `contract.ts` never says "no worktree of its own". This is the drift the candidate predicts, already shipped.

## Candidate 2: caller guards live once, in `openTend`

Guards that only `openTend` should apply but the adapters copy:
- Duplicated in both adapters: `takeRole` and `changeRole` (`runtime:584-585`, `garden:816`), `leaveResult` (`:586`, `:836`), `proposeName` (`:588`, `:846`), `stand` (`:589`, `:871`), `compact` (`:590`, `:862`), `repositories` and `chooseRepository` (`:572-574`, `:1068/1073`).
- Dead re-checks of guards `openTend` already applies:
  - `hand`/`takeBack`: `runtime:566-567` repeats `tend.ts:423`.
  - `trouble`: `runtime:593` and `garden:1119` repeat `tend.ts:498`.
  - `propose`: `runtime:614` and `garden:1200` repeat `tend.ts:512`.
  - `land`: `runtime:628` and `garden:1263` repeat `tend.ts:538`.
  - `give`: `runtime:639` repeats `tend.ts:542`.

**Shape.** Each verb that only a Tendy may ask takes the Tendy that `openTend` resolved, so an adapter cannot be written without the guard:

```ts
// packages/tend/src/tend.ts
takeRole(tend: Tend, by: TendyId, role: RoleId): Promise<Answer>
changeRole(tend: Tend, by: TendyId, tendy: TendyId, role: RoleId): Promise<Answer>
leaveResult / proposeName / stand / compact / repositories / chooseRepository /
push / squash / land / give / hand / takeBack / trouble / propose  // same: (tend, by: TendyId, …)

const asItsTendy = (otherwise: Answer, verb: (by: TendyId) => Promise<Answer>): Promise<Answer> =>
  caller.kind === "tendy" ? act(() => verb(caller.who.tendy)) : Promise.resolve(otherwise)
```

**What migrates.**
- `openTend`: about 16 verbs.
- Daemon host: each `asTendy(...)` wrapper becomes a direct call. `asTendy` at `runtime:211` stays only for the null-object reads (`threads`, `listeners`, `opensRole`, `worktree`).
- Fake: about 14 `if (who.kind !== "tendy")` lines go.
- `tests/by-hand/push-pr.ts:116-158`: two lines follow.

**Ripple, checked.**
- Nothing outside `openTend` calls these `host.*` verbs; I grepped `apps`, `packages`, `toolkits`, `roles` and `tests`.
- Toolkits and roles see `Tend`, never `Host`.
- The other test hosts are `Proxy` objects or zero-argument stubs (`tend.test.ts:64`, `toolkits/push/index.test.ts:19-25`, `tests/tracer/upkeep-backlog.test.ts:129`). A function with fewer parameters still type-checks, so these do not change.

**Order is kept.** Each guard goes exactly where the host call is today: after `spelled`, `resultRefusal` and the empty-keep check (`tend.ts:489-495`, `441-443`). A refusal therefore cannot change which words come first.

**The one visible change is push and squash in the fake.** The fake starts refusing a supervisor's push with the daemon's own words. That fixes the fake and leaves production unchanged. If a test depended on the old fake answer, that test was asserting something the daemon never does.

**New tests at the new interface.**
- One table in `tend.test.ts`: every Tendy-only verb, crossed with supervisor, toolkit and person callers, against a `Proxy` host that throws if it is reached. It proves the refusal and that the host is never reached. Today each guard can be checked only through one adapter.
- One contract case, "a supervisor's push is refused". It runs on both adapters.

**Rules.**
- FD-R426 (whose thing something is stays in the tool): the cases and words keep their meaning and move up one layer.
- "When another module lacks what you need, change that module": this change does that.

Size: about 150-220 lines.

## Candidate 1, bounded: one tool run, not the whole pipeline

The whole `callThrough` is the wrong first step:
- Admit has different signatures in the two adapters (`runtime:338` against `garden:1028`).
- The closest-match lists differ: role tools against all calls (`:345`, `:1033`).
- The gate is different: Safety `judge` with `pending` against supervisors alone.
- Recording differs: `recentCalls` filtered by roster (`:377`) against always (`:1003`).

Unifying those would change fake behaviour. What is identical in meaning is the run step, which is where commit `815ed20` had to repair the deadline words:
- `runTool` at `runtime:294-330` and `runToolOutcome` at `tend.ts:559-579` both run `validateToolInput`, catch `InputShapeRefused`, race `TOOL_DEADLINE_MS` and turn a throw into `unreachable`.
- `toolFor`, `Found` and `foundIn` are copied verbatim: `runtime:172-174, 243-249` and `garden:346-348, 575-580`.

**Shape**, in a new file `packages/tend/src/run.ts`:

```ts
export type RunWatch = {
  readonly signal: AbortSignal
  readonly span: <A>(name: string, work: () => A) => A        // Diagnostics["held"]
  readonly report: (words: string, error: unknown) => void
}
export const UNWATCHED: RunWatch                               // never aborts, no span, reports nowhere
export const settleTool = (on: Opening, call: CallName, tool: Tool, input: Json, watch: RunWatch): Promise<Settled>
export const heldToolFor = (entry: RosterEntry | null, holds: Holding, call: CallName,
  unheld: (call: CallName) => Tool | null, hand: (h: Handed, holder: TendyId) => Opening): ToolFound | null
```

**What migrates.**
- The daemon's three `runTool` callers (`:352, :361, :492`) pass `{ signal, span: held, report }`.
- `runToolOutcome` becomes `settleTool(…, UNWATCHED)`. The public `runTool` keeps its signature, so toolkit tests and `push-pr.ts` do not move.
- `cancelled` (`runtime:207`) moves with `settleTool`.

**Deleted:** about 45 duplicated lines across both adapters.

**New tests.** Cancel, deadline-with-report and crash-not-reported-after-abort can be tested on one plain function with a manual clock. Today they need the full runtime bench (`call.test.ts`).

**Risk.** The daemon starts the tool one microtask later (`Promise.resolve().then`) than the SDK does (async IIFE). Use the daemon's form and let `bun run test` show whether anything depended on the difference. If it did, use the IIFE form for both.

Size: about 120-160 lines. The two candidates together come to roughly 300-380 lines, well under 800.

## Why not the others now

- **5** (memoised roster) is the larger performance win, but a stale read within a pulse is a correctness bug. Classifying each site as `here` or `shown` is a fix that changes behaviour (see `standing`, flagged in the candidate list). It needs its own review.
- **3 and 4** move 400-500 lines inside the 2,456-line closure. The 6,654-line `tendies/index.test.ts` harness, which depends on the shape of `openTendies`, is their only safety net. That is too much for one autonomous landing.
- **6**: AGENTS.md says "Effect lives … where concurrency … is real", and a serial chain is concurrency, so whether it is built on Effect or plain TypeScript is Brian's call. The four verbatim copies of `serial` (`palette/index.ts:29`, `gives:53`, `attached:86`, `asks:352`) are cheap to fold once he rules.
- **7** changes the wire, and the render-layer plan is reshaping the composer.

## Checks

The implementer runs these before and after:
- `bun run check-types`
- `bun run check-deps`
- `bun run check-tree`
- `bun run test`

No dependencies are added. `packages/tend` still imports nothing from `apps/`.
