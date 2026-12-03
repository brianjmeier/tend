# Plan: Upkeep in the rebuilt Tend, and Tendies that report themselves (UPK-496)

Plan only. Read on `main` and on `origin/backup/main-before-gardens`. Names in examples are
invented: **Fern** is the owner's computer, keeping Home; **Moss** is the linked machine with the
work garden; **the shelf** is his folder of toolkits and roles; **o/shed** stands for Tend's own
repository. Paths are from the repository root; `B:` means the backup branch.

## 0. Three things the code says against the brief

1. **He has already ruled the cut, three times** (UPK-496 comments;
   `backlog/decisions-2026-11-23.md:1147` FD-R114 "All in your folder", `:1163` FD-R130, `:1221`
   FD-R188 "you assume correctly"): Upkeep, reports included, is a toolkit and role on the shelf;
   Tend gains only general reads. Lean 1 (a `reports` toolkit in Tend) is overruled, and asking
   again was already a mistake once (FD-R188), so it is not an open question here.
2. **The Health watcher is in, not out.** FD-R114 "Also a Health watcher now", and 2026-11-29
   "like before includes the log watcher: yes it does". Lean 3 ("the log watcher is not in the
   first cut") goes against that. Here it is slice 3: after first filing, still in this program.
3. **`tickets` does not read `backlog/`.** `toolkits/tickets/index.ts:210-256` reads Linear only
   (`rows`, `led`, `file`, `closed`, with a Linear secret). Nothing in Tend reads
   `backlog/**/issues/*.md`. A board of Upkeep's backlog needs a source on the shelf.

Also: the four reads the old map called missing (`backlog/upkeep/set-up-map.md` §5) are on `main`
(UPK-497 to 501, in-review): `tend.build` (`packages/tend/src/tend.ts:109`), `runsOn` on the
roster entry (`ports.ts:26`), `tend.calls` (`tend.ts:172`; `RecentCall`, last 20, `ports.ts:254-260`)
and `tend.troubles()` (`tend.ts:173`, `:490`; `health.ts:58-66`). `tend.onMachine` (`tend.ts:115`)
rides `tools.run` (`apps/daemon/src/compose.ts:648`), which is `unkept` (`procedures.ts:469`);
mail is `kept` (`:473`). **Nothing is missing in Tend for slices 1 to 3.**

## 1. What the old one did

Core held reports (`B:apps/daemon/src/reports/reports.ts`). `reports.file`
(`B:packages/tend/src/catalogue.ts:1560-1578`) took `title, tried, happened, expected, evidence`
from any agent. The daemon attached:
- the session (callsign, station and its version, program, model);
- the build and the machine;
- the last five journaled calls with their answers (`reports.ts:12`, `:121-124`).

It folded a filing into a report by key (`foldOf`, `:53-58`): the last refused call whose answer
the reporter quoted, else the evidence. It kept a count, the first 25 filings and a revision for
incremental reads. `reports.list` and `logs.groups` were fanned across every machine
(`B:apps/daemon/src/machines/remote-routing.ts:1059-1060`). The Upkeep station
(`B:examples/stations/<owner>/stations/upkeep/README.md`) pulled both machines' reports every minute
and mailed them, eight at a time, to one standing **keeper**. The keeper merged, marked not-Tend,
asked the reporter or him, or wrote a spec. Builders started on the spec at once and landed on
main or held. A log watcher filed new log groups every five minutes, and a station-fix loop
(`landFix`) sat beside all this.

**What was good.** The facts were attached by code, so a reporter never had to know its own build.
Folding was code. There was one keeper, so he talked to one conversation. Reading across
machines was incremental.

**What went wrong** (`B:.scratch/upkeep/triage-2026-10-21.md`): per-report "uplifters" relaunched
up to 54 times with no cap (issue 6); his own reports arrived empty (issue 7); folding on a quoted
answer missed reports that did not quote it; two loops made a big, stateful station.

**What 21 Oct changed, ruled again on 28 Nov (FD-R130):** one keeper owns the backlog, folds
duplicates, asks the reporter for facts, asks him only product decisions, and writes the specs; a
spec with no product decision is built, reviewed and lands on main by itself; installs stay his;
three Builders at once.

## 2. The cut: Tend's and his

| Piece | Whose | Why |
|---|---|---|
| `tend.build`, `runsOn`, `tend.calls`, `tend.troubles`, `tend.onMachine` | Tend (done) | General reads; any toolkit routing by model or reporting on a build uses them |
| `upkeep` toolkit: `report`, `here`, `list`, `mark`, sources, component, watcher listener | his, on the shelf | FD-R114 / FD-R188 |
| `upkeep` role (the keeper) | his, on the shelf | Home's Tendy wears only Tend's Gardener, and ids are unique (`set-up-map.md` §4); its words live beside the toolkit |
| The Upkeep garden on Fern over o/shed, its board, three Builders, landing rules | his set-up | Settings and the role's words; no code |
| Landing on o/shed (push to main after review) | his set-up plus the repo's docs | §5 |

The shelf travels to Moss on every reload (`backlog/toolkit-plugins/map.md` §5, per the old map).
A shelf toolkit with `base: true` is held by every role on both machines
(`packages/tend/src/helpers.ts:9`).

If he later wants reports for every Tend user, the toolkit moves into `toolkits/` unchanged:
only the role and the repository name his set-up.

## 3. The `upkeep` toolkit (`base: true`, on the shelf)

### Tools as a Tendy reads them

**`upkeep.report`** (verb, held by every role)
- says: "Report a problem with Tend itself: a tool that refused when it should not, answered done
  but did nothing, or said something untrue; a press that did nothing; words that misled you.
  Say what you tried, what happened and what you expected, and paste any lines you saw into
  evidence ([] when none). Tend attaches your name, garden, machine, build, program and model,
  and your last calls with their answers. A report of the same trouble joins the one already
  kept. Not for your own work's bugs: those go to your garden's Tendy."
- input: `{ title: "string", tried: "string", happened: "string", expected: "string", evidence: { type: "array", items: "string" } }`
- answer `done("reported", { machine, number, joined })`, `joined` counting earlier filings of the
  same trouble; an empty field is refused in words naming it.

**`upkeep.here`** (read; only through `onMachine`, refuses a Tendy caller): this machine's rows
since a revision, `{ machine, build, newest, rows }`.

**`upkeep.list`** (read, keeper) says: "Every kept report on every machine, joined by trouble:
number, title, machines, count, first and last seen, state, ticket. Unreachable machines are
named." It fans `upkeep.here` out with `tend.onMachine` to each machine in `tend.roster()`, as
`toolkits/values/index.ts:289-300` and `toolkits/tunnels/index.ts:105-111` do, and merges by fold.

**`upkeep.mark`** (verb, keeper), input `{ number, machine, state: "open" | "ticketed" | "notTend"
| "done", ticket?: path, why }`: a mark in Fern's store. A marked trouble filed again reopens only
when it is `done` and the build differs.

### The record (closed sets are unions; every field required)

```ts
type Facts = { tendy: TendyId; name: string; role: RoleId; garden: TendyId; machine: MachineId;
  build: BuildId; runsOn: RunsOn | null; calls: readonly RecentCall[] }
type Filing = { by: "tendy" | "tend"; at: At; title: string; tried: string; happened: string;
  expected: string; evidence: readonly string[]; facts: Facts | null }   // null for by "tend"
type Kept = { number: number; revision: number; fold: string; title: string; count: number;
  firstAt: At; lastAt: At; filings: readonly Filing[] }                   // first 10 kept
type Mark = { fold: string; state: "open" | "ticketed" | "notTend" | "done"; ticket: string | null;
  why: string; build: BuildId }
```

The facts are gathered on the **reporter's own machine**: `tend.machine`, `tend.build`, its own
roster entry (`actsFor(tend.caller)`, with `runsOn`), and `tend.calls(own)` minus `upkeep.*`.
`calls` reads only Tendies on this machine (`tend.ts:80`, `awayCallsWords`). That is why the
report is filed here, not on Fern. It also makes UPK-502 (`runsOn` across the link) unnecessary
for reporting.

### Where it is kept, and how Moss's reports reach Fern

Every filing is kept **in its own machine's toolkit store** (`tend.store`, per machine,
surviving restarts: `apps/daemon/src/runtime/stores.ts`). Filing never crosses the link, so it is
never refused because the link is down. Fern's `upkeep.list` and sources pull each machine through
`onMachine` → `upkeep.here`, incrementally by revision, like the old `since`. Marks live only in
Fern's store. A down link shows as "Moss unreachable since T", over Moss's last-read rows cached
in Fern's store.

This replaces the old map's "forward to Fern, and fall back to mail". There is no mail fallback,
nobody is woken per report, and no agent folds.

### What folds (code, in `fold.ts`, unit-tested)

The key is the first of these that applies:
1. `call:<name>:<why>` for the last call in `facts.calls` whose outcome is `refused` or `failed`
   (`ports.ts:248-252`), when the report's words quote the first line of its `why`. Ids, numbers
   and times are masked to `#`.
2. `trouble:<kind>:<reason>:<subject>` for a filing by Tend (§4).
3. `words:` and the normalized title, as a last resort that folds only exact repeats.

The machine is not in the key, so the same trouble on Fern and Moss folds into one row at read
time.

### Board sources (Fern; `shape: "list"`, like `tests/own/toolkits/notes/index.ts:14-20`)

- **`upkeep.reports`**: one item per fold; end "3× · Fern, Moss · 2h", word the state (open warn,
  ticketed plain, done quiet); groups New, Ticketed, Closed (the last five).
- **`upkeep.backlog`**: one item per `backlog/**/issues/*.md` with `Project: upkeep` and `Status`
  not `done`, read from the garden's repository with `tend.world` files, grouped by Status in the
  order of "Parked until the first install is tested" (`backlog/README.md:28`).
- **`upkeep.builders`**: the keeper's Builders from `tend.roster()`, with state and result.
- The component **`upkeep.desk`** joins Reports, Backlog and Builders, with the conversation.

## 4. When a report is filed

**By code** (`by: "tend"`, `facts: null`): one listener, `upkeep.watch`, as the keeper only, on
Fern, every 5 min; it looks only where the garden's Automations is on
(`apps/daemon/src/listeners/index.ts:344`). It reads Fern locally and Moss through `onMachine` →
`upkeep.seenHere`, which answers `tend.troubles()` and `tend.refused()` there.
- **A Health trouble group** (`health.ts:58-66`) not yet seen, or whose count doubled since it was
  filed; once per `kind:reason:subject`. Code that threw is among them [infer: not traced into
  `diagnostics.groups()`].
- **A refusal hit three times**: in `tend.refused()` (`ports.ts:246`; `runtime/index.ts:626`), the
  same Tendy, call and masked reason three times in an hour.
- Not filed: a Tendy that ended `failed` (the work's business, not Tend's).

**Only the Tendy knows** (`by: "tendy"`, taught only by `upkeep.report`'s `says`, rung 2 of
AGENTS.md's ladder; no skill): a tool that answered done but nothing happened; words in a `says`,
a refusal or the glossary that misled it; a missing tool; a press the person says did nothing; a
wrong result on the board.

## 5. What the Upkeep Gardener needs written down to land on o/shed

What exists: `AGENTS.md` (the checks `check-types`, `check-deps`, `test`, `test:shell`,
`test:seal`; never touch the installed app; boundaries), `docs/agents/issue-tracker.md` (ticket
files, the README index rule), `docs/agents/triage-labels.md`, `backlog/README.md` (the order),
and the `backlog/upkeep/` tickets.

What is missing, listed here and not written:
1. **AGENTS.md says "Do not push"**, but FD-R130 has a reviewed change land on main by itself. A
   landing section: push to `main` only after an isolated review; rebase on `origin/main`, never
   merge; whole suite green on the rebased head; fast-forward push; what to do when origin moved.
2. **Numbering and closing in `backlog/upkeep/`**: the next `UPK-NNN`; the `Project:` header,
   which `issue-tracker.md` never mentions; `Status: done` with a Comments line naming the commit;
   the README row.
3. **What moves a ticket from `in-review` to `done`**: 48 sit in `in-review` with no written rule.
4. **Slow and flaky suites** (which to run alone; the go-back tracer race): only in personal notes.
5. **Build after a landing, never install**: the build command, keep only the previous build,
   install is the owner's press.
6. **Mirrors to the set-up repository**: when a change is copied there, and how.
7. **What a Builder here never does**: change `native/` signing, touch the installed app's data,
   publish `apps/site`.

## 6. Slices (each a test through Tend's loader, as `tests/own/index.test.ts`, plus a two-machine bench test like UPK-499's)

**S1: a report from either machine shows on Fern's board.** This is the least that does the job.
- Build `upkeep.report`, `upkeep.here`, the store, `fold.ts` (rule 1 and rule 3), the
  `upkeep.reports` source and a one-region component.
- Proof: a Builder on Moss calls `upkeep.report` after a refused call. The source read on Fern
  lists it with machine Moss, Moss's build, the program and model, and the refused call. A second
  filing quoting the same refusal reads count 2. One from a Fern Tendy with the same refusal joins
  the row, which shows "Fern, Moss". With the link down, filing on Moss still answers `reported`,
  and Fern's source names Moss unreachable.

**S2: the keeper.** Build `upkeep.list`, `upkeep.mark`, `upkeep.backlog`, `upkeep.builders`, the
`upkeep` role (the Gardener's words plus the keeper's) and `upkeep.desk`. The three-Builders limit
is code: a supervisor in the toolkit counts the roster and refuses the fourth `garden.start` of a
Builder in the keeper's garden. Proof: a row marked `ticketed` with a path shows ticketed, and a
new filing of it joins without reopening; the backlog source lists only open `Project: upkeep`
tickets in README order; the fourth Builder is refused in words.

**S3: Tend files by itself.** Build `upkeep.seenHere` and the `upkeep.watch` listener. Proof: a
Health group made on Moss files once, shows on Fern, and does not file again until its count
doubles; three refusals of one call file one report; with Automations off nothing files and the
source still reads.

**S4: set-up (no code).** On Fern, Home's Gardener is told the words below. Then UPK-496's proof
runs on the installed build: a Moss Tendy reports; Fern shows it with Moss's build; a second
filing folds; the keeper writes it as a ticket; one parked ticket is built by a Builder it started
and reaches review.

The words he tells Home: "Start a garden called Upkeep on this machine, in the role upkeep, working
in the repository o/shed. Its board is upkeep.desk. Turn Automations on in Upkeep only."

## 7. Open questions for him (each with a lean)

1. **Automations on in Upkeep's garden only?** The watcher (S3) and the top-up to three Builders
   need it. FD-R114 said "Off everywhere first". *Lean:* on for Upkeep only, at S4, since he also
   asked for the watcher now.
2. **Does a refusal seen three times file even when Safety refused it on his own rules?** *Lean:*
   no. File only refusals whose reason is Tend's, not a Safety verdict. This needs `RefusedCall` to
   say who refused, which is a small general field.
3. **The landing rule in AGENTS.md (§5.1).** *Lean:* a reviewed Builder of the Upkeep garden pushes
   to `main` fast-forward only, and anything else still asks.
4. **Does his own "Report a problem" come back as a press for the person?** *Lean:* yes, later. It
   is the same `upkeep.report` called by the person, whose facts are the window's. It is not in S1.
5. **Does an old report backlog matter?** The old daemon's reports are not carried over. *Lean:* no;
   the 63-report triage is history.

## 8. What I did not read

Whether `tools.run` runs a shelf toolkit's tool on Moss with the same code as Fern's after a
reload (beyond the old map's claim); `stores.ts` and the loader in full; whether a source's read
needs Automations (assumed not); `diagnostics.groups()` for which faults become Health groups.
Not read by the brief: the shelf's contents, the installed app's data, and any Moss machine.
