# Handover audit, LATE part: his messages of 28 Nov to 3 Dec (UTC)

Range read: every entry in his-messages from 2026-11-28T00:06Z to
2026-12-03T00:28Z (about 250 entries; his local days 27 Nov evening to 2 Dec
evening). Days below are his local day (UTC minus 3).
Checked against `origin/main` at `c0472e8ac7` (release 0.1.42), the tickets
on origin/main (not the checkout in `~/dev/tend`, which is behind), the
decisions files, the branches, and the lead's memory folder.

Context worth knowing first: the decisions file `backlog/decisions-2026-11-23.md`
records almost every exchange of this range as an FD row (FD-R90 to FD-R483).
The lead **wrote things down**. What fell through is different: (a) asks after
the last row (FD-R483, 2 Dec about 20:06), (b) promises inside FD rows that
never became a ticket, (c) ticket statuses that no longer match main, and
(d) standing rules that live only in the memory folder and in FD rows, not in
`AGENTS.md`, which is what a Tendy or Upkeep builder actually reads.

---

## 1. The ten things most worth his attention

1. **UPK-496 (Upkeep set up in Gardens) is still `needs-info`** though every ruling it needed was given by 29 Nov (FD-R114, FD-R130, FD-R188); nothing of Upkeep's own setup is built. That is the item he paused everything for.
2. **"The ui should also let me see the backlog" (2 Dec) has no ticket.** No Upkeep or AFTER ticket covers a backlog view.
3. **Restarting to install no longer brings stopped Tendies back (2 Dec):** a fix is built on `brian/revive-cut` (3 commits, not on main) and **has no ticket**.
4. **Three lanes are built and not on main:** ready-when-green (AFTER-240, `brian/join-g`/`brian/ready-wish-2`), closed sets as unions of literals (AFTER-242, `brian/typed-answers*`), worktree record (AFTER-238). All `doing`.
5. **"Turn [pr.readFirst] on. Can Home turn it on for me?" (2 Dec):** not done (`toolkits/pr` default is still `false`), and not written anywhere.
6. **The Reviewers garden (AFTER-106) is still `doing`.** On 30 Nov he asked for it by "tomorrow". On 2 Dec he asked about it five times ("status", "built or buildable", "how can I set it up", "how are we doing", "can I set it?").
7. **Standing rules of his are missing from `AGENTS.md`:** tests under 2 s, closed sets as unions of literals, a design reviewer on every UI lane, everything the UI does an agent can do, only Safety decides, build after every landing. See section 2, class "rule only in the lead's notes".
8. **Status drift:** AFTER-199 (messages.fyi) says `todo` but its core is on main. AFTER-195 (garden set-up by asking) says `todo` with no Comments, but four slices landed. Six `in-review` tickets have no landing line under Comments. See section 4.
9. **Promises in FD rows with no ticket:** Safety reviewers on a cheap model with a fallback behind it (FD-R344), PR tools for forges other than GitHub (FD-R348), the toolkits in the `/` list and named at launch (FD-R408, only one line of it is in AFTER-195), and the fyi keys ⌘↵ / ⌘⇧↵ (ruled in FD-R408, not built).
10. **The tracker has two vocabularies.** `AGENTS.md` and `docs/agents/triage-labels.md` declare five labels. The tickets use `todo`, `doing`, `in-progress`, `in-review`, `built`, `proposed` and "done (cancelled)". Upkeep's backlog management needs one set.

---

## 2. Table (not-done classes first, newest first within each)

Classes: SN = said, never written · RN = rule only in the lead's notes ·
FO = filed only · BNL = built, not landed · D = done · M = moot.
Words are his, shortened; real names cut.

### Said, never written

| Day | His words (short) | Evidence | For Upkeep's backlog |
|---|---|---|---|
| 2 Dec | "The ui should also let me see the backlog." | None found: searched the upkeep and after-first-install tickets and the FD rows for a backlog view. | New ticket: Upkeep's backlog is visible in the window (phases as the old station had them: keeper reading, asking, needs your answer, queued, building, next install, done). |
| 2 Dec | "Is upkeep ready? … move to upkeep and allow agents to report themselves" | No FD row after FD-R483. UPK-496 `needs-info`. The memory note `tend-upkeep.md` is the only record of the pause. | Correct UPK-496 to ready, and record the pause there and in the decisions file. |
| 2 Dec | pr.readFirst: "turn it on. Can home turn it on for me?" | `toolkits/pr/index.test.ts` asserts default `false`, and `owes.test.ts` asserts `DEFAULT_RULINGS.readFirst` is `false`. No FD row or ticket. | New ticket: pr.readFirst on for his gardens, set by Home through the settings tool (AFTER-195's critical-change press). |
| 2 Dec | "any mention or skill for fyi on prompts like agents.md?" | Answer not recorded. On main, fyi is named in the builder, fixer and gardener role texts, and not in `AGENTS.md`. | No new ticket. Answer him: it is in the role texts. |
| 2 Dec | "[image] this looks like a bug" | Cannot tell what it showed; no FD row. | Ask the lead what the screenshot showed, and file it if it is real. |
| 2 Dec | "do we automatically rerequest reviewer after pushing a fix through code or is that something the Fixer has to remember?" | None found: searched the log, tickets and FD rows for re-request. | New ticket, or a recorded answer: a Fixer's push re-requests reviewers by code. |
| 2 Dec | Safety reviewers' model ("Sonnet on Claude Code, DeepSeek if out"). Promise in FD-R344: "set as a fallback map … by me with his word, once the lane has read…" | AFTER-173 (`done`) covered only hiding them. No ticket for the model; no Sonnet in the source outside tests. | New ticket: Safety's reviewers ride their own fallback map (cheap model, then a second). |
| 2 Dec | "let's qa slack mcp connection through tend" / "the slack app is ready" | AFTER-197 is `done`, but no FD row records the result of the real Slack connection through Tend. | Record the QA result. If it was never run, it is the proof AFTER-109 (`todo`) asks for. |
| 1 Dec | "remove [the GitHub token] … we are coupling to github, people could use other remotes" | FD-R348: the token is gone (AFTER-176 `done`). "Making the PR toolkit work with another forge is not built; the lane writes what it would take." No ticket for that. | New ticket (low): PR and GitHub toolkits behind a forge seam. |
| 2 Dec | "does start over clear the whole garden and children or just the chat? I want to clean the chat of home" | Answer not recorded. | None, unless the answer showed a defect. |

### Built, not landed

| Day | His words | Evidence | For Upkeep |
|---|---|---|---|
| 2 Dec | "some agents that were stopped by a restart to install were not awake after. Did we loose that on the port?" | `brian/revive-cut`, 3 commits ahead of main ("a turn whose program ends with no hand stopping it is kept running…"). Revival itself exists on main (`369868e8e4`). **No ticket.** | New ticket for the revive-cut fix. Review it and land it. |
| 2 Dec | "yes + typesafety … Comparing against "success" should have failed if the type was a union of literals" | AFTER-242 `doing`; `brian/typed-answers` (2 ahead), plus `-s1`/`-s1b`. Plan at `tend-worktrees/typed-answers-PLAN.md` (FD-R478). | Keep AFTER-242, and record which branch is the real one. |
| 2 Dec | Ready at green: "yes" | AFTER-240 `doing`. `brian/join-g` (14 ahead) and `brian/ready-wish-2` (12 ahead) end on the same commit. FD-R483 sent it to review. | Keep AFTER-240, and drop one of the twin branches. |
| 2 Dec | One-offs Gardener: "decide if its a bug on us" | FD-R475; AFTER-238 (folder branch record) `doing`. I did not find its branch by name. | Keep AFTER-238 and name its branch. |
| 1 Dec | Freeze on one garden's chat (several messages) | AFTER-162 `doing (the guard is on main; the row that sets it off is not…)`. The guard landed `9ecdbc225a`, but the cause is not fixed. | Keep AFTER-162. |
| 1 Dec | "can't select and copy text from the board and comment on specific elements" | AFTER-167 `doing`. The drag-to-select part landed (`eda266c15b`); comment-on-element is not seen on main. | Keep AFTER-167 and split what landed from what did not. |

### Filed only (ticket exists, nothing built)

| Day | His words | Ticket and status | For Upkeep |
|---|---|---|---|
| 2 Dec | fyi keys: "enter → send/steer, cmd+enter → queue, cmd+shift+enter → fyi" | Ruled in FD-R408 and written into AFTER-199. The app has no fyi key in `apps/app/src/composer`. Core landed. | Keep AFTER-199, re-status it (see section 4), and leave the keys open. |
| 2 Dec | "/ list" shows toolkits; every Tendy knows which toolkits exist "like they do with skills" | FD-R408 folds it into AFTER-195 (one line). Not built: the composer names no toolkit. | Split it out of AFTER-195 as its own ticket. |
| 2 Dec | "toolkits and plugin should be the same thing" (deferred by him) | AFTER-200 `todo`. | Keep. |
| 2 Dec | Home keeps a default for where new gardens start | AFTER-201 `todo`. | Keep. |
| 2 Dec | "Remember to delete old builds … only keep the previous one" | AFTER-213 `todo`. | Keep. |
| 2 Dec | "next layer of tend boards … stateful … listeners to linear, daemon, github" | AFTER-234 `doing` (slices 1 and 2 landed, FD-R458, FD-R470). | Keep; the remaining slices are the backlog. |
| 2 Dec | "manual steps should not be a thing … 9-15 … careful, there were tickets for this migration" | AFTER-104 `doing` (first slice on main, `df5b999b2d`); AFTER-195 slices landed; AFTER-109 `todo`. He warned of duplicates. Older one-tool tickets were not reconciled with these. | Upkeep task: merge AFTER-104, AFTER-195 and AFTER-109 with any older one-tool or settings-as-tools tickets into one list. |
| 1 Dec | Reviewers garden (asked repeatedly) | AFTER-106 `doing`; leftovers AFTER-154, AFTER-155 and AFTER-210 `todo`. | Keep. This is his top ask. |
| 1 Dec | Draw a project's map from data, as in the map he liked | AFTER-180 `todo`. | Keep. |
| 30 Nov | "a generalized version of 'needs you' … calls for my attention" | AFTER-143 `todo`; AFTER-142 `todo` (who joins helpers' results). | Keep. |
| 30 Nov | Flaky check back into the queue; the flake gets one ticket (split ruled) | AFTER-132 `todo`. | Keep. |
| 30 Nov | Home's Tendy name: "a plant name the user chooses from a list" | AFTER-131 `todo`. The random part is done (plant words drawn, e.g. `b9d69bb9e2`). | Keep. |
| 30 Nov | "the work folders should be handled by tend … work outlives its worker" | AFTER-123 `todo`; AFTER-125 `todo` (leftovers deleted after the PR port; he said keep until then). | Keep both. |
| 30 Nov | "If at any time we get security blocked we fallback to [a stronger model]" | AFTER-120 `todo`. | Keep. |
| 30 Nov | Chat expands when nothing is drawn; reveal shrinks it to show the element | AFTER-117 `todo`. AFTER-222 and AFTER-232 touched the chat but not this. | Keep. |
| 30 Nov | Credentials module like before Gardens | AFTER-111 `todo`. | Keep. |
| 30 Nov | Any agent sets up Tend MCPs with his confirmation; the test is moving Slack from Pi into Tend | AFTER-109 `todo`. The proxy and own client are on main (AFTER-197 `done`), but an agent adding a server is not proven. | Keep. |
| 30 Nov | Tend docs agent first; "no agent bureaucracy"; Gardeners are frontends | AFTER-94 `todo`. AFTER-91 is `in-review`. Neither "bureaucracy" nor "frontend" appears in role texts or `AGENTS.md`. | Keep AFTER-94. |
| 30 Nov | Tickets managed whatever tool holds them | AFTER-103 `todo`. | Keep. |
| 29 Nov | Gardens have a lifetime (project gardens end on his word, stable ones stay) | AFTER-82 `todo`. | Keep. |
| 29 Nov | Upkeep sees the UI like he does; annotate over the webview; generic to any browser | UPK-504 `todo`. | Keep. |
| 29 Nov | "No test should take longer than 2s" | AFTER-81 `in-progress`, AFTER-174 and AFTER-179 `todo`. | Keep. |
| 28 Nov | Tendy outside the window: right-click menu, any number, with composer and chat | OVR-05 `needs-info`. FD-R142 says the ask is clear; only "bring the garden out" is open. | Re-status as ready-for-agent, with the garden-out part as a question. |
| 28 Nov | "The onboarding has to be hosted by Tendy … I'll write a draft script" | AFTER-30 `needs-info`. Correct: it waits on his script. | Keep. |
| 28 Nov | "we should be able to setup safety on any machine" | Memory `tend-roles-on-any-machine` points to a map in `backlog/safety-databases`. I did not settle which ticket holds it. | Check: link the map to a ticket. |

### Rule only in the lead's notes (memory folder plus FD rows; not in `AGENTS.md`, `docs/agents/` or `backlog/gardens/README.md`)

| Day | Rule (his words) | Where it lives | For Upkeep |
|---|---|---|---|
| 2 Dec | "typesafety for things we can control … union of literals instead of string" | memory `brian-code-style-rulings`; FD-R477; AFTER-242 | One line in `AGENTS.md` (Architecture). |
| 2 Dec | "the ask is the agent can just decide, no need for a list or check" | memory `brian-agent-decides-no-list`; FD-R428 | One line in `AGENTS.md`. |
| 2 Dec | "safety is there for a reason, no other tool should decide on permissions ever … Banned!" | memory `tend-only-safety-decides-permissions`; AFTER-218 | One line in `AGENTS.md`. |
| 2 Dec | "manual steps should not be a thing … Critical configuration require confirmation just like merging a pr" (with 30 Nov "they are the same code, the same tool … just a different actor. KEY element") | memory `tend-everything-ui-agent-can`; FD-R235, FD-R442 | A model line in `AGENTS.md`. Today it only says "Agents do the work". |
| 2 Dec | "do build always … Just wait for installing proper … only keep the previous one" | memory `brian-build-always-install-on-word`; FD-R412 | Release doc or `AGENTS.md`. AFTER-213 covers the pruning. |
| 1 Dec | Propose a layout only for what outlives the session; a one-off goes on the current kit | memory `tend-propose-is-for-what-lasts`; FD-R310 | Not found in role texts by "outlive", "lasts" or "will last". Put it in the gardener text or `words.ts`. |
| 30 Nov | Design reviewer agent checks the kit by eye and by measure on UI lanes | memory `brian-design-reviewer-on-ui-lanes`; AFTER-121 (done once) | A step in Upkeep's build flow. |
| 30 Nov | Chat minimal, board rich; Gardeners are frontends; "no agent bureaucracy" | memory `tend-gardens-skills`, `tend-board-over-chat` | AFTER-94. |
| 29 Nov | "Tests should be inherently fast … No test should take longer than 2s"; a timeout is a slow test, never load | memory `brian-tests-inherently-fast`; FD-R186, FD-R193 | One line under `AGENTS.md` Checks. |
| 28 Nov / 1 Dec | Concurrency cap (7, then 10) and clean up agents, jobs and landed worktrees after each | memory `brian-seven-agents-and-clean-up` | Lead or Upkeep process rule, not a repository rule. Belongs in Upkeep's role text. |
| 28 Nov | "you can ssh to debug, but not to fix. Update tend to fix" | memory `brian-devbox-ssh-debug-not-fix` | Upkeep's role text. |

### Done (one line each; one fact checked)

- 2 Dec conflicts are the Fixer's by code: AFTER-243, `c29c28f51b`/`fb6967b33b` on main.
- 2 Dec Fixer told when its held PR merges (only held, not stacked): AFTER-237, `48d6b5e532`.
- 2 Dec Fixer not woken by comments asking nothing (cheap reader): AFTER-236 on main; reader off by default, see the readFirst row above.
- 2 Dec Tendy's voice with 🌱: AFTER-220, `692da0b900`.
- 2 Dec sidebar animation blinks: AFTER-235, `adff120209`.
- 2 Dec chat grows to top / drag sliver: AFTER-232, `4677ddeefe`.
- 2 Dec Yew shown idle: AFTER-231, `537a4cb77c`.
- 2 Dec self-compaction: AFTER-229, `78d7256862`. No compaction at a percentage: FD-R441 says the old app never did that.
- 2 Dec "use a subagent" is a line, not a block: AFTER-228 `done`, FD-R440.
- 2 Dec any Gardener starts a Reviewer: `e737850c93`.
- 2 Dec chat open by default, scroll kept: AFTER-222 (FD-R438).
- 2 Dec top strip aligned, split/window presses removed: AFTER-223, `1829b1d3a8`.
- 2 Dec zoom could not reach full: AFTER-221 (FD-R435).
- 2 Dec comments panel (reply, resolve, delete, edit): AFTER-219 and AFTER-182 (FD-R434).
- 2 Dec only Safety decides; reviewers list removed: AFTER-218 and AFTER-214 (`9e20cd08a8`, FD-R433).
- 2 Dec folder repo / gh sign-in fault: AFTER-217, `6724b61ade`.
- 2 Dec fork history visible: AFTER-216 (FD-R420).
- 2 Dec flush sidebar: `a4a039d547`. Window top and arrows: AFTER-212, `f1321c8407`; the drag region is on the top strip.
- 2 Dec merge train with per-PR "merges when ready" set ahead of time: AFTER-193, three slices on main (FD-R427); the "after" rules are held by builder, fixer and gardener (`toolkits/pr/afters.ts`).
- 2 Dec messages.fyi core: `679a02954a` (keys not built; see FO).
- 2 Dec window always draws before sign-in: AFTER-198 `done`.
- 2 Dec settings as tools, set-up by asking: AFTER-195 slices on main (`adae50233f`, `bab467808b`).
- 1 Dec Step back is a consideration: AFTER-194. CodeRabbit re-asked: AFTER-192. Flow with skill and graph: AFTER-189.
- 1 Dec Home's garden on the repo's machine; slack via Tend's proxy: AFTER-196, AFTER-197.
- 1 Dec steer on Claude Code: AFTER-183, `3e94590692`. Commenting as before Gardens: AFTER-181, `0c69e20a83`.
- 1 Dec database with nothing to set: AFTER-178. No GitHub token: AFTER-176, `4a162bf457`. Any number of PRs: AFTER-175, `4201d6f347`.
- 1 Dec html explainer anti-pattern: AFTER-177. Board colours, no essays, table/graph parts: AFTER-170, AFTER-171, AFTER-172.
- 1 Dec Safety reviewers hidden: AFTER-173. Safety like old Tend, pushes pass by rule: AFTER-166. Always allow on a far machine: AFTER-168.
- 1 Dec old asks clear: AFTER-159. Sign-in press when the far sign-in expires: AFTER-158. Gardener organizes gardens: AFTER-160.
- 1 Dec comment on an ask sent with the answer: AFTER-165 `in-review`, `a635e5e6ff`. Selection ring and dots: AFTER-161 `in-review`.
- 30 Nov title bar, motion, light sidebar "A": AFTER-112, AFTER-113, AFTER-122 on main `cba1c86ae7` (`in-review`).
- 30 Nov arrows: AFTER-108, `42400131d5`. Sign in from Settings: AFTER-110, AFTER-134. Home moves: AFTER-105.
- 30 Nov composer shows model, soft frame: AFTER-100. Fallbacks: AFTER-101. Program names without machine: AFTER-99.
- 30 Nov Fixers and Reviewers hold PR tools: AFTER-126. Design reviewer pass: AFTER-121. Live board of columns: AFTER-107.
- 29 Nov Stop means stop: AFTER-78 (`bb7085a629`). Raw ids: AFTER-53, 54, 56, 63 (FD-R169).
- 28 Nov FRAME-23 to FRAME-28 (canvas, head strip, bubble composer, tooltips with keys): on main, `in-review` (FD-R92 to FD-R137).
- 28 Nov night plan with decisions written: `backlog/night-2026-11-28*.md`; 1 Dec decisions graph: `backlog/night-2026-12-01-decisions-graph.md`.

### Moot or operational (no backlog item)

Install, push, ssh, disk, gcloud, Antigravity hand-offs and judging, moving
sessions into the One-offs garden, stopping watchers, clearing the Rust cache,
the PRs page hand-off and artifacts, the ai-sharing pulls and pushes, Pi
rebuilt on the devbox (FD-R446), the broken global instructions links on the
devbox (FD-R444; AFTER-116 and AFTER-97 `todo` hold the Tend side), and
`~/dev/tend` on origin/main. On that last point: the checkout's local `main`
did not resolve when I read it, so it is stale.

---

## 3. Asks he repeated, and questions answered wrongly or twice

**Repeated asks:**
- **Upkeep.** 29 Nov "is upkeep integrated?", then 2 Dec "Is upkeep ready?", then 2 Dec "the fact that upkeep is not done…". The memory note admits the lead asked him the same Upkeep questions three times and proposed leans he had overruled twice. UPK-496 still says `needs-info`.
- **Reviewers garden.** 30 Nov "prioritize it … What about tomorrow as a deadline?". On 2 Dec he asked five times (status; built or buildable; what UI; how to set it up; "can I set reviewers garden?"). AFTER-106 is still `doing`.
- **Safety refusing what he allowed.** 30 Nov "safety is not getting it" / "always allow is not a good solution"; 1 Dec "safety is just whatever"; "always allow also does not work"; "I'm turning safety off"; 2 Dec "asked a million times" and "this is so frustrating…safety is off"; 2 Dec "why I keep being asked if they can push???" after 1 Dec "exactly as before, pushes pass by rule".
- **One tool for page and agent.** 30 Nov "could we unify?", then "they are the same code, the same tool", then "why do we still have both ways? Weren't we going to unify?" (FD-R257); 2 Dec "manual steps should not be a thing" and "careful, there were tickets for this migration". AFTER-104 is still `doing`.
- **History arrows.** 30 Nov "back and forth history arrows… not always there"; 2 Dec "We need to fix the history arrows in the breadcrumbs".
- **Sidebar light look and motion.** Ruled "A" on 30 Nov; 1 Dec "where you working on the sidebar improvements and animations? … specifically the sidebar lightmode". It had been built on 30 Nov and left on a branch (FD-R367); it landed 1 Dec.
- **Chat size.** 30 Nov "the composer chat should expand automatically" (AFTER-117, still `todo`); 2 Dec "I can't expand the chat to the top"; 2 Dec the recording of the chat squashed to a sliver.
- **Commenting.** 1 Dec "I expected a dot like it happens with artifacts"; 1 Dec "copy this exactly as it was on the pre gardens version"; 2 Dec "this comments ui is really bad".
- **Flows.** 1 Dec "how can I trigger flow on tend?"; 2 Dec "the flows one (what's the status there?)" and again in "how are we doing on … Flows".
- **Home on the devbox.** 30 Nov "move home"; 1 Dec "hadn't we move home to the devbox?" (FD-R400).
- **Tests too slow.** Ruled 29 Nov (2 s, never blame load); the lead blamed load again in FD-R211 and FD-R219, and the rule was cited both times.

**Answered wrongly, or corrected later (from the FD rows):**
- FD-R255: where Safety runs and when "Home cannot be heard". The lead first said otherwise, then corrected.
- FD-R270, and his reply of 30 Nov: "fix Pi's key" and "sign in on the devbox" were listed as his. The key was a naming slip of his, and the sign-in was not his to do. The lead had not checked either.
- FD-R394: the lead let stand that a Tendy could set a second listener. It cannot; this was corrected a row later.
- FD-R428 and FD-R433: a "who is asked to review" list setting was built (AFTER-214), and he called it "a bad solution". It was removed.
- FD-R440: "use a subagent" was built as a hard block at launch. He withdrew it ("not a blocker").
- FD-R441: "My first answer was wrong in one part" (compaction at a percent).
- FD-R469: "or their parents" was misread as stacked PRs.
- FD-R422: a brief from the Mac session told the One-offs garden to set "after" rules through a tool no role held.
- FD-R455: a release commit was written by hand.

---

## 4. Tickets whose status is wrong

| Ticket | Says | Evidence | Should be |
|---|---|---|---|
| UPK-496 Upkeep set up in Gardens | `needs-info` | All rulings given by 29 Nov (FD-R114, FD-R130, FD-R188). The memory note says "ask nothing again". | ready-for-agent, and first in the queue. |
| AFTER-199 messages.fyi | `todo`, no Comments | `679a02954a feat(messages): messages.fyi queues words …`; FD-R476 says the core landed. The keys are not built. | in-review for the core; the keys stay open, or become their own ticket. |
| AFTER-195 garden set up by asking | `todo`, no Comments | Slices 1 to 4 on main (`adae50233f`, `bab467808b`; FD-R462, FD-R476). | in-review, with the `/` list and launch-awareness parts split out. |
| AFTER-216, 222, 223, 232, 243 | `in-review`, no Comments line | FD-R420, R438, R437, R452 and R482 say each landed. | Add the dated landing line under Comments, as `docs/agents/issue-tracker.md` requires. |
| AFTER-230 a toolkit declares the gardens it makes | "done (cancelled)" | Cancelled, not built. | wontfix. |
| AFTER-241 | `proposed` | Not a tracker label. | needs-triage. |
| OVR-05 any Tendy out of the window | `needs-info` | FD-R142 records his full ask; only "bring the garden out" is open. | ready-for-agent, with one open question. |
| AFTER-112, 113, 122 | `in-review` since 1 Dec | Landed at `cba1c86ae7`. "Stays in review until the real window is seen". Builds 0.1.36 and later have since been installed. | Ask him once, then mark done. |
| AFTER-162 | `doing (the guard is on main; the row that sets it off is not…)` | A status line carrying prose. | `doing`, with the prose moved to Comments. |

Not settled: AFTER-81 (`in-progress`, the 2 s rule) and AFTER-104 (`doing`). I
did not measure the tests or count the remaining one-tool procedures.

---

## 5. Counts, and what I did not read or settle

Counts, by ask (about 150 of the 250 entries asked, ruled, reported or
stated something; the rest are "yes", "continue", operational asks or
duplicates):

| Class | Count |
|---|---|
| Said, never written | 10 |
| Built, not landed | 6 |
| Filed only | 27 |
| Rule only in the lead's notes | 11 |
| Done | about 75 (grouped above) |
| Moot or operational | about 20 groups |

Not read or not settled:
- Pasted screenshots ("[Image #…]") cannot be seen. Where an FD row described the screen, I used that.
- The 2 Dec "[Image #63] this looks like a bug" stays unknown.
- I did not open any worktree under `tend-worktrees/` beyond listing it. The ~40 worktrees and their reports (the `ag-*`, `*-REPORT.md` and `*-FIX.md` files) may hold more promised follow-ups.
- I did not check the 28 Nov "setup safety on any machine" map in `backlog/safety-databases` against a ticket.
- I trusted the FD rows' "landed" claims except where I checked a commit (each Done line names one).
- I did not check the in-range tickets in `kit-frame` and `upkeep` older than 28 Nov.
- `~/dev/tend` is behind origin/main, so anyone reading tickets there reads stale statuses. Upkeep should read origin/main.
