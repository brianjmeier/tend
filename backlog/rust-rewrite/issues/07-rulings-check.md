# 07 · Brian's rulings checked against the plan and the code (2026-11-04)

Status: needs-triage
Status was: doc fixes applied 2026-11-04. Rows 1–4, 5's doc half, 8–14, 16 and 17 are in the docs. The
Created: 2026-11-04
build items (rows 5, 6, 7, 15 and the `Board` rename) are unchecked in `03` "After the screen round",
which step 10 builds. Open: Workers scarf or Builder renamed (run sheet, For Brian). Still owed: the
pass over the design-page threads (Q1–Q14, D1–D9, P/S/R, F1–F7, the SDK review).

Why: on 2026-11-04 an agent asked Brian again whether every garden has a Tendy, though he had ruled
"every agent is a Tendy, and its board is its garden, recursively". This sheet looks for every other
ruling that went missing, was written down wrongly, was not built, is contradicted, or is still asked.

**Sources.** Brian's typed messages in Claude Code since 2026-10-27, each paired with the question it
answered: the rewrite session (`underpaint/9a91fd0b…`, 2026-10-27 to 11-04, about 190 messages), and the
TS sessions `tend/7149b7df…` (PR station split) and `tend/59c9cdfd…` (daemon, specs), read only for
rulings that touch the rewrite. Checked against `README.md`, `issues/03`, `issues/04`, `gardens-build-plan.md`,
`modules.md`, `ports/*.md`, `known-issues.md`, `design/` and the code under `dioxus/` at origin/main `a9ef165992`.

**Not covered.** Brian's comments on the design pages (Q1–Q14, D1–D9, the P/S/R port decisions, F1–F7,
the SDK review) live in artifact comment threads, not in his chat messages. They are checked here only
where the chat restates them. A pass over those threads is still owed.

## Problem rows

### 1. The floating Tendy is an overlay; the charter still says chat is never one
- **Date:** 2026-11-03
- **Brian:** "We should have the Tendy of the current garden always on the bottom right corner, floating, you can always click on it to chat. There's no 'talk to Tendy' text, clicking it will be natural and the chat just opens."
- **Question:** none; UI feedback from the real window.
- **Should live:** `README.md` "All UI is on a board"; `gardens-build-plan.md` "Rulings of 2026-11-02" and D19.
- **What's wrong:** **contradicted by a later doc.** The code has it (`6341be1aa`, step 9d), but `README.md:108` says "Chat is a region, never an overlay", `gardens-build-plan.md` "Rulings of 2026-11-02" says "Chat is a region, never an overlay tray", and D19 says "Garden boards have no Tendy chat region". An agent reading the charter would undo 9d.
- **Fix (doc edit):** in all three places, say: the current garden's Tendy floats at the bottom right on every view, and a click opens its chat. It is not shown where that Tendy's chat is already on screen (an agent's own garden). A garden with no Tendy of its own shows Home's.

### 2. Leaf Tray written as "dropped" while Brian had asked for a comparison
- **Date:** 2026-11-02
- **Brian:** "3. I think whatever we have today wins here. But I dont think I got the full comparison. What do we have now? What's on the Design?"
- **Question:** "Leaf Tray: at bottom right, against the Tendy region on Home and against asks."
- **Should live:** `gardens-build-plan.md` "Rulings of 2026-11-02".
- **What's wrong:** **recorded wrongly.** The plan says "Leaf Tray, free-written views and their lock: dropped". Brian ruled only on free-written views ("4. You expect correctly"). On the tray he asked for a comparison, and none was given. Row 1 later settled the question his way: a face at bottom right.
- **Fix (doc edit):** split the line. "Free-written views and their lock: dropped" stays. The tray's place goes to the floating Tendy (row 1).

### 3. The charter's "All UI is on a board" section still describes boards
- **Date:** 2026-11-02 and 11-03
- **Brian:** "the board is no longer, the view we have is the garden. We are literally seeing Tendy's Garden of gardens"; on Settings: "hmm why not just part of home's garden?"; on an agent's view: "I do think that should be the agent's garden because that agent should be a mini tendy clone."
- **Question:** whether a garden's board belongs to its Tendy (A/B debate), and what an agent's view and Settings are.
- **Should live:** `README.md` "The model" / "All UI is on a board"; `gardens-build-plan.md` D19 and "The five templates".
- **What's wrong:** **recorded wrongly (stale).** "Gardens all the way down" says it overrides, but the charter below it still says "There is one kind of screen: a board", lists the templates as "Home, Garden, Agent, Code Tendy and Settings" and opens Settings "from the band at the foot of Home" as a separate board. That stale charter is how the Tendy-per-garden ruling got asked again.
- **Fix (doc edit):** rewrite the section in garden words. Every view is a garden laid out by its template. An agent's view is its own garden. Settings is part of Home's garden. The "Code still says `Board`" line stays.

### 4. The isolate runs QuickJS; the README still says a Bun child
- **Date:** 2026-11-01
- **Brian:** "Let's do 1b now. Check my claude code codemode mod, it uses quickjs"
- **Question:** "1a, match TS exactly (Bun child with `node:vm`) or 1b, Safety only, with QuickJS (`rquickjs` inside the daemon)?"
- **Should live:** `README.md` "Decided (2026-10-27)", "No Tend-authored JS".
- **What's wrong:** **recorded wrongly.** The code (`dioxus/crates/tend-isolate`, `rquickjs`) and `modules.md` F7/F10 and D30 follow 1b, but `README.md:163` still says JS stays at "the isolate's Bun child".
- **Fix (doc edit):** "…and the QuickJS isolate in the daemon (D30), so Tend's `agent`/`parallel`/`pipeline` shim for workflows is allowed there".

### 5. Fixers and Workers scarves: ruled, recorded once, then contradicted by the PR port and the code
- **Date:** 2026-11-03 (replaces his 2026-10-28 ruling)
- **Brian:** "exactly, and to make it more explicit so you can base on TS facts from today. On things like PR Reviews there will a scarf for fixers, one for reviewers. On agents that just build things there will be a scarf for Workers, this is pretty likely to be a super commonly used one." (Earlier, 2026-10-28: "Fixing is just the skill, no need for a particular scarf". He split the TS PR station into Fixers and Reviewers on 11-03, session `7149b7df`.)
- **Question:** "Which scarves can a helper wear? A. The planter's scarf says: each scarf lists what its helpers may wear… A Builder's helpers are Builders unless its scarf says otherwise."
- **Should live:** `ports/prs.md`, `modules.md` scarf cards, `dioxus/scarves/`.
- **What's wrong:** **contradicted.** `issues/03:116` records the 11-03 ruling. But `ports/prs.md:12` and `:297` still say "no Fixer scarf: fixing is a skill the Builder uses (Brian 2026-10-28)". The code has no fixer or workers scarf (`dioxus/scarves/`: builder, github, home, lander, pantry, plan, reviewer, safety-gate, safety-reviewer, scout, spec-writer, tunnels, upkeep). The Lander hands every owed fix to the Builder (`scarves/lander/src/lib.rs:98`), and `catalog::pickable` offers no Fixer or Workers (`04` line 97). "Each scarf lists what its helpers may wear" is built nowhere, and no step names it.
- **Fix:** doc edit to `ports/prs.md`: Fixer and Reviewer scarves, as in the TS split. Then two build items, added to `03` "After the screen round": a Fixer scarf, to which the Lander hands owed review sets; and a Workers scarf, or Builder renamed to Workers (ask Brian which). Also add a list of the scarves a scarf's helpers may wear to the "Agents can start helpers" item.

### 6. Colours must tell gardens and scarves apart; the code lets them share
- **Date:** 2026-11-02
- **Brian:** "1. As long as colors are a way to identify gardens and scarfs this is fine. How we get there is not that importnat."
- **Question:** "Scarf colours: the old system hands out a colour and shape by next free slot. The build plan fixes a slot per scarf (D2) and plans a mask atlas (D3)."
- **Should live:** `gardens-build-plan.md` "Rulings of 2026-11-02" (recorded there correctly); the code.
- **What's wrong:** **contradicted by the code, and still listed as open.** `04` For Brian: a garden's colour "comes from its id… two gardens can share one" (line 96). Agent scarves "cycle in catalogue order, so a seventh shares the first's colour" (line 98). "The first scarf and any past the sixth wear grey… Which scarf gets which colour?" (line 101). With 13 scarves and 6 colours, a colour doesn't tell scarves apart.
- **Fix (build item):** a garden takes the next free colour and stores it, which the board's "next free, change it any time" already draws. Scarves a garden picks get distinct colours inside that garden. Brian left the method open, so the integrator picks it; no question needed. Strike lines 96, 98 and 101 once that's built.

### 7. Monitors belong to every Tendy; the Scout and Spec writer have none
- **Date:** 2026-10-28
- **Brian:** "Core must not have working hours, that's pretty highlevel in my opinion. But I agree that monitors and clones, should be there."
- **Question:** "Core also has no clones, monitors, working hours or archiving, so stations each build their own."
- **Should live:** `known-issues.md:48` ("monitors belong to every Tendy"); `port-rebuild.md` ("a core tool every Tendy has").
- **What's wrong:** **contradicted, and still listed as open.** `04` For Brian line 111: "I kept them narrow: the Scout reads peers only, the Spec writer picks none… Say if the Scout or Spec writer should watch." The ruling and the must-keep already answer that.
- **Fix (build item):** the monitor tool reaches every agent Tendy whatever its scarf picks, as `known-issues` group 22 says. Strike line 111.

### 8. Yolo flowing down: answered, still asked with the opposite lean
- **Date:** 2026-11-04
- **Brian:** "1. If a garden is on Yolo, should gardens made inside it inherit Yolo? My lean is no… -> yes" and "2. inherit, with a confirmation warning."
- **Question:** the 9e follow-ups: do child gardens inherit Yolo, and does a later switch carry them?
- **Should live:** `04` step 9g (a), which has it.
- **What's wrong:** **still listed as open.** `04` For Brian line 72 still asks "does a parent on Yolo pass it down? Lean: yes to the first, no to the second, always only the garden that set it", which is the opposite of the ruling.
- **Fix (doc edit):** strike line 72, or turn it into "Ruled 2026-11-04: see 9g (a)". Keep one open part, which Brian didn't answer: may a child go Yolo while its parent reviews? 9g (a) says a person can set a child back to Reviewing, but not the reverse.

### 9. Your own press skipping the reviewer: answered, still asked twice
- **Date:** 2026-11-04
- **Brian:** "4. should Safety let your own presses through without asking the reviewer? -> yes"
- **Question:** "Please rule on this: your own press now skips the Safety reviewer."
- **Should live:** `04` step 9g (d), which has it.
- **What's wrong:** **still listed as open** at `04` For Brian line 73 ("its question stands") and line 124 ("yours to rule on… Far gardens' presses wait for this ruling too").
- **Fix (doc edit):** strike both, pointing to 9g (d). Line 124's "far gardens' presses wait for this ruling" now waits only on "what may cross between machines" (9e (d)).

### 10. A suggested garden's template: answered, still asked
- **Date:** 2026-11-04
- **Brian:** "what is 'reviewing' here? Does a default template even make sense? I think a garden suggestion always comes with a template so no."
- **Question:** "Should a garden made from a suggestion start on Reviewing with the default template?"
- **Should live:** `04` step 9g (b), which has it.
- **What's wrong:** **still listed as open** at `04` For Brian line 74 ("on your default template, and always Reviewing… only you put a garden on Yolo"). Also, 9g (b)'s sentence "Its Safety setting comes from the person's new-garden defaults" is an addition: Brian ruled only on the template.
- **Fix (doc edit):** strike line 74. Mark 9g (b)'s Safety sentence as a lean, not his words.

### 11. Templates are made by a garden's Tendy, with no screen: answered, and still filed under knitting
- **Date:** 2026-11-04
- **Brian:** "There will never be a screen. The way I expect you to be able to draw a template is by telling the Tendy of that garden to iterate its board and the it has tools to save components and templates. This should honor the correct parametrization, a template should never be something hardcoded of course. Live data on that board that turns into a template should come from the outside world or status or from the deamon, but never have the llm in the middle actively having to update it." And: "3. personal lib".
- **Question:** "The template picker only appears once two or more templates exist, and there's no screen for writing one yet. Is that fine for now?"
- **Should live:** `04` 9g (c), which has it; `README.md` "Scarves are a fixed catalogue… Knitting… comes later"; `gardens-build-plan.md` template rulings.
- **What's wrong:** **still listed as open, and recorded wrongly elsewhere.** `04` For Brian line 75 still asks "Say if you want 'Save this board as a template' sooner" and says "Knitting is where that press belongs". The README still puts layouts under knitting, which "comes later". `gardens-build-plan.md` still says "no editor screen at first", and "at first" implies one is coming.
- **Fix (doc edit):** strike line 75. In the README, take layouts out of knitting: saving components and templates is a tool now (9g), and knitting covers scarves and tools only. In the build plan, "at first" becomes "ever".

### 12. Four 9e and phone questions answered on 2026-11-03, still listed
- **Date:** 2026-11-03
- **Brian:**
  - on the dialog: "3. I argee with drawing it, but why would we list an option you can't pick?"
  - on the reviewer: "does this mean and coming back to requiring a safety checker to be there at all times? Yes, hehe"
  - on the goal: "4. no, we should be ok with agent having no goal at the beginning."
  - on the phone: "1. agree with your lean 2. we are good"
- **Questions:**
  - "New garden can't pick `plan`… My lean: draw it into the dialog."
  - "Reviewer in every garden?"
  - "Start a Spec writer: its brief has no goal…"
  - "Should 'N more: names' be tappable? … Mine is to make the names open their agents" and "Any of the agent's additions you don't want?"
- **Should live:** `04` 9e (a)–(c), which has the first three; the phone answers are built (`86c83daf41`).
- **What's wrong:** **still listed as open** at `04` For Brian:
  - line 128: "Lean: the dialog offers code scarves too… Say so";
  - line 129: "Should every garden get the reviewer without picking it?";
  - line 130: "Should the brief carry the garden's goal?";
  - line 132: "Lean: leave it", the opposite of what he took and of what was built;
  - line 133: "Say if any should go".
- **Fix (doc edit):** strike lines 128–130, 132 and 133, each with its ruling.

### 13. Does Home narrow its scarves? Answered on 2026-10-28
- **Date:** 2026-10-28
- **Brian:** "4. one scarf per tendy. The tools are general, the home garden has all tools and you can create scarfs with any combination of them."
- **Question:** "One scarf per Tendy, with shared tools picked into it?"
- **Should live:** `README.md` "The model" (it has "Home has every tool").
- **What's wrong:** **still listed as open.** `04` For Brian line 104 asks "does Home still hold every scarf the person may start there? … Should it narrow too, and to what?"
- **Fix (doc edit):** strike line 104. Home holds every tool and every compiled scarf; only gardens below it narrow (step 5).

### 14. "Brian is never a blocker" isn't written down
- **Date:** 2026-10-31
- **Brian:** "2 no, we never ask me, that's the setup. So I can never be a blocker. Fixed rules or the agent always decide and the agents moves on just like Safety works no on the TS version. But I agree that git config should be a deny that does not go through the agent."
- **Question:** "Keep refusing, but have the refusal ask you, naming the key with a 'remove it' choice."
- **Should live:** `ports/safety.md`, the D3 / safety-gate card in `modules.md`.
- **What's wrong:** **not recorded.** The git-config deny is built (`86ec49d68`). The principle behind it, that Safety never asks Brian and only fixed rules or the reviewer agent decide, appears nowhere. `04` For Brian line 89 still asks "Say if a code Tendy's check should ever ask something", and only part of that is open: whether it asks the reviewer.
- **Fix (doc edit):** add to `ports/safety.md` and the D3 card: "Safety never asks the person. A call is settled by the rules or by the reviewer agent, and the agent moves on." Narrow line 89 to the reviewer question.

### 15. Two 2026-11-02 model rulings recorded with no build step
- **Date:** 2026-11-03 (agreeing to the 11-02 leans)
- **Brian:** "1. Agreed." and "3. agreed."
- **Question:** "1. A garden's rules cover everything below it, and a lower garden can only add rules. … 3. 'End met' only appears if a garden has an end condition, and a worker's garden ends with the worker and its helpers."
- **Should live:** `issues/03` "After the screen round: the model".
- **What's wrong:** **recorded, not built, and no step covers it.** `03:114–115` list both under "Ruled by Brian", but the checklist above them has no item for "a lower garden can only add rules", nor for "a worker's garden ends with the worker, and its helpers with it". Only "end met only with an end condition" is built (`03:67`).
- **Fix (build item):** add both as unchecked items to `03` "After the screen round: the model", so step 10 builds them.

### 16. Home's Tendy is not refused a twin, and nothing says so
- **Date:** 2026-11-03
- **Brian:** "2. Is Home's Tendy unique? -> I would not refuse it for now, just to see if we find a usecase."
- **Question:** "Should agents be able to start helpers, and should Tend refuse a second Home Tendy? I lean yes to both."
- **Should live:** `README.md` "Gardens all the way down".
- **What's wrong:** **not recorded.** No doc says it. The code has no such refusal, so nothing contradicts it yet, but a "one Home Tendy" check would look like an obvious fix to the next agent.
- **Fix (doc edit):** one line in "Gardens all the way down": "Tend doesn't refuse a second Home Tendy, for now (Brian, 2026-11-03)."

### 17. The demo as an onboarding and website piece is not on the backlog
- **Date:** 2026-11-02
- **Brian:** "We can even think of this becoming like a longer-term ticket that we worked on, like showcasing the user how this works, both from an onboarding standpoint and also for a website that we may put up for the app so do it in that kind of style, but keep it simple because it's just for me now."
- **Question:** none; his own ask for screenshots of the main flows.
- **Should live:** a backlog item next to `04` step 11's "the demo tour".
- **What's wrong:** **not recorded.** Step 11 has the tour for Brian; the longer-term onboarding and website ticket isn't filed.
- **Fix (doc edit):** file it as an `issues/` item: the tour's script reused as onboarding and as website material, written once the screens are stable.

## Recorded, not built yet

Each has a step that covers it unless noted.

- **Every agent is a Tendy with its own garden, recursively** (11-03: "Every agent is a tendy, right?"; 11-04: "we had locked that in before...every worker has a tendy and a garden recursively."). README "A worker tends its own garden"; `03` "A Tendy's garden: every session tends one" (step 10).
- **Agents start helpers** (11-02: "Should agents be able to start helpers at all? -> Yes."). `03` (step 10).
- **Code gardens: one combined code scarf** (11-03: "I think A is simpler. The rules are code, right?"). `03` "Code gardens" (step 10).
- **A garden with no rules has a null code Tendy** (11-03: "There's a Tendy a code one, that just shows you the garden with a template. No code. Empty rules. Null pattern in all its glory."). `03` (step 10).
- **Gardens may show their gardens, one level deep** (11-03: "Home just shows its gardens, just like any other garden CAN (not MUST) show its gardens. One level deep."). `03` (step 10).
- **No goal required** (11-03: "'A goal' makes no sense for a ton of gardens, so remove it."). `03` "`goal` optional" (step 10).
- **Knitting later** (11-03: "If this is not what was built I'm totally ok working on a 'marketplace of fixed scarves' and then we can add this dynamic feature later."). `03` "Knitting" (no step yet, by his choice).
- **Yolo flows down, and a switch asks first** (11-04: "yes", "inherit, with a confirmation warning"). `04` 9g (a).
- **A suggestion carries its template** (11-04, row 10). `04` 9g (b).
- **Templates and components saved by a garden's Tendy into a personal library** (11-04, row 11). `04` 9g (c).
- **The person's press skips the reviewer** (11-04: "yes"). `04` 9g (d): coded; the card still owes the reason.
- **Far gardens' presses** (11-03: "2. agreed"). `04` 9e (d): waits on what may cross machines.
- **`Board` renamed to garden in code** (11-03: "the board is no longer, the view we have is the garden"). README "Code still says `Board`… after the screen round". No step names it; add it to step 11.

## Counts

| | |
|---|---|
| Rulings checked | about 100 (process-only messages such as "continue" or "go" not counted) |
| Recorded and built | about 70, grouped below |
| Recorded, not built yet | 13 (1 with no step: the `Board` rename) |
| Not recorded | 4 (rows 14, 16, 17; row 15's two items have no step) |
| Recorded wrongly | 4 (rows 2, 3, 4, 11) |
| Contradicted | 4 (rows 1, 5, 6, 7) |
| Still listed as open though answered | 7 rows, 14 `04` For Brian lines (72, 73, 74, 75, 89 in part, 104, 111, 124, 128, 129, 130, 132, 133, and 96/98/101 via row 6) |

Some rows carry two kinds (rows 6, 7, 11), so the kinds add to more than the 17 rows.

## Recorded and built (short)

- Dioxus is the whole app, with no Tauri (10-27, README); the Tauri app stays until Dioxus is stable; `dioxus/` on main, rebased, no PR.
- mise as the only toolchain (10-29, `mise.toml`); testing only on the Claude subscription, Haiku for real turns (10-29, `agent-rules`, `04`).
- Garden and Scarf, plain words elsewhere (10-28). Tools and Rules; a Tendy is an agent or code; one scarf per Tendy; Home has every tool (README "The model").
- Settings set once in Home, a garden stores only what differs (10-28, built in real gardens). No one-writer rule; rules are not fenced to a garden.
- The Home Tendy wears a scarf (`scarves/home`). Mail owns home mail; routing deleted. MCP only, plus one hook per program adapter (F8). No `tend` CLI on PATH; `tend call/action/diagnose` not ported.
- Fences stay as Home config (10-28, `tend-models/src/routing.rs:89`). Tabs, splits and windows equally powerful, with pane dragging (10-28, 11-02, `windows/view.rs`). Workflows built from code with a matching widget (10-28, `tend-workflows`, `catalog/workflow.rs`).
- Programs with no blocking hook run ungated; Codex `on-request` and relaunch (10-28, 11-03, 9c). Claude Code always runs `--dangerously-skip-permissions` under Safety (10-30, `adapters/claude-code/src/launch.rs:81`).
- No voice (D7). QuickJS isolate (11-01, `tend-isolate`). Mail only to sessions (10-29, `known-issues:272`). The archive pile is not ported (10-29, R-359, `modules.md:1615`).
- Safety's allow/deny stays simple, a port of `rules.ts` (10-31). Git config is denied without the reviewer (`86ec49d68`). No security-fix loops (11-01, `04` rules).
- Merge rules ported; Upkeep's keeper reaches every machine; each tool's input declared once (`a62216311a`); the typed ask id in `Condition`.
- Upkeep is an ordinary garden, tested under the real gate (step 3). A Reviewers garden narrows its picks (step 5). Direct `Cx::verdict` is limited (step 6). One garden, one machine (step 6).
- "This Mac" region in Settings; New agent in Errands (`catalog/goal.rs`); Grants left out; machine reload, restart and sync mean what they meant in TS (`1cfdc4096a`).
- Sprites: one base and a recolour, no rings, Home blue, slot 6 indigo, smooth motion (step 2). Tendy sizes have no fixed meaning; Home's is largest.
- Screens follow `design/gardens.html` and `design/system/`, never TS. Design first, then build. Pantry raises no ask; a stalled agent shows only the word; no Take over (`2b04d5b21`); no Shell (9b).
- A scarf notice never spends a turn (`224e5878d`); a resting agent stays quiet; the heading is the callsign; End rises to the garden; log groups wait for an Upkeep garden.
- History arrows, tooltips and pane close (`38b08b16f`); mouse buttons and swipe; the foot opens Settings; floating Tendy rule A; wrapping and rounded corners (9d).
- 44 px rows on touch, garden tiles kept; "N more" names open their agents (`86c83daf41`). Dotenv denies narrowed; Pantry says when Docker is missing (9f).
- The Safety checker always stands, and Yolo is its setting, shown where Safety's state shows (9e). New-garden personal defaults (9e (a)). "Only list what you can pick" (9e (b)).
- The story is locked for now (README). Home shows every machine's gardens. Settings are part of Home's garden. Creating a garden is a scarf tool, and at Home only Brian creates one. No leads.
