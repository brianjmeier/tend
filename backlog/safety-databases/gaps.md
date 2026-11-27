# Safety and Pantry: old station app vs the new garden app — 27 Nov

Old = ref `origin/backup/main-before-gardens`; `S/` = `examples/stations/brian/stations/` on that ref.
New = `brian/frame-joined` at 329a17d945, paths relative to `/Users/brianmeier/dev/tend-worktrees/frame-joined`.
The owner has already ruled the two biggest gaps (`backlog/decisions-2026-11-23.md:1043-1044`, FD-R11, FD-R12, both "Not built yet").

## 1. Safety, old: what a person saw and did

The Safety station had its own page in the station list (`S/safety/station.ts:476-478`, title "Safety", icon "hand"), redrawn every 30 s (`:485-491`).

| Thing | Where | path:line |
|---|---|---|
| **Refused** plate: every refused or "Checker down" call since the daemon started: time, caller (and "run by <station>"), the call, a verdict chip, the reason in red | Safety page | `S/safety/tend.view.tsx:94-118, 215-218` |
| **Allow once** on a refused call: it runs once more, exactly as made, and the agent hears that it may retry | Refused row | view `:110`; action `S/safety/station.ts:520-531` (person only) |
| **Always allow** on a refused call: adds that exact call to its kind's allow list and runs it once; refuses if the words would read as a pattern | Refused row | view `:111`; action `station.ts:532-546` |
| **Rules** plate: every pattern by kind (Shell, Edits, Reads, MCP tools, Tend calls, Web, Other) × tier (Allow, Deny, Ask the reviewer, Always deny), the rules file path, × to remove one | Safety page | `tend.view.tsx:120-132, 219-223`; action `station.ts:547-562` |
| **Add rule** form: Calls / Then / Pattern | Safety page top | `tend.view.tsx:134-160, 199` |
| **Decisions** plate: a lead's proposal with editable text and expiry, what saving ends, **Save** / **Discard**; saved ones with scope, time left and **Revoke**; "held on <machine> only"; a warning if the store is unreadable | Safety page | `tend.view.tsx:49-92, 206-214`; actions `station.ts:563-598` |
| Mail to the person when a lead proposes a decision ("Safety › Decisions, <id>") | conversation mail | `station.ts:599-613` |
| **Every check** plate: all checks since start, allowed ones too | Safety page | `tend.view.tsx:224-227` |
| Health line: last verdict time, answered/unavailable in the last 10 min, the route reviewers run on | Safety page | `tend.view.tsx:162-167, 202` |
| **Reviewers** plate: each rung of the safety ladder: in use / standing by / spent with why and when it is tried again | Safety page | `tend.view.tsx:169-190, 205`; `S/safety/README.md:113` |
| Banners: an outage alert; "The checker could not answer some calls, so they were refused" | Safety page | `tend.view.tsx:201-204` |
| Outage mail: one after 15 min and 2+ failed checks naming the cause; one "Safety is reviewing again after N minutes"; once per refused session while every rung is spent | mail to the person | `S/safety/outage.ts:43-71`; `README.md:153-163` |
| Reviewer model and ladder chosen under Settings › Agents › Safety, with a $0.50/1M input price ceiling | Settings | `README.md:95-100` |

Timeouts and failures: a check waited up to 30 min for a verdict (`README.md:129`); a quiet reviewer was nudged once after 20 s, then replaced, then the check refused (`README.md:142-152`); a failed reviewer was reported and replaced with back-off (`README.md:133-140`).
The old app also never raised a "needs you" per refused call. The person had to open the Safety page. The page and its presses were how a refusal got undone.

## 2. Safety, new: what a person sees and does

| Thing | Where | path:line |
|---|---|---|
| Safety per garden: "Reviews each call" / "Lets every call through" | Settings › Home and gardens › Tend | `apps/daemon/src/compose.ts:124` |
| Rules as one raw JSON value (bash plus tend.edit/read/mcp/web/other/tend, each allow/deny/check/denyAbsolute) | Settings › Safety rules | `toolkits/safety-rules/index.ts:62, 116` |
| Decisions list: Says, Grants (Allow / Refuse / Read-only git), On, Pattern, Role (Every role), Until; Add / Save / Cancel | Settings › Safety rules | `index.ts:48-60, 117` |
| The reviewer as an ordinary Tendy in the tree, role "Safety reviewer"; its transcript shows the check as mail | garden tree, transcript | `roles/safety-reviewer/index.ts:3-15`; run report "Safety" |
| A refused call in the blocked Tendy's transcript, "command blocked" and the reason in red; after a reload only "command stopped · Stopped." | transcript | run report "Safety" (screens 24, 33) |
| Nothing else: the toolkit publishes no source and draws no part | — | `index.ts:161, 176` (`publishes: {}`, `parts: {}`) |

The daemon holds more than is shown. The gate keeps a journal of every check (`apps/daemon/src/gate/index.ts:153`, `put` → `journal.put`), and the runtime offers `journal()`, `allowOnce(check, by)` (person only, clears that call's standing refusal) and `dismiss` (`apps/daemon/src/runtime/index.ts:122-124, 669-670`; `gate/index.ts:399-410`). **No procedure, view or press calls any of them.** A grep for `.journal(`/`.allowOnce(`/`.dismiss(` outside tests finds only the definitions.
A refusal "stands until the person speaks" (`toolkits/safety-rules/index.ts:107`). Speaking means typing or pressing on that Tendy (`gate/index.ts:161, 178, 423`), which clears the count for *all* its refusals, not one call.
Review timeout: 40 s and then refuse (`toolkits/safety-rules/review.ts:3, 189`). The old wait was 30 min with a nudge.

## 3. Safety gaps, most missed first

| # | Old had | New lacks | Smallest close in new terms | Data in daemon? |
|---|---|---|---|---|
| 1 | Allow once on a refused call | No way to let one call through; the person can only speak to the Tendy, which clears every refusal but runs nothing | **An ask on the blocked Tendy** (FD-R11): question "Safety refused `<call>`: <reason>" with choices Allow once / Always allow / Refuse, so it shows under Needs you and Next. Answer → `runtime.allowOnce(check, person)`. Precedent: `packages/tend/src/owing.ts:37-45` raises an `ask` with a `Trouble` | Yes: journal + `allowOnce` exist, unwired |
| 2 | Always allow (append the exact call to the allow list) | Must hand-edit JSON in Settings | The same ask's second choice: add `{ grants: allow, on: command, pattern: <exact call> }` to `safety-rules.decisions`, or to `rules.bash.allow`, keeping the old refusal when the words read as a pattern (`S/safety/station.ts:540`) | Yes: the call text is in the journal entry |
| 3 | A list of refused calls across all agents in one place | Refusals are only in each Tendy's transcript, and lose their reason after a reload | Publish `safety-rules.refused` (list: caller, call, reason, at) from the journal, and a **Safety region** on Home with a per-row press. The list part and the source binding already exist (`packages/protocol/src/garden-board.ts:79-86`) | Yes (journal); its persistence across restart was not verified |
| 4 | Rules shown per kind × tier as chips with × and an Add rule form | Raw JSON | A Settings row control for rules: a `list` control (like `DECISIONS_LIST`, `index.ts:48`) over kind/tier/pattern instead of `{ kind: "json" }` | Yes: it is a setting |
| 5 | Outage: banner, mail once, recovery mail, health counts, ladder plate | Health says "Nothing has gone wrong" while every shell call is refused (run report) | Report a reviewer that cannot start or did not answer as Health trouble, and an ask on Home when N checks fail within M minutes | Partly: refusals are journaled, but no counter or outage state |
| 6 | Every check, allowed too | None | The same Safety region with a "refused / all" switch | Yes: journal |
| 7 | Lead proposes a decision, the person saves or discards it, mail points there | Decisions are written only by the person in Settings; no tool proposes (`index.ts:120-158`: classify, decisions, review, verdict) | A `propose` tool that raises an ask with the text and Until, Save / Discard writing the decision | No |
| 8 | Reviewer model ladder with a price ceiling, read-only state per rung | The reviewer is a Tendy on whatever program its garden runs; out of the box no reviewer starts (run report) | A Settings row on the role (program/model) and the start failure shown as an ask | Not verified |
| 9 | Slow reviews kept (30 min), nudge, replace | 40 s then refuse | A number in `review.ts:3` plus the nudge | — |

## 4. Pantry, old: what a person saw and did

A station page "Pantry", icon "package", passing every 10 s (`S/pantry/station.ts:99-106`). The station list showed a subtitle: running count, "N waiting", waiting for memory/CPU, other stacks running, disk free (`S/pantry/view.ts:83-91`, `presentation.ts:5`).

| Thing | Where | path:line |
|---|---|---|
| Figures: memory asked, databases count · size, schemas count · size, disk free | Pantry page top | `S/pantry/tend.view.tsx:140-145` |
| **In use**: one row per lease: holder name (press opens its session), state (configuring, starting, stopped, paused, paused · kept, waiting…), "unused for 1h20", needs (db/auth/full), size, host:port, age; a failed database's error in red | Pantry page | `tend.view.tsx:94-134, 147-152` |
| **Release** on a lease | In use row | `tend.view.tsx:124-126`; `station.ts:127-132` (person only) |
| **Keep** on a paused holder's lease, which stops the day-long take-back | In use row | `tend.view.tsx:119-123`; `station.ts:121-126`; `README.md:136` |
| **Waiting for a database**: queue with what each waits for and since when | Pantry page | `tend.view.tsx:153-160` |
| **Free**: idle or stopped databases, and whom one was taken back from and why | Pantry page | `tend.view.tsx:161-177` |
| **Schemas** (golden volumes): state, database count, last used, build error | Pantry page | `tend.view.tsx:178-193` |
| **Other Supabase stacks running**, with **Stop** (data kept); stopped ones folded | Pantry page | `tend.view.tsx:196-222`; `station.ts:115-120` |
| **Lately**: event log (taken back, failed and removed, …) | Pantry page | `tend.view.tsx:223-235` |
| Banners: a failed press; "cannot read its machine's free disk" | Pantry page | `tend.view.tsx:138-139` |
| A waiting lease's progress on the Worker's card ("Pantry is waiting for …") | Workers board | `S/workers/database.ts:92-98`; `README.md:111-114` |
| Settings: machine, cli, setupRoot, carryRequestsTo, maxRunning | station settings | `README.md` "## Settings"; `S/pantry/settings.json` |
| Agent: `explainLease` (why a lease waits, reuses or prepares) | agent tool | `station.ts:108-114` |

Behaviour behind it: shared databases by schema digest, plus isolated ones (`README.md:41-47`); golden volumes (`:80`); a 15 GB disk floor that removes its own leftovers (`:98-110`); a running cap with place in line (`:68-79`); a holder told when its database is lost (`:158-166`).

## 5. Databases, new: what a person sees and does

| Thing | Where | path:line |
|---|---|---|
| Five settings: Supabase program, folder, most running (8), idle stop (2 h), checkout recipe as raw JSON | Settings › Databases | `toolkits/databases/index.ts:401-406` |
| "Databases" among a garden's toolkits; listener lines "Databases · build looks every 5s", "take-back looks every 1m" | garden "Held here" | `index.ts:429-432`; run report "Databases" |
| Nothing else. `databases.leases` is published (title, needs, state word, tone per Tendy) but no shipped board binds it; only fakes do (`packages/view/src/fake.ts:6`) | — | `index.ts:384-396, 433-435`; `parts: {}` `:438` |

The agent gets `lease`, `held` and `release` (`index.ts:409-428`); the Tendy gets mail when its database is ready or failed (`:269-327`). The state words include "waiting for room: N of M are running" and "stopped after X unused" (`lease.ts:127-133`). There is one database per Tendy (leases keyed by Tendy, `index.ts:47-50`), removed when the Tendy ends (`:368-377`).

## 6. Databases gaps, most missed first

| # | Old had | New lacks | Smallest close | Data in daemon? |
|---|---|---|---|---|
| 1 | A list of every database: holder, state, needs, address, age | No list anywhere | **A Databases region on Home and on any garden that holds one** (FD-R12), bound to `databases.leases` with an existing list part (`packages/kit/src/parts/listed` or `records`) | **Yes**: the source is published every minute and only needs binding |
| 2 | Release a database | Agent-only `release` | A per-row press in that region calling `databases.release` for that Tendy as the person; the tool today takes the caller as the holder (`index.ts:422-428`), so it needs a `tendy` input for the person's hand | Yes |
| 3 | Seeing it wait, and for what | Only `held` words, shown nowhere | Already in `heldWords` ("waiting for room …"); appears once #1 lands | Yes |
| 4 | Holder name that opens its session | — | Row title is the Tendy's name (`index.ts:390`); make the row jump to that Tendy | Yes |
| 5 | Address, needs, size, "unused for" | Address and size are not in the published item | Add `address` (and size if read) to the item in `published` (`index.ts:385-396`) | Address yes (`state.connect`); size no |
| 6 | Errors of a failed database on its row | Only mail to the Tendy | Already the `word` for `failed` (`lease.ts:132`) with tone warn; appears with #1 | Yes |
| 7 | Keep (stop the take-back) | Idle stop runs on a setting; no per-database keep | A press setting a `kept` flag on the lease that `watch` skips (`index.ts:342-366`) | No |
| 8 | Figures (memory, disk free, counts) and a nav subtitle | None | A count on the region heading; disk and memory need new reads | Count yes; disk/memory no |
| 9 | Other Supabase stacks, with Stop | None | Its own block: a `docker ps` listing by label and a press | No |
| 10 | Lately (events) | None | Listener act lines in Health could serve; not built | No |
| 11 | Shared databases, golden volumes, disk floor, explainLease | One database per Tendy, no goldens, no disk floor | Out of scope for "what a person can see"; it changes build time and disk use (not measured) | — |

## 7. What the new app does that the old did not

- **Safety per garden**, "Lets every call through" (`compose.ts:124`); presses are still judged in that mode (decisions R3, `backlog/decisions-2026-11-23.md:91`).
- **Decisions by the person directly**, with Role scope, Until with a zone, and a "Read-only git" grant (`index.ts:48-60`; decisions P13 `:53`). The old app took decisions only through a lead's proposal.
- **The reviewer is a visible Tendy** under the one it judges, and it ends with that Tendy (`review.ts:299-304`). The old reviewer was an unlisted conversation.
- **Agents can ask before acting**: `safety-rules.classify` and `decisions` (`index.ts:121-140`).
- **Refusal counting**: warn, then stop the turn after repeated refusals since the person last spoke (`gate/index.ts:222-230`).
- **Citations**: an allow must cite a typed line or the very press that ran the call (`index.ts:148`; decisions R2, R13).
- **A project's own `.pi/permissions.json` can only narrow** the rules (`index.ts:36-42`). The old app had the same rule (README step 2), so this is not new, only kept.
- **Databases**: the checkout recipe (env file lines and a seed command) is a person's setting (`index.ts:406`); a database stops after an idle limit the person sets, keeping its data (`:405`); a Tendy's database is removed when it ends (`:368`); the ready letter tells the Tendy the env file it wrote (`lease.ts:144`).
