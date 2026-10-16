# Upkeep fixer: fix a failing station from inside Tend

Status: design, not built. Base: tend `698382945`. Depends on station failure
containment (`f495e30c0`, on `review-checker`: a leaked failure restarts the
station once and its frame reads `restarted-after-failure`) and the
stopped-with-Restart state being built beside it.

Brian's ask: "spin up a fixer agent from right inside tend. The agent should
run locally not on the devbox, from Upkeep."

## What stands today

- **Upkeep** (`examples/stations/brian/stations/upkeep/`) runs on the Mac
  (`local(...)` in `station.ts`). It reads reports (`tend.reports.list`) and
  log groups (`tend.logs.groups`) from both daemons, starts uplifters through
  the Workers delegation lib, walks a model ladder, keeps its cases as pure
  transitions in `memory.ts`, and lands Tend fixes on tend main.
- **Delegation already reaches any local directory.** `WorkspaceChoice` in
  `lib/delegation-admission.ts` has `conversation`, `shared`, `isolated` (a
  managed clone) and `attached` (a `cwd`). A session Upkeep spawns lands on
  Upkeep's machine, so "run on the Mac" needs no new core verb.
- **The Mac owns every station's source.** A devbox station runs what the
  Mac's `host.sync` sent; its owner "activates whatever synced"
  (`docs/architecture.md`, hosting). A fix written on the Mac reaches the
  devbox by the ordinary sync; a fix written on the devbox is overwritten by
  it. The fixer must run on the Mac for both machines.
- **Core already has a fix path that this design replaces.**
  `stations.repair` (`apps/daemon/src/stations/station-repair.ts`,
  `repairBrief` in `station-hosting.ts`) spawns a Tend-briefed session *into
  the failing station*, on *that station's machine*, `cwd` = the person's
  directory, from the Fix press in `Shell.tsx` (`stationFixFor`) and
  `SettingsPage.tsx` (`fixStation`). It is a workflow Tend defines (who fixes,
  where, what they are told), it runs on the devbox for a devbox station and
  edits the carried copy, and it knows nothing of the stack, the tests, the
  station's recent changes, or whether the fix worked.
- **Landing with a guard exists.** `tend.stations.source` returns the digest,
  manifest and `latestChange`; `tend.stations.load` with
  `{ kind: "replace", expectedSourceDigest }` refuses when the source moved
  and writes a History entry with the change message. Workers wraps it as
  `stationSource` / `replaceStation` / `landReplacement`
  (`lib/replacement-verbs.ts`).

## The flow the person sees

**On the failed station.** The stopped card (other branch) shows the error
line and two presses:

    [rotate · Restart]   [wrench · Fix in Upkeep]

`Restart` is core's. `Fix in Upkeep` is Upkeep's own action, rendered by core
from Upkeep's declared title and icon (gap G2); the words say who does the
work, so no caption is needed. It also appears on a station wearing
`restarted-after-failure` (it is running again, but leaked once) and
`reload-failing`. Pressing it opens the fixer's conversation on the desk, the
way Report a problem opens an uplifter (`open: { session }`). Pressing again
while a fixer works opens the same one: Upkeep keys the fixer by station and
failure fingerprint (`findOrCreateSession`).

**On Upkeep's page.** A Stations tier beside reports, one row per fix:
station title · machine · first line of the failure · phase word. Phases, as
one total table over facts (per `docs/agents/station-rules.md`):

| Phase | When | Presses |
|---|---|---|
| Fixing | fixer running, nothing landed | chat · Open fixer · close · Let it go |
| Waiting for reload | landed, the owner has not activated that digest yet | chat · Open fixer |
| Watching | the landed digest runs, hold window not over | chat · Open fixer · undo · Put back |
| Healthy | landed digest ran the hold window with no failure | (done; folds) |
| Failed again | the landed digest failed; fixer told, second try | chat · Open fixer · undo · Put back |
| Needs you | second landing failed, or the fixer called `cannotFix` | chat · Open fixer · undo · Put back · close · Let it go |

The fixer's desk is Upkeep's uplifter desk: its board and conversation, the
failure on top in place of the report.

**With no person present.** Proposal for Brian to decide: a switch on
Upkeep's watcher strip, `Fix stopped stations: on · off`, set by Brian (no
default written for him). On: when a station reaches *stopped* (the one
restart spent), Upkeep starts a fixer on its own. A station that only wore
`restarted-after-failure` and recovered does not start one; that row waits
for the press. Landing without a person follows the autonomy ruling (the
agent lands or holds with a reason), but Upkeep gates it on its own test run
(below), never on the fixer's word. Safety is excluded from the automatic
path in this proposal: an agent rewriting the permission gate unattended is
an authority question, not a bug fix (open question 3).

## What Upkeep needs from core

Only generic seams; none of them names Upkeep, fixing, or agents.

**G1. A read of station health on every reachable machine.**
`tend.stations.health()` → `{ hosts: [{ machine, local, stations: [{ stationId,
title, destinationName, activation: { fingerprint, revision } | null,
conditions: [{ kind, detail, since, count }] }] }], unreachable }` — the same
shape as `reports.list` and `logs.groups`. Upkeep needs it to see a failure
without parsing log text, and to see the fix work (the landed fingerprint is
active and no failure condition stands). Today station code can read neither
another station's conditions nor its activation.

**G1b. The failure carries a bounded, source-mapped stack.** Containment
logs the failure "against that station", but the frame's `detail` is the
message, and the stack's frames point into the built bundle, not the
station's files. The condition (or the log line G1 links to) should keep the
first ~20 frames mapped to `<destinationName>/<path>:<line>`. If
`station-build.ts` emits no source map today, that is the gap to close; a
fixer reading bundle offsets wastes its first turns.

**G2. A station may offer an action on another station's failure.** A
declaration on the station, e.g. `offers: { stationFailure: "fix" }`, naming
one of its own `access: "user"` actions. Core renders every offering
station's action (its title and icon) on any frame wearing a failure
condition, and invokes it with `{ stationId, machine }`. Core gives the press
no meaning; it is a slot, like the conversation slots stations draw into. Two
offerers show two presses; an offerer that is itself down shows none. This is
also what lets core delete `stations.repair`.

**G3. A source change revives a stopped station.** When the stopped
station's source fingerprint changes, hosting activates the new version as an
ordinary reload (clears `stopped`; the restart budget starts fresh for the
new fingerprint). Without it a correct fix sits on disk until someone presses
Restart. This belongs on the stopped-state branch; it is named here so that
branch builds it.

**Not a gap: spawn on a chosen machine.** Upkeep is local, so its spawns run
on the Mac. Adding "spawn on machine X" to core would make placement a core
decision; the station's own machine already decides it.

**Removal.** Once G2 lands, delete `stations.repair`, `repairBrief`,
`station-repair.ts` and both Fix presses. Keep what `repairBrief` does for
*settings refusals*: that is Configure's job (`needsSetup`), not a fix, and
moves to the Configure press rather than dying with repair.

## The brief

Upkeep composes it in `brief.ts` beside `reportBrief`, from reads it makes at
start (never from the agent):

1. `Fix <title> — <condition> on <machine>, ×<count> since <since>.`
2. The failure: message, then the mapped stack (G1b).
3. Where the source is: the stations root's `<destinationName>` resolved to
   the ai-sharing path (`~/dev/ai-sharing/brian-setup/tend/contexts/<name>`),
   and that the fixer's clone mirrors it at `brian-setup/tend/contexts/<name>`.
4. What changed lately: `stations.source(...).latestChange` and the last three
   `stations.history` entries (author, subject, files). A failure that starts
   right after a change is usually that change.
5. The station's log groups from `logs.groups`, filtered to its id.
6. The station's README, `docs/agents/station-rules.md`, and the test command:
   `bun test contexts/<name>` from `brian-setup/tend` (its `bunfig.toml`).
7. The rules: write the failing test first from the stack; change only
   `contexts/<name>/` (its `lib/` is that station's own copy; a cause in a
   lib other stations also copy goes in the summary as a follow-up, not
   into other stations); never touch `~/.config/tend/`; call `landFix` with a
   summary when the test is green, or `cannotFix` with the reason.

## How the fix lands

The fixer works in an **isolated clone of ai-sharing** (a managed repository
added to the catalog, `UPKEEP_SETUP_REPO`), never in the live checkout. It
commits on a local branch in the clone and calls Upkeep's `landFix({ summary })`.
Upkeep's code, not the agent, then:

1. Runs `bun test contexts/<name>` in the clone. Red refuses `landFix` with
   the output; the fixer continues.
2. Calls `tend.stations.load` replace from the clone's `contexts/<name>` with
   the `expectedSourceDigest` it read when the fixer started, and the change
   message `Upkeep fixer · <callsign>: <summary>`. If Brian or another agent
   changed the station meanwhile, the load refuses and the fixer is told to
   take the new source and re-apply.
3. Commits the station's paths in the live ai-sharing checkout with the same
   message (`git commit -- brian-setup/tend/contexts/<name>`), and only those
   paths. It does not push (open question 2).

The replacement writes the live setup, so Tend's reload (2 s quiet window)
and G3 activate it; for a devbox station, the next `host.sync` carries it.
The tend mirror (`examples/stations/brian/`) catches up on the ordinary
mirror run; the fixer does not edit tend.

## How Upkeep knows it worked

Upkeep hears G1 through its `stationHealth` section, which Tend runs at
start and whenever a station's frame changes on either machine, and moves the
row by the table above; the minute pass only counts the hold window on the
health last heard:

- **Waiting → Watching** when the owner's activation fingerprint is the one
  the landing returned. For a devbox station that also covers the sync.
- **Watching → Healthy** after a hold window with no failure condition on that
  fingerprint. Proposal: 10 minutes or three of the station's own loop passes,
  whichever is longer. The fixer is told and rests.
- **`reload-failing`** (the fix does not build): the build error goes back to
  the same fixer as a new turn; the row stays Fixing.
- **Failed again**: the new failure goes to the fixer once; a second landing
  that fails moves the row to **Needs you**, and with the switch on Upkeep
  starts nothing more for that station until Brian presses.
- **undo · Put back**: Upkeep reverts its own commit in ai-sharing and lands the
  previous source the same guarded way; the station returns to what it ran
  before (stopped, if that is what it was).

## Alternatives

**A. Upkeep fixer on G1–G3, clone + guarded landing, core repair deleted.**
(Recommended.) The fix workflow lives in a station Brian owns and edits; core
gains three generic seams (a health read, a failure slot, revive-on-change)
and loses one workflow. Cost: three core changes before the full flow works,
plus a source-map gap that may be real work.

**B. Upgrade core `stations.repair`.** Make the spawn local, add stack,
history and tests to `repairBrief`, add a health watch. Smallest diff, ships
fastest. But Tend defines the fix workflow, its brief and its machine choice,
which AGENTS.md rules out, and Brian cannot change how fixing works without
changing core.

**C. Upkeep only, no core change now.** The log watcher already sees the
contained failure as a `threw`/`error` group logged against the station;
Upkeep lists those in its Stations tier with `wrench · Fix` and runs the same
brief and landing. Health = "no new group for that station since the landing
and its History shows the landed digest". Ships with no core work and proves
the brief and landing; but there is no press where the failure is, health is
inferred from log silence, and it reads log text. A sensible first slice of
A: build C's station side, then switch its inputs to G1/G2 when they land.

**Variant for G1: core files a report.** On a contained failure the daemon
files a report (a new `by: "daemon"` filing), and Upkeep's existing report
flow picks it up. Reuses folding and the two-machine listing, but a report
means "a problem with Tend", and it still gives no "healthy again" signal.

## Open questions for Brian

1. **On its own?** Should Upkeep start fixers unattended when a station is
   stopped (the switch above), and may such a fixer land without your press
   when Upkeep's test run is green?
2. **Push?** Upkeep commits the fix in the live ai-sharing checkout. Should it
   also push ai-sharing main (your push-to-main rule for brian-setup), or
   leave the commit for you or the mirror run?
3. **Safety and Upkeep itself.** Exclude Safety from unattended fixes? And
   who fixes Upkeep when Upkeep is the stopped one: Restart only, or a Workers
   session you start by hand (with core repair gone there is no third way)?
4. **Delete core Fix?** Agree to delete `stations.repair` and its two presses
   once G2 lands, with settings refusals moving to Configure?
5. **Which model** do fixers start on: the uplifters' ladder, or their own?
6. **Hold window:** is 10 minutes / three loop passes the right "healthy"?
7. **Slice order:** C first (no core change, proves brief and landing), then
   G1/G3, then G2 and the core deletion?
