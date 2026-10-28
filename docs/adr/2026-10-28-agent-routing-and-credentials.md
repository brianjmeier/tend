# Agent routing and credentials: the words for where a conversation runs

Date: 2026-10-28
Status: accepted. Design `.scratch/fallback-model/design.md` §2; Brian's
rulings of 2026-10-28: move up at every freed higher rung, two moves per
credential at a time; a pin names a ladder and holds until unpinned.
Amends `2026-09-30-agent-policy.md` Decisions 4 and 7.

## Context

Tend had one fallback ladder and about ten functions in the conversation
host that each decided when a conversation leaves and comes back. They
disagreed: a conversation went back only to the first rung it left, while a
held one woke onto the best free rung; a hand move was undone at the next
reset; every conversation armed its own timer, so at a reset they all moved
at the same second. The words for what a limit counts against, when it is
free and who may run where were never written down once.

## Decision

One pure module, `apps/daemon/src/conversations/agent-routing.ts`, owns
these words. It does no I/O; the ledger it reads is taken at the daemon's
injected clock.

- **Route**: what a conversation runs on, `{ program, credential, model?,
  effort? }` (today's `AgentChoice`, whose `account` is the credential).
- **Credential**: what a limit is counted against, named by the person and
  never holding a secret. A `home` (Claude Code, Codex: a config-dir overlay),
  a `tag` (Pi: `LITELLM_KEY_TAG`, resolved on the machine), or `own` (the
  program's own sign-in). The provider belongs to the model, never to the
  credential.
- **Window and availability**: a credential's limits are named windows. The
  ledger keeps one mark per (credential, window); a credential is free when
  all its marks have cleared (`freeAt`). A mark ends at the reset the
  provider reported, else the credential's declared schedule for that
  window, else a probe or a sign-in decides.
- **Reason**: why a conversation leaves, a tagged event from the
  transports: a spent `limit` on a window (or a warning), `rate_limited`,
  `signed_out`, or a provider `refusal`. `markLeft` turns a reason into the
  mark to commit; the host is the only ledger writer.
- **Ladder**: the ordered routes a conversation walks, with the rules that
  walk them. Rank is a route's index on it. Ladders are named in the agent
  policy, `ladders: Record<name, { rungs, rules, onRefusal?, stations }>`,
  and each names the stations it serves, or `stations: "rest"`: every
  station no other ladder names whose fence admits its rungs, so a station
  that appears later (a `wf-*` workflow station) has it without being
  listed (amended 2026-10-28, R-352). A station serves under one ladder at
  most, a named station always wins over the rest, one ladder per machine
  may serve the rest, and a station no ladder serves has no fallback.
  Rung 33 → 34 turns a `default` ladder that lists stations into the rest
  ladder. Station code never
  names a ladder. A refusal route on another program than one of its rungs
  names its credential, or the ladder is refused when written.
- **Fence**: what a station may run on, a workflow invariant in trusted
  station code, `defineStation({ agents: { programs, credentials?,
  providers?: { deny? } } })`: the programs, per program the kinds of
  credential (`home`, `tag`, `own`), and the model providers it never runs.
  `allowed(fence, route)` (`agent-fence.ts`, re-exported by
  `agent-routing.ts`) answers a refusal or nothing; with the checks that the
  station offers the program and that its model is within the price cap it
  decides every rung a walk may take. It is checked when a ladder is written
  (a ladder serving a station it crosses is refused, naming the station), at
  every walk, at spawn, and at a pin. A station that declares none has the
  allow-everything fence.
- **Resolution at the boundary**: a spawn is resolved once, where it lands
  (`resolveStationLaunch`). Naming a program but no credential, it takes the
  credential of its station's ladder's first rung on that program (`own`
  when there is none); naming no program, it starts on its station's
  ladder's first rung, never the policy's `default` for a station a ladder
  names. The fence then checks the result, and a crossing spawn is refused
  naming the station.
- **Home**: the named ladder a conversation walks back up, recorded on its
  run as `home { kind: "ladder" }` once a limit moves it below the top. The
  station's assigned ladder is the default home; a **pin** names another.
- **Pin**: `sessions.pin { id, ladder }` records `pinned { ladder, by, at }`
  on the conversation's run, and `sessions.unpin { id }` removes it. A pinned
  conversation walks only its pinned ladder's rungs, inside its station's
  fence, until it is unpinned; a pin to a ladder the fence forbids is
  refused, naming the fence. Pin and unpin each move the conversation at its
  next idle to the best free rung of the ladder it now walks. Model or
  effort changes, a hand move and `sessions.configure` never pin or unpin.
  The person always may pin; an agent only through an action its station
  declares (`pinActions.pinLadder` from `tend/kit`), never by a direct call.

`decide({ standing, event, ladder, fence, ledger })` answers `stay`,
`move { to, why }` or `hold { until }`:

1. On a reason, move to the first free allowed rung but the current one;
   none free holds until the first of them frees, `null` when only a probe
   or a sign-in can tell. A warning moves only if the handoff strategy
   moves.
2. On an idle or a wake, if any rung ranked above the current one is free,
   move to the best free rung. A held conversation whose own route freed
   first stays and asks its refused prompt again. An idle conversation off
   its home ladder (just pinned or unpinned) moves onto it whatever the
   ladder's rules say about going back.
3. Moves happen between turns only. The host arms one timer for held,
   released and running conversations at the next moment a decision could
   change, and releases moves through one queue per target credential, two
   at a time.

How a move carries the conversation (handoff, then the failed prompt) stays
in the host adapter.

## Consequences

- A conversation that fell back climbs to whichever higher rung frees
  first; held and running conversations follow the same rule.
- A reset releases conversations gradually, so a reset not yet effective is
  seen on two conversations, not on all of them.
- A hand move keeps `home`, and the conversation still moves up when a
  higher rung of the ladder it walks frees. Only a pin keeps a conversation
  off its station's ladder: a sensitive-code conversation pinned to
  `us-only` (tend-base, then tend-backup) falls to tend-backup on a budget
  limit and comes back to tend-base at the reset, never to Claude Code.
- A single `fallback` written before named ladders became the ladder
  `default`, serving every station the document held (state rung 32 → 33);
  every station walks it as it walked the fallback.
- Brian's own ladders and fences are fallback case 6; it fills these words
  without a new mechanism.
