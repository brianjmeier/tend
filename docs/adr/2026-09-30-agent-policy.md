# Agent policy: one daemon seam decides what a conversation runs on

Date: 2026-09-30

Status: accepted — Brian's rulings of 2026-09-30 on the agent-policy design
(Tend-wide default program/model/effort, per-station override, fallback on
usage exhaustion, accounts, worker messaging).

## Context

Which agent a conversation runs on was decided in three places: the station's
authored `machine.agent`, a model-only `StationDefaults.model` applied only
when the conversation ran the declared agent, and literals in station code
(Brian's setup pinned `claudeCode({ model: "claude-opus-5-5", effort:
"medium" })` in two files). Nothing noticed a usage limit, nothing could move a
conversation to another program or account when one bit, and an account was
not a word Tend knew.

`docs/architecture.md` says settings are the shell's truth, never the
daemon's. That sentence is about appearance, the stations directory and the
heartbeat. Resolution happens on the daemon that spawns — dev-brian for
Workers — which cannot read the Mac shell's `settings.json`. The policy
therefore follows the `StationDefaults` precedent instead: daemon-owned, in
the state document, per hosting daemon.

## Decision

1. **One seam.** `apps/daemon/src/conversations/agent-policy.ts` is the only
   code that decides what a conversation runs on: `resolveAgentChoice` and
   `nextFallback`, pure, tested without I/O. Its callers are conversation
   spawn, the start picker's binding, and the fallback in the conversation
   host. Every caller judges a station by the same inputs,
   `stationAgentsOf`: its authored agent, and its machine's catalog with
   that agent added where the catalog lacks it (a gravestone's repair
   program) — so a start the action gate refuses is one spawn would refuse,
   and the Settings row shows the authored agent, never the resolved one. Nothing in the renderer or in station code resolves anything; the UI
   renders one daemon-provided view model.

2. **The words.** `packages/tend` exports `AgentChoice { program, model?,
   effort?, account? }`, `AgentOverride = Partial<AgentChoice>` and
   `UsageLimit { window, resetsAt?, utilization?, exhausted, detail }`. The
   state document holds `agents: AgentPolicyRecord { default?, fallback?,
   handoff? }`, `StationDefaults.agent: AgentOverride`, and
   `ConversationConfigured.account`, replayed at every revive (schema rung
   8 → 9). The station override stays in the document; the board snapshot's
   shape is unchanged. A program that takes the model or effort only on its
   command line receives them as `AgentLaunchInput.wear`; Claude Code puts
   them on its argv over its own options. A model is `AgentModel`
   (`packages/tend/src/agent-model.ts`): `{ provider, modelId }` for a program
   that routes its models through a provider (Pi), `{ modelId }` for one that
   names them by a bare id (Claude Code, Codex) — neither field ever empty
   (ruling of 2026-10-01; an empty provider was a placeholder, and the 13 → 14
   rung drops every stored one). `modelValueOf` and `modelOfValue` are the
   one translation to and from the program's `model` setting value
   (`provider/id`, or the bare id). One decoder in
   `packages/protocol/src/decode.ts` (`decodeAgentModel`,
   `decodeAgentOverride`, `decodeAgentChoice`) reads a choice wherever one
   crosses a boundary: procedures, the agents answer, the state document, the
   ★.

   **`launchOnly`.** A `ChildTransport` names the settings it takes only at
   launch (`launchOnly: ["effort"]` for Claude Code, which refuses a
   mid-conversation effort change). Such a setting is worn on the command
   line through `wear` and recorded in `configured`, but never asked of the
   standing child as a configure; every other worn setting is.

   **`defaults.model` is retired as a stored value.** Rung 9 rewrites a
   station's stored default model into `defaults.agent { program: <declared>,
   model }`; the document stores only the override. The wire keeps
   `StationDefaults.model` as a projection — the override's model while the
   override stands on the declared agent — so the ★ reads what it drew. The ★
   writes into that override: setting it on the declared agent keeps the
   override's effort and account; an override on another program gives way
   to the declared one; clearing the ★ clears only the model.

3. **Precedence at spawn.** explicit per-spawn choice > station override >
   Tend global default > the station's authored `machine.agent`. A layer that
   names another program discards the model, effort and account the lower
   layers gave — a model belongs to a program. A layer on the same program, or
   naming none, refines what stands. A resolved program the station's machine
   does not offer is refused with the station's name — except the global
   default, which is a preference, not a demand: a station whose machine does
   not offer the default's program skips that layer and stands on its own
   (`resolveStationChoice`).

   **An owned station resolves as its owner** (ruling D4, 2026-10-01). A
   session-owned station — a workflow node a Worker hosts
   (`2026-09-17-session-owned-contexts.md`) — runs its owner's machine and
   programs (`runsOn`), so it has no agent layers of its own either: every
   resolution for a session in it — spawn, the `stations.start` gate, the
   Settings row — reads the station override of its owner
   (`resolvesAs`), against the owner's declared agent and catalog. The
   owner's override reaches the Workers in its nodes; an explicit pick in
   the spawn still wins. The fallback ladder already asks the node's
   catalog, which is the owner's.

4. **Fallback.** The ladder is ordered `AgentChoice`s. Exhaustion is keyed by
   `(program, account)`: on a reason to leave, `decide`
   (`conversations/agent-routing.ts`, amended 2026-10-28, R-303) answers the
   first rung on another key that is not exhausted at the ledger's instant. A spent limit marks its key
   until the `resetsAt` the program named; a limit that names none holds for
   its window's length when the window's name measures one (Claude's
   `five_hour`, `seven_day`; Codex's `7_day` from `window_minutes`), else
   five hours (`exhaustedUntilOf`). New spawns re-resolve, and an exhausted
   key is skipped until it resets.

   **The ladder is the person's configuration, in one place** (rulings of
   2026-10-01). Tend ships no ladder: a built-in default is configuration,
   and configuration does not live in the daemon. The ladders are the
   policy's `ladders`, each named and naming the stations it serves (amended
   2026-10-28, fallback case 4: `2026-10-28-agent-routing-and-credentials.md`),
   edited in Settings › Agents and nowhere else; one ladder may serve the
   rest of the stations (R-352), and a station no ladder serves has no
   fallback (`stationLadderOf`). The write is
   `agents.configure`, which names its machine and lands on that machine
   alone (amended 2026-10-09: each machine keeps its own policy, because
   what a program means differs by machine — the Mac's Pi is signed in to
   ChatGPT, dev-brian's is not — so a ladder written for the Mac must not
   govern the conversations dev-brian runs). A person's setup seeds each
   machine's policy through that same procedure, never by keeping a copy
   Tend reads: Brian's setup keeps `examples/stations/brian/agent-policy.json`,
   one policy per machine id, and applies each entry with
   `tend call agents.configure`. Every key present replaces its field whole, so
   applying the file again changes nothing, and what it wrote is what
   Settings › Agents shows and edits. (A station `fallback` section was
   tried and withdrawn the same day: it was a second source.) A second
   Claude subscription is one more rung naming its account — exhaustion is
   keyed by `(program, account)`, so the ladder walks from one subscription
   to the next like from one program to another.

   **A ladder carries its rules** (rulings of 2026-10-01: no default
   values). The policy's fallback is `AgentFallback { rungs, rules }`
   (`packages/tend/src/handoff.ts`): at least one rung, and `FallbackRules`
   beside them, every field required. A ladder without rules is refused on
   the wire and in the state document; no fallback written is no fallback,
   and nothing in the rules applies — not the warning move, not the
   compaction floor, not the way back. Settings › Agents shows the rules as
   rows and as the sentences of what happens, only beside a ladder; with
   none, the person chooses the first three rules before the first rung can
   be added, and a new ladder starts with no probes. The rules:
   - `onWarning`: `stay`, or `write-handoff-and-move` — a limit is acted on
     only once the turn it arrived in has ended; on a warning the same
     agent, which still has usage, is asked for a handoff
     (`HANDOFF_REQUEST`), and the next rung starts from that handoff alone
     (`operations.handOverInstead`: the carried conversation then counts as
     handed over and is never sent — cheaper than a fresh agent reading the
     transcript). A source that writes nothing hands the whole conversation
     over instead. A limit spent before the warned turn ends takes the
     exhausted path.
   - `compactFromPercent`: the one compaction floor (D6, below):
     `compactOnTarget` compacts the target from it on exhaustion and on the
     way back, and a station that compacts on its own reads the same value.
   - `returnOnReset`: whether a conversation a limit moved — on a warning or
     on exhaustion — goes back once that limit resets.
   - `probes` (2026-10-08): `{ program, account?, model, everyMinutes }[]`,
     setup configuration written through `agents.configure` (Settings shows
     no row for them). A probe watches one `(program, account)`; core never
     names which model or provider it asks. See **Spent with no reset**.
   - `returnAfterRefusal` (2026-10-27, optional): `on-next-prompt` (unwritten)
     or `stay` — where a conversation a provider refusal moved goes next.

   **On a refusal** (2026-10-27, UPK-178). `fallback.onRefusal` is one more
   `AgentChoice`, chosen beside the ladder in the same editor. A program's
   transport turns a turn its provider refused to finish (Pi's `stopReason
   error` with `finish_reason: content_filter`, Claude Code's result
   `stop_reason: refusal`) into one typed event, `refusal { reason:
   "content_filter" }`; the policy never reads message text. When the turn
   settles and `onRefusal` is set, offered by the station, and not the
   choice the conversation runs on, the conversation moves through the same
   handoff path a spent limit takes, with `HandoffInput.refusal` set:
   carried conversation, a takeover line "<agent> refused (content filter);
   continuing on <target>", compaction past the floor, then the refused
   prompt once. A refusal on `onRefusal` itself stops there with one note.
   The move records `leftFrom { …, refusal }` and no home ladder; the reset
   timers never bring it back — by `returnAfterRefusal`, the person's next prompt does,
   handed over as the return's prompt. Rung 29 → 30 seeds `onRefusal` once
   into a ladder stored without one: Pi on litellm `modal/us/kimi-k3`.

   Rung 13 → 14 turns a ladder stored before rules existed into a fallback
   and writes into the document the rules it was walked by — stay on a
   warning, compact from 20%, go back at reset — so no code supplies them;
   an empty stored ladder was no fallback and is dropped.

   **Move up to the best free rung** (amended 2026-10-28, R-303, Brian's
   ruling "move up at every freed higher rung"; this replaces "go back to
   the first rung left" below). A conversation a limit moved records its
   home, `ConversationRunRecord.home { kind: "ladder" }`, and where it left
   from, `leftFrom { choice, window, resetsAt }`, which only the lane reads.
   Whenever a rung ranked above where it stands is free, at its next idle
   or wake it moves to the best free rung of its ladder, not merely the one
   it left first: if account 2 frees before account 1, it moves to account
   2, then to account 1. Reaching the ladder's top clears both. One pure
   module decides every leave, wake, released return and idle
   (`decide`, `markLeft`, `allowed` in `agent-routing.ts`; the host is the
   only ledger writer and commits the mark `markLeft` returns). Held,
   released and running conversations share one host timer, armed at the
   next moment a credential frees or a failed move retries. A reset frees
   many conversations at once, so moves go through one queue per target
   credential, two at a time. A reported reset already past when the
   credential refuses again holds `RATE_LIMIT_HOLD_MS`; a move that does
   not stand retries on a growing wait (one minute, doubling, at most 30).
   A warning move under rules that move marks the warned window until its
   reset, so the conversation does not climb straight back. Rung 31 → 32
   turns a stored `fallbackFrom` into `home` and `leftFrom` (a refusal's
   into `leftFrom` alone). The text that follows is the history this
   replaced.

   **Switch back when the limit resets** (ruling D7, 2026-10-01; this
   replaces "no switch back"; `rules.returnOnReset` turns it off;
   superseded 2026-10-28 above). A move the ladder makes records on the
   conversation where it came from — `ConversationRunRecord.fallbackFrom
   { choice, window, resetsAt }`, written in the same commit as the move,
   in rung 8 → 9, so it survives a daemon restart. A later fallback keeps
   the first origin; a move onto the origin itself records the choice it
   left instead. Once `resetsAt` has passed and the ledger no longer marks
   that `(program, account)` spent (`returnDueAt`), the conversation goes
   back at its first idle moment — never mid-turn — through the same path
   a limit takes: `relaunch` with the reason "<program>'s <window> limit
   has reset", which the switch note leads with, and the configured
   handoff strategy, called with `isReturning: true` and the reset limit
   (`compactOnTarget` hands over and compacts as on exhaustion; there is no
   failed prompt). The wait is a timer on the incarnation's own scope
   through `foreignCallback` over the host's injected `Timers`, armed
   whenever an incarnation stands on a record that carries `fallbackFrom`
   (spawn, revive, relaunch); a conversation busy when it fires goes back
   at the settle that ends its turn. One try per recorded reset: an origin
   still spent refuses the way back on its first turn, is marked again
   until its next reset, and the conversation moves straight back to the
   choice it left, keeping `fallbackFrom` for that next reset — it never
   ping-pongs.

   **Spent with no reset** (2026-10-08). Pi retries a 429 itself and then
   settles the turn with the refused reply as its last word; the Pi
   transport reads a turn that settles on a reply whose `errorMessage`
   starts with `429` as an exhausted limit with no `resetsAt`, and the turn
   as refused. A limit with no `resetsAt` on an account a probe watches is
   marked on the ledger with `until: null` instead of the five-hour guess
   (`UNMEASURED_HOLD_MS`): it stays spent until the probe answers. While
   such a mark stands, the conversation host's probe loop
   (`conversations/agent-probes.ts`, an owned fiber over the injected
   `Timers`) makes one tiny turn on the probe's model every `everyMinutes`,
   standing the program up through its own adapter in a throwaway state
   directory. A reply clears the mark (`clearExhausted`); a spent limit, an
   empty or failed turn, or five minutes without settling keeps it. A
   cleared mark sends every conversation the ladder moved off that account
   back, as a timed reset would. Settings shows the account as "Limit
   reached · checking until it answers".

   **Each reason has its own way back** (2026-10-28, R-302). The Pi
   transport splits the refusal: LiteLLM's budget 429 (`ExceededBudget` or
   `Budget has been exceeded`) is a spent `budget` window; any other 429 is
   `rate_limited`; a 401 or an expired token is `signed_out`, free when it
   signs in. A credential may declare when a window resets
   (`{ kind: "scheduled", window: "budget", at: "00:00", zone: "UTC" }`,
   Settings › Accounts beside the key tag, `accounts.schedule`).
   `markEndOf` (`conversations/agent-availability.ts`) ends a mark at the
   reset the provider reported, which always wins; else at the next
   scheduled reset for that window, computed with `Intl` in the declared
   zone, except a spend within `RESET_GRACE_MS` (10 min) of the last reset,
   which is the reset not yet effective and holds `RATE_LIMIT_HOLD_MS`
   (5 min); else a probe; else `rate_limited` holds five minutes and other
   windows their length or five hours. `freeAt` is the latest end over a
   credential's marks. Settings and the lane say "free again at 21:00",
   "checking until it answers" or "until you sign in" on the person's
   clock.

   **Held until an agent comes back** (2026-10-08; this replaces "no
   fallback agent is left to switch to" whenever a ladder is written). A
   spent limit with no free rung holds the conversation with the prompt the
   limit refused, says so on its lane, and its glance carries
   `waitingForAgent { until }` — the earliest known reset among the agents
   it could go to, or `null` when only a probe can tell. It wakes when that
   reset passes or a probe clears a mark, and the first free choice in
   ladder order takes it (its own choice first when it is not on the
   ladder): its own agent is asked the failed prompt again; another rung
   gets the conversation handed over as on exhaustion, then the failed
   prompt. Ladder order decides, so a higher rung that resets first wins. A
   move up the ladder records no way back; a move down records the choice
   it left, as above. The hold lives with the running incarnation; a daemon
   restart rests the conversation as usual and drops it.

   **The ladder governs, not the touch** (ruling of 2026-10-01; this
   replaces "a move the person makes clears it"; to be replaced by the pin,
   per Brian 2026-10-28: a pin names a ladder and holds until unpinned. The
   pin lands with fallback case 5; until then a hand move keeps `home` and
   the conversation still moves up to the best free rung). The fallback and the way
   back are a deterministic rule, so the work keeps moving: a move the
   person makes after a fallback — another program, account, model or
   effort, through `relaunch` or `switchProgram` — keeps `fallbackFrom`,
   and the conversation still goes back once the origin's limit resets.
   `fallbackFrom` clears only when the conversation runs on the origin's
   `(program, account)` again, whoever put it there.

   **How Tend knows the time left.** Claude Code's `/usage` cannot be read
   by the daemon: it is an interactive command, not one print mode serves,
   no `claude` subcommand or flag prints it, and the statusline's
   `rate_limits` (`five_hour` / `seven_day`, `used_percentage`,
   `resets_at`) reach only a statusline command of an interactive session.
   Reading the OAuth usage endpoint behind `/usage` would mean the daemon
   reading the person's Claude credentials, which it never does. The
   monitor therefore waits on the reset the program itself names in the
   stream — `rate_limit_event.rate_limit_info.resetsAt` (with
   `rateLimitType` and `utilization`) on the turn the limit arrives in —
   recorded on the ledger and in `fallbackFrom.resetsAt`.

   **Relaunch.** The move itself is `relaunch(id, program, { targetModel,
   effort, account, reason })` — the program switch's own gate and path, so a
   same-program move on another account, model or effort relaunches too; the
   same choice again is a no-op. It needs a settled conversation. An absent
   account keeps the standing one on the same program and means the
   program's own sign-in on another. On a ladder rung an absent account
   always means the program's own (`"own"`): the fallback names it to the
   relaunch explicitly, so a rung `{ program }` moves a conversation off a
   spent named account of that same program. A fallback whose relaunch
   would be a no-op does not count as moved. The target launches through the path
   spawn and revive use (`wearOf` for `wear`, `accountBaseOf` for the account
   home, laid beneath the author's environment), stands hidden, is checked
   for the model before the record moves, and only then is swapped in with
   the carried history and a pending handoff. `configured` records the
   model, the account, and the effort only when the target has an effort
   setting; the switch note, which leads with the reason, likewise omits an
   effort the target cannot wear.

5. **The handoff is a strategy the user can supply.** How the target starts
   is not daemon logic. `packages/tend` exports `HandoffStrategy { id,
   handOff(input, operations): Promise<"moved" | "stayed"> }` in plain
   async/await. `input` carries the source (with `isExhausted`), the target,
   the carried conversation (row count, the history file, and the glance's
   `contextPercent` when the program has said it), the prompt whose
   turn failed, and the limit that triggered it. `operations` is the whole
   reach: prompt the source, hand the carried conversation to the target,
   hand the target other words in its place (`handOverInstead`), prompt the target, compact the target, write and read a file in the
   conversation's state directory, and note a line on the lane. The daemon calls it on a usage **warning**
   as well as on exhaustion, so a strategy can still use a source that has
   capacity (for example, ask it to write what matters to a file and hand the
   target that file). The strategy also receives the fallback's `rules`.
   `AgentPolicyRecord.handoff` names the strategy by id.
   The default, exported as `compactOnTarget`, follows the rules on a
   warning (above); on exhaustion it hands the conversation to the target with "Acknowledge with
   one word.", compacts the target (the exhausted source cannot compact: that
   is a model call) when the conversation is worth compacting, then re-sends
   the failed prompt. Two large calls, then small turns.

   **One place decides whether a conversation is worth compacting** (ruling
   D6, 2026-10-01; amended the same day so the floor is a setting):
   `isWorthCompacting(contextPercent, floorPercent)` in
   `packages/tend/src/handoff.ts`, against one floor — the agent policy's
   `fallback.rules.compactFromPercent` of the ladder serving the station. A conversation whose fill is unknown
   or under it is not; `compactOnTarget` then skips the compaction and says
   so on the lane. A station that compacts on its own — the prs station's
   cold compaction — reads the same floor from its props: `StationProps
   .fallback` is the ladder serving that station on its daemon (a read is a
   prop, §5), null when no ladder names it, and then cold compaction is off.
   There is no other floor and no constant for one. A target that refuses to compact — pi throws "Nothing to
   compact" or "Already compacted" under its floor — is noted on the lane
   (`operations.note`) and skipped; the failed prompt is still re-sent.
   `compactTarget` resolves only once the target has settled after the
   compaction, whichever moment its program acknowledges it at (pi at the
   end; Codex, OpenCode and Claude Code at the start), so the next prompt
   never lands mid-compaction. That Claude Code still settles (prints its
   `result`) when it declines a compaction of fewer than two message groups
   is inferred, not recorded. A station supplies its own strategies as code, like every
   other section: `defineStation({ handoffs: [strategy] })`. When a limit
   arrives the daemon reads the strategies of its running stations (never a
   session-owned one) and runs the one the document names; an id no running
   station supplies falls back to `compactOnTarget`, and the lane and the
   switch note name the missing id. The id `compact-on-target` is Tend's own.
   A warning runs the strategy once per conversation and `(program,
   account, window)` until a turn on that program and account hears no
   limit; the warnings that follow are shown, not handed over again. And a
   conversation a warning has moved is not moved by another warning — on
   the program it moved to, or back — until an exhaustion, or until a limit
   it was warned of clears, so a strategy that moves on warnings cannot
   ping-pong between two programs.

6. **Exhaustion acts only on structured frames** (the determinism ruling: no
   prose matching of error notes).
   - Codex — recorded (rollout, 2026-09-10): the turn's `task_complete` with
     `error.codex_error_info: "usage_limit_exceeded"`, and `token_count
     .rate_limits.primary: { used_percent: 100.0, window_minutes: 10080,
     resets_at: 1789467500 }`. `used_percent >= 100` or that error info is
     exhausted.
   - Claude Code — `rate_limit_event.rate_limit_info.status: "rejected"` is
     treated as exhausted, with `rateLimitType` as the window and `resetsAt`.
     **UNVERIFIED**: only `"allowed_warning"` is recorded; `"rejected"` is the
     documented exhausted value. A warning is shown and handed to the
     strategy, never acted on by the daemon itself.
   - **A refused turn is said, not inferred.** The `limit` event carries
     `isTurnRefused` when the program refused the turn it arrived in: Codex's
     usage-limit turn error, and Claude's `rejected` (a request refused).
     Only then does the handoff carry a `failedPrompt` to re-send. A Codex
     rate-limit snapshot crossing 100% marks the ledger and moves the
     conversation with no `failedPrompt`, since the turn it rode may have
     completed.
   - Pi — an assistant `message_end` with `stopReason: "error"` whose
     `errorMessage` opens with `429` (a `budget` window when LiteLLM says
     its budget is exceeded, else `rate_limited`) or `401`, or is the
     provider's `Your authentication token has expired…` refusal
     (`signed_out`), is exhausted with `isTurnRefused`. The `errorMessage` is pi's structured error field, not
     a rendered note; other phrasings stay unclassified until recorded here.

7. **Accounts.** An account is a field of `AgentChoice`, handed to the
   program as an environment overlay (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`) in the
   derived slot; no adapter learns the word. (Amended 2026-10-28: a
   credential is a home, overlaid as above, or a Pi key tag, handed over as
   `LITELLM_KEY_TAG`; `own` is the program's own sign-in. The ledger keeps
   one mark per (credential, window), and a credential is free only once
   every one of its marks has cleared. Vocabulary in
   `2026-10-28-agent-routing-and-credentials.md`.) They are managed in Settings ›
   Agents only this round. A Codex shadow home must be proven to resume a
   thread before it is relied on; until then a Codex account fallback is a
   handoff like Claude's.

8. **Where the default lives.** Each hosting daemon's document; the
   `agents.configure` write names its machine and lands there alone
   (amended 2026-10-09), so resolution stays where the spawn is.

9. **Messaging.** Any worker can message any worker or session on any
   station on the **same daemon**, both ways; mail (`sessions.send`) already
   reaches every session on the daemon, and steering becomes a delivery of
   that one verb. Cross-machine messaging is out of scope.

10. **`stations.models` is agent base reach.** A session reads its own
    station's model catalogue without a grant, so it can choose a model or
    name a fallback (amendment to `2026-09-27-generic-session-grants.md`).

## Consequences

- One function decides; a new layer or rule changes one test table.
- The authored `machine.agent` is the last resort, not the rule: the model and
  effort literals in station code become unnecessary and are removed from
  Brian's setup after the daemon side ships.
- The handoff strategy is SDK surface. Its operations are the contract the
  daemon owes; a new operation is an SDK change.
- The daemon must stand the target before the strategy's first target
  operation and must treat a strategy that never hands the carried
  conversation over as its own choice.
- The Claude exhausted frame must be recorded before the Claude trigger is
  trusted.

## Amendment 2026-10-08: the daemon releases idle conversations

Brian's ruling after dev-brian ran out of memory twice: it held 104 live agents, 97 of them idle. The daemon owns a conversation's lifecycle: working → settled → released → woken.

- **Release.** `agents.release.afterIdleMinutes` (Settings › Agents › Release, and `agents.configure`) sets how long a settled conversation waits. A settled conversation has no turn, no pending dialog, and nothing queued or held for it. After that many minutes the daemon stops its program and records the run's rest as `released`. The record, words, model, skills, clone and grants all stay. With no release written, nothing is released. A conversation can opt out: its run records `keepAlive`, a boolean every `sessions.spawn` of a conversation states (conversations recorded before it read `false`) and `sessions.keepAlive` changes later; a conversation kept alive is not released however long it sits, and one set back to `false` waits its idle minutes from then.
- **Restart.** The boot revive brings back only conversations whose turn the daemon interrupted (`interruptedTurn`) and continues that turn with "Continue the interrupted work." (amended 2026-10-14: a revive used to leave the agent idle, so every update stopped the work in flight). The mark stays until a turn is accepted, across incarnations: a revive cut short by a second stop, or one whose program failed to start, is swept again at the next boot. (2026-10-15.) The mark is set by whether the turn was running when the daemon stopped, never by who started it: the person, mail from another agent, a Lead relaying his words and a station's own prompt all continue alike. Two turns never carry it: one the person stopped (a stop whose program had not yet settled when the daemon went down included, and a conversation he put to rest or archived), and one that had already finished. Every other conversation the daemon rested comes back released.
- **Your words win.** (2026-10-14.) Every revive says what follows it, a required `then` on `sessions.revive` with no default: `continue` speaks the continue instruction when the conversation carries `interruptedTurn`; `words` leaves the turn to the prompt the caller sends next, and that prompt, once the program accepts it, clears the mark. The person's words are always `words`: his prompt to any resting conversation, and a station relaying his words (Workers' reply, a lane relaying what he said). Nothing from him is `continue`: the boot sweep, mail reviving its recipient, a station's own revive or its own prompt to a released conversation, and a bare Revive press (he can say "carry on" himself, or press Revive to have it carried on).
- **Waking.** (2026-10-14.) The person's prompt to any resting conversation — rested by him or released by the daemon — revives it first with `then: "words"`, in the session host, inside the one `sessions.prompt` invocation: the composer sends once, shows his words at once under one loader, and retries that same invocation, so his send never waits on a separate revive. A station's prompt still wakes only a released conversation; his own rest stands against a station until he revives or writes. Mail already revives its recipient.
- **Compacting a resting conversation.** (2026-10-14.) Compaction never refuses a resting conversation, whoever rested it and whoever asks — the person's `/compact`, a station's `sessions.configure` (cold compaction, babysitting, lanes). The session host revives it without speaking, compacts, then continues the interrupted turn if it carries one, so the continue reads the compacted context and a running continue never refuses the compaction. A compaction the program refuses still continues the turn; the refusal is the caller's to hear.
- **Starting over.** (2026-10-14.) `sessions.restart` — the session menu's Start over, a station's `tend.sessions.restart` — begins a fresh program conversation inside the same session: same id, callsign, card, boards and comments, working folder, station and grants. The old transcript stays on screen above a "Started over" divider; nothing is carried into the new conversation, not even a note, because the board and the workspace are what the session remembers and anything Tend wrote would be words nobody said. A running turn is stopped first; a resting conversation stands again without continuing an interrupted turn. A later program switch hands on only what was said since. It is not an agent tool: an agent asking from inside its own turn would stop the turn that asked.
- **Face.** The board carries `released: true`. The session view shows a released conversation without the Revive press, and the composer wakes it.

## Amendment 2026-11-04: proxied MCP servers

- **Proxied servers.** `agents.configure { proxied: { <name>: { url, pinned? } } }` adds a remote Streamable-HTTP MCP server this machine's daemon proxies to every session through the Tend MCP server; `null` removes it. `pinned` names the server's tools every capable session lists. `agents.policy` answers each as `{ name, url, pinned, signedIn }`, never a token.
- **Settings › Agents › Proxied MCP servers.** Each server stands under its machine, signed in or signed out, with Sign in (Sign in again once signed in), Sign out and Remove. Sign in opens the server's page in the browser and takes the address it landed on, pasted into a masked field. See [Tend holds proxied MCP tokens per machine](2026-11-04-tend-holds-proxied-mcp-tokens-per-machine.md).
