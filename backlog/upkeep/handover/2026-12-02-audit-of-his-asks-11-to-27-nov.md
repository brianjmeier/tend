# Hand-over audit, EARLY part: his messages of 11 to 27 November

Range: his messages stamped 2026-11-11 to 2026-11-27 UTC (his local days
11 to 27 November; local = UTC minus 3 hours). About 330 of the 427 entries
are his. The rest are agents' reports that slipped through the filter, and
were skipped. Evidence is from `origin/main` at `c0472e8ac7` (2 Dec, 0.1.42),
read through `git show`/`git grep` without switching `~/dev/tend`. Local `main`
there is 495 commits behind.

The tickets have one status word, `in-review`, that is not among the five
in `docs/agents/triage-labels.md`. Every case I checked was on main and
waiting for his look, so this file counts `in-review` as "done, not looked at".

## 1. The ten things most worth his attention

1. **His feedback list on the old Tend was never written into the repo.**
   `~/dev/tend/feedback.md` has 22 problems (P1 to P22) and is still an
   untracked file. The lead wrote on 19 Nov: "Nothing is built from it yet".
   No P-item was ever checked against the new app.
2. **Upkeep (UPK-496) is still `needs-info`**, though its own comments record
   all his answers on 28 and 29 Nov. He was asked again by mistake on 29 Nov.
   It is the only ticket for his 27 Nov "first ticket after installing" ask.
3. **Every own-toolkits ticket is stale.** OWN-01 to OWN-19 are all
   `needs-triage` (one is `wontfix`), but the plan's blocks are built and on
   main (PICK-3/4 "is built" on 23 Nov, EX-5 on 25 Nov, `toolkits/` exists).
   Progress was tracked in `plan.md`, not in the tickets.
4. **"A Lead is your front end" plus a pass over every prompt** (18 Nov):
   he agreed to every lean the same day. `backlog/gardens/proposals.md` still
   says "Nothing here is built". Its tasks are unchecked boxes in the frozen
   `status.md` (Step 5), and no ticket exists.
5. **`AGENTS.md` sends agents to `backlog/gardens/status.md` for "where it
   stands".** That file was frozen on 25 Nov, he said "delete it" on 20 Nov,
   and it has 61 unchecked boxes, many of them done since. It misleads every
   agent that reads the contract.
6. **"OpenUI is the render layer, and that has to be really clear on the
   architecture"** (27 Nov). It is in the code and in
   `backlog/render-layer/spec.md`, but `AGENTS.md` never names OpenUI or
   descriptions. RENDER-06 to RENDER-11 are still open.
7. **"Workflows are guaranteed by code: a required end state, retries capped,
   validation loops in code"** (19 Nov) ends in `status.md` with "Still open
   between us: what a required end state looks like". It has no ticket.
8. **Eleven kit questions marked "Waiting on you"** (26–27 Nov, in
   `decisions-2026-11-23.md` under "The kit…") have no ticket and no recorded
   answer. Examples: how a press's sentence shows (K20), the kit page as a tab
   (K17), no way to lift a Safety hold from a garden, an answer that cannot
   be undone, the phone unable to press (K12).
9. **Settings "rebuilt to look like the design"** (27 Nov) is FRAME-07,
   `needs-triage`, while RENDER-05 (in-review) already made Settings a shipped
   description. No ticket says whether the look matches the design.
10. **Asks he had to repeat:** "port, don't rebuild" four times (18–19 Nov),
    "this is a rewrite, not patching" three times (11, 13, 18 Nov), "a garden
    is a project, not a station or an item" four times (16, 19, 20, 27 Nov),
    and "capitalize the names" and "drop the always-running counts" twice
    each (13 and 27 Nov). See section 3.

## 2. What became of each ask

Classes: **FO** filed only · **SNW** said, never written · **NOTES** rule
only in the lead's notes · **BNL** built, not landed · **MOOT** · **DONE**.
The four not-done classes come first, newest first inside each.

### Filed only

| Day | His words (short) | Class | Evidence | Upkeep backlog should hold |
|---|---|---|---|---|
| 27 Nov | "the first ticket after installing and testing comes out green should be to setup upkeep and test it… Reporting should work cross machine" | FO | UPK-496 `needs-info`, "Blocked by" the install going green. Comments of 28–29 Nov hold every answer. Commit 02606d0f0d | Keep UPK-496 and set it to `ready-for-agent`. Split it into its build steps: the garden, reporting across machines, folding duplicates, the watcher. UPK-497 to 504 are the toolkit reads. |
| 27 Nov | "Write this down… you should ask before starting" (load [his PR page]'s pull requests and projects into Tendies) | FO | AFTER-02 `needs-info`. The lead's notes say it was loaded on the devbox on 30 Nov in another session | Check the 30 Nov run and correct AFTER-02's status (LATE part). |
| 27 Nov | "for settings… rebuild them to look like the design + migrating the missing settings" | FO | FRAME-07 `needs-triage`, blocked by FRAME-09. RENDER-05 `in-review` (deb0233f11: Settings as a shipped description). FD-R7 says "before main" | Triage FRAME-07: compare Settings with the prototype by eye and list what is missing. |
| 27 Nov | "oh, keyboard navigation! Is that included like on the design?" | FO | FRAME-08 `done`. RENDER-09 "Keys move between stops" `needs-triage` | Keep RENDER-09. |
| 27 Nov | "this part of openui being the render layer… has to be really clear on the architecture" | FO | `backlog/render-layer/spec.md` and RENDER-06 to 11 (`ready-for-agent`/`needs-triage`). `AGENTS.md` has no line about OpenUI | New: one paragraph in `AGENTS.md` › Architecture saying OpenUI descriptions are the render layer, and where the kit lives. |
| 27 Nov | Fallback graph in Settings: "back when it frees" is its own transition, a security block locks, maps apply to gardens and roles | FO | FG-07 `needs-info` (how far the word "ladder" leaves the code). The decisions file lists two more questions as "Waiting on you" with no ticket: a recorded Codex refusal, and picking only a model or only an account | Ask FG-07 once. New ticket for "pick one position only". |
| 26–27 Nov | Kit work (the questions the lead raised under "Waiting on you") | FO | `decisions-2026-11-23.md` lines 742–770: 11 items (K20, K22, K17, K12, the Safety hold, undoing an answer, Combobox close and tooltip, the folder field's word, the Need colour, "Answered"). No ticket, no answer later in the file | One ticket per item that still matters, or one sitting to rule them. |
| 26 Nov | "Both can be part of the kit/catalog" (a kanban by workflow steps) | FO | FD-R2. FRAME-13 `needs-triage` | Keep FRAME-13. |
| 26 Nov | "Put on the backlog to have a voice mode" | FO | VOX-01 and OVR-04 `needs-triage`. OVR-02/03 `in-review`, OVR-05 `needs-info` | Keep. |
| 22 Nov | Toolkit plan in buildable blocks, "Get everything done and on main" | FO (wrong status) | OWN-01 to OWN-19 all `needs-triage` (OWN-03 `wontfix`). The blocks were built: "PICK-4 is built" 2b451ffbb8, "EX-5 is written" 060592b4fc, `toolkits/` and `defineToolkit` on main | Close or correct each OWN ticket against `own-toolkits/plan.md`. |
| 18 Nov | The Lead as "a front end for your agents… handling my attention span", and "reviewing all the prompts… skills… MCP… kept short" | FO | `gardens/proposals.md` "Nothing here is built", agreed the same day (0181f47544). `status.md` Step 5 boxes unchecked: "The Lead in place of the Gardener", "Every skill on one screen", "A page that shows the words a role's Tendy is handed", "Never wait in the foreground". `AGENTS.md` "What a Tendy reads" covers only the rules for writing | New tickets: (a) what is left of the Lead after the Gardener absorbed it; (b) a prompt pass over `roles/*` and `tendGuidance`, measured against `proposals.md` part 2. |
| 18 Nov | T3 Code's composer: "for after the QA… propose everything we can just grab" | FO | `gardens/composer-proposal.md` part 2 "waits for the QA". No ticket | New: go through part 2 now that the install has been QA'd, one ticket per thing to grab. |

### Said, never written

| Day | His words (short) | Class | Evidence | Upkeep backlog should hold |
|---|---|---|---|---|
| 26 Nov | "debate: can openui work on solid2? should we migrate?" | SNW | None found: searched the backlog and decisions for "solid" | Nothing unless he wants the answer kept. Ask once. |
| 22 Nov | Check three agent sessions on the devbox "to think if we are integrating that kind of thing… user space" | SNW | None found: searched for the session ideas and "t3code session" | Could not settle; ask whether the finding exists. |
| 20 Nov | "I had issues with The batching step is the Backlog station… We didn't port that, right?" | SNW | OWN-13 "example: follow-ups" `needs-triage`. No ticket for batching follow-ups into one PR | Fold into OWN-13 or close it. |
| 19 Nov | "let's also, after, add [a plan/rules tool] to Tend, and aim to honor most rules" | SNW | `status.md` line 4911: lines breaking a rule went from 512 to 168, "No committed rules file yet… Candidates are in the pull request for you to pick". Nothing on main (`git ls-tree` shows no rules file) | Ask once whether to commit a rules file. |
| 19 Nov | "here's the feedback… these issues should not exist by design, not by patching" (`feedback.md`) | SNW | The file is untracked in `~/dev/tend` with 22 entries. `status.md` line 4834: "Nothing is built from it yet". No P-number appears anywhere in `backlog/` | New: commit the list under `backlog/` and check each P-item against today's app (gone by design / still true / ticket). |
| 19 Nov | "workflows… supported… by code… enforcing a end state (the agent can't just stop or fail silently)… cap retries" | SNW | `status.md`: "Still open between us: what a required end state looks like". No ticket. The review loop's own "end with a call" covers one flow only | New ticket: what a required end state is, and the retry cap. |
| 14 and 16 Nov | Other supervisors: "an upkeep watcher, that detects when an agent is struggling with Tend", "one that watches every session and report to me when an agent is stuck", "goal driven focus agents", "leads that decide on my behalf" | SNW | Mentioned in `gardens/README.md` as future. No ticket. UPK-496 asks only whether "like before" keeps the log watcher | New ticket under Upkeep: the "struggling with Tend" watcher. Park the others as ideas. |
| 13 Nov | Sidebar for navigation: "each garden decides what to show there"; the Reviewers garden shows each PR's state, not names | SNW (partly superseded) | BNC-07 `in-review` (a Tendy's one-line standing). No ticket for a garden choosing its own sidebar line. The frame redesign of 26–27 Nov replaced the sidebar | Ask whether it still holds under the frame. |
| 12 Nov | "can you show me a diagram of the modules and seams as that gets built?" | SNW | None found under `backlog/`. `gardens/modules.md` is prose | Nothing now. |

### Rule only in the lead's notes

| Day | Rule | Class | Where it is / is not | Upkeep backlog should hold |
|---|---|---|---|---|
| 27 Nov | Before an install, say what will be visible and what is missing ("0.1.7 looks nothing like the design") | NOTES | Memory `brian-say-what-an-install-will-look-like.md`; one line in the decisions file; not in `AGENTS.md` | A line in Upkeep's own instructions (installs are its job). |
| 27 Nov | Keep the number of agents and background jobs down, and clean up after each report ("41 background tasks… do we need them all?", asked again the same day at 22) | NOTES | Memory `brian-seven-agents-and-clean-up.md` only | A line in Upkeep's instructions. AFTER-05 for leftovers. |
| 26 Nov | Design from the concepts: Tendy is right and the rest must match it; "I dont like that warm color" | NOTES | Memory `tend-design-from-concepts.md`; the design-system tokens follow it, but no design rule file holds it | A short "look" section next to `design-system.css`, or leave it. |
| 22 Nov | "We should never wake a parent agent just to tell me to go talk to its child or make the parent a messenger" | NOTES (partly) | `own-toolkits/spec.md`, `board-not-chat/rulings.md`, the decisions file, memory `tend-loops-hand-parts.md`. `AGENTS.md` has only the nearby rule "an agent never picks… who receives its output" | One line in `AGENTS.md` › Architecture. |
| 13 Nov (and older) | No text-only buttons (a press carries a glyph); no left-border accent | NOTES | Memory `brian-ui-rulings.md`. "No dashed border" is in `gardens/README.md`; the glyph rule shows only as notes inside FRAME tickets; the left-border rule is in no current file | One "UI rulings" list in the repo the design reviewer reads. |

### Built, not landed

| Day | What | Class | Evidence | Upkeep backlog should hold |
|---|---|---|---|---|
| 27 Nov | Opening a PR turns the Builder into the Fixer, in core | BNL (superseded) | Branch `brian/builder-turns-fixer`, 9 commits, none on main; worktree `tend-worktrees/fixer-turn`. FD-R18 ruled it user space | Delete the branch and worktree (AFTER-05). |
| 27 Nov | Kit lanes with commits whose subjects are not on main | BNL? | `brian/kit-frame` 1, `brian/kit-templates` 13, `brian/kit-fixes` 15 (e.g. "the Models row is the fallbacks seat") | Check whether they were rewritten while landing, then delete (AFTER-05). |
| 26 Nov | The overlay spike | BNL (by design) | `brian/tendy-overlay`: 2 spike commits marked "not for main"; OVR-01 `done` | Delete after OVR-02/03 are looked at. |
| 25 Nov | PAGE-1 spike, route 2 (WebRTC off in the window) | BNL | `keep/page1-webrtc-private-switch`, 1 commit | Keep or delete; ask once. |
| 24 Nov | The reader lane, PR-2 to PR-6 (a toolkit starting a Tendy from an ended hook) | BNL (superseded) | `t3/reader-lane-pr2-pr6`, 22 commits, none on main. The decisions file says "PR-6: stepped back, not patched" and K2 | Delete. |
| 18 Nov | Read-only maps (programs, hand-off and models, Codex/OpenCode, the T3 composer, feature parity, goal review) | BNL (docs) | Seven `.t3/worktrees` on `t3/map-*` and `t3/gardens-*` | Delete the worktrees (41 worktrees on the repo today). |

### Moot

| Day | Ask | Why moot |
|---|---|---|
| 25 Nov | "go but also delete all the containers and volumes" | A one-off at the time; not checked. |
| 18 Nov | A separate `dev.tend` identity so both apps run side by side | Tend replaced the old app on 25 Nov. |
| 16 Nov | "every 2h update a status.md file" | He said "delete it" on 20 Nov. The file is still there (see section 4). |
| 13 Nov | Fixers rebuilt inside the lead on the old station app (`fixers-in-the-garden.md`) | The station app left main on 20 Nov. The idea lives on as FD-R16. |

### Done (one line each)

| Day | Ask | Proof checked |
|---|---|---|
| 27 Nov | Home's Tendy is called "Tendy" by default | 8e390e9cd3 |
| 27 Nov | Rename by double-click; clicking away keeps it | 552959fa1d, df1e0817d1 (AFTER-68) |
| 27 Nov | Names capitalized, trimmed to trees, flowers and herbs | 1f8332e02d, 75d667fbc8 |
| 27 Nov | Safety is part of Home's first run; skipped means off | `apps/app/src/first-page.tsx` `SafetyStep`, `Step = "programs" \| "safety"` |
| 27 Nov | No reviewer set means Safety off, never refusing everything | fd8346b223, 5222e83a2a |
| 27 Nov | Key hints readable in light mode | ad51b1d4d7, c1bf26d955 (AFTER-121) |
| 27 Nov | No Fixers garden; the Builder becomes the Fixer by his toolkit | FD-R16, FD-R18 |
| 27 Nov | The planner forks one builder per ticket | AFTER-03 `done`; `garden.fork` in `toolkits/garden` |
| 27 Nov | Keep navigation | f1321c8407 history arrows; AFTER-108 `done` |
| 27 Nov | Program marks everywhere | 805a7d9193, 99b46af1dd (AFTER-99) |
| 27 Nov | The fallback graph editor | `apps/app/src/settings/fallbacks.tsx` (Accounts and Models maps) |
| 27 Nov | Copy the reviewers toolkit to his folder and plan plugins | `backlog/toolkit-plugins/` (TP-01 `done`, 02–07 `in-review`); his folder not checked |
| 26 Nov | One repository per garden for every role | `machines.repositories`, AFTER-196 `done` |
| 26 Nov | Adding a program offered any program | 63fa714b10 |
| 26 Nov | The kit drawn by OpenUI | `apps/app/src/descriptions/openui-facts.test.tsx`; OpenUI in `package.json` |
| 24 Nov | Pad the relay's sealed messages | f7b660c120 |
| 23–24 Nov | Relay end to end, no login, instructions to run your own | 28c83c8e1d; `backlog/phone/spec.md` |
| 23 Nov | Pickers, not typed ids | PICK-3/4 built (2b451ffbb8) |
| 20 Nov | Stop the daemon on a remote machine from Settings | `settings/daemon-row.tsx` "Stop daemon"; `machines/linking.test.ts:654` |
| 20 Nov | Every Tendy creates, ends and renames one level down | `garden.start/end/rename/changeRole` in `toolkits/garden` |
| 20 Nov | Move `next/` to the root and rename "next" | `AGENTS.md` "Where the tree stands" |
| 20 Nov | Back up main, delete the old TS and Dioxus trees | `backup/main-before-gardens` named in `AGENTS.md` |
| 19 Nov | `mcp_proxy` is a base tool for every role | `settings/mcp-proxy.test.tsx`; `status.md` "Done as said" |
| 19 Nov | Home's Tendy keeps everything tidied up | 32987f779d |
| 18 Nov | Set-up picks where Home runs from his ssh hosts and installs the far daemon | 049f3bd1e0; `status.md` Step 5 boxes checked |
| 17 Nov | Test every program through one shared interface, not by recording | a9b1250964 `test(programs)` contract |
| 16 Nov | Safety is part of every role, configured in one place | FD rulings; Settings › Safety; SAFE-02 `in-review` |
| 14 Nov | Fix the review's design questions (Verbs, wire oddities, turn events, `host`) | `gardens/rebuild.md` 389–391; `RosterEntry.machine` in the code |
| 13 Nov | No "station" left in the code | `bun run check-tree` gate in `AGENTS.md` |
| 13 Nov | No dashed borders | `gardens/README.md` 677–685 |
| 12 Nov | An archive page | Shipped description (RENDER-05); "readArchive" a606ae6bf8 |
| 11 Nov | Keep ⌘K | Jump in the frame (FRAME-11) |
| 11 Nov | Remote machines are the priority | The linked-machine work in the decisions file (MACH-1) and UPK-499/502 |

## 3. Asks he repeated, and answers that were wrong or given twice

**Repeated asks**

- **Port, don't rebuild.** 18 Nov ("just build handoff first… already
  there on the TS version", "models per entry are cached… part of the TS
  version"), 19 Nov 00:18 ("you should be porting our composer completely,
  please, dont rebuild"), 19 Nov 22:58 ("it really seems like you are not
  able to read the old code to copy"), 19 Nov 03:02 ("porting not
  rebuilding"). It is now in `AGENTS.md`.
- **A rewrite, not a patch.** 11 Nov ("we are patching it… that's not what I
  want"), 13 Nov ("is not just a rename", "is the rebuild I expected", "were
  you just lazy"), 18 Nov ("We are removing the Rust version, remember? THIS
  WAS SUPPOSED TO BE A REWRITE!").
- **A garden is a project, not a station or one item.** 16 Nov ("there's no
  such thing as 'builder's garden' that is creating stations all over
  again… remember?"), 19 Nov ("one item, one garden is probably too many";
  "the contract is wrong"), 20 Nov ("The unit is a Tendy, and a Tendy has a
  Garden. That didn't change."), 27 Nov ("there's no fixers garden").
- **Capitalize names.** 13 Nov ("let's capitalize names", built 20 Nov,
  2707a331d4), then again 27 Nov ("let's capitalize all the tendies names").
- **Drop the counts.** 13 Nov ("what does 'always running' mean? I dont think
  that top bar with the counts is that useful"), then 27 Nov, answered
  "drop it" (FD-R14).
- **One level in the sidebar.** 13 Nov twice ("Just dont show more than a
  level" at 13:14, then "we only show one level deep" at 17:29).
- **Forking a planner into builders.** 18 Nov (the fork pattern "natively and
  sort of like by default"), then 27 Nov ("We should make sure that is a
  thing… I'm not sure we migrated it"). It was answered by AFTER-03 only
  after the second ask.
- **Rebase onto main's latest work.** 11 Nov, 18 Nov, 20 Nov.
- **Is anything running?** 17 Nov ("is it done?", "where?"), 18 Nov ("are you
  bulding? Dont see any agent running"), 26 Nov ("is it still going?").
- **Background tasks.** 27 Nov at 00:18 local (41 tasks) and again at 13:29
  local (22 tasks).
- **"Ask me the pending decisions."** On 16, 17, 19 and 27 Nov (three times
  on the 27th). The open questions were not kept in one place he could see.

**Answers that were wrong, or the same question asked twice**

- 11 Nov: the lead read "simplify" as "deletion comes first". He: "I dont
  agree… we risk deleting too much."
- 13 Nov: the stations were renamed instead of rebuilt. He: "I'm confused…
  if you were just lazy".
- 16 Nov: a "builder's garden" was proposed. He: "that is creating stations
  all over again".
- 18 Nov: the lead proposed a Tauri shell talking to the daemon "from Rust".
  He: "We are removing the Rust version, remember?"
- 19 Nov: the lead cited a rule that he is "never a run-time blocker". He:
  "this rule is not true". It is withdrawn in the memory notes.
- 20 Nov: the question about a "work item" now that a garden is not one. He:
  "I lost you here."
- 20 Nov: the quiz on what to codify from his PR-watcher skill. He: "you
  failed the test… the pr to lanes mapping".
- 22 Nov: a question asked with no context left after two days. He: "I need
  more context… put me back in the loop".
- 27 Nov: 0.1.7 was installed without the design and without warning. He:
  "looks nothing like the design… is that ok?"
- Upkeep's set-up questions: asked on 28 Nov, then again by mistake on
  29 Nov (UPK-496's comment says so). The lead's notes say three times.

## 4. Tickets and records whose status is wrong

| Item | Says | Evidence against it |
|---|---|---|
| UPK-496 | `needs-info` | Its comments of 28 and 29 Nov record every answer, and "asked again by mistake". It should be `ready-for-agent`. |
| OWN-01 to OWN-19 (18 of them) | `needs-triage` | Built blocks on main: "PICK-3 is built" 2d90670ecd, "PICK-4 is built" 2b451ffbb8, "EX-5 is written" 060592b4fc, `toolkits/` and `defineToolkit`. |
| FG-11 (Settings draws Accounts and Models maps with the restore mark) | `ready-for-agent` | `apps/app/src/settings/fallbacks.tsx` has 41 lines naming restore/Applies and commits of 30 Nov to 1 Dec (34c51e77b0, 19cf533de0). Probably built; check. |
| FG-01 to FG-06 | "done (built on brian/fallback-graph…)" | The wording points at a branch. The editor is on main, so the note is stale. |
| FRAME-07 (Settings rebuilt) | `needs-triage` | RENDER-05 `in-review`, deb0233f11 "Settings is the shipped description". Overlaps; triage. |
| AFTER-02 (acceptance test with his PRs) | `needs-info` | The lead's notes: loaded on the devbox on 30 Nov in another session. Check (LATE part). |
| `AGENTS.md` → `backlog/gardens/status.md` | "where it stands" | Frozen 25 Nov (last commit b28236988e); he said "delete it" on 20 Nov; 61 unchecked boxes, several done since (terminal, notifications, fork, Codex and OpenCode adapters). |
| FD-R13 (Safety in the first run) | "Not built yet" | Built: `first-page.tsx` `SafetyStep`. |
| FD-R7 | Points at `~/dev/tend-worktrees/render-PLAN.md` | A file outside the repository, which agents cannot read. The repo copy is `backlog/render-layer/spec.md`. |
| 88 tickets | `in-review` | A status not defined in `docs/agents/triage-labels.md`. It works as "on main, waiting for his look". Upkeep should define it, or close the ones he has seen. |

## 5. Counts, and what I could not settle

| Class | Rows |
|---|---|
| Filed only | 12 |
| Said, never written | 9 |
| Rule only in the lead's notes | 5 |
| Built, not landed | 6 |
| Moot | 4 |
| Done | 33 |

Many of his messages in the range are answers to the lead's questions
(about 60 rulings, recorded as FD rows and in `status.md`). I counted a
ruling only where it asked for something new.

**Not read or not settled**

- GitHub was not read: whether the old pull requests he said to close or
  keep as context were handled.
- His own setup folder: whether the reviewers toolkit was copied into it.
- Whether Settings, the frame and the toggles match the design. That needs
  eyes on the running app; I checked only code and log.
- The lead's chat answers are not in the material. Where I wrote "none
  found", I searched `backlog/`, `docs/`, `AGENTS.md`, the log of
  `origin/main` and the code.
- I read neither `~/Library/Application Support/dev.tend` nor the Desktop
  recording of 24 Nov.
- Whether the kit branches' "missing" commits were rewritten while landing,
  rather than lost.
