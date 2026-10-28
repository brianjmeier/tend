# Fallback, modelled once

Design round, 2026-10-28. Read against `origin/main` (`ee8b24b9`). Line numbers
are from that tree. Nothing here edits source.

## Changes after review

- **B1** A Pi 429 is split in the transport: LiteLLM's budget 429 →
  `limit { window: "budget" }` (the only window the daily schedule applies
  to); any other 429 → a short hold or probe; 401/expired → `signed-out`.
  A budget 429 within a grace window after a scheduled reset is a short
  hold, not the next day's mark.
- **B2** Spawn resolves at the boundary: a program with no credential takes
  the station's ladder's first rung on that program; no program resolves
  from the station's ladder, not `AgentPolicyRecord.default`. The fence
  checks the resolved route. Test: "a PRs spawn naming pi lands on tend-prs".
- **B3** A pin is `home = a named ladder` (recommended default; assumption
  pending Brian). A pinned conversation walks only that ladder, so a
  US-only pin never reaches Claude Code.
- **B4** Pinning is an explicit verb, `sessions.pin` / `sessions.unpin`,
  never a side effect of `sessions.configure`; model/effort changes never
  pin; who may pin is station action access.
- **S5–S11** Per-credential move queue (concurrency 2); provider dimension
  on the fence; `onRefusal` credential rule; schedule declared as
  `00:00 UTC`, rendered in the person's zone, `Clock.zone()` dropped,
  times are ms numbers / ISO strings; reported reset wins over the declared
  rule; migration rungs named; carry stays in the adapter; host is the only
  ledger writer; `Reason` is a tagged union; `delegationOf` named as a leaf
  that stays.
- **Nits** `held` and `by-hand` availability kinds dropped; no `litellm-key
  show` verification; ADR Decision items cited by number; the "flat 5h"
  claim corrected (the local policy has a probe).

## 1. The problem in one paragraph

Tend has one fallback *ladder* (per machine, Settings › Agents) but at least
nine mechanisms that each decide "this agent cannot continue, run it
elsewhere / bring it back" (appendix A). They disagree on three things:
**what a credential is** (Pi's "account" is inferred from the model's
provider, so two LiteLLM keys are one key and a Pi 429 on PRs marks Workers'
rung spent too), **when a rung is available again** (one overwrite-only mark
per account, so a weekly limit is lost under a five-hour one; a Pi 429 is a
five-hour guess unless a probe watches the account; return only to the
*first* rung left, never to a higher one that freed first), and **who may be
moved where** (a global ladder filtered only by "program offered + price",
so nothing stops PRs landing on Claude Code). Brian's two setups cannot be
written in today's model at all.

## 2. The concept

One deep module, **`agent-routing`** (`apps/daemon/src/conversations/agent-routing.ts`,
pure, no I/O, the successor of `agent-policy.ts`'s `nextFallback`/`returnDueAt`
and of the walk now spread across `conversation-host.ts`). It owns five words.

**Route** — what a conversation runs on: `{ program, credential, model?, effort? }`.
Today's `AgentChoice` (`packages/tend/src/handle.ts:382`) with `account`
renamed; required once resolved (below), optional on the wire.

**Credential** — the thing a limit is counted against, named by the person,
never holding a secret. Declared once in `packages/tend/src/program-accounts.ts`
(today home-dir accounts for Claude Code and Codex only, `:39-61`;
`accountsOf("pi")` throws, `agent-accounts.ts:94`):

| kind | program | how it reaches the program | examples |
|---|---|---|---|
| `home` | claude-code, codex | `CLAUDE_CONFIG_DIR` / `CODEX_HOME` overlay (exists) | `work`, `personal` |
| `tag` | pi | env `LITELLM_KEY_TAG=<name>`; Pi resolves it through `litellm-key` on the machine | `tend-prs`, `tend-base`, `tend-backup` |
| `own` | any | nothing overlaid; the program's own sign-in | Pi on the ChatGPT plan |

Tend trusts the name; a wrong tag fails at launch like a wrong model. The
provider is part of the *model*, not the credential; `ledgerAccountOf`
(`agent-policy.ts:35`) is deleted.

**Window** — one named budget on a credential. The ledger
(`accounts-v1.json`, `agent-accounts.ts:333`) stores **one mark per
(credential, window)**, never one per credential. Each mark answers
"available again when" itself; the credential's declared rule fills in only
for a mark the provider gave no reset for (S9):

```ts
type Mark = { credential: Credential; window: string; resetsAt: string | null; markedAt: string }
type Availability =                                      // declared on the credential
  | { kind: "scheduled"; window: string; at: "HH:MM"; zone: string }   // tend-* tags: budget, 00:00 UTC
  | { kind: "probed"; everyMinutes: number }                          // free when a tiny turn answers
  | { kind: "signed-in" }                                             // free when a sign-in lands
```

`freeAt(credential, ledger, nowMs): number | null` is the max over the
credential's marks of: the mark's own `resetsAt`; else the next occurrence
of the declared schedule after `markedAt` (computed with the `Intl`
pattern of `examples/stations/brian/lib/working-hours.ts:32-39`, in the
credential's zone); else `null` (probe or sign-in decides). It replaces
`returnDueAt`, `armHeldWake`'s min-of-untils and `exhaustedUntilOf`. A
"hold" is a `Decision`, not an availability kind.

Brian's "21:00 Buenos Aires" is LiteLLM's `00:00 UTC` budget reset; the
credential declares `{ at: "00:00", zone: "UTC" }` and the lane renders it
in the person's zone ("free again at 21:00").

**Reason to leave** — a tagged union, emitted by transports, and what each
implies:

```ts
type Reason =
  | { kind: "limit"; window: string; resetsAt?: string }   // Claude Code rate_limit_event per window; LiteLLM budget 429 → window "budget"
  | { kind: "rate-limited" }                               // any other 429: minutes, probe or short hold
  | { kind: "refusal"; reason: "content_filter" }
  | { kind: "signed-out" }
```

| reason | source | return |
|---|---|---|
| `limit` | `claude-code-transport.ts:1048`; Pi settle whose 429 body says `ExceededBudget` / `Budget has been exceeded` (new split of `ACCOUNT_REFUSED`, `pi-transport.ts:912`) | when that window's mark clears: reported `resetsAt`, else the credential's schedule |
| `rate-limited` | any other Pi 429 | a short hold (`RATE_LIMIT_HOLD_MS`, minutes) or the credential's probe; never the schedule |
| `refusal` | both transports (R-268) | on the person's next prompt, to the route that refused |
| `signed-out` | Pi 401 / "token has expired"; Claude Code signed out | when the credential signs in |

**Grace (B1).** A budget `limit` marked within `RESET_GRACE_MS` (say 10
min) after the credential's last scheduled reset means the reset is not yet
effective: it is treated as `rate-limited` (short hold), not as the next
day's mark.

A hand move is not a reason: it is a **pin** (below).

**Ladder** — ordered routes for a scope, plus the rules that walk them
(today's `FallbackRules`, unchanged). Ladders are configuration, named, and
assigned to stations in one record:

```ts
type AgentPolicyRecord = {
  default?: AgentChoice
  ladders: Record<string, { rungs: Route[]; rules: FallbackRules; onRefusal?: Route; stations: string[] }>
  ...
}
```

One source (the hosting daemon's document, `agents.configure`, Settings ›
Agents), which keeps Decision 4's "one place" while allowing two ladders. A
station named by no ladder has no fallback. Station code names no ladder
(this is not the withdrawn station-`fallback` section). `onRefusal` (S7)
inherits the current credential only when it names the same program;
otherwise it must name one, and admission refuses a ladder whose
`onRefusal` on another program names none.

**Fence** — what a station may run on, in trusted station code, because it
is a workflow invariant, not a preference (S6):

```ts
type Fence = { programs: string[]; credentials?: Record<string, ("home" | "tag" | "own")[]>; providers?: { deny?: string[] } }
defineStation({ agents: { programs: ["pi"], credentials: { pi: ["tag"] } } })                       // PRs: automation never on Claude Code
defineStation({ agents: { programs: ["claude-code", "pi"], providers: { deny: ["litellm"] } } })    // Upkeep: never LiteLLM (today upkeep/memory.ts:25 isLiteLLM)
```

"Always tend-prs" is configuration — the one-rung ladder — not fence. The
fence is checked at ladder write (admission refuses a ladder assigned to a
station it crosses), at every walk, at spawn and at a pin. It generalises
`isRungOffered` (`conversation-host.ts:1017`); the `models` price gate
(`model-limits.ts`) stays as the fence's second half.

**Resolution at the boundary (B2).** Today PRs spawns Pi with no
credential (`prs/station.ts:166` lock keeper; `worker-launch.ts:431`
through `createProfileWorkers`), and would be refused by the fence or by
`accountsOf`. So a spawn is resolved once, where it lands:

- program named, credential not: the credential of the station's ladder's
  first rung on that program (`own` when the station has no ladder);
- program not named: the station's ladder's first rung — never
  `AgentPolicyRecord.default` for a station a ladder names;
- then the fence checks the resolved route; a crossing spawn is refused with
  the station's name.

Test: **"a PRs spawn naming pi lands on tend-prs"**.

### The interface

```ts
type Standing = { route: Route; home: Home; stationId: string }
type Home = { kind: "ladder"; ladder: string }   // the station's assignment, or a pin's named ladder

type Decision =
  | { kind: "stay" }
  | { kind: "move"; to: Route; why: Reason | { kind: "freed"; credential: Credential } }
  | { kind: "hold"; until: number | null }       // nothing free; wake at `until` (ms) or on a probe/sign-in

decide(input: { standing: Standing; event: Reason | { kind: "wake" } | { kind: "idle" }; ladders: Ladders;
                fence: Fence; ledger: Ledger; nowMs: number }): Decision
freeAt(credential: Credential, ledger: Ledger, nowMs: number): number | null
markLeft(credential: Credential, reason: Reason, nowMs: number, availability: Availability | undefined): Mark | null
allowed(fence: Fence, route: Route): string | undefined   // a refusal, or nothing
```

Pure; `nowMs` comes from the daemon's injected `Clock.now()`. `markLeft`
*returns* the mark; the host is the only ledger writer (S11). How the move
carries the conversation (handoff, handoff-then-prompt, prompt-only) is the
adapter's, derived as `handOffOnLimit` does today from the reason and the
rules — the pure module never names it.

### The walk, stated once

1. **Home.** Every conversation has a home ladder: the one assigned to its
   station, or the one its pin names. Rank is the route's index on the home
   ladder.
2. **Leave.** On a `Reason`, the host commits `markLeft`, then `decide`
   moves to the *first free rung* of the home ladder the fence allows,
   skipping the current one; none free → `hold` until `min(freeAt)` of the
   rungs, `null` when only a probe/sign-in can tell.
3. **Move up.** Whenever a route ranked above the current one becomes free
   (a mark's `resetsAt` passes, a schedule ticks, a probe answers, a
   sign-in lands), the conversation moves to the **best free rung** of its
   home ladder, never merely to the one it left. This replaces
   `returnWhenDue`'s "first origin only" and absorbs `wakeHeld`'s pick.
4. **When.** Between turns only: at the settle that ends a turn, or at the
   wake of a held/released conversation. One try per (credential, window,
   reset); a failed return backs off as today.
5. **Herd (S5).** At a reset many conversations free at once; the host
   releases moves through one queue per credential with concurrency 2, so
   a reset not yet effective (grace) is seen on the first two, not on fifty.
6. **Pin (B3, B4).** `sessions.pin { id, ladder }` sets `home` to a named
   ladder; `sessions.unpin` restores the station's. A pinned conversation
   walks *only* its ladder (steps 2–3), so a pin to `us-only` (tend-base →
   tend-backup) never reaches Claude Code. Model and effort changes, and
   `sessions.configure` (no caller identity; `session-host.ts:2185`,
   `RelaunchOptions` has no `by`), never pin. Who may pin is station action
   access: the person always; an agent only through a station action Brian
   enables. *Assumption pending Brian:* pin names a ladder (recommended);
   the alternative "pin names one route and holds" is a one-rung ladder.
   This reverses Decision 4's "the ladder governs, not the touch".
7. **Refusal.** Moves to the home ladder's `onRefusal` (credential rule
   above); returns on the next prompt. Unchanged otherwise.

### Where the seam is

`agent-routing.ts` **decides** (pure). `conversation-host.ts` **adapts**:
commits marks, turns a `Decision` into `relaunch` + the handoff strategy,
arms one timer per held/moved conversation at `freeAt`, runs the
per-credential queue. Transports **observe** and emit typed reasons.
Stations **fence**; the person **configures** ladders and pins; neither
resolves anything. The renderer **renders** ladders, "free again at 21:00",
and the lane's pin. Tend core never learns what `tend-prs` is for.

`delegationOf` (`upkeep/station.ts:72`) is a leaf conditional that stays:
it says which credential Upkeep's own picks spawn with, inside Upkeep.

Deletion test: delete `agent-routing.ts` and the walk reappears in the host
(six places today) and in Upkeep's start ladder. Keep it.

## 3. Brian's two setups

Credentials (Settings › Agents › Accounts; names only):

```jsonc
"credentials": {
  "claude-code": { "work": { "kind": "home" }, "personal": { "kind": "home" } },
  "pi": {
    "tend-prs":    { "kind": "tag", "availability": { "kind": "scheduled", "window": "budget", "at": "00:00", "zone": "UTC" } },
    "tend-base":   { "kind": "tag", "availability": { "kind": "scheduled", "window": "budget", "at": "00:00", "zone": "UTC" } },
    "tend-backup": { "kind": "tag", "availability": { "kind": "scheduled", "window": "budget", "at": "00:00", "zone": "UTC" } }
  }
}
```

`examples/stations/brian/agent-policy.json`, dev-brian entry:

```jsonc
"ladders": {
  "workers": {
    "stations": ["workers", "backlog"],
    "rungs": [
      { "program": "claude-code", "credential": "work",     "model": { "modelId": "claude-opus-5-5" }, "effort": "medium" },
      { "program": "claude-code", "credential": "personal", "model": { "modelId": "claude-opus-5-5" }, "effort": "medium" },
      { "program": "pi", "credential": "tend-base",   "model": { "provider": "litellm", "modelId": "anthropic/us/claude-opus-5-5" }, "effort": "medium" },
      { "program": "pi", "credential": "tend-backup", "model": { "provider": "litellm", "modelId": "anthropic/us/claude-opus-5-5" }, "effort": "medium" }
    ],
    "rules": { "onWarning": "stay", "compactFromPercent": 20, "returnOnReset": true, "probes": [] },
    "onRefusal": { "program": "pi", "credential": "tend-base", "model": { "provider": "litellm", "modelId": "modal/us/kimi-k3" } }
  },
  "us-only": {
    "stations": [],
    "rungs": [
      { "program": "pi", "credential": "tend-base",   "model": { "provider": "litellm", "modelId": "anthropic/us/claude-opus-5-5" }, "effort": "medium" },
      { "program": "pi", "credential": "tend-backup", "model": { "provider": "litellm", "modelId": "anthropic/us/claude-opus-5-5" }, "effort": "medium" }
    ],
    "rules": { "onWarning": "stay", "compactFromPercent": 20, "returnOnReset": true, "probes": [] },
    "onRefusal": { "program": "pi", "model": { "provider": "litellm", "modelId": "modal/us/kimi-k3" } }
  },
  "prs": {
    "stations": ["prs"],
    "rungs": [
      { "program": "pi", "credential": "tend-prs", "model": { "provider": "litellm", "modelId": "anthropic/us/claude-opus-5-5" }, "effort": "medium" }
    ],
    "rules": { "onWarning": "stay", "compactFromPercent": 20, "returnOnReset": true, "probes": [] },
    "onRefusal": { "program": "pi", "model": { "provider": "litellm", "modelId": "modal/us/kimi-k3" } }
  }
}
```

PRs' fence: `agents: { programs: ["pi"], credentials: { pi: ["tag"] } }`.
On a budget 429 PRs **holds** until 00:00 UTC — no other rung, and the
fence forbids Claude Code. The lock keeper and PRs workers keep spawning
`program: "pi"` and land on `tend-prs` by resolution. `prs/briefs.ts:23`
(self-review delegates simplification to "claude-code") changes to Pi.

Sensitive code: the person presses Pin → `us-only` on the lane. The
conversation moves to tend-base, drops to tend-backup on a budget 429,
comes back to tend-base at the reset, and never climbs to Claude Code
until unpinned.

### Timeline, one Workers conversation (shown in BA time; marks in UTC)

| moment | event | sits on | why |
|---|---|---|---|
| 09:00 | starts | work | rank 1, free |
| 11:30 | `five_hour rejected, resetsAt 16:30` on work | personal | mark `work/five_hour → 16:30` (reported); first free rung |
| 13:00 | `seven_day rejected, resetsAt Mon 02:00` on personal | tend-base | mark `personal/seven_day → Mon`; work still marked |
| 15:10 | Pi settles with budget 429 on tend-base | tend-backup | mark `tend-base/budget`, no reported reset → schedule → 21:00 BA (00:00 UTC) |
| 16:30 | `work/five_hour` clears | work | a higher rung freed; moves at the next idle to the best free rung |
| 16:30 → | had `work` also a `seven_day` mark | stays | free needs every window clear; `freeAt(work)` = max of marks |
| 21:00 | `tend-base/budget` clears | (unchanged) | base is free but ranks below where it sits |
| 21:03 | a conversation still on tend-backup tries base, gets budget 429 | tend-backup, short hold | within grace: `rate-limited`, not a mark until tomorrow |
| Mon 02:00 | `personal/seven_day` clears | (unchanged) | ranks below |

Pinned to `us-only` at 14:00: 15:10 → tend-backup, 21:00 → tend-base,
never `work` at 16:30.

### Timeline, one PRs conversation on tend-prs

| moment | event | sits on | why |
|---|---|---|---|
| 10:00 | spawn `program: "pi"` | tend-prs | resolved from the prs ladder |
| 14:20 | budget 429 | **held**, `until 21:00` | no free rung inside the fence; failed prompt kept |
| 21:00 | schedule ticks | tend-prs | wake → best free = own route; the held prompt is sent again (queued per credential, 2 at a time) |
| any | 429 that is not a budget 429 | held, minutes | `rate-limited`; never the schedule |
| any | content_filter | Kimi on tend-prs | `onRefusal` on the same program inherits the credential; back on the next prompt |

## 4. Alternatives rejected

**A proxy pooling Claude accounts (CLIProxyAPI or similar).** Puts a
secret-holding, account-rotating process in the path (Tend holds no key
values; rotation is a worse terms-of-service posture than one account at a
time); limits become invisible, so nothing can say "free again at 16:30"
or return to the better account; a weekly window spent on one account
silently halves the pool; it covers neither Pi tags, refusals, sign-outs
nor pins, so the other mechanisms stay.

**One global ladder with a station filter (today, extended).** `tend-prs`
is not a subset of Workers' ladder, so the global ladder would list every
station's rungs and every station would fence the others' out — one
positive written as N negations — and the ledger key stays shared. The
filter cannot say "hold rather than cross".

**Per-station ladder in station code.** Tried and withdrawn (Decision 4) as
a second source. Still wrong: key tags are the person's configuration (per
machine, swapped with keys) and a ladder in code cannot be edited in
Settings. The fence, which does not change with keys, is what belongs in
code.

**Let the program do it (Pi's model-profile chain, LiteLLM router
fallbacks).** Cannot cross programs, invisible to lane and ledger, and
LiteLLM cannot fall back across *keys* — the key is the caller's.

## 5. Migration

Collapses into `agent-routing`: `nextFallback`, `returnDueAt`,
`exhaustedUntilOf`, `UNMEASURED_HOLD_MS`, `windowLengthOf`, `probeOf`
(`agent-policy.ts:189-268`); `moveOnLimit`, `returnWhenDue`, `armReturn`,
`armReleasedReturn`/`reviveReleasedHome`, `armHeldWake`/`wakeHeld`,
`fallbackFromAfterWake`, `candidatesOf`, `isRungOffered`
(`conversation-host.ts`); `fallbackFrom` (→ `home`); Upkeep's
`delegateOnLadder` second rung. Stays, as adapters: handoff strategies,
transports' typed events, the price gate, `agent-probes.ts`, Safety's
`SAFETY_MODELS.defaults` (admission within a price cap, picks at launch,
never moves — its README says so).

ADR: amend `docs/adr/2026-09-30-agent-policy.md` Decision 4 (ladders named
and assigned; best free rung; the pin replaces "the ladder governs, not the
touch") and Decision 7 (credential kinds; Pi tags; one mark per window);
new ADR `agent-routing-and-credentials.md` holding §2's vocabulary.

Slices (each one Upkeep case):

1. **Credentials and windows** (install). `program-accounts.ts` gains
   `kind: "home" | "tag"` and a Pi entry `{ envVariable: "LITELLM_KEY_TAG" }`;
   `overlayOf` emits the env; `accounts-v1.json` marks per (credential,
   window) — its decoder (`agent-accounts.ts:113-129`) accepts both the old
   `{program, account, window, until}` and the new shape; old `pi/litellm`
   marks simply expire. Document rung in `STATE_DOCUMENT_MIGRATIONS`
   (`state-document-version.ts:653`): a Pi rung/choice with no account →
   `credential: "own"`. Settings › Accounts adds a tag by name. Tests: two
   tags on one provider are two keys; a weekly mark survives a five-hour one.
2. **Reasons and availability** (install). Transport split (B1) with
   `RATE_LIMIT_HOLD_MS`, `RESET_GRACE_MS`; `Availability` on a credential;
   `freeAt` with `Intl` over the credential's zone; precedence S9. Lane and
   Settings render "free again at 21:00" in the person's zone.
3. **The routing module** (install). `agent-routing.ts` (`decide`,
   `markLeft`, `allowed`); the host adapts every leave/wake/idle through it
   and is the only ledger writer; session-record rung `fallbackFrom → home`
   in `STATE_DOCUMENT_MIGRATIONS`; return to the best free rung; held,
   released and running share one timer path; per-credential queue. **The
   ADR amendment lands here**, and
   `conversation-host-usage-limit.test.ts:678` ("the ladder governs, not the
   touch") is rewritten to the pin rule. Property test: over any sequence of
   reasons and resets the conversation sits on the best free allowed rung at
   every idle.
4. **Ladders, fences, resolution** (install). `AgentPolicyRecord.ladders`
   with `stations`; `defineStation({ agents })` fence with providers;
   boundary resolution (B2) with "a PRs spawn naming pi lands on tend-prs";
   admission refuses crossing ladders and a bare `onRefusal` on another
   program; `agents.configure` and Settings › Agents per ladder. Document
   rung moves the single `fallback` into `ladders.default` assigned to every
   station. **PRs is unfenced between slices 4 and 6**: the fence exists
   but Brian's station does not declare it until slice 6.
5. **The pin** (install). `sessions.pin { id, ladder }` / `sessions.unpin`,
   station action access; lane press; Workers' `switchProgram`
   (`lib/switch-program.ts`) stays a plain move unless Brian enables a pin
   action.
6. **Brian's setup** (reload). `agent-policy.json` as in §3; PRs and Upkeep
   fences; `prs/briefs.ts` simplification on Pi; Upkeep's uplifter ladder
   reduced to one "starts on" pick; READMEs; `tend call agents.configure`
   per machine.

Brian's decisions (2026-10-28):

- Decision 4's "the ladder governs, not the touch" is reversed: a pin holds until unpinned.
- A pin names a ladder (`us-only` = tend-base → tend-backup); a single route is a one-rung ladder.
- Agents pin only through a station action Brian enables; the person always can. Workers' `switchProgram` stays a plain move.
- Move up at every freed higher rung (idle only, two per credential at a time).
- `RESET_GRACE_MS` = 10 min, `RATE_LIMIT_HOLD_MS` = 5 min.
- The Mac keeps Pi on the ChatGPT plan as a rung (credential `own`).
- LiteLLM budget reset declared as 00:00 UTC, rendered in Brian's zone (21:00 Buenos Aires).

---

## Appendix A — Inventory of today's mechanisms

| # | mechanism | where | trigger | moves to | comes back |
|---|---|---|---|---|---|
| 1 | Exhaustion move | `conversation-host.ts:4745 moveOnLimit`, `agent-policy.ts:189 nextFallback` | `limit` event, exhausted | first non-spent rung of the global ladder passing `isRungOffered` (`:1017`) | via #4 |
| 2 | Warning move | same, `rules.onWarning`; `warnedWindows`, `movedOnWarning` | `limit` not exhausted | next rung, from the source's own handoff | via #4 |
| 3 | Spawn landing | `:4814 choiceLandingOf` | resolved choice's account is marked | next rung; records `fallbackFrom` | via #4 |
| 4 | Return on reset | `:4890 returnWhenDue`, `:5016 armReturn`, `agent-policy.ts:228 returnDueAt` | timer at `fallbackFrom.resetsAt` ∧ ledger clear | only `run.fallbackFrom.choice` (the first rung left) | — |
| 5 | Released return | `:5046 armReleasedReturn`, `:5062 reviveReleasedHome` | same, for released conversations | same, by revive + words | — |
| 6 | Held wake | `:4938 armHeldWake`, `:4975 wakeHeld`, `:4959 fallbackFromAfterWake` | no free rung; timer at min(`until`) or probe | first free in ladder order, own choice first if off-ladder | contradicts #4: best free, not origin |
| 7 | Probes | `agent-probes.ts`, `rules.probes`, `exhaustedUntilOf` (`agent-policy.ts:258`) | mark with `until: null` | — (clears the mark) | triggers #4/#6 |
| 8 | Unmeasured hold | `agent-policy.ts:245 UNMEASURED_HOLD_MS` | Pi `429/401/expired` settle (`pi-transport.ts:912`), one `SPENT_LIMIT` for all | 5 h mark unless a probe watches the account (Brian's local policy has one) | timer or probe |
| 9 | Refusal move (R-268) | `:4683 governRefusal`, `:4726 returnAfterRefusal`, `fallback.onRefusal` | `refusal content_filter` | `onRefusal` with account `own` (credential not inherited) | next prompt |
| 10 | Signed-out | `SIGNED_OUT_WINDOW`, `raiseSignIn` in `moveOnLimit`, `clearExhausted` listeners | Claude Code signed out | ladder, else ask | sign-in clears the mark |
| 11 | Hand move | `:5613 switchProgram → relaunch :4041`, `sessions.configure` (`session-host.ts:2185`, no caller identity) | person/agent | anywhere offered; **keeps `fallbackFrom`**, so #4 undoes it | — |
| 12 | Workers switchProgram | `examples/stations/brian/lib/switch-program.ts:73`, pending programs | Lead on the person's words | a program/model; busy ones pending until settle | #4 may undo it |
| 13 | Upkeep uplifter ladder | `stations/upkeep/station.ts:170 delegateOnLadder`, `memory.ts:191 offeredLadder`, `:25 isLiteLLM` | spawn failure (not a limit) | next pick, ≤2, "never LiteLLM" | none; after start the global ladder governs and may land on LiteLLM (README:42 contradiction) |
| 14 | Station price gate defaults | `model-limits.ts launchWithin`, `SAFETY_MODELS.defaults` (`safety/station.ts:43`) | choice refused by cap at launch | first usable default | none; admission, not fallback |
| 15 | PRs pins Pi | `prs/station.ts:166` lock keeper; `worker-launch.ts:431`; `prs/briefs.ts:23` delegates to claude-code | — | — | nothing fences the global ladder (first rung claude-code) out of PRs |
| 16 | Pi permission checker chain | Pi's `permissions.json` (outside the repo) | reviewer model dead | next model in Pi | Pi's own |
| 17 | Account inference | `agent-policy.ts:35 ledgerAccountOf` | — | Pi account = provider: all LiteLLM keys share one mark across all stations | — |
| 18 | Ledger overwrite | `agent-accounts.ts:333 markExhausted` | any mark | replaces the account's single entry: weekly lost under five-hour | — |

Overlaps: #4/#5/#6 are three return paths with two rules; #1/#3/#6 build the
candidate list three ways (`ladder`, `offered`, `candidatesOf`); #8 lumps
budget, rate and auth 429/401 into one; #11/#12 both move by hand and both
lose to #4; #13/#14 are start-time picks that look like ladders but never
move a running conversation. Contradictions: #17 vs Brian's two tags; #18 vs
two windows per account; #4 vs "best free rung"; #11 vs "a hand move
sticks"; #15 vs "PRs never on Claude Code"; #13's "never LiteLLM" vs the
global ladder's third rung.
