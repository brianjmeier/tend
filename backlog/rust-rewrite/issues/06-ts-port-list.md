# TS port list since 2026-10-27

## 2026-11-05 · TS changes since a9ef165992

Every TS change on origin/main after the last list (a9ef165992, 2026-11-04), checked against the Rust tree under `dioxus/` at origin/main ffb21a7786 (2026-11-05). Sources: the 64 non-release commits outside `dioxus/`, `backlog/` and `design/`, listed with `git log a9ef165992..origin/main` so no out-of-order date drops one, and the 12 Upkeep cases opened or landed since (R-471, R-472, R-481 to R-490). Each was judged from its diff and the Rust code. Related commits share one row. Three more rows come from the wire drift: `wire_gen` fails with "src/gen drifted from the TS wire in {"board.rs", "types.rs"}".

| Status | Rows | Commits |
|---|---|---|
| missing | 9 | 15 |
| present | 9 | 16 |
| moot | 13 | 33 |
| station-only | 1 | 0 |
| total | 32 | 64 |

The three wire rows reuse shas counted in other rows (be2084a9d9, 6de32eede0) or in the 2026-11-04 list (f9c91669d6, 860caacd5c), so they add rows but no commits. R-489 has no row: the keeper dismissed it as working as designed.

**Daemon:** three missing rows touch `crates/tend-daemon`: the wire regeneration (`seat: None` at four call sites and three daemon tests), declared MCP servers (`sessions.rs` `plan()`), and the commits-only first line if it is its own scarf (every scarf is listed in `crates/tend-daemon/src/catalog.rs`). Run them one after another. The wire regeneration goes first, since the Rust build breaks once `seat` is in the gen.

**Corrections to the 2026-11-04 list:**
- The Lander moved into `dioxus/scarves/plan/src/lander.rs` (a4440b29bf); rows below that cite `scarves/lander/src/lib.rs` point at a deleted file.
- R-467's row says compaction runs at turn end. Rust runs it once the session rests (`crates/tend-turns/src/conversation.rs:730-748`), which is what TS's f1bbe45e13 changed to.
- Upkeep records R-481 as landed in f093c51983. That commit is a one-line caveman skill edit carrying the same trailer; R-481's change is de8cf9418f.

### Missing, grouped by Rust owner

#### crates/tend-wire (3). Touches crates/tend-daemon: yes

One regeneration (`bun write-gen.ts src/gen` in `dioxus/crates/tend-wire`) covers all three. Only `seat` breaks the build: after regenerating, `cargo check --workspace --all-targets` fails with `error[E0063]: missing field 'seat' in initializer of 'SessionsSpawnInputConversation'` at 9 sites. The other additions compile unchanged, as nothing in Rust builds those structs by literal.

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| be2084a9d9 (wire: `seat`) | The spawn wire gains an optional `seat` on `SessionsSpawnInputConversation` and `SessionsSpawnInputResting`. | Regenerate, then name `seat: None` at crates/tend-daemon/src/lib.rs:2268, :2353, :2633, crates/tend-daemon/src/sessions.rs:1147, crates/tend-daemon/tests/survives.rs:163, accounts.rs:67, far_end.rs:59, crates/tend-app/src/desktop/live.rs:281 and tests/acceptance/src/steps.rs:110. Seats are moot as behaviour (row below), so the daemon's spawn refuses a named seat in words instead of dropping it. | `wire_gen` passes; a `sessions.spawn` naming a seat is refused, saying a scarf's fence and ladder come from Home's ladders |
| 6de32eede0 (wire: `mcpServers`) | `agents.configure`'s input and the `AgentPolicyHost` answer gain `mcpServers` (`McpServerInput`, `McpServer`). | Regenerate only. The Rust daemon serves `agents.configure` for `mcpServers` alone; the behaviour is the declared-servers row below | `wire_gen` passes |
| f9c91669d6 (R-476), 860caacd5c (R-474) (wire: `place`, `overlaps`) | Board shapes gain `place` (`BoardPlace`: below or right, with a gap) and a patch's answer gains `overlaps` (`BoardOverlap`, `BoardCover`). | Regenerate only. Both behaviours are moot in the 2026-11-04 list (rebuild-boards: a fitted grid, no shapes) | `wire_gen` passes |

#### crates/tend-settings + crates/tend-programs + adapters (1). Touches crates/tend-daemon: yes

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 6de32eede0, b4a4aa5986 (R-471, R-472 open: Upkeep's review of PR #551) · **ported (daemon slot, 2026-11-08): Home's `mcp.servers` setting (crates/tend-daemon/src/declared.rs), written through Settings or `agents.configure` (which refuses every other part of the TS policy in words), reaches `LaunchPlan.declared`, and each adapter renders it (Claude Code `--mcp-config`, Codex `-c mcp_servers.*`, OpenCode's layered `mcp` with the person's own server of a name standing, Pi's add-on registering each). A name `tend`, one both declared and proxied (either order), a name outside letters, digits, - and _, or a url not on http(s) is refused at write** | A machine declares extra MCP servers once (a remote `{url}` or a stdio `{command, args}`), and every program launches with them beside Tend's own. The name `tend`, or a name also listed as proxied, is refused. | A `mcp.servers` setting beside `proxied.servers` (dioxus/tools/proxied/src/lib.rs:30) with the one-name-not-both check; a declared-servers field on `LaunchPlan` (dioxus/crates/tend-programs/src/lib.rs:91) filled by the daemon's `plan()` (dioxus/crates/tend-daemon/src/sessions.rs:644-654); each adapter renders it (claude-code `--mcp-config`, adapters/claude-code/src/launch.rs:80; codex `-c mcp_servers.*`, adapters/codex/src/launch.rs:69; opencode, adapters/opencode/src/launch.rs:124; pi, adapters/pi/src/launch.rs:118). Today only Claude Code gets the person's own user servers (adapters/claude-code/src/lib.rs:56-75). The ADR `docs/adr/2026-11-04-tend-holds-proxied-mcp-tokens-per-machine.md:51` keeps this apart from proxying | A declared remote and a declared stdio server reach every adapter's launch beside `tend`; writing a server named `tend`, or one already in `proxied.servers` (either order), is refused naming it |

#### scarves/fixer (+ tools/pr, scarves/safety-gate) (1). Touches crates/tend-daemon: yes if the first line is its own scarf, no if it is a mode of the Fixer

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 1fd7184038, 6d1695a3d2, 82e3f69697, fb70e35cb3, 810fa101fc · **open, for Brian: never ruled for Rust; the Fixer pushes itself today, and the Reviewer's self-review may already cover what the ADR wanted** | A cheap first-line fixer may only commit and file `committed` or `escalate`. Safety refuses every push and GitHub write from it and from the sessions it starts: `git push`, a script that pushes, `gh api` writes, GraphQL mutations, `gh pr merge`, `update-branch`. | scarves/fixer: the Fixer picks `push` and `pr.reply` (dioxus/scarves/fixer/src/lib.rs:16,21), and `pr.report_fix` takes only pushed, ready, blocked, question, nothing and failed (dioxus/tools/pr/src/report.rs:60). Needs a first-line Fixer without push, replies or GitHub writes, two report outcomes, and a gate rule refusing shell pushes and `gh` writes from it and its helpers. Today a plain shell `git push` goes to the reviewer; the starter rules refuse only force pushes | A first-line Fixer cannot call `push`; its shell `git push`, a `python3 -c` push and `gh api -X POST` are refused, and so are its helper's; filing `committed` is taken and `pushed` refused |

#### scarves/plan (2). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 82fd456a6a, 4fd57eabee, b4a8020467 · **open with the row above** | A fresh second pass reads the first line's commit in the same clone and takes over if it is not good. The station pushes exactly the filed commit, leased to the head the first line worked on, and posts the second pass's thread replies only once that push lands. The round's words reach the second pass; a second pass that files nothing resets the clone. | scarves/plan (Lander, + tools/pr): the Lander hands each owed set once to the Fixer (dioxus/scarves/plan/src/lander.rs:240), which pushes and replies itself (dioxus/tools/pr/src/brief.rs:50-53). Needs a second-pass hand-off on `committed`, a push the Lander makes through `Cx::push` with a lease, and replies kept until that push answers | `committed` hands the second pass once; its filing makes the Lander push that commit with a lease; replies post only after the push answers, and none when it is refused or the PR is held |
| 9d3d6f97f9, 17abae6e1d (R-488) · **ported e66c4ebd2f, 6d4493e329: the trigger starts with the column off Auto (TS ruling "start without asking"), held while automations are off. No collecting Linear ticket: the batch is one holder of the plan (`plan.batch`), at most 30 and no more than the first batching column takes, so with the default Build batch of 5 ten queued follow-ups start five. Open for Brian: raise Build's batch, or give follow-ups their own cap. The page does not show the queue yet** | Follow-ups gather on one ticket the plan holds, which builds once 10 are queued or after 24 hours with none added, never more than 30; a follow-up no longer starts on its own. 17abae6e1d only moves the queued check into the store. | scarves/plan (+ tools/plan): Rust batches small tickets per project only by joining a holder already running (dioxus/tools/plan/src/ledger.rs:126-135,517-561; `BATCH` 5 at dioxus/tools/plan/src/lib.rs:58). Nothing starts a batch by size or quiet time | Nine queued follow-ups of one project start nothing and a tenth starts one batch holder; three start one after 24 hours with none added; a batch never passes the cap |

#### tools/pr (1). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 06264d13f4, ae953e4e96 (R-484) · **ported 8ab303b81a, 6d4493e329; the R-464 header names the comment. A note is posted as "a note the person must clear", never its words** | When merge rules draft or ready a PR, or its rules change, Tend posts one plain PR comment naming each unmet rule, what it waits on, who set it and when, and what releases it. No status or banner; auto-merge changes post nothing. | tools/pr: `rules::lifecycle` writes only draft, ready and auto-merge (dioxus/tools/pr/src/rules.rs:242-266), and its header says nothing about rules reaches GitHub but those (rules.rs:3-4, from R-464), which changes too. Post once with the marker `pr.progress` uses | A keep that drafts posts one comment naming the unmet rule, its setter and its release, and a second keep posts nothing; ready again posts one; auto-merge on or off posts nothing; a failed post leaves the draft |

#### adapters/pi + crates/tend-sessions (1). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| de8cf9418f (R-481) · **ported fb0870ac91. The planter is woken (daemon slot, 2026-11-08): C6 `TurnEvents::wake`, which `CutsCode` passes on, delivers the failure as a queued turn of its own, so a resting planter starts a turn on it and no later wake replaces one unread; with no conversation running it waits in the planter's folder for its next one** | A temporary provider error (a gateway's "No fallback model group" 404, a network drop, 429, 5xx) is retried, then moved to a fallback route, and every failure reaches the supervisor, a second one after a resume included. | Retry and move exist (crates/tend-models/src/retry.rs:31-46; routing.rs:228-232). Two gaps: Pi's `refusal_of` reads only 401, 429 and the content filter (dioxus/adapters/pi/src/translate.rs:80-93), so 5xx, drops and the gateway 404 are never retried; and nothing tells a planter its helper failed, though tend-sessions keeps `parent` (crates/tend-sessions/src/lib.rs:467). TS's `fallbacks` setting is personal config; ladder rungs do that job | A Pi "503 …", a dropped connection and "404 No fallback model group" each read as a server error and are asked again; a helper whose retries run out leaves its planter one notice naming the failure, and a second failure after a resume leaves another |

### Station-only (1 row)

| TS sha / case | What it does | Station |
|---|---|---|
| R-490 (open, no commit) | stack-babysit still imports the old PRs station from `contexts/prs`, which the split removed. | ai-sharing `contexts/stack-babysit` (TS only) |

### Moot (13 rows)

| TS sha / case | What it does | Ruling or design that removed it |
|---|---|---|
| 656b2e51a0 | Deletes the outdated PR Babysitters and PR Reviewers example stations. | drop-templates (port-rebuild.md); ports/prs.md decision 10 |
| 45c7c211ee | Each side spawns its own lead into a lead seat on the setup's lead ladder. | dec-leads (port-rebuild.md "Already decided") |
| fb40ef458f | Each station page shows its own switch and lead; the reviewer rule stays on Fixers. | dec-views, dec-leads, dec-rail (the rail is a setting per column) |
| e85938d4a0, 7477ae2376, 35ef50dc81, 6cfaedbb3c, cfcf982715, aefdd8c295 | The old `prs` state is copied into Fixers and Reviewers once; the retiring station hands its sessions on, archives the old lead and forwards the old verbs. | Rust has no prs station or TS station state (dec-prs; rebuild-core, port-rebuild.md §4; F5 "Start fresh") |
| 00e3642152, ca8ee25e6c, 1739fdf2a1 | The PR view's import graph stays free of `tend` values and node builtins. | dec-views: no authored React station views in Rust |
| 14a6abb822, 797efccd5e, 3a5f7c3861 | TS station code and tests fit the split after a rebase (`actions.fixers.fix`, talk-back, merge-rule note wording). | Renames of TS station actions; the Rust split is scarves (issues/03:118, a Fixer scarf the Lander hands owed sets to). The notes themselves are R-484 above |
| 7a0f523072, c85e50216c, 27f661fc2e, 8dc8bf539d (R-483) | A lead's fix with words counts as Brian's ask only when Safety finds his words, keeps his quote into the second pass, and the caller hears how the round ended. | dec-leads. In Rust Fix these is the person's press only (dioxus/scarves/plan/src/lander.rs:193-196); agents message the Fixer plainly (ports/prs.md decision 7). The rebase-only brief runs only when a conflict is owed (dioxus/tools/pr/src/brief.rs:39-43,62) |
| 75a4fc3263 | The renderer's test frames never load a real localhost page. | TS test infra; Rust tests run on injected worlds (modules.md "Integrated and fast tests") |
| be2084a9d9, 5ee0d2a1ca, 9cb32fb745, 4e394a47b2, e39090fee3, 71f817204b, 1803f77660 | A station may declare seats, each with its own fence and ladder; only a station's own spawn names one, and an unresolvable seat falls back to the station's. | rebuild-core (port-rebuild.md §4: ladders in Home settings, each naming the scarves it serves). A Rust scarf is already its own kind with its own fence and ladder (dioxus/crates/tend-models/src/models.rs:26,161). 03:149 parks seats until a garden needs one. The wire field is the wire row above |
| 52c0ef8504, d34a8a8d3d, 80953196ce | A station view's sheet scans only the lib modules its view reaches, in captured builds too. | dec-views (D19): the app draws catalog regions from its one compiled sheet (dioxus/crates/tend-app/tailwind.css) |
| ebead82601 (R-360) | Every Bun main-thread hold over 50 ms is named and request families wait on it; skill folders are checked once per launch. | No single main thread in the tokio daemon (as R-312, R-329); Rust writes a launch's skills once from the plan and never reads them back (dioxus/adapters/claude-code/src/lib.rs:49) |
| f093c51983 | Brian's caveman skill names `rolling-slices`. | Personal setup config (no personal config in core) |
| 6e7d547349 | Declares the Caras MCP server in Brian's agent-policy.json and adds a caras-export board skill. | Personal setup config (no personal config in core); R-489 dismissed the "Caras missing" report the same way |

### Present (9 rows)

| TS sha / case | What it does | Rust evidence |
|---|---|---|
| d64e3d4404, e576099d35, a756f0341e, 9c4e87b1b1, 5f9c7fa93f, 4e5baef8b6, 3d99b2f1f9 | One PR engine split into a Fixers side (Brian's PRs) and a Reviewers side (everyone else's), each with its own lanes and actions; the ADR, glossary and docs describe it. | dioxus/scarves/fixer/src/lib.rs:1-4 and dioxus/scarves/reviewer/src/lib.rs:1-3, handed to separate roles (dioxus/tools/pr/src/brief.rs:11-16; dioxus/scarves/plan/src/lander.rs:221,240). 5f9c7fa93f's lease wording is moot (drop-leases) |
| b9630f07f0 | One GitHub read serves both sides. | One GitHub code Tendy in Home reads and places PRs (dioxus/scarves/github/src/lib.rs:1-6) on one shared budget and cache (dioxus/tools/github/src/lib.rs:1-3) |
| 74332e605e, 8422acc2b4 | A new first-line fixer launches on the setup's model and effort and a woken one keeps its own; a review's model is asked per PR. | Setup picks the ladder serving each scarf, a rung carries model and effort (dioxus/crates/tend-models/src/routing.rs:22-31; models.rs:485), and a pin keeps a session on its ladder (models.rs:434). No side ever chose per PR |
| 8c10c28eeb | The station's push runs no hook, fsmonitor, ssh command or push URL from the agent's clone, and refuses a commit off the head. | The one push path pins hooks, fsmonitor, ssh command, signing and credential helper (dioxus/adapters/git/src/lib.rs:89-112), pushes to the remote Tend recorded (:547-551), and only fast-forwards without a lease (dioxus/tools/push/src/lib.rs:22-24) |
| 2db621ed61 | Bare buttons start with no browser chrome. | dioxus/crates/tend-app/tailwind.css:4 imports the whole of Tailwind, whose preflight resets buttons |
| 94ab872d8d | A seventh scarf colour, berry. | The commit edits Rust too: dioxus/crates/tend-app/src/face/mod.rs:27,43,66,80 (`Edition::Berry`) |
| f1bbe45e13 (R-482) | `sessions.compact` is kept across a move, switch or restart and runs once the session rests; its note goes before held mail and a second ask replaces it; Workers drops compactMe. | dioxus/crates/tend-turns/src/conversation.rs:143 (`Kept.compact`), :730-748 (runs only when nothing runs, switches or compacts), :752-766 (note first, replaced on a second ask) |
| 097749d820 (R-487) | Ogidoc board pages take their colours from the theme. | dioxus/tools/ogidoc/src/page.rs:17-19 (light and dark tokens); the page frame sets `color-scheme: light dark` (dioxus/crates/tend-app/src/catalog/page.rs:24-26) |
| 12fa91e458 (R-485, R-486) | A supervisor's read of a Worker shows each tool call's input and output, the mail it got, and only what is new. | `peers.transcript` with an older/newer cursor (dioxus/tools/session/src/lib.rs:327-343); tool parts carry input and output (dioxus/crates/tend-wire/src/transcript.rs:30-47); mail rows name their sender (dioxus/crates/tend-turns/src/conversation.rs:838-886); a planter reads its helpers (dioxus/crates/tend-daemon/src/own.rs:87-99) |

## 2026-11-04 · TS changes since 2026-10-27


Every TS change on origin/main since the rewrite began, checked against the Rust/Dioxus tree under `dioxus/` at origin/main fb2c504072 (2026-11-04). Sources: 291 items, made of the non-release commits outside `dioxus/`, `backlog/` and `design/` (53 `chore(release)` bumps skipped) plus 9 landed Upkeep cases queued since 2026-10-27 whose commit is dated just before it; 218 landed Upkeep cases are merged into their commits (case id beside the sha). Each was judged from its diff and the Rust code, not its subject. Related commits share one row.

The commit list walks every commit and filters by committer date. A plain `git log --since` stops at the first older commit, because the dates on main are not in order, and it misses 28 commits from 2026-10-27.

| Status | Rows | Commits |
|---|---|---|
| missing | 37 | 41 |
| present | 129 | 137 |
| moot | 89 | 111 |
| station-only | 1 | 2 |
| total | 256 | 291 |

**Daemon:** only 2 missing rows touch `crates/tend-daemon`: self-compaction (R-467, under tools/session) and the MCP server proxy (R-470, under crates/tend-serve). Only one agent at a time may edit the daemon, so run these two one after the other. Every other group can run in parallel.

### Missing, grouped by Rust owner

#### tools/pr (7). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| d7b7ab1e28  · **ported 92715f5a2f** | A worker's progress line can never carry a hidden marker. | tools/pr: dioxus/tools/pr/src/verbs.rs:533 (`pr.progress` writes the agent's lines as given; the merge-rules banner is an HTML-comment marker, dioxus/tools/pr/src/rules.rs:26) | a progress line containing `<!--` is refused or escaped, and the comment never holds a marker |
| f3d0249912, ec48b128ba (R-278) · **ported 92715f5a2f** | PR comments speak in Tend's voice: one leaf, a loading phrase and a sign-off that vary, signed just "Tend", closing with "Bye for now, I'll <verb> away <leaves>". | tools/pr: dioxus/tools/pr/src/verbs.rs:585 (`write_progress` posts the bare lines) | a progress comment opens with a loading phrase and a leaf, a finished one closes with the sign-off, and two runs pick different words |
| b2e5fd4e3f (R-419) · **open, for Brian: the Safety gate reviews `pr.request_review` before tools/pr runs (scarves/safety-gate/src/lib.rs, `Judged::Review` for `REQUEST_REVIEW`), and its reviewer refuses a request Brian's typed words don't name, so no unsourced request reaches tools/pr to raise his question. Porting needs the gate to raise it and count his answer (a gate change, against his 2026-10-31 "Safety never asks me"), or to pass the call through so tools/pr asks through the PR's Lander. Today the agent asks with its own ask and the reviewer reads his answer** | When an agent asks for reviewers, Tend asks the person itself ("Request review from X on #N?"), records his Yes as his choice and tells the agent | tools/pr: tools/pr pr.request_review (today scarves/safety-gate/src/lib.rs:31 only tells the agent to ask him) | An agent's request_review with no source raises one ask per PR and login set; Yes lets it through and mails the requester; No refuses quoting him |
| 6b20d29e9e (R-425) · **open with R-419: batching his question needs Tend to raise it** | One reviewer question covers every PR a session asked for the same reviewers, and the person's words count for exactly the logins they name | tools/pr: tools/pr reviewer asks (batch within ten minutes; read names, "not X") | Two refused requests for the same logins within ten minutes share one ask naming both PRs; "yes but not bob" records only the other logins |
| 7e0f8abc4b  · **open with R-419: reading his answer needs Tend to raise the question** | The person's reviewer answers fail closed: unknown or ambiguous names and any refusal choose nobody | tools/pr: tools/pr reviewer-answer reading | An ambiguous first name or a lowercase "no" records nobody and tells the requester which name failed |
| 581a0e2bda (R-464) · **ported 92715f5a2f** | Merge rules stay inside Tend: no tend/merge-rules status or body banner on GitHub, and an unmet rule holds the PR on draft. | tools/pr: dioxus/tools/pr/src/rules.rs:1-9 still writes the banner and the commit status; remove both and keep draft as the hold | Keeping an unmet rule writes no status and no banner and leaves the PR draft; once met the PR is marked ready |
| db162147c4 (R-473) · **bot-pause latch ported df0da96645; the mute is moot: Rust has no mute (neither port-rebuild.md nor ports/prs.md carries one, and the lead who set it is gone)** | A mute and the bot-round pause hold across head moves until Brian lifts them. | tools/pr (+ scarves/lander): No mute in Rust; tools/pr locks are gates per check or file (dioxus/tools/pr/src/locks.rs:1); add a person's mute kept per PR, not per head | A muted PR hands nothing after a new head; Unmute lifts it; only Fix these clears the bot pause |

#### scarves/lander (5). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 3fc03980a8, 5c172a4dd6 (R-243) · **open, for Brian: the Safety gate sends every `pr.request_review` to a reviewer before its code-Tendy arm, and a code Tendy has no reviewer, so the Lander's request by rule fails closed; its card says a code Tendy "requests no reviewers, as only Brian's words in a session name them", against ports/prs.md's "review by rule". Behind the same gate the rule (`github.reviewers`) never lets an agent's request through either** | The reviewer rule is applied: reviewers Brian named are requested on his ready, green, unasked PRs once per head, and a stalled PR's ask offers "Request review from …". | scarves/lander (+ tools/unblock): Rust keeps the rule as a setting an agent may use (dioxus/tools/pr/src/rulings.rs:18) and asks once per reason (dioxus/tools/unblock/src/lib.rs:4), but no tick requests by rule and the ladder's rungs are generic (dioxus/tools/unblock/src/lib.rs:132); add it to the Lander's tick | a ready, green PR with no requested reviewer gets the rule's reviewers requested once per head and not again at the same head; a stalled PR's ask carries a "Request review from <login>" option |
| 393a4f7d88 (R-353) · **moot: no Rust tick posts a review. The Reviewer posts with its own `pr.review` at the head GitHub has then and hears a refusal once, in its own call; self-review is once per PR as it opens (`Round::Open`), so nothing retries** | A review filed at a head that was force-pushed away is done again at the new head, and a review GitHub refuses settles once. | scarves/lander: dioxus/scarves/lander/src/lib.rs:88-90 asks for review once per PR, keyed without the head | A lander test: after a force push, the Reviewer is asked again at the new head, and a 4xx on the review post tells the keeper once, with no retry each tick |
| 3c51236cc0 (R-433) · **open: Rust never shows an open PR as landed (a Land cell reads done only once settled done, and nothing settles it before a merge), and every PR row carries its Auto merge presses. A "Ready to merge" word and a Merge press in the Land cell belong to tools/plan's grid, which the Lander does not draw, and to the design board first** | An approved, clean PR stands under Ready to merge with a Merge press, never under Landed. | scarves/lander: The Lander draws no PR list today (dioxus/scarves/lander/src/lib.rs); its PR board region needs a Ready to merge row ahead of every "pushed"/"self-reviewed" row | A clean approved PR whose builder pushed draws under Ready to merge with Merge; an open PR never reads as landed |
| 0712637ce8 (R-449) · **present: a garden binds one holder per role (tend-gardens `Resolved::Reached` mails the live holder), so every round on a PR reaches the same session and a new one starts only when it is gone. Ending them at merge waits on "Merged work ending at once" in 04; the Fixer scarf (03) changes which role takes fixes** | A PR keeps one author Worker and one reviewer across rounds instead of a new session each round. | scarves/lander: The Lander hands every round to the Builder and Reviewer roles afresh (dioxus/scarves/lander/src/lib.rs:90-103); later rounds should go to the session it stored for the PR | A second fix round on the same PR reaches the session that took the first; a second review round reaches the same reviewer |
| 468bf97f7d (R-458) · **ported df0da96645** | A fixer stops after 3 rounds in a row that only answer review bots, until the person presses Fix these. | scarves/lander (+ tools/pr owed): Lander hands every owed set to the Builder (dioxus/scarves/lander/src/lib.rs:98); count bot-only rounds in its store and hold at the limit | Three bot-only rounds then a fourth bot finding hands nothing; a person's comment, failing CI or a conflict still hands the fix |

#### crates/tend-app (3). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 0d4d494bbc (R-247) · **ported 5c566db2ff** | Menu labels stay on one line and truncate with a tooltip instead of overlapping. | crates/tend-app: dioxus/crates/tend-app/src/catalog/regions.css:421 (`[data-menu-row]` has no nowrap/ellipsis) and the menu row component's `title` | a long menu label renders on one line with an ellipsis and its full text as the row's title |
| 650eae4b66 (R-250) · **crates/tend-app part ported 5c566db2ff; wire half ported 023a2ae651: `Ask.field` (`Choice`, `Secret { signIn }`, `SignIn { url }`) reaches the app's fields; a page that is not an absolute https address is refused at raise and draws no link; a secret answer is held in memory only until it is sent, redacted in the state document and in what is answered back. Open: a secret sent to a session asker still travels as words in its conversation (logged in 02)** | A secret ask that names a sign-in page shows an "Open sign-in page" link next to its field, and a failed auto-open is not final. | crates/tend-app (+ crates/tend-wire if the ask lacks a url beside a secret): dioxus/crates/tend-app/src/catalog/ask.rs:26 (`Field` is Secret or SignIn, never both) | a secret ask carrying a sign-in url renders both the secret field and the link |
| eebe895740 (R-405) · **ported 31159a87c9: the claude, codex and pi adapters carry the provider's first clause on `Spent`; tend-sessions writes one System note per refused turn after it decides (`moved to <route>` or `held, free again at <time>`), its `usageLimit` detail a C2 shape (`UsageLimitNote`) the app draws on the person's clock** | A usage limit names the account, the provider's reason and what Tend did next ("held until 11:20" / "moved to …") in the conversation | crates/tend-app: dioxus/crates/tend-app conversation header + crates/tend-turns switch note (today only Settings › Accounts shows "frees at", catalog/settings/accounts.rs:66) | A spent turn that moves shows the account, the provider's first clause and "moved to <route>"; one that holds shows "held until <time>" |

#### tools/tickets (3). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| adfd05affd (R-366) · **ported 89f7ccf1f6; the backfill is moot: Rust never filed a follow-up through Linear before this** | A follow-up filed from an approval is titled "[Follow-up from THE-X]" and related to the PR's ticket in Linear, with a backfill | tools/tickets: dioxus/tools/tickets/src/linear.rs:145 files a follow-up with no title prefix and no issueRelationCreate | A follow-up filing for a PR wearing THE-X is titled "[Follow-up from THE-X] …" and sends a related relation; a refused relation leaves the ticket filed and warns |
| 70bcda6089 (R-408) · **ported 89f7ccf1f6; the quick-win half is moot: Rust has no quick-win skip of Spec, every ticket enters at its first step. Open: the generation comes from the filer's follows (02)** | A follow-up of a follow-up waits for the person's spec; only first-generation quick wins build at once | tools/tickets: tools/tickets filing carries filedAs (PR + generation) and scarves/plan routes generation ≥2 to the Spec column | A follow-up filed from a PR whose ticket was itself a follow-up lands unbuilt in Spec with the row saying why; a first-generation quick win starts a build |
| 49bca7bdfe (R-479) · **ported 89f7ccf1f6** | A squashed (Duplicate) ticket's builder carries its work to the ticket it went into. | tools/tickets (+ scarves/plan): tools/tickets reads no duplicate relation (dioxus/tools/tickets/src/linear.rs); the plan scarf should move the holder to the target ticket | A ticket marked duplicate of another moves its running holder to the target, mails it once, and a report naming either lands on the target |

#### crates/tend-sessions (2). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 63280dbce1 (R-224) · **ported 9fe799c6bf: a limit's move notifies the program it lands on that it owns the work and asks it to carry the cut-off turn on; a move back up notifies it plainly and starts no turn. Rust has no warning before a limit, so it always says "hit", never "nearly reached"** | The program a usage limit moved the conversation to is told it owns the work now, and the program it returns to is told plainly that the conversation moved back. | crates/tend-sessions + crates/tend-turns: Rust has the ladder walk (crates/tend-models/src/routing.rs:215) and the landing record (crates/tend-wire/src/next/landing.rs) but no notice to the new program on a route change; add one through the conversation notice (crates/tend-turns/src/conversation.rs:676) when the route moves | a route switch for Spent leaves a notice on the new program's next turn saying it owns the work and the limit is not its own; the move back says the conversation moved to it |
| f31be4518d · **ported 9fe799c6bf: `s-` and eight characters or more, in `Roster::find`/`ambiguous` and tend-sessions' resolve over live and ended sessions. A miss already names the closest ids by shared head (`closest`, three at most), so that half needed nothing** | A session id prefix (sess- + 8 hex) reaches its session, two matches are refused naming both, and a miss names the closest sessions | crates/tend-sessions: dioxus/crates/tend-sessions/src/lib.rs:397 resolves only an exact id or callsign | A unique 8-hex prefix resolves; a shared one refuses naming both; an unknown id names the ids sharing its longest prefix |

#### scarves/builder (2). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 3b0b8fe67b (R-450) · **ported 624c60a1dd in scarves/plan, not scarves/builder: the Builder is an agent scarf and only a code Tendy runs rules, so the plan, which starts it, reads its rest; the flag is an ask to the person, as there are no leads. Its checkout is read through the repository port (`Cx::checkout`, P6's runner), never plain git in the worktree. Open: a Builder the Lander starts for a fix round is not read (scarves/lander was outside this run)** | A Worker resting with work outside a PR (uncommitted files, unpushed commits, a branch with no PR) is woken once, then flagged. | scarves/builder: The Builder scarf's rule on a rest event: read its worktree once per rest, wake once, then ask the person | A Builder resting with an unpushed commit is woken once; resting again with it raises one ask; clearing the work withdraws it |
| b03e2bd795,c632b7dd12 (R-480) · **tool and design ported (T19 `tools/ogidoc`, `design/system/16-ogidoc.html`); the Builder's picks wait on the daemon listing `tool_ogidoc::toolset()` in `crates/tend-daemon/src/catalog.rs`. The Builder's own monitor follows the server by polling `/api/state` (no event stream through `World::http`); the person's turn is an ask, the other moves are said to the Builder (no press verb on an agent's board yet); in-place page edits are not read back (pages are scriptless)** | A Worker runs Ogidoc on its own board and takes the agent's turns itself; Finish takes that Worker. | scarves/builder (+ tools/board): No Ogidoc in Rust; the Builder scarf would start ogidoc with --agent-cmd and draw its plan on the agent's own board through tools/board | A Builder's ogidoc start draws the plan on its own board; a waiting turn reaches the Builder as one message and its reply commits the turn; a second reply is refused |

#### scarves/plan (2). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 5321c149d7 · **Open: needs Brian's ruling on who may end a session. Cx::end is the starter's alone (For Brian, 'Merged work ending at once'), so the plan's code Tendy cannot end a spec-writer the person started; a closed ticket's holder is now told once to stop (R-479)** | A spec conversation whose ticket is specced, done or gone leaves the board (filing opens no session: present, tools/tickets files only) | scarves/plan: scarves/plan rule ending the spec-writer session (ties to 03 "Merged work ends at once", Cx::end only for the starter) | A spec-writer session resting while its ticket reads specced/done/missing ends on the next tick; one mid-turn is left |
| 1639827c7f (R-453) · **ported 89f7ccf1f6; batched by project, one PR per batch. Open: who may join a batch (02)** | Small tickets queue to one batch Worker and one PR, one commit per ticket. | scarves/plan (+ tools/tickets): The plan scarf starts one holder per ticket (dioxus/scarves/plan/src/lib.rs); add a batch queue per project and repository | Three small tickets on one repository reach one builder and one PR naming all three; a batch with an open PR takes no more |

#### tools/github (2). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 543e3ecdff (R-354) · **tools/github part ported 2fa46d798c (Client::rest_write and graphql_write, Again::Safe or Again::Unless); reads were already one light list plus a detail read on change. Open: tools/pr adopts it for the draft/ready and auto-merge writes in rules::written and verbs.rs, and for comments, reviews and replies with a landed check** | GitHub writes that time out are retried when safe or checked before being sent again, and reads are batched. | tools/github, tools/pr: tools/github client.rs (Fault::Timeout at :42 has no retry) and tools/pr verbs.rs | A tools/pr test with a fake GitHub that times out a comment post that landed: the verb checks and does not post twice; an idempotent write is retried |
| 3a59ec46ae (R-466) · **ported 2fa46d798c, 231aa01af5** | Hand-dispatched CI on stacked PRs counts, since GitHub's rollup leaves workflow_dispatch runs out. | tools/github: facts read only statusCheckRollup (dioxus/tools/github/src/facts.rs:32); add REST check-runs for a non-main base, latest per name | A stacked PR whose dispatched required-ci failed reads failing though the rollup says passing |

#### adapters/pi (1). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| f146f7ca76 (R-340) · **moot: Rust registers Tend's MCP server with `exposure: "direct"` (dioxus/adapters/pi/src/launch.rs:118), so Tend's tools reach the model as `mcp__tend__*` tools, as its guidance says (launch.rs:71); nothing sits behind codemode, and naming codemode would send the agent the wrong way** | Pi's presence tells the agent that Tend's tools sit behind the codemode tool, not tool_code. | adapters/pi: adapters/pi launch presence (dioxus/adapters/pi/src/launch.rs) | A Pi launch test asserting the presence text names `codemode` and `describeNamespace("tend")` |

#### crates/tend-asks (1). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 3ca18c1928 (R-431) · **present, which this list missed: 6d2e37037e (2026-11-02) names the asker's open asks in Tend's words after the person's (dioxus/crates/tend-daemon/src/asks.rs:112, `Asks::open_asks_line`, test `the_persons_words_to_a_session_name_each_open_ask_it_raised_so_it_can_withdraw_one_they_answer`). Open: the overview half, each asker's state on Home's asks, belongs to the app's asks region and its design board** | When the person's words reach a session holding open asks it raised, Tend names each ask so the asker can close it, and the overview shows each asker's state. | crates/tend-asks (+ crates/tend-turns for the line): tend-asks: on a PersonSaid turn event for an asker with open asks, add one line naming each ask id and how to withdraw it | A person's message to a session with an open ask delivers one Tend line naming that ask's id; a session with none gets no line |

#### crates/tend-gate (1). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 62ff6ecc98 (R-452) · **ported 715f14b63c: reads are Tend tools whose `only_reads` is true; a program's own command keeps the re-call. Late writes are mailed nothing in Rust, so only late reads collapse** | A read-only call the checker allows late runs and mails its answer, and late outcomes for one session collapse into one mail. | crates/tend-gate (+ crates/tend-runtime): tend-gate only grants a 3-minute late pass for a re-call (dioxus/crates/tend-gate/src/lib.rs:34); add the run-and-mail for reads and the one-minute collapse window | A late allow of a read runs it once and mails the answer; two late outcomes within the window reach the agent as one mail; a write still gets the re-call pass |

#### crates/tend-machines (1). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 462beb6772 (R-448) · **ported 93d7986317: with systemd --user a launch's program runs in a transient scope (MemoryMax half of what the floor leaves, MemoryHigh three quarters of that), placed by the daemon's `ScopedProcesses`; `memory.events` read every 10 s tells a kill each time and a slowdown once; without systemd one line says so. Open: the daemon's own MemoryMin reserve, the memory line heavy gated commands wait in, and the 90%-used top-process log** | On Linux each session's program runs in its own systemd memory scope, and heavy commands wait for memory. | crates/tend-machines (+ crates/tend-programs launch, crates/tend-gate for the heavy-command wait): Rust has a start-time memory floor (dioxus/crates/tend-machines/src/lib.rs:2) but no per-session MemoryHigh/MemoryMax scope and no memory line for heavy gated commands | A Linux launch with systemd --user wraps the program in a transient scope sized from the floor; an OOM in the scope tells that session once; without systemd the launch is unchanged |

#### crates/tend-models (1). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| e8f58e74f7 (R-352) · **ported 715f14b63c: a ladder serving `rest` is the fallback; Settings has no toggle for it yet, the person writes `rest` in its serves** | A ladder can serve every scarf no other ladder names, so new scarves keep a fallback. | crates/tend-models: crates/tend-models routing.rs Ladder.serves and models.rs:177,199 (today a scarf no ladder names must name its program) | A tend-models test: a ladder marked as the fallback serves a scarf no other ladder names, and a named ladder still wins |

#### crates/tend-monitors (1). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| ebe332a8fc (R-262) · **mail line ported 715f14b63c. Open: monitors on the board need the daemon to serve a session's monitors to the app (no wire read carries them) and a monitors region on the agent's garden template, drawn on the design board first; crates/tend-daemon is outside this run** | A session's active monitors show on its board, and a firing reaches it as one quiet line. | crates/tend-monitors (+ crates/tend-app agent board): dioxus/crates/tend-monitors/src/lib.rs:362 (a wake is plain mail of the author's body; nothing draws the monitors) | a session with two monitors shows both on its board; a firing's mail opens with one line naming the monitor |

#### crates/tend-serve (1). Touches crates/tend-daemon: yes

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 4de236e864,8e7aea0c40 (R-470) · **ported 5a0b7a9b8f (follow-up fix 25d36803cb) in tools/proxied (T18), with the keychain fix: key and value travel only as hex on one `security -i` line, tested with a key holding a newline. Proxied tools are reached through `proxied.search`, `proxied.describe` and `proxied.call`, which Home and the Builder pick; sign-in is `proxied.signIn` and `proxied.signedIn`, which Home picks. Moot: per-session grants and pinned tools in tools/list (no grants in Rust: scarf picks decide, every call goes through admission and the Safety gate). Open: a Settings › Agents row with a Sign in press needs a design board; until then the person signs in through Home's Tendy** | The Tend MCP proxies MCP servers a machine chooses, with the daemon holding their sign-in, and proxied names never shadow Tend's. | crates/tend-serve (MCP endpoint, D2) + crates/tend-settings: Only wire types exist (dioxus/crates/tend-wire/src/gen/types.rs:280); needs an OAuth client in the daemon, keychain tokens, and proxied tools listed through the helper | A proxied server's tool lists and calls through Tend's MCP; a proxied name equal to a Tend procedure is not listed; sign-out survives a late refresh. Security: the TS proxy (`apps/daemon/src/proxied-mcp/secret-store.ts`) interpolates the key into a `security -i` script line (`-a ${key}`), so a key with a newline or space can inject commands; the Rust port must hex-encode the account name or pass arguments without an interactive script, and test with a key that contains a newline |

#### scarves/safety-gate (1). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| c90dc5f9a7 (R-460) · **ported, 9i (i): any agent proposes (Brian, 2026-11-05: "any agent"); Save, Discard and Revoke are presses on the Safety gate's board (`design/system/14-code-tendy#decisions`); the decisions are the verdicts toolset's store, which the gate's tools and the reviewer's both read. Not carried: a decision's scope by station (there are none), and the person editing the text as they save it** | Brian saves a dated decision once; reviewers list the decisions in force and an allow citing any other is refused. | scarves/safety-gate (+ tools/verdicts, app Safety page): Rust's word of Brian is only quotes from his typed lines (dioxus/tools/verdicts/src/lib.rs:62); add saved decisions with expiry and revoke | A saved decision lets a reviewer allow citing it until expiry; after revoke or expiry the same allow is refused |

#### tools/databases (1). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 09d0a08715  · **ported 500d631ee3** | A waiting lease's note names three holders and counts the rest | tools/databases: dioxus/tools/databases/src/lib.rs:376 joins every running holder into waits_for | Nine running leases: the note names three and "and 6 more" |

#### tools/session (1). Touches crates/tend-daemon: yes

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 5a38cb6144,1639827c7f (R-467) · **ported 87bc64a25b (D5, the daemon) and the next commit (`session.compact` in tools/session, picked by the Builder); only Claude Code compacts so far: Pi, Codex and OpenCode are refused "cannot compact"** | An agent compacts itself with a note to keep, run once its turn ends, then told to carry on. | tools/session (+ crates/tend-turns): No compact verb in Rust tools (only the wire type SessionsCompactInput); add session.compact to tools/session, run by tend-turns at turn end, served in crates/tend-daemon/src/sessions.rs | An agent's compact call inside a turn compacts after the turn ends and delivers the carry-on note; a failed compaction says why |

#### tools/verdicts (1). Touches crates/tend-daemon: no

| TS sha / case | What it fixes | Where it belongs in Rust | Test it needs |
|---|---|---|---|
| 706cbbd0ff (R-461) · **ported 500d631ee3: a quote of eight words or more may run across his lines only as whole lines, from the start of the first to the end of the last, so no piece cut from a line's edge forges consent; the asking-again-with-older-lines half is moot, as `told` reads every line with no pages** | A quote of Brian's words that spans lines or pages is confirmed in code, and a false says which lines were left out. | tools/verdicts: typed() matches within one line only (dioxus/tools/verdicts/src/lib.rs:62-69) | A quote of 8+ words spanning two of Brian's lines is confirmed; one with lines skipped answers false naming them |

### Station-only (1 rows)

| TS sha / case | What it does | Station |
|---|---|---|
| e74ed3aaa0,a855f71fae (R-469) | Ogidoc runs on a Tend board, driven over its own server's API. | examples/stations/brian/stations/ogidoc (since replaced by b03e2bd795) |

### Moot (89 rows)

| TS sha / case | What it does | Ruling or design that removed it |
|---|---|---|
| f706d36956 (R-233) | The PRs page names who holds a PR's lease. | drop-leases (port-rebuild "Already decided"; known-issues set-aside UPK-183) |
| 9172e74e6f (R-232) | The PRs page's Running tier shows only PRs a worker is on. | The PRs page tiers are replaced by garden board rows and columns (ports/prs.md §1–2: a PR is a row in its garden) |
| ae81d71296 (R-236) | A lane worker whose checkout was freed is replaced instead of retried. | rebuild-worktrees: a worktree belongs to its Tendy until its session ends (dioxus/crates/tend-worktrees/src/lib.rs:1), so no checkout is freed under a live worker |
| e23a2d3c51 (R-239) | A finished fixer lets go of its PR lease; a short head is refused. | drop-leases (port-rebuild); heads are `CommitId` values in Rust |
| 8340fe7d23 (R-241) | A folded sidebar station shows only the path to the selected row. | drop-sidebar (port-rebuild Drop) |
| e98b19efcd (R-246) | The PRs lead may set Brian's reviewer rule on his word. | dec-leads: leads dropped |
| 4229f64c3f (R-251) | A settled lane hands its PR lease back, and Push names why it refuses. | drop-leases (port-rebuild); Push refusals are typed `Refusal`s in dioxus/tools/push |
| abfeedc371 (R-259) | A reload landing needs the ai-sharing setup committed and pushed. | Setup sync dropped; scarves compile into the daemon (known-issues set-aside UPK-169) |
| 2b437de95e  | The setup-check test names the setup's contexts folder. | Test of the TS setup sync (UPK-169 set aside) |
| 5eaa11cdee, b055004c17, 0bb8087ed3, 22ce01f65b, ef93cd7ff7, 847d6fadf0  | The rewrite's own spikes and docs. | Rust rewrite work itself, not a TS feature |
| f4300c7fc1  | The dxterm terminal spike. | No Shell (Brian 2026-11-03), dxterm deleted |
| 8bbee9259f (R-274) | Workers and workflow sub-Workers may ask for a PR's lease. | drop-leases (known-issues set-aside UPK-181) |
| 87cec127ee (R-275) | The PRs page shows and hands over a PR's lease. | drop-leases (known-issues set-aside UPK-183) |
| ff15cf8150 (R-297) | The questions board widget's retry waits for queued board patches. | Station board widgets are replaced by catalog regions the app draws from the daemon's asks (dec-views, D19) |
| 90cea14c19  | The first Dioxus POC added to the flake. | The rewrite's own tooling, not a TS feature |
| 9d8fa326aa (R-290) | A Worker standing in a workflow node gets the monitor actions. | Workflows are rebuilt from scratch, nothing of TS workflow nodes ports (port-rebuild.md "rebuild-workflows"); examples/stations/brian/stations/workers/workflows |
| 53800f3580  | A TS test expectation and a pairing-scan await. | TS test-only change |
| 8167b3d113 (R-298) | The TS install-gate tests decide by events, not by timing. | TS packaged-daemon verification tooling; Rust has its own test lanes |
| c372b5c380 (R-301) | The TS release script rebases its release commit onto a moved origin/main. | The Rust `cargo xtask release` makes no release commit (backlog/rust-rewrite/issues/05-updates-and-release.md "Release pipeline") |
| a12d4877d5 (R-84) | A station's request line reads in plain words. | drop-requests-panel (port-rebuild.md Drop): gardens hand off by role |
| 9f4ab043d2 (R-310) | The TS Pull Requests list holds in a narrow pane. | dec-views: TS station views are not ported; screens follow design/gardens.html (04 run sheet "Never TS screens") |
| 31f497564f (R-309) | A hosted station whose source moves on or whose channel drops syncs again. | Scarves are compiled into the daemon (rebuild-core); there is no hosted station source to sync |
| dcd8dc2f87 (R-311) | A PR lease follows its holder's handoff. | drop-leases (port-rebuild.md "Already decided") |
| b924241533 (R-312) | A large PRs ledger no longer saturates the Bun main thread. | Bun single-main-thread watch; the Rust daemon runs on tokio and logs slow steps (dioxus/crates/tend-runtime/src/runs.rs:156) |
| bac3089d09 (R-323) | A sent New worker draft is finished, so the next press starts a new Worker. | The Workers New worker desk is a TS station view (dec-views); Rust starts work from a goal (dioxus/crates/tend-app/src/catalog/goal.rs) |
| 85ffed5379 (R-322) | Answers to a board's questions drafted beside comments and sent with one Send. | Superseded by TS 277a7f43a (an answer goes in one press), which Rust follows: dioxus/crates/tend-comments/src/lib.rs:5 |
| e20e1fd6c1 (R-326) | A TS test expects each remote station's pinnable ladders. | TS test-only change |
| 46b45d128b (R-325) | Brian's ladders, credentials and fences, so a spent LiteLLM key falls back to the backup key. | Personal setup config, not product (no personal config in core); Rust ladders live in Home's setup (dioxus/crates/tend-models/src/models.rs:427) |
| 504942a0f7 (R-327) | The lock keeper hears when a lease contest settles. | drop-leases (port-rebuild.md "Already decided") |
| 4616b2c124 (R-329) | The main-thread watch names what held the thread, and a transcript read decodes once. | Bun main-thread watch; no single main thread in the tokio daemon |
| c50d2fc9a6 (R-331) | One TS test budget per machine, with the install gate first. | TS test-sharding tooling |
| 4388bf28c6 (R-337) | A failed remote catalogue read keeps a station's actions in the session's tools. | The tool catalog is compiled into each daemon (dioxus/crates/tend-daemon/src/catalog.rs:14); there is no remote catalogue read |
| 0bfaa1af0c (R-335) | A busy daemon names its callers, reads sent turns once, and stops re-walking an unchanged carry. | Bun main-thread and carry-walk costs; no carried-tree walk or main-thread watch in the Rust daemon |
| 6e7e75b707, 43a6a08421, 626bc9ef96 (R-347, R-351) | Brian's devbox ladders run on the machine's own Claude sign-in and keep their Pi-key probes. | Personal setup config and README, not product (no personal config in core) |
| ecd86efe05 (R-349) | The TS acceptance daemons get station hosting's accounts. | TS test-only change |
| f60228c9b8, 5e927cafe4, 27fd12a64d, 125e998dac, 7dfb7e1ca2, 905805eda4, a22e495cbf, abf58a5abe, cba3823fa1, bce8119d93  | The rust-build workflow and its rules. | The rewrite's own build tooling, not a TS feature |
| 633d87b727  | cargo-mutants added to the dev shell. | The rewrite's own build tooling |
| b8fec94d8a (R-355) | A reload never leaves a red line on a PR row, and a refused card clears once drawn. | TS PRs view and lane roster (dec-views, drop-leases) |
| 2017cd2793 (R-357) | Upkeep's keeper and builder actions answer once their change is saved. | Upkeep is an ordinary garden whose code Tendy files to the keeper role and starts no builders (dec-upkeep; dioxus/scarves/upkeep/src/lib.rs:1-6) |
| 8863ec3103 (R-358) | GitHub calls run four at a time, and a waiting pass says so. | The gh process fan-out is gone: Rust reads one PR at a time over HTTP (dioxus/scarves/github/src/lib.rs:2) |
| df0fe1e0d2 (R-364) | A Worker the PRs roster archived kept no PRs actions | rebuild-core: a session's tools are its scarf's, not granted per station roster (dioxus/crates/tend-daemon/src/sessions.rs:388) |
| 7d30831f65 (R-367) | Take back a PR lease from a stopped Worker | drop-leases (port-rebuild.md "Already decided": one-writer rule) |
| 9dd8cb5576 (R-368) | Backlog follows a retried Worker to its replacement session | dec-handoff: hand-off by role in core; no delegate standing/retryOf to follow |
| 85a928a9eb  | Rust toolchain comes from mise, not nix | the rewrite's own build tooling; already in the tree |
| 7b8e62084b  | Build workflow's mise rule escapes its backticks | the rewrite's own build workflow; nothing to port |
| 3b33fd0ea3 (R-374) | Station change detection walks records once instead of JSON round-trips | TS station-snapshot JSON diffing; the Rust wire is typed (crates/tend-wire), no station snapshots |
| 25171fbabb (R-376) | Retiring finished fixers never stops a PRs pass | rebuild-lifecycle (no fixer-retire phase); each Tendy run is isolated, dioxus/crates/tend-tendies/src/lib.rs:510 |
| dc7f597375 (R-383) | A released PR lease stays released | drop-leases |
| 12661fbf83 (R-381) | A PR lease follows the Worker holding it; Brian can reassign leases | drop-leases |
| 05f28652f4 (R-386) | A session-owned station whose owner left sends its sessions home | gardens model: no session-owned stations (drop-new-station, drop-station-builder) |
| 6a0120b278 (R-387) | Safety's TS type-checks against a daemon without memory.ahead | TS type-check fix only |
| 5b01ee188a  | Two TS release-gate tests stop failing on a loaded machine | TS test-only change |
| 8fb279a2ae (R-399) | A Worker keeps PR leases while holding unpushed work | drop-leases |
| c4800bf2b9  | Wave 1 security review on cards; recordings allowed | the rewrite's own build docs/workflow |
| fb241ef2cb (R-400) | A resting session keeps its PR leases | drop-leases |
| 1da26d94c3 (R-412) | The SSH hosting pass skips unchanged stations | rebuild-core: scarves are compiled into the daemon; no station code ships to the devbox |
| 332ce7b0cf (R-411) | A missing local forward re-opens only the forward, keeping the SSH master | dioxus/adapters/ssh-iap/src/lib.rs:1 (one ssh per channel, no shared master or forward) |
| 016e976b8e (R-413) | An unchanged station never re-syncs after a relink re-mints its grant | rebuild-core: no station sync or publication grants |
| 5504202126,282615c931 (R-415) | Tool catalogues and capability declarations rebuild only when their inputs change | rebuild-core: no authored station declarations; a session's tools are its scarf's picks (dioxus/crates/tend-daemon/src/sessions.rs:388) |
| d1cbe93430 (R-417) | A station declaration that grants none of its actions is asked again | rebuild-core: no declarations to re-run; tools come from the scarf |
| bd76fd5f4c  | A freed PR lease goes to the session waiting on askLease | drop-leases |
| daead5df87 (R-420) | Lease and custody tests take lease timing from the test | drop-leases; TS acceptance tests |
| 6b46adaca5 (R-423) | An archived holder's PR lease goes free | drop-leases |
| cf4944ee96 (R-427) | Count a holder's unpushed work against the PR's real head | drop-leases |
| 3c084e25a8 (R-426) | A lease given to Pull Requests stays until its lead or Brian hands it on | drop-leases; dec-leads |
| 9f4c5ddcb1  | The Station writing row reads its words from the facts | TS progress-engine refactor, no behaviour change |
| 9338d57321  | A session whose checkout was reclaimed asks its station to reprovision before reviving | rebuild-worktrees: a session's worktree lives as long as its record (dioxus/crates/tend-worktrees/src/lib.rs:2); nothing reclaims a resting session's folder |
| b37069fdc9 (R-421,R-429) | Mail to a session named by a prefix of its id escaped a reviewed grant that withheld mail from it. | Rust names a session only by its exact id or callsign (dioxus/crates/tend-sdk/src/ports.rs:50) and has no reviewed grants: calls go through admission and the Safety gate |
| ceebbe2c95,59448da570  | Mail handed to another machine by a name it cannot resolve failed open under a reviewed grant. | No reviewed grants in Rust; tend-mail resolves id or callsign through the roster at the edge (dioxus/crates/tend-mail/src/lib.rs:1) |
| 7cb57b797a  | Ladder questions no board holds are let go, lease holders are asked once, fixer-work questions never merge. | drop-leases and dec-leads (port-rebuild.md "Already decided"); asks belong to their asker (dioxus/crates/tend-asks/src/lib.rs:1) |
| dc2dce04b2 (R-430) | Safety's lease check read git pushes wrapped in timeout or env, and named the part it could not read. | drop-leases; in Rust an agent pushes only through the push tool, never git (dioxus/tools/push/src/lib.rs:1) |
| 1c1c64810d (R-432) | The TS relay worker's tests take a free port and stop wrangler's process group. | TS Cloudflare relay test harness; Rust has no relay worker yet (dioxus/crates/tend-daemon/src/lib.rs:825 shortcut) |
| 6eaae527a8  | TS tests that start real shells get a 30 s timeout. | TS test infra; Rust tests run on injected clocks and fake processes (modules.md "Integrated and fast tests") |
| 38416adc58 (R-434) | TS preflight and visual-harness tests wait on events, not the wall clock. | TS test infra; Rust tests fake the clock (modules.md "Integrated and fast tests") |
| 6c209a2f09  | The TS vocabulary check knows the start-failed ask's context field. | TS tooling test only |
| 367a415405,c381931154 (R-437,R-438) | A cut-off station write (lane claim) is settled by Tend or by hand, and its refusal says how. | No lanes or claims in Rust: one-writer rule (drop-leases, R8) and keyed starts that never double (dioxus/crates/tend-sdk/src/cx.rs:262) |
| 4feb2a98f8,17b3a4f85f (R-444) | A non-JSON or NUL-damaged lease file or feed is refused or skipped by name instead of a raw parse error. | drop-leases (port-rebuild.md "Already decided"); Rust keeps one state document (crates/tend-state) |
| 3bc1520d98,529da73754,c6ad827487 (R-446) | The PRs lead is granted every action its guidance names. | dec-leads: leads dropped (port-rebuild.md "Already decided") |
| bb76169fff (R-447) | 'Give lease to…' offers the PR's own sessions first. | drop-leases (port-rebuild.md "Already decided") |
| 8b2886383e (R-454) | Pantry's refused requests.progress note never fails its pass. | drop-requests-panel: no station requests or progress notes in Rust |
| 55c14c11b8 (R-455) | A station reading another station's roster survives fields it doesn't know yet. | No per-station roster files: one roster in the daemon (dioxus/crates/tend-sdk/src/ports.rs:42) |
| f8decbc197  | TS daemon test lists sessions.compact. | TS test only |
| 505708f554 (R-457) | Archiving says what happened, archived Workers aren't open work, kept clones get one view. | rebuild-worktrees: no kept clones, unpushed work goes to refs/tend/archive (dioxus/crates/tend-worktrees/src/lib.rs:98); archived sessions leave boards (dioxus/crates/tend-boards/src/lib.rs:160) |
| ede9adf133 (R-462) | A station's page on a lead creates its board and logs a failure once. | dec-leads: leads dropped; boards come from templates (crates/tend-boards) |
| 75605d0ffa (R-477) | Agents find boardPlace, which places beside or below a page. | rebuild-boards: agents fill whole regions, no shape ops (dioxus/crates/tend-boards/src/lib.rs:1) |
| 7a3472c4f3 (R-475) | Board images draw a text page at its stored size and say it is a stand-in. | rebuild-boards: pages fill fitted regions, image read through the page renderer, never empty (dioxus/crates/tend-boards/src/lib.rs:4) |
| f9c91669d6 (R-476) | A shape placed below or right of another keeps its place when that shape grows. | rebuild-boards and dec-camera: no shapes or placement, a fitted grid (port-rebuild.md) |
| 860caacd5c (R-474) | A page that grows over other shapes tells the conversation holding its board. | rebuild-boards: regions cannot overlap in the fitted grid |
| c0ad73a381 (R-478) | A leftover self-compactions.json no longer blocks every Worker's compactMe. | TS station state file; Rust keeps state in one document (crates/tend-state) |

### Present (129 rows)

| TS sha / case | What it does | Rust evidence |
|---|---|---|
| b651c55673 (R-220) | A tool call arriving mid-move is judged against the scarf the session wears now. | dioxus/crates/tend-admission/src/lib.rs:2 (admission read from the roster on each call, KI-4) |
| eb0cd0896b (R-222) | A tools listing that races a move is not logged as a stuck session. | dioxus/crates/tend-admission/src/lib.rs:48 (listing from the scarf worn now, no cached declaration) |
| 66ccbf17f5 (R-225) | A press's follow-up mail never fails on a request id Tend minted itself. | dioxus/crates/tend-sdk/src/ids.rs:1 (one id grammar every minted id passes, KI-2) |
| 6e6691f3af (R-228) | The Backlog loop stops when told. | dioxus/crates/tend-sdk/src/cx.rs:134 (runtime owns each run's scope; cancellation is structural, KI-7) |
| 362ea7431d (R-230) | Questions filter through ⌘K, each opening its asker's board. | dioxus/crates/tend-app/src/palette/mod.rs:103 (asks in ⌘K, opening the asker's board) |
| 89ab671286 (R-229) | A garbled GitHub reply fails only its own PR, not the pass. | dioxus/tools/github/src/lib.rs:213 (per-item `Item::Failed`, KI-21) |
| df943e8335 (R-235) | Due-date asks only on projects Brian leads. | dioxus/scarves/plan/src/lib.rs:4 (KI-18) |
| d9af720140  | sessions.transcript stops when its call is cancelled. | dioxus/crates/tend-daemon/src/sessions.rs:723 (async verb dropped with its call; KI-7 structural cancellation, crates/tend-sdk/src/cx.rs:134) |
| 9ce7f5ac98 (R-240) | A session can read its own callsign. | dioxus/tools/session/src/lib.rs:282 (peers lists "you and the live sessions", each with its callsign) |
| 12f740eb06 (R-231) | A stack rebase is judged done from the PR's facts, not the head first seen. | dioxus/scarves/lander/src/lib.rs:161 (restack told once per head the PR below moves to, read each tick) |
| 128c054442, 1de0464e0c, bf685890c6 (R-238, R-245) | One filter library for every page, saved per page by the daemon. | dioxus/crates/tend-app/src/palette/mod.rs:319 (daemon filter store keyed by board); dioxus/crates/tend-wire/src/next/procedures.rs:79 (KI-27) |
| 7303a51649 (R-242) | Every one of Brian's PRs moves or asks, through an unblock ladder. | dioxus/tools/unblock/src/lib.rs:4 (KI-17) |
| a3b0d71fee (R-244) | Boot revive skips a session removed before its turn, quietly. | dioxus/crates/tend-boot/src/lib.rs:174 |
| 46d4f6d323 (R-248) | Mail to an archiving or resting session waits quietly or settles once. | dioxus/crates/tend-mail/src/lib.rs:164 (ended is `Gone` at once); dioxus/crates/tend-turns/src/lib.rs:102 (resting revives, then delivers) |
| cd3c47701f (R-252) | Only Brian names reviewers. | dioxus/tools/pr/src/lib.rs:307 (`reviewer_source`: person's press, person's allow, reviewer rule, or his quoted words) |
| e922ace081 (R-253) | An agent's mail reaches a session on another machine, signed with its callsign. | dioxus/crates/tend-mail/src/lib.rs:253 |
| 222a15f608 (R-255) | The PRs loop skips a worker whose session vanished mid-tick. | dioxus/tools/unblock/src/lib.rs:446 (a `Gone` holder is not the pass's failure) |
| 5c9c2a6540  | A tool list keeps its station's grants when a move or switch overtakes the declaration. | dioxus/crates/tend-admission/src/lib.rs:2 (no cached declaration, KI-4) |
| 0aa310852e  | The landed verb refuses a commit that is not a hex id before git reads it. | dioxus/scarves/upkeep/src/lib.rs:149 (fixes are matched against the build's commit list; no git read of a caller's string) |
| e0630d889c (R-258) | A Worker whose idle clone was freed gets its grants back. | dioxus/crates/tend-admission/src/lib.rs:2 (grants derived per call); clones are never freed under a live session (rebuild-worktrees) |
| 883b7b360d (R-264) | A peer daemon's admission of a forwarded agent call is final. | dioxus/crates/tend-daemon/src/far.rs:73 (a forwarded call runs as the hand the link hands in) |
| ac0cbb7db7 (R-260) | Mail to a compacting or switching session waits quietly. | dioxus/crates/tend-mail/src/lib.rs:156 (`WaitReason::Switching`/`Compacting`, KI-2) |
| bdb7416206 (R-265) | Every press on a question card opens its asker or says why it can't. | dioxus/crates/tend-asks/src/lib.rs:9 (an answer to a gone asker is refused naming it); dioxus/crates/tend-app/src/catalog/ask.rs:36 |
| feb7318311 (R-257) | One progress comment per run, edited in place. | dioxus/tools/pr/src/verbs.rs:533 and :585 |
| 2fb6ee6f46, 7f98f48aeb (R-267) | Log groups keep each reason and subject apart. | dioxus/crates/tend-diagnostics/src/lib.rs:222 (keyed by kind, reason, subject) |
| 414c789bbc (R-268) | A content-filter refusal hands the conversation to the refusal fallback. | dioxus/adapters/pi/src/translate.rs:89; dioxus/crates/tend-models/src/retry.rs:44 |
| b5f4e353d4 (R-273) | A start records its holder with the spawn, so a case never gets a second builder. | dioxus/tools/plan/tests/plan.rs:48 (UPK-179) |
| 7b6edc4aaf (R-270) | A fix lane whose worker went quiet settles as pushed or asks once. | dioxus/tools/unblock/src/lib.rs:141 (`Rung::Pushed` / `Rung::Asked`, KI-30) |
| ed931476cc, b8858539b8, 74e1aef0c3, 32b4476548 (R-272) | Agent mail handed up from a remote machine reaches the Mac, only from a sender that machine holds, signed with its callsign. | dioxus/crates/tend-mail/src/lib.rs:379 and :12 |
| c3d8328897 (R-276) | A held message waits through a rest and goes when the session wakes. | dioxus/crates/tend-turns/src/lib.rs:102 (KI-8) |
| a716bbd7d1 (R-279) | An agent can request the reviewer Brian named in its own conversation, checked against his words. | dioxus/tools/pr/src/lib.rs:317; dioxus/scarves/safety-gate/src/lib.rs:4 |
| f566fb50a8 (R-295) | A self-review is not told to report progress. | dioxus/tools/pr/src/brief.rs:52 (only the fix brief asks for `pr.progress`) |
| b6b5f60b1a (R-296) | files.given stops waiting when its call is cancelled. | dioxus/crates/tend-daemon/src/own.rs:38 (async verb dropped with its call, KI-7) |
| f368e08825 (R-289) | Pantry frees gone sessions' databases, caps how many run, and says why a start failed. | dioxus/tools/databases/src/pass.rs:1; dioxus/tools/databases/src/record.rs:160 |
| d6e229a094 (R-291) | A filing is stored clipped as sent, and one bad filing is dropped, not the file. | dioxus/tools/tickets/src/lib.rs:4 (KI-31) |
| 07525187d8 (R-293) | A finding cut mid-emoji stays whole, and one PR's GitHub failure no longer fails every pass. | dioxus/tools/github/src/lib.rs:213; dioxus/scarves/github/tests/tick.rs:213 (UPK-192) |
| cdc29eef57 (R-282) | A fresh named Pantry lease is seeded like main and answers with its own env file. | dioxus/tools/databases/src/lib.rs:354 |
| c99892da25 (R-280) | A question its asker no longer needs is withdrawn, and the ladder withdraws its stall questions. | dioxus/scarves/lander/src/lib.rs:195 (UPK-194); dioxus/crates/tend-asks/src/lib.rs:4 |
| a15c4210d9 (R-266) | Pi launches with Tend's guidance, and files.give names its path-on-your-machine trigger. | dioxus/crates/tend-programs/src/guidance.rs:6; dioxus/adapters/pi/src/launch.rs:71 |
| 1f9d4d5225 (R-292) | A monitor can wake another session, and a monitor's GitHub read is answered as it arrives. | dioxus/crates/tend-monitors/src/lib.rs:5 (a wake is mail to a session the owner may mail, checked at add); tools call GitHub directly, so there is no relay to wait on |
| b0b5a77abc (R-299) | A Pi prompt sent mid-turn is held as busy and sent again when the turn ends, so a move back is not refused. | dioxus/adapters/pi/src/live.rs:121-157; dioxus/crates/tend-turns/src/conversation.rs:387 |
| 8c567f7c3c (R-300) | A LiteLLM key tag is its own credential, and each limit window keeps its own spent mark. | dioxus/crates/tend-models/src/routing.rs:63-79 (Kind::Tag); dioxus/crates/tend-models/src/ledger.rs:1 (one mark per account and window) |
| d711ea5a80 (R-302) | Each reason a conversation left its rung has its own way back, and Tend shows when the account is free again. | dioxus/crates/tend-models/src/routing.rs:188 (Why); dioxus/crates/tend-models/src/models.rs:241 (free_at) |
| 80559029c2 (R-303) | One routing module decides when a conversation leaves and returns, moving up to the best free rung. | dioxus/crates/tend-models/src/routing.rs:210-233 (decide, Why::Freed) |
| d83e05c85c (R-304) | A draft whose only debt is a conflict gets a rebase-only pass. | dioxus/tools/pr/src/brief.rs:36 |
| cfd70bb04e  | An ADR draft's rebase-only pass is committed locally and held for the person's push. | dioxus/tools/pr/src/brief.rs:19,53 (ADR_HELD) |
| 1adc1c235c (R-308) | A cancelled tools listing stops waiting on station moves. | dioxus/crates/tend-serve/src/mcp.rs:108 (tools/list answers from the cached listing, never waits) |
| fa94e46499 (R-306) | A session moved to another station lists the new actions before its mail is spoken. | dioxus/crates/tend-daemon/src/sessions.rs:387-401 (move_to wears the scarf, notifies, then relists) |
| 8fd9db430b  | A cancelled station action call leaves at once with the stop's reason. | dioxus/crates/tend-runtime/src/runs.rs:164 (Stop::Cancelled answers "was cancelled") |
| cce92b1778 (R-305) | Named ladders serve stations inside their fences, and a spawn resolves its agent where it lands. | dioxus/crates/tend-models/src/models.rs:167-210 (resolve_spawn within the scarf's fence) |
| adce76ccc8 (R-316) | An approved PR's comments go to follow-ups, not to a fixer. | dioxus/tools/pr/src/brief.rs:35 |
| c1e708ec30 (R-321) | Work a shutdown lets go of is logged as a note, not an error. | dioxus/crates/tend-runtime/src/runs.rs:166 (warn); dioxus/scarves/upkeep/src/lib.rs:48 (a warning is not an error to Upkeep) |
| 30f8dc18c8 (R-317) | A conversation can be pinned to a named ladder until unpinned. | dioxus/crates/tend-models/src/models.rs:386-421 (pin, unpin, pinned) |
| 3733daa8ec (R-324) | Stop sends the interrupt first and answers at once, and the latch survives a failed acknowledgement. | dioxus/crates/tend-turns/src/conversation.rs:440-470 |
| d01c5d09a4 (R-328) | A remote timeout names the remote machine, never "no daemon". | dioxus/crates/tend-wire/src/next/answer.rs:137,158 (MachineFault carries the machine id) |
| f66658faac, 6a9182193b (R-330, R-341) | The PR pass names the step it stalls on and skips a stalled PR instead of failing the pass. | dioxus/scarves/github/src/lib.rs:2-6 (a PR whose read fails or stalls past 45 s is skipped with a log line) |
| eae42c587d (R-332) | A request timeout probes the devbox link instead of marking it reconnecting. | dioxus/crates/tend-link/src/link.rs:2-3 |
| 6469ce24ee (R-333) | Pantry rests holders that are gone or finished, and a waiting start names its place in line. | dioxus/scarves/pantry/src/lib.rs:1-4; dioxus/tools/databases/src/lib.rs:2-3 |
| 64ba05134b (R-336) | A fix whose last fixer is gone starts a new fixer instead of refusing. | dioxus/scarves/lander/src/lib.rs:163,185 (a gone Builder drops its fix; the next tick hands it afresh) |
| d697b7e3f6 (R-339) | A failed update prepare names why the running build could not be read and tries again on schedule. | dioxus/crates/tend-update/src/lib.rs:115-142,270 |
| 22c6bf7477 (R-338) | A ladder its scarf's fence refuses is shown, and a refused spawn says why. | dioxus/crates/tend-models/src/models.rs:46,191,486-488 (crossings) |
| 269a47abd1 (R-342) | Ladder crossings are folded into the reload's one atomic write. | dioxus/crates/tend-models/src/models.rs:488 (crossings derived from the setup, never written apart) |
| b4bf611a5e (R-346) | A sign-in code being checked says so, offers Start over, and shows Claude's refusal. | dioxus/crates/tend-models/src/sign_in.rs:23-35 |
| 526a7c0f40 (R-343) | An account is saved before it is remembered, a rung whose account is missing is passed over, and a start the settings refuse is held. | dioxus/crates/tend-models/src/models.rs:167-199,275; dioxus/crates/tend-models/src/routing.rs:149 |
| 63b69d2877 (R-345) | A returned fixer gets its actions back, a silent one is not re-briefed forever, and a resume reads first. | dioxus/scarves/lander/src/lib.rs:8 (unblock ladder: retry, then give back) |
| 1ddc204794 (R-350) | A spent mark with a date is watched, and Credentials can try a spent account now. | dioxus/crates/tend-models/src/models.rs:344-349 (try_spent; shortcut: the try is the next real turn) |
| 5cb4e19808 (R-348) | A tools listing in an unchanged world answers from a cache keyed on what it depends on. | dioxus/crates/tend-serve/src/mcp.rs:108,125 (the listing is encoded once) |
| 98bdca7bcb (R-356) | A session's bridge lists tools once per real change, not on every change frame. | dioxus/crates/tend-helper/src/lib.rs:207 (listing re-sent only on a new version) |
| 7da4a755cc (R-361) | A PR watch can require a new head, so "on every push, comment X" runs without a session. | dioxus/crates/tend-monitors/src/lib.rs:1-2 (a check wakes when its answer changes) |
| 26c8bf1602 (R-359) | The session archive is a slim index over one cold record per session. | dioxus/crates/tend-state/src/parts.rs:1-3; dioxus/crates/tend-state/src/ladder.rs:97 (sessions/archive keys) |
| bf0247ffdb  | Resolving the review bot posts only "@coderabbitai resolve", once per head | dioxus/tools/pr/src/verbs.rs:480 (pr.resolve_bot, github.bot_nudge) |
| 67979372e6 (R-362) | resolveCodeRabbit is a named verb the person's assistant can press | dioxus/scarves/home/src/lib.rs:23 (Home picks pr.resolve_bot; tools carry descriptions) |
| d9a9f0f4f3 (R-363) | Old card-refusal and dead-worker errors clear once things work again | dioxus/crates/tend-tendies/src/lib.rs:73 (an outage lasts only until each failed rule runs again clean) |
| 7298f4fc21 (R-365) | A session's MCP bridge announces tool changes only for its own listing | dioxus/crates/tend-helper/src/lib.rs:123 (per-session versions; told once per unlisted version) |
| 19a967de4b (R-369) | A Worker gives back its own database without naming a holder | dioxus/tools/databases/src/lib.rs:124 (holder is always the caller) |
| bcfcc8f823 (R-370) | A posted review deletes its progress comment instead of flushing it | dioxus/tools/pr/src/verbs.rs:557 |
| 4ef39b1f81  | A hung Upkeep step no longer stops intake, and control characters in reports still reach builders | dioxus/scarves/upkeep/src/lib.rs:4 (each tick is one short run, unreadable work left for the next); dioxus/crates/tend-sdk/src/scarf.rs:121 (Brief takes any text) |
| 8be0d0124f (R-371) | Mailbox and lane state are replaced whole, so a torn file stops nothing | dioxus/crates/tend-state/src/lib.rs:7 (the document lands whole or not at all) |
| 6c1eb659fc (R-375) | A workflow ends with its orchestrator however it went | dioxus/crates/tend-workflows/src/lib.rs:343 (a run stops when its session leaves the roster); the Lead half is moot (dec-leads) |
| 160b080412 (R-384) | A machine's reports are never lost quietly | dioxus/scarves/upkeep/src/lib.rs:100 (a group that cannot be read is left for the next tick); reach over machines via overseer.machines |
| eeb329f399 (R-382) | Merge rules in code hold a PR from merging until all hold | dioxus/tools/pr/src/rules.rs:1 |
| 53bec6d78f  | An auto-merge or ready press on a ruled PR judges the live head | dioxus/tools/pr/src/rules.rs:3 |
| 1b7f5e2a8e,2fd791825a (R-389) | Only an agent start waits for memory, sized by what its program uses, reservations end when work runs, a judged start goes ahead | dioxus/crates/tend-machines/src/memory.rs:329, :219 (settle), :156 (marked ahead) |
| 5eff0683fb (R-388) | Safety names a provider's refusal and holds while the key is out of budget | dioxus/scarves/safety-gate/src/lib.rs:432 (names refused.why); dioxus/crates/tend-models/src/ledger.rs:114 (spend limit holds the account) |
| 55a2b97682 (R-392) | "N new questions" notices replace the standing one instead of stacking | dioxus/crates/tend-app/src/catalog/ask_notices.rs:1 |
| 4741bf97b3 (R-390) | Read the provider's refusal from a failed reviewer | dioxus/crates/tend-models/src/ledger.rs:108 (refusals are typed ModelRefusal, no text to dig out) |
| d585ef92e8 (R-391) | The keeper hears once when any code on any machine starts failing | dioxus/scarves/upkeep/src/lib.rs:163 |
| 895792a851 (R-393) | A session held for its agent's limit wakes at the reset | dioxus/crates/tend-models/src/routing.rs:181 (Wake); dioxus/crates/tend-sessions/tests/sessions.rs:651 |
| 685fa68cf7 (R-394) | A live worker reads as running and an unseen one is never given up | dioxus/tools/unblock/tests/ladder.rs:431 |
| 0361502bbd (R-395) | Every session refused during a key outage hears once that Safety answers again | dioxus/scarves/safety-gate/src/lib.rs:415 |
| 50a040594d (R-396) | Off-hours Slack refusal offers scheduling and honours Brian's override | dioxus/scarves/safety-gate/src/lib.rs:188 |
| fb456d8308  | Brian's working-hours override binds to the exact Slack call | dioxus/scarves/safety-gate/src/lib.rs:222 (HoursOverride claim carried by that call's review) |
| ed6069f64f (R-398) | Messages sent while a usage limit moves a conversation queue and go after it | dioxus/crates/tend-turns/src/lib.rs:97 (Switching: words follow wherever the switch leaves the session) |
| 8775a4dc34 (R-404) | A spent account is tried again automatically and Settings says when | dioxus/crates/tend-models/tests/accounts.rs:129; dioxus/crates/tend-app/src/catalog/settings/accounts.rs:66 |
| 4ecaf956b8 (R-410) | Any agent can close a stale or answered question; archived sessions' questions close | dioxus/crates/tend-asks/src/lib.rs:7; dioxus/crates/tend-sdk/src/cx.rs:293 |
| 3871d5ccd6 (R-407) | A busy devbox stays connected and a redial re-syncs nothing | dioxus/crates/tend-link/src/link.rs:2 (only a probe hearing no bytes redials); station re-sync is moot (scarves are compiled in) |
| 277a7f43a8 (R-409) | Answer answers in one press instead of drafting a board comment | dioxus/crates/tend-comments/src/lib.rs:6; dioxus/crates/tend-app/src/catalog/ask.rs:4 |
| 05895b88a0 (R-403) | Claude Code and Codex run only on accounts Tend added; an expired sign-in raises one sign-in | dioxus/crates/tend-models/tests/accounts.rs:91; dioxus/crates/tend-daemon/tests/accounts.rs:96 |
| 4f68906b5d (R-414) | Board streams and large bodies ride the bulk lane so unary calls never wait | dioxus/crates/tend-link/src/link.rs:55 (BULK_AT 256 KiB) |
| 2d88d9e27a (R-416) | A PR watch armed after a push never fires for the old head | dioxus/tools/unblock/src/lib.rs:3 (acts at most once per head read live); the lead watch itself is moot (dec-leads) |
| d540c2f2d4  | The signed-out mark re-reads on question change instead of polling | dioxus/crates/tend-app/src/catalog/ask.rs:24 (a sign-in is an ask; nothing polls) |
| e8cb7660f7 (R-418) | Due-date asks withdraw what no longer qualifies, and closed asks never notify again | dioxus/scarves/plan/src/lib.rs:118; notices: dioxus/crates/tend-app/src/catalog/ask_notices.rs:1 |
| 46bf7fb12a (R-406) | pi gets a "chatgpt" account home signed in like Claude Code | dioxus/adapters/pi/src/launch.rs:24 |
| 8c5a27bde2 (R-422) | An added Claude Code account shares the person's ~/.claude setup, keeping its own sign-in | dioxus/adapters/claude-code/src/launch.rs:22 |
| 00ef49d9ba (R-385) | The keeper reaches every machine's sessions, reports and logs through Tend, never ssh | dioxus/scarves/upkeep/src/lib.rs:5 (reach over every machine is overseer.machines) |
| 1b6b89a5b0  | Only gave-up, trouble and unexplained stalls ask Brian, and the ladder withdraws questions no PR stands on. | dioxus/tools/unblock/src/lib.rs:4 (moves or asks once per reason, withdraws an ask no longer needed); fixer work goes to the Builder (dioxus/scarves/lander/src/lib.rs:5) |
| 1719dceef4  | A dead session archives itself once its work settles or it sits three days, unless its clone holds unsaved work. | dioxus/crates/tend-sessions/src/lib.rs:235 (idle sweep) with sweep.idle-days 3 (dioxus/crates/tend-daemon/src/lib.rs:683); unpushed work archived (tend-sessions/src/lib.rs:715) |
| ea8384b909  | Retirement spares a session waiting on an answer or still alive, settles closed PRs, and clears kept clones once GitHub holds them. | dioxus/crates/tend-sessions/src/lib.rs:699 (a worktree's unpushed commits go to an archive ref before release) |
| 797053af9b (R-435) | Safety re-reads Brian's words when the conversation moves and refuses an unreadable one instead of "Brian said nothing". | dioxus/tools/verdicts/src/lib.rs:64 (an unreadable conversation answers "could not read", distinct from "not his words") |
| 26d7e18163 (R-436) | A Claude Code conversation resumes on whichever account runs it. | dioxus/adapters/claude-code/src/launch.rs:22 (conversations shared across account homes, 26d7e1816) |
| e88069a882  | Security lines for Rust cards from wave 2's reviews. | Rust-side docs commit (backlog/rust-rewrite, .claude/workflows) |
| 84201b458e (R-439) | Archived Workers leave the roster after a week, so a full roster never stops a station. | Archives are kept sweep.archive-days (7) then removed (dioxus/crates/tend-daemon/src/lib.rs:682); one roster in the daemon, no roster files |
| b310d3aa4b (R-445) | Merge-rule chains (after: #n) run themselves, each PR landing as its turn comes. | dioxus/tools/pr/src/rules.rs:265 (after: judged from the earlier PR) and the Lander lands once every rule holds (dioxus/scarves/lander/src/lib.rs:82) |
| aa5d442f57  | Only Brian's after: rules form a chain, and his Draft hold lasts until his Merge press. | dioxus/tools/pr/src/rules.rs:9 (cites aa5d442f5) |
| 23b1be572a  | cargo xtask linux cross-builds tend-daemon and tend-helper for the devbox. | Rust-side commit in dioxus/xtask |
| d724f58bf4 (R-451) | A call Safety never judged is unjudged and retryable, not a denial. | dioxus/crates/tend-gate/src/lib.rs:138 ("has not been judged ... It is not refused ... make the same call again") |
| 98b070974b (R-456) | The Mac reconnects to a healthy machine by itself, and a hung attempt is bounded. | dioxus/crates/tend-daemon/src/linking.rs:4 (keeps the daemon started until the link connects, START_PATIENCE bound) |
| 41e018e33e  | The window holds its boards, its lights and a panic's words. | Rust-side commit: dioxus/crates/tend-app/src/desktop/panics.rs |
| c1eb9c2015  | Sprites: one base, 30 fps, faces wear their scarf. | Rust-side commit: dioxus/crates/tend-app/src/face/mod.rs |
| 146b4f360b (R-463) | An answer to a question whose Worker is gone no longer throws and holds the lanes. | An ask whose asker ended is open no more and an answer is refused naming the asker (dioxus/crates/tend-asks/src/lib.rs:8) |
| 217856c (R-189) | The daemon's permissions.judge wait stops when the call is cancelled, including at shutdown. | dioxus/crates/tend-runtime/src/lib.rs:3 (a cancel or a shutdown drops a run where it waits) |
| df109cf (R-208) | Brian hears about a new question from an agent he isn't looking at, in Tend and on macOS. | dioxus/crates/tend-app/src/catalog/ask_notices.rs:1 |
| ee65725bd7 (R-209) | Questions open the asking agent and its board, grouped by asker. | dioxus/crates/tend-app/src/palette/mod.rs:89 and catalog/asks_region.rs:1 |
| 2ced432 (R-210) | The Questions page keeps its questions and half-typed answers through a dropped connection. | dioxus/crates/tend-app/tests/asks.rs:294 |
| abdcf11 (R-211) | The devbox connection stays up while it still carries data, and reads retry across a reconnect. | dioxus/crates/tend-link/src/lib.rs:4 (liveness from bytes seen, KI-6) |
| 51945c4f34 (R-212) | Safety's gated-sessions pass stops when told. | dioxus/crates/tend-runtime/src/lib.rs:3 |
| 1dcd3d7 (R-213) | A station refusing bad input is logged as an answer, not a daemon error. | Refusals are typed answers (dioxus/crates/tend-wire/src/next/answer.rs:110) |
| 01e72cd (R-214) | A session moved to another station keeps its Tend tools. | dioxus/crates/tend-admission/src/lib.rs:1 (scarf read from the roster on every call, KI-4) |
| 7e0faa5 (R-216) | Mail to a session whose checkout is gone stops retrying, and its sender hears why. | dioxus/crates/tend-mail/src/lib.rs:162 (Gone answered once, no retry loop, KI-2) |
