# Port: Safety (the permission gate and its checker)

Status: design only, for Brian's rulings. Paths: `D/` is `apps/daemon/src/`,
`B/` is `examples/stations/brian/`, `T/` is `packages/tend/src/`.
Coverage check, top 10, item 4. Known issues: groups 13 and 14.

## 0. Are they scarves?

In the model (README "The model"), Safety is a **code Tendy in Home, the
Safety gate**, wearing a code-only scarf of the checker's rules. For whatever
its rules leave open, it starts an **agent Tendy wearing the Safety reviewer
scarf**. The plumbing every gated call passes through is Tend itself.

| Part | Who wears it, where | Why |
|---|---|---|
| The gate (`call-gate.ts`): one at a time per session, 45 s wait, refusal count, repeat, `stopAfter`, late verdicts, Allow once, journal | **Tend** (the runtime) | No judgment and no policy. Every gated call passes through it, whatever the garden. |
| The hooks and doors (`tend hook claude-code`, Pi's gate, approval asks a program raises itself) | **Tend** | Plumbing that hands a call to the gate. It fails closed. |
| The checker's order of steps, rules matching, repo narrowing, native-ask refusal, off-hours Slack | **Safety gate code Tendy**, Home | Deterministic. An `if` decides it. |
| The PR lease check (refuse a push to another session's leased branch) | **Proposed drop** | Each PR lives in one garden (`ports/prs.md` decision 8). |
| The push log, "Brian chooses reviewers" | **Safety gate** | Its own refusals and its own record. |
| The reviewer's lifecycle: one per session, started with it, replaced on failure, recycled after 50 checks, outage mail | **Safety gate** | Liveness rules, not judgment. |
| **The Safety reviewer**: reads the conversation and judges a call the rules left open | **Agent Tendy, Safety reviewer scarf** (Home picks it) | The only judgment in Safety. One agent wears it for one session. |
| `verdict`, `askBrianSaid`, `brianSaid` | **Tools only the Safety reviewer scarf holds** | The scarf's hands. The Safety gate's rules check who may call them and the quote they carry. |
| Rule edits, Allow once, Always allow, Dismiss | **The person's own actions**: the Safety gate's buttons and the refusal card | These are Brian's decisions. No agent holds them. |

The Safety reviewer is not like the garden agents:
- No plan board hands it work. The Safety gate starts one reviewer for each
  gated session, and only for that session.
- It never counts as "agents moving".
- No garden can pick its scarf.
- It judges the Home Tendy and agents in every garden. Every gated call
  crosses into Home, as the model says cross-garden work must.

## 1. What runs today

There are two halves. The **gate** is Tend and holds no policy. The
**checker** is the Safety station today (the Safety gate Tendy tomorrow) and
makes the judgment.

**Gate (Tend): every gated call passes through it.**
- Doors. Claude Code runs with `--dangerously-skip-permissions` plus a
  PreToolUse hook, `tend hook claude-code || exit 2` (`T/programs/claude-code.ts:66,146`).
  The hook posts to `permissions.judge` and blocks on any failure
  (`apps/cli/src/hook.ts:45-69`). Pi loads Tend's gate and its own checker
  stands down. Tend actions are judged in `checkTendCall` before admission
  (`D/sessions/session-host.ts:1501`). A program's own approval ask (Codex,
  OpenCode) is answered by the gate, never by the person
  (`D/permissions/gated-asks.ts:24`, `D/conversations/conversation-host.ts:2067`).
- Configuration is the agent policy: `{ checker, gated, warnAfter, stopAfter }`
  (`T/permissions.ts:9`). `gated` lists the doors. A daemon gates only while it
  hosts the checker, and it fails closed (`D/permissions/call-gate.ts:314-320`).
- Per session, calls are judged one at a time (`call-gate.ts:327-330`). The
  agent waits at most 45 s and then hears `PERMISSION_PENDING`. A verdict that
  comes later is mailed as a steer (`:210-224`, `session-host.ts:1389`). A late
  allow is a 3-minute pass. A late deny counts toward the turn that made the
  call (`:179,218`).
- Refusals are counted per turn. An identical repeat is refused without asking
  (`:303`). `warnAfter` adds a warning. `stopAfter` aborts the turn with
  `PERMISSION_BLOCK` (`:185-189`, `session-host.ts:1386`). "Unavailable" never
  counts (`:193`).
- **Allow once** turns a refused journal entry into a single-use pass and
  clears it from the turn's refusals (`:340-351`). The agent is mailed "the
  person allowed … once" (`session-host.ts:1517-1521`). Only the person, or the
  checker station acting for the person, may call it (`:1531`).
- Journal: 500 entries, `permissions.checks` (`:152-174`). Calls a station
  makes for a session (`via`) keep standing allows per policy generation
  (`:134-150`), and `judgeCommand` judges them (`:1536`).

**Checker (the Safety station).** `check()` runs this order
(`B/stations/safety/station.ts:228-264`):
1. A reviewer session may only answer checks (`:210-215`).
2. A PRs session requesting reviewers by hand is refused: Brian chooses
   reviewers (`:231`).
3. A push to a branch another session leases is refused, and so is an
   unreadable push while any lease is held (`:232-234`). Allowed pushes are
   logged.
4. Native asks (`AskUserQuestion`, `ask_user`) are refused and pointed at
   `sessions_ask` (`:243`).
5. A Slack send outside working hours is refused (`:244`).
6. Project `pushAllowBranches` is applied (`:247`).
7. Rules: `classify` runs over the shared rules file (Pi's `permissions.json`,
   with a `tend` key for the other kinds), narrowed by the repo's
   `.pi/permissions.json`. A shell chain is judged link by link. A substitution
   or redirect is never allowed by pattern alone. `denyAbsolute` outranks
   everything (`rules.ts:76-86,155-165`).
8. A lead's own word: a call carrying a station policy passes when Brian typed
   that PR number (`:255-258`).
9. Everything else goes to that session's own **reviewer**, an unlisted
   conversation. It gets the policy file plus the conversation since its last
   check (`:259-263`). It may ask another session's reviewer whether Brian
   said it there (`brian-said.ts`). It is held to a price ceiling (dropped in
   the rewrite, see decision 5), recycled after 50 checks, and replaced on failure with backoff. An outage mails once
   (`reviewer.ts`, `outage.ts`; README "The reviewer").

The page lists refused calls with **Allow once** and **Always allow**, the
rules with add and remove, and every check (`station.ts:338-380`,
`tend.view.tsx`).

## 2. Where it lives (decided by the model, Brian 2026-10-28)

**The gate stays in Tend, unchanged. The checker becomes the Safety gate, a
code Tendy in Home. Its judgment is an agent Tendy wearing the Safety reviewer
scarf (§0).** The checker as a whole is not the Home Tendy's judgment and not
a garden of its own.

- *The agent scarf is only the judging.* The order of steps, the rules and the
  reviewer's lifecycle have no judgment in them, so they are the Safety gate's
  code-only scarf. If the whole checker were an agent, decisions an `if` can
  make would go to a model.
- *Not the Home Tendy.* One session judging every call is a single queue and a
  single point of failure. It would undo "a session's checks never wait on
  another session's reviewer" (known-issues 13). It also makes Tendy judge its
  own calls.
- *Not its own garden.* A garden has a goal, a plan board and an end. Safety
  has none of these, so it lives in Home.
- *Its page is the Safety gate's log and buttons.* Talking to a code Tendy
  opens its log (the checks) and its buttons (rules, limits, Allow once).
  Settings › Safety opens the same page. The judging stays in the Safety gate,
  so Tend still learns no policy (ADR 2026-10-09, ruling 1).

The earlier rulings carry over as stated:
- **Safety never asks the person.** A call is settled by the rules or by the
  reviewer agent, and the agent moves on. Brian, 2026-10-31: "2 no, we never ask me, that's the setup. So I can never be a blocker. Fixed rules or the agent always decide and the agents moves on just like Safety works no on the TS version. But I agree that git config should be a deny that does not go through the agent."
- **No read skips the checker.** Reads are allowed by rule, never by a gate
  bypass.
- **A late deny counts.** This is the gate's current behaviour; keep its test.
- **One restart, then stop.** The model applies it to every code Tendy. A
  crash in the Safety gate gets one restart. After that it stays stopped,
  every gated call answers "unavailable" (fail closed), and the Safety gate
  shows on Home as stalled, with Restart. Silent looping is never allowed.

## 3. Policies: scope and where Brian edits them

| Layer | Scope | Edited in |
|---|---|---|
| Doors and limits (`checker`, `gated`, `warnAfter`, `stopAfter`) | the daemon | Settings › Safety › Limits |
| Rules (allow / check / deny / denyAbsolute, per kind) | every agent | Settings › Safety › Rules, or Always allow on a refusal |
| Repo narrowing (`.pi/permissions.json`) | one checkout | the file; it can only tighten |
| Reviewer model | the Safety reviewer scarf | Settings › Models, as a "Safety reviewer" row naming its ladder |
| Your hours (off-hours Slack) | every agent | Settings › Your hours (Home, per known-issues 18) |

**Recommendation: no per-garden or per-scarf rule lists at launch.** Each call
carries its garden and scarf, so the reviewer reads "a Scout in Billing
pushing" and the journal can filter by them. A rule list scoped to a garden
or a scarf would be a seam with one adapter. Garden settings for the Safety
gate's rules come the same way: on first need. Add one tighten-only layer when a
garden first needs one, on the same terms as repo narrowing (it can never
loosen).

## 4. What the person sees

A refusal does not block the agent. It hears the reason and carries on, as
ruled on 2026-10-09 ("refuse at once with Allow once"). So a refused call is
not a waiting ask. It is a card the person may act on. Pending calls (still
being judged) show only as a state on the agent's chat row.

```
 Asks · 2 waiting · 1 refused                       (desktop: right rail)
 ┌───────────────────────────────────────────────────────────────┐
 │ ● tidal-wren · Builder · Billing rewrite          refused 2m  │
 │   Shell, in ~/dev/billing                                     │
 │   ┌─────────────────────────────────────────────────────────┐ │
 │   │ git push origin HEAD:main                               │ │
 │   └─────────────────────────────────────────────────────────┘ │
 │   Matched deny "git push * main"                              │
 │   [ ✓ Allow once ]  [ ✓✓ Always allow ]  [ ✕ Dismiss ]        │
 └───────────────────────────────────────────────────────────────┘
 phone: the same card in the asks CardStack; the command wraps,
 never truncates; "Read the whole call" opens the full input.

 Settings › Safety
 ┌───────────────────────────────────────────────────────────────┐
 │ Checker   ● reviewing · 312 checks today · 4 refused          │
 │ Limits    warn after [3]   stop the turn after [5]            │
 │ Doors     [x] Tend actions [x] Claude Code [x] Pi [x] Codex   │
 │ Rules     Shell ▸ allow 41 · check 6 · deny 12 · absolute 3   │
 │           Edit  ▸ …    MCP ▸ …    Web ▸ …   [ + Add rule ]    │
 │ Checks    filter: garden ▾  scarf ▾  refused only [x]         │
 │           2m  tidal-wren  git push origin HEAD:main  refused  │
 └───────────────────────────────────────────────────────────────┘
```

Always allow stays refused for a subject that would read as a pattern
(`station.ts:358`). On both desktop and phone, the card's presses are the
Safety gate's `allowOnce` and `alwaysAllow` buttons, which the person calls over
the wire. A checker outage is one card ("Safety cannot review: <cause>, since
<time>, N calls refused"), not one card per call.

## 5. Code first, model last

The order stays as in §1. Steps 1–7 are code. Only step 9 is a model. The one
change: step 8, the lead's own word, goes away (§6), so a call carrying a
policy goes to the reviewer with that policy. Every verdict records who made
it (`by`: rule, code step, reviewer, once, repeat), so Brian can see which
`if` decided.

## 6. Simpler, and what must not be lost

Proposed drops. Each one is Brian's call.
- **The PR lease check** (step 3, `station.ts:232-234`). Each PR lives in one
  garden, so PR leases go (`ports/prs.md` decision 8). The push log stays.
- **The lead's own word** (`station.ts:255-258`, `PolicyWords` on station
  refs). The Gardens model has no leads. A code Tendy's presses go through
  `via: on-behalf` and `judgeCommand` like any station's today.
- **The reviewer's 30-minute wait.** Known-issues 13 already says that a
  reviewer that cannot answer is replaced at once and its check answers
  "unavailable".
- **Drawing refused calls on a station page.** Refusals become cards (§4). The
  page's 30-second loop draw (`station.ts:306-312`) becomes a change event.

Must not be lost:
- fail closed everywhere;
- one reviewer per session, with verdict-only answers;
- the outage mail sent once;
- Brian's word in another session, cited by session id (known-issues 14);
- the push log;
- "Brian chooses reviewers";
- refusing native asks;
- repo narrowing that only tightens;
- the refusal counting, repeat and stopAfter semantics;
- a late allow as a single 3-minute pass;
- Allow once mailing the agent;
- `judgeCommand` for station-run commands;
- the hook blocking on its own failure.

## 7. What the daemon and wire need

The daemon stays TypeScript (plan phase 4), so the gate and the hook port
as-is. The additions:
1. `GatedCall.caller` gains `garden` (Home included) and `scarf`, so the
   reviewer and the journal see them.
2. A **refusal record** on the snapshot or a stream (`permissions.refused`:
   check id, session, garden, scarf, kind, subject, reason, at, dismissed).
   The Rust app renders it as a card. Today's 500-entry journal stays the
   history.
3. A `permissions.dismiss { checkId }` user verb. `permissions.allowOnce`
   stays as it is.
4. **Reviewer health as an explicit state** on the checker (`reviewing`,
   `restarting`, `outage{cause,since,failed}`, `stopped`), mapped onto the
   code Tendy states (working, stalled, waiting on you), shown on its row in
   Home's card. Today it is inferred (known-issues 13).
5. Settings writes for `agents.configure { permissions }` (doors and limits),
   in slice 11's list.
6. The Safety gate's page renders its existing `rule`, `alwaysAllow` and
   `allowOnce` actions as buttons. No new Tend verb is needed for rules,
   because the rules file stays the Safety gate's.
7. Nothing for leases: the lease check is a proposed drop.

## 8. Decisions for Brian

**Brian 2026-10-28: every decision still open below is decided as recommended.**

1. **Where.** The gate is Tend. The checker is the Safety gate, a code Tendy
   in Home, and its page is its log and buttons (also opened from Settings ›
   Safety). Its judgment is an agent Tendy wearing the Safety reviewer scarf,
   one per gated session (§0). **Decided by the model (Brian 2026-10-28).**
2. **Refusals in Asks.** **Decided (Brian 2026-10-28):** never in Brian's
   asks. A refusal shows in that agent's chat and in the Safety gate's log.
3. **Policy scope.** One global rule set plus repo narrowing. Garden and scarf
   only inform the reviewer. *Recommended.* A garden layer that only tightens
   comes later, on first need.
4. **Drop the lead's own word.** *Recommended*, because there are no leads.
5. **Reviewer model.** **Decided (Brian 2026-10-28):** no price ceiling. The
   Safety reviewer scarf names a ladder in Settings › Models, like any agent
   scarf: the named ladders on main (`docs/adr/2026-10-28-agent-routing-and-credentials.md`).
   On a spent limit or a refusal it moves to the first free rung and returns
   up when a better rung frees. The station price cap (`34be42ac0`) is not ported.
6. **A stopped checker.** "One restart, then stop" is **decided** for every
   code Tendy (new code). A stopped Safety gate shows at once as a Tend-wide
   outage (**Brian 2026-10-28**); the 15-minute rule stays for a flaky
   reviewer.
