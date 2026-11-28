# Upkeep in Gardens: what a toolkit can do today

Read-only map for "Upkeep is set up in Gardens and tested: the Gardener of this repository's garden, on this Mac" (`backlog/upkeep/issues/496-upkeep-set-up-in-gardens.md`).
Read from `~/dev/tend-worktrees/frame-joined` at `5657e418c4`. Paths are from that root. Nothing was run, written or started there.
"[read]" means I read the lines cited. "[infer]" means I drew it from code I read but did not follow to the end, or no test proves it across two daemons.

Two names used below. The Mac's daemon calls itself `local` (`packages/protocol/src/garden-home.ts:3`). The linked machine is "the devbox".

## 1. Can a tool on the devbox reach a garden on the Mac?

Yes, by two roads. Both exist today. Neither needs anything new.

**How the link runs.** The Mac dials. The devbox serves one link back to it and keeps that link as `upward` (`apps/daemon/src/compose.ts:956-969`). On the devbox, the link to `local` is that `upward` link, and no other machine is linked (`apps/daemon/src/machines/here.ts:129-150`, line 134). The devbox reads the Mac's listing of Tendies over it (`here.ts:146`). So the devbox's roster holds the Mac's Tendies, Upkeep included (`apps/daemon/src/machines/shown.ts:45-47`). [read]

**Every procedure goes through one router.** It sends a procedure to the machine that hosts the Tendy it is about, or to the machine it names (`apps/daemon/src/machines/route.ts:63-78`). The far side answers only what is about a Tendy it hosts or about itself (`route.ts:163-194`). Two more checks apply on the far side: a Tendy's hand is believed only from the machine that hosts it (`apps/daemon/src/machines/far.ts:31-35`), and a press in the person's hand is believed only when the Mac relays it (`far.ts:18-27`). [read]

| What | Mac to devbox | Devbox to Mac | If the link is down |
| --- | --- | --- | --- |
| Mail to a Tendy (`tend.mail`, `messages.mail`) | yes, tested (`compose.test.ts:2634`) | yes, tested (`compose.test.ts:3708`, `3742`) | kept and delivered once when the link returns, in the order sent (`compose.test.ts:3757`; `packages/protocol/src/procedures.ts:425` marks `mail.deliver` "kept") |
| A toolkit's own tool run on a machine (`tend.onMachine` → `tools.run`) | yes, tested (`compose.test.ts:8343-8370`) | yes by the code (`here.ts:134`, `route.ts:53-57`), no two-daemon test [infer] | refused, never kept (`procedures.ts:421`, "unkept") |
| An ask | the asker's own only (`packages/tend/src/tend.ts:349-352`, `packages/protocol/src/ask.ts:5`) | a devbox Tendy's ask shows in the app on the Mac and is answered there (`compose.test.ts:4154`) | an answer waits for the link (`compose.test.ts:3995`) |
| Settings, renames, comments, board changes about a Tendy | yes (`compose.test.ts:2514`, `2675`, `3182`) | yes (`compose.test.ts:3655`) | kept (`compose.test.ts:3995`) |
| Linking machines, writing `machines.linked` | only the Mac (`here.ts:135-136`) | refused (`far.ts:97`, `route.ts:60-61`) | n/a |
| Health's report of a machine (`daemon.report`) | the app on the Mac asks either machine (`procedures.ts:424`, addressed by machine) | n/a | n/a |

**What a tool cannot do across the link.** It cannot raise an ask in a garden on the Mac. An ask is its asker's own (`tend.ts:349-352`). A toolkit's own code running on the Mac acts in Tend's hand, and `askerOf` gives no Tendy for that hand, so its ask is refused (`ask.ts:5`). It cannot draw a region on a Mac board from the devbox. A draw goes to the caller's own garden (`tend.ts:357`). A toolkit's tool run with `tools.run` acts for Home's garden (`apps/daemon/src/runtime/index.ts:406-416`). [read]

**The smallest mechanism to ride.** A toolkit of his, say `upkeep`, in his folder. The folder is handed to the devbox by itself (`backlog/toolkit-plugins/map.md` §5). With `base: true`, every role on both machines holds it (`packages/tend/src/helpers.ts:9`). It needs three tools:

- `upkeep.report`, called by any Tendy. It gathers what it can read and calls `tend.onMachine("local", "upkeep.file", report)`. The `values` toolkit already reads its own store on another machine this way (`toolkits/values/index.ts:289-300`).
- `upkeep.file`, run on the Mac. It folds the report into the toolkit's store there and mails Upkeep only when the report is new.
- A fallback for when the link is down, where `onMachine` is refused. `upkeep.report` mails the report to Upkeep by name instead. That mail waits for the link (`compose.test.ts:3757`), and Upkeep files it with `upkeep.file` when the mail arrives.

Mail alone also works. But then every report wakes Upkeep for a turn, and an agent does the folding, not code.

## 2. Which of the daemon's facts can a toolkit's tool read?

A tool gets one `Tend` (`packages/tend/src/tend.ts:76-131`).

| Fact | Readable? | How, or why not |
| --- | --- | --- |
| The machine | yes | `tend.machine` (`tend.ts:79`) |
| The caller's role and garden | yes | `tend.caller.role`, `tend.caller.garden` (`packages/tend/src/ports.ts:9-13`) |
| The caller's name, parent, worktree, state, turns, result | yes | `tend.roster()`, each entry (`ports.ts:15-26`) |
| What the caller was told (brief, lines said, presses) | yes | `tend.told(tendy)` (`tend.ts:127`; shape `packages/protocol/src/procedures.ts:44`) |
| Calls refused by the gate, for Tendies the caller sees | yes | `tend.refused()` (`tend.ts:130`; `runtime/index.ts:516`) |
| What a garden has chosen for programs and model ladders | yes [infer] | `tend.setting("programs", …)` or `"models.ladders"`. The host reads any declared setting for the caller's garden (`compose.ts:526`, `runtime/index.ts:512`). That is the garden's choice, not the program running now. |
| The build | no | `Tend` has no build. `tend.code()` gives the SDK folder and the state of his folder, not the build (`tend.ts:70`, `compose.ts:545`). The build is only in Health, which the app reads (`packages/protocol/src/health.ts:52-56`, `apps/daemon/src/serve/index.ts:191`). |
| The caller's program and model | no | A roster entry has neither (`ports.ts:15-26`). `tendies.hosting` opens only to the app (`compose.ts:683`). |
| The caller's last calls | no | Nothing in `Tend` lists them. `tend.checked()` gives only what allowed the current call (`tend.ts:129`). |
| The caller's transcript | no | `tendies.transcript` opens only to the app (`compose.ts:643`). |
| Health's troubles | no | `daemon.report` opens only to the app (`compose.ts:758`). Its groups have a kind, a reason, a subject, words, a count and when first and last seen (`health.ts:57-75`). |

A toolkit's code does run with the whole `World`: files, processes, network (`backlog/toolkit-plugins/map.md` §4). So it could read the app's credential file and ask the socket for `daemon.report`, or read log files. That is not an interface, and it breaks with any change inside Tend. Do not build on it.

The old Upkeep's core reports carried the build, the program and model, and the last five calls from the call journal. They folded on the last failed call the report quoted, or on its evidence (`git show origin/backup/main-before-gardens:apps/daemon/src/reports/reports.ts`, lines 12-13, 53-58, 89-97, 121, 135-139). So "the same trouble folds" leaned on the last calls, which a toolkit cannot read today.

## 3. Where reports can be kept so folding works across machines and restarts

| Where | Survives a restart | Seen by both machines | Who writes it |
| --- | --- | --- | --- |
| The toolkit's own store (`tend.store`) | yes, it is a part of the daemon's state document (`apps/daemon/src/runtime/stores.ts:28-49`; `runtime/index.ts:198`) | no, one store per machine. But either machine reaches the other's store through `onMachine` with its own tool, so the Mac's store can be the only one. | the toolkit's code |
| A Tendy's own store | yes | no | that Tendy's tools (`runtime/index.ts:686`) |
| A list setting the toolkit declares, chosen at Home | yes | yes, the devbox reads Home's settings (`compose.test.ts:3172`, `3697`) | the person only. `Tend` reads settings and never writes them (`tend.ts:118`). |
| A file in this repository's `backlog/` | yes | the devbox has no checkout of this repository, so only through git | Upkeep's program, on the Mac |

**Recommended.** Fold in the toolkit's store on the Mac, through `upkeep.file`. One store means one fold key, whichever machine filed it, and it survives restarts. A row becomes a ticket file when Upkeep writes it into `backlog/` on the Mac. The store row then keeps the ticket's path, so a later report of the same trouble adds to that ticket.

## 4. What his own folder can ship today

His folder is loaded beside Tend's own: `<folder>/toolkits/*` and `<folder>/roles/*` (`backlog/toolkit-plugins/map.md` §1). One file that fails now refuses only itself. Each entry of his is refused on its own (`apps/daemon/src/registry/index.ts:135-147`, `163-169`), so that step of the toolkit plugins plan is in.

- **A role.** Yes. The examples ship roles from the person's folder (`tests/own/roles/greeter.ts`; `tests/own/README.md:8-23`). A role's words are its skills (`packages/tend/src/role.ts:19-31`, `skillsOf`). It cannot reuse the id `gardener`: two entries with one id are refused (`registry/index.ts:163-169`). Home's own Tendy always wears Tend's Gardener (`apps/daemon/src/tendies/index.ts:435-436`). So "a Gardener that is Upkeep" means one of two things. (a) A role `upkeep` in his folder, whose words copy the Gardener's (`roles/gardener/index.ts:3-13`) and add Upkeep's. (b) The stock Gardener heading the garden, carrying the `upkeep` toolkit under "Toolkits each role carries here" (`apps/daemon/src/settings/tend.ts:55-110`), with Upkeep's words in its start brief. A toolkit carries no words of its own: `ToolkitDeclaration` has no skills (`packages/tend/src/toolkit.ts:136-149`).
- **A listener that looks by itself.** Yes. The Follow-ups and Reviewers toolkits declare one (`tests/own/README.md:185-230`). Automations is a setting of each garden, off by default (`compose.ts:131`). It is read for the garden where the Tendy stands (`compose.ts:422-427`). When it is off:
  - no declared or added listener looks (`apps/daemon/src/listeners/index.ts:339-342`);
  - a listener a Tendy adds is kept but answers that it does not look (`runtime/index.ts:171`, `385`);
  - a Tendy whose turn a restart cut is not revived (`apps/daemon/src/boot/revive.ts:20`).

  It does not stop mail from waking a Tendy, or a tool from running. I found no automations check on those paths [infer]. So Upkeep can be woken by reports with Automations off. Only a watcher that looks on its own needs it on, and then only in Upkeep's garden.
- **A board region that lists reports.** Yes. A source (`publishes`) reads the store, and a component shows it, as Notes and Follow-ups do (`tests/own/README.md:25-42`, `185-202`; `toolkit.ts:143`, `147`). On the Mac the source reads the Mac's store, which is where the reports are.
- **What only Tend's own folders can do.** Be the role Home wears (`tendies/index.ts:435`), and take an id Tend already ships (`registry/index.ts:165-168`). Nothing else I read is kept for Tend's own folders.
- **His folder travels.** His folder is named on the Mac only, and the devbox gets a copy on every code reload (`backlog/toolkit-plugins/map.md` §5; `compose.ts:563`). The devbox's tools are therefore the same code. `node_modules` and dot-folders do not travel (`map.md` §5).

## 5. What Tend must gain first

Only the facts a report should carry and a toolkit cannot read. All four are general: a toolkit that routes work by model or reports on the build would use them too. Each belongs in `Tend` (`packages/tend/src/tend.ts`), filled where the runtime opens a call (`runtime/index.ts:200`).

1. **The build.** `Tend` gives no build, so a report cannot name the build of the machine it came from. Add it beside `tend.machine`, from the build the daemon already holds (`compose.ts:218`). General.
2. **A Tendy's program and model.** Neither is on a roster entry or anywhere a toolkit reads. Add both to the roster entry, or as a read like `tend.hosting(tendy)` behind the same check `tendies.hosting` makes (`compose.ts:683`). General.
3. **A Tendy's last calls with their outcomes.** These were the old fold key and its evidence, and no read gives them now. Add a short read of the runtime's recent calls for a Tendy the caller sees. I did not find a kept journal of calls in the runtime, so this needs a short kept tail first [infer]. General.
4. **Health's troubles on this machine.** `daemon.report` opens only to the app. Add a read of the same groups for toolkit code. General. Only the watcher in question 4 of section 6 needs it, so it can come after the other three.

Not gaps. These are Upkeep's own and belong in his toolkit: the shape of a report, its fold key, how a row becomes a ticket file, the three-builders limit, the region that lists reports, and Upkeep's words.

Not needed. A kept `tools.run`: mail already waits for the link, so a report filed while the link is down can travel as mail. Settings a toolkit writes: the store does that job.

## 6. The four questions the ticket leaves for him

### 6.1 What is Tend's and what is his setup's

**What it is about.** He ruled that his flows, such as the review loop and the Reviewers garden, are toolkits of his setup and not Tend's core. Tend gains something only where a toolkit meets a missing primitive (`backlog/decisions-2026-11-23.md:1051`, `1055`; FD-R18, FD-R22). The question is whether Upkeep fits the same rule.

**How it works today.** Sections 1 to 4: a toolkit in his folder reaches the Mac from the devbox, keeps one store there, lists it on a board and starts Tendies. It cannot read the build, the program and model, the last calls or Health.

**Options.**
- (a) All of Upkeep in his folder: an `upkeep` toolkit (report, file, the source and the component) and an `upkeep` role. Tend gains the four reads of section 5 and nothing named for Upkeep.
- (b) Reports back in Tend's core, as `reports.file` was before Gardens. Tend then owns a report's shape and its folding, which goes against FD-R18 and FD-R22.
- (c) As (a), with reports filed by mail alone. There is no Mac-side tool, Upkeep folds by reading, and each report costs a turn.

**Recommendation.** (a). Everything except the four reads works from his folder today (sections 1, 3 and 4). For the role, take a role `upkeep` in his folder. Its words then live in code beside the toolkit, not in a brief. The cost is that it repeats the Gardener's words, which can drift from `roles/gardener/index.ts:3-13`.

### 6.2 Do the 21 October rulings carry

**What it is about.** On 21 October he ruled for the old Upkeep:
- one keeper owns the backlog, with no agent for each report;
- it folds duplicates, asks the reporting agent for facts, and asks him only product decisions;
- a ticket with no product decision is built and lands without his go-ahead;
- installs stay his;
- three builders at once.

The ticket asks whether these hold for the new one.

**How it works today.**
- One keeper: Upkeep is one Tendy, and code does the folding (section 3).
- Asking the reporter: mail reaches a devbox Tendy from the Mac (`compose.test.ts:2634`).
- Builders: Upkeep starts them with `garden.start`.
- Three at once: nothing in Tend limits how many run. The limit would be the toolkit's, counting its Builders on `tend.roster()`.
- Landing: Tend's Builder ends at a draft, and what its pull request owes is not its business (`backlog/decisions-2026-11-23.md:1049`, FD-R16). In his setup, the review loop is what takes a change past the draft (`tests/own/README.md:123-143`).
- Installs: no tool installs.

**Options.**
- (a) Carry all of them. Builders work in worktrees, his review loop reviews, and an approved change with no product decision lands. Upkeep never installs. The toolkit holds the limit of three.
- (b) Carry them, but every landing waits for his press.
- (c) Rule them again for Gardens.

**Recommendation.** (a). Each ruling maps onto something that exists: the review loop for landing, the roster for the limit, no install tool. It keeps the old Upkeep's pace. It needs the review loop in his folder on the Mac garden's Builders.

### 6.3 Automations

**What it is about.** Upkeep "needs to look by itself", and Automations is off for him until he says otherwise.

**How it works today.** Automations is set for each garden, and off by default (`compose.ts:131`, `422-427`). Off stops listeners from looking (`listeners/index.ts:339`), and stops a cut Tendy from being revived after a restart (`boot/revive.ts:20`). It does not stop mail or tool calls (section 4). So reports reach Upkeep with Automations off everywhere.

**Options.**
- (a) Off everywhere. Upkeep acts only when a report or his words arrive. That is enough for everything the ticket's proof asks for. Upkeep does not start its next Builder by itself when one ends, unless the ending mails it. After a restart, Upkeep waits for words.
- (b) On in Upkeep's garden only. Its listener can top up to three Builders and pick up a report left in the devbox's store. It also revives Upkeep after a restart. The devbox garden stays off.
- (c) On everywhere.

**Recommendation.** (a) to prove the ticket. Then (b) once he wants builders started without him, since (b) turns on looking only for the one garden that needs it.

### 6.4 What "like before" must keep

**What it is about.** The old Upkeep did two things. It filed and folded reports from any machine. A log watcher also read the daemons' logs and filed what it found (`.scratch/upkeep/triage-2026-10-21.md:182`). Does the new one need both?

**How it works today.** Filing and folding work from his folder, but without the build, the program and model, and the last calls (section 2). No toolkit can read logs or Health's troubles through `Tend`. Health on the Mac already shows both machines' troubles to him, because the app asks each machine for `daemon.report` (`procedures.ts:424`, `compose.ts:758`).

**Options.**
- (a) Filing and folding only. Needs gaps 1 to 3 of section 5.
- (b) Filing, folding and a watcher that reads Health's troubles. Needs gap 4 as well, and Automations on in Upkeep's garden.
- (c) A watcher that reads the log files through `World`. It works today, but ties his toolkit to where Tend keeps its logs and how it writes them.

**Recommendation.** (a) now, (b) next. Health already shows him the troubles, so the watcher is a second reader, not a missing one. Gap 4 is small and general when he wants it. Avoid (c).
