# 04 · Run sheet while Brian sleeps (from 2026-11-03)

Status: ready-for-agent

Brian: "you have all the decisions we locked on disk so you can go through all the pending work step
by step and don't deviate". Decisions: `README.md` (The story, Gardens all the way down),
`gardens-build-plan.md` "Rulings of 2026-11-02", `issues/03-drift-from-plan-20261102.md`.

**Deadline: a report for Brian by 9am Buenos Aires time on 2026-11-03, whatever the outcome.** Write what landed, what didn't and why, the first failure, the "For Brian" list, and what to try. Agents may still be running then: say so.

## How to run it
- One step at a time, in this order. One agent per step, brief = `issues/agent-rules.md` plus the step.
  At most three agents at once; steps that edit `tend-daemon` go one after another. On a 429, resume
  fewer at a time.
- Read each hand-back, check its key claim in the code or a screenshot, tick it here and in `03`, start
  the next step. Remove a worktree when its work has landed.
- Don't deviate. New behaviour only where these docs say. A question goes under "For Brian" below and
  the run carries on with the next step that doesn't depend on it. Don't guess a ruling, and don't
  stop the whole run for one.
- Story wording: Brian will tweak it later. Don't polish it.
- **Design, then implement (Brian).** Every UI step reads its design board first, then builds that. If the design lacks what the build needs, draw it in the design first, then build it. The design system stays small and sane: it serves the screens, gains only what a screen needs, and nothing gets invented for its own sake. When a step is done, the app and the board match.
- Screens follow `design/gardens.html`, then `design/system/`. Never TS screens. A screen isn't done
  without a real-window screenshot beside the design.
- Never: ~/.config/tend, the installed app, ai-sharing, the real devbox, any Theo repo; force push;
  automations on. Real agent turns: Claude subscription, Haiku, throwaway repos.
- Scanner findings: cheap and real gets fixed, the rest goes in `issues/02`; no loops. Findings about
  the keeper's reach are Brian's ruling.

## Steps
- [x] 1. Durable state (`03` Foundation): landed c17943d29.
- [x] 2. Sprites land: Brian approved column 4 of the playback.
      Slot 6 indigo, Home blue with its own tokens, indigo scarf lifted to `#655bda`, dark mark `#907ffb`.
- [x] 3. Upkeep tested under the real Safety gate; code Tendies start at boot and from the app; the
      Home Tendy starts (`03` Foundation). A wedged link must not stall the other code Tendies.
- [x] 4. Phone flake fixed: `tend-phone` `answers_the_phone_dropped_free_their_flights_for_the_next_requests`.
- [x] 5. Per-garden picks really narrow. Brian: "A Reviewers garden cannot have all the same tools as
      Home." A garden picks its own scarves; only Home holds every compiled scarf.
- [x] 6. Rest of `03` Foundation: core leaks, CodeRabbit nudge, direct `Cx::verdict`, one garden one machine. Also the `tend-line` writer send limit from `02`.
- [x] 7. Redraw `design/system/` without rings, with the rulings: indigo in slot 6, Home blue, Pantry no ask,
      stalled = word only, terminal paper and ink. Fix `design/gardens.html`'s stale "wears no scarf at
      Home" and grey ring lines. The other leans drawn there stand: Brian said to take them.
- [x] 8. Apply `held/window-look` (c68c1cd21, local in the base-rules worktree) against the design system.
- [ ] 9. Screens, in `03` section 3's order, one at a time.
- [ ] 9b. After `rules-and-codex` leaves `tend-daemon`: no Shell (Brian, 2026-11-03: "no"), so delete the terminal view, `tend-attach`, dxterm, `11-platform#terminal`, cards A17 and N4, `tend-terminal`, `tend-zellij` and `Holding::Pane`. Move the steer-a-stalled-turn choice from the app's `delivery_of` into `tend-turns`, so every caller's words reach a silent turn.
- [ ] 10. `03` section 4 (agent tools, daily habits), then 5 (devices and releases), then Smaller, then
      "After the screen round: the model".
- [ ] 11. Finish line: every TS fix on main since the audit is on this version; QA with computer use;
      the demo tour; a scenario list for Brian to try; plan docs rewritten for the rulings; worktrees
      cleared; MEMORY.md trimmed under its limit.

## For Brian
(Questions go here; the run doesn't wait on them.)
- **Ruling, 2026-11-03: there is no Take over.** Brian: "I don't think there should be a take over flow at all. There are just agents like on TS, and you can open all of then and get a chat interface to see what's going on or type. Typing is taking over but is not a particular flow, is just another message." Overrides "stalled = a word in State, and Take over fills". A stalled agent is a red word in State; Send works; Restart now, Rest and End are in its menu, Stop and Steer now in its composer.
- A plain shell, now that Take over is gone (`drop-shells` leaned on it): TS reaches a terminal only for a session with no conversation, which means the Shells station. Rust opens no pane anywhere, the daemon serves no attach, and the `Terminal` view says "This terminal is not reachable from here" if an agent draws one. Do you want a Shell (a button on Settings › Machines, opening a login shell in a pane)? If yes, the view, `tend-attach` and dxterm stay and the daemon needs to open panes and serve the attach. If no, they go: `catalog/terminal.rs`, `View::Terminal`, `tend-attach`, the dxterm dependency, `11-platform#terminal`, cards A17 and N4, then `tend-terminal`, `tend-zellij` and `Holding::Pane` on the daemon side. Lean: no, for the first Rust release.
- `/reload` starts the program again and tells it nothing, where the header's Restart now also tells it "Continue the interrupted work." Lean: keep them different.
- Code Tendy board: Pantry's "Pause Pantry" stops it and "Start it again" brings the same Tendy back, on every code Tendy but the Safety gate, which has no pause since its stop refuses every tool call. Lean: keep the gate unpausable from its board. Say if it should be.
- A fresh daemon has no `safety.rulesFile`, so Pantry and Tunnels fail every tick until it is set, in red on Home. With it set and automations off, `pool.reclaim` is held, so Pantry shows what it last read. Fine for now; say if a fresh install should come with a rules file.
- Home foot: the board says "Main 71% of window · resets 14:00", but no program reports how much of its window it has used, and Tend only learns of a limit when the model refuses. The foot says "Main ready" or "spent · resets 14:00" for now. Getting a percent means reading each provider's usage, which Claude Code offers only through a separate sign-in call. Lean: leave it until the Models work. Say if the percent matters sooner.
- Home's Tendy region: in a chat past its 320 px cap the big face scrolls away with its first turn, as the board puts the face beside that turn. Lean: leave it. Say if the face should always stay in view; it would mean a gutter down the chat's left.
- One machine per garden (step 6): the New garden dialog has no machine, and the design draws none, though the ruling says it is chosen when the garden is made. The daemon takes one (`gardens.createOn`); the dialog makes every garden on Home. Should the design draw a machine field? Lean: yes, shown only when a machine is linked. A suggested garden lands on Home.
- Suggested gardens' scarves (step 6): the brief said to enforce base, non-code, non-Home in `checked`, but Upkeep's own garden picks a code-only scarf and D24 keeps that, so a person's create may pick code-only scarves; only a suggestion may not. Home's scarf is refused everywhere. `base` is true of every scarf today, so it refuses nothing yet. Say if a person's New garden should refuse code-only too; Upkeep would then need another way in.
- `station` stays in the leak list's keeps for tend-wire, tend-serve, tend-daemon, tend-app, tend-client, tend-phone and tend-diagnostics (a D7 card line), because today's wire says `stations.*`, `stationId` and the board's `stations`. Renaming it means regenerating the wire away from the TS catalogue. Lean: at the finish line, when TS goes.
- A daemon boot now waits at most 30 seconds for its sessions, and a program's launch is refused past 30 seconds (the `/tmp/tw9-old` lead was real: a `claude` hanging on `--version` held the boot forever). A slow machine with many sessions may reach the app's credential before they are all back; each finishes on its own. Say if 30 is wrong.
- A linked machine listing a callsign used here makes that callsign ambiguous until a caller uses the id (`02` row 19). Machine-qualified names would end it. Not tonight.
- Nothing sets `LinkState::Updating` yet: the rule stands, and section 5's update round must say when a far daemon is updating.
- Upkeep under the real gate: a code Tendy's call the shared rules leave to the checker has no session to review it, so it failed every tick. Options were (a) shipped rules allow these tools, (b) skip the checker, (c) the Safety gate decides in code, allowing them. (a) puts Tend's tools in the shared rules, and (b) breaks D3's "a call path that skips the gate must not exist". I took (c); the rules' deny still stands. Lean: keep it. Say if a code Tendy's check should ever ask something.
- The standing Tendies (Pantry, Tunnels, GitHub, Safety gate) and the Home Tendy also stand on a far machine's daemon: the daemon names its machine `local` and nothing tells Home from far. The Tunnels card says Mac. Lean: only Home stands them, once a daemon knows it is far. Taken as is for now.
- A press from the app carries no input (`tendies.press` drops `Press.input`), and a press drawn on an agent's board has no daemon verb, so it is refused in words. Lean: leave both until a board needs them.
- If the Home Tendy cannot resolve a route at first boot it does not stand until the next boot, and once spoken to it keeps a live program until a restart. Lean: fine for now.
- A board's revision now starts at the clock (ca674ed1c), so a restart stands past what the last daemon gave. If a machine's clock steps backwards across a restart its frames drop until the clock catches up. Lean: accept; a revision kept in state would cost a write per board change.
- Seen while finding that hang, not fixed: `Link::stream` redials about 50 times a second while a far daemon is down (the open succeeds and ends at once, which resets its backoff), and a board frame whose roster read fails is not read again until the next frame. Lean: fix both in the link round.
- Stand-up: the board says "Tendy draws this at 09:00", but nothing wakes the Home Tendy at 09:00 yet; it writes the stand-up only if asked. Should a monitor it sets itself do it, and is 09:00 fixed or "Your hours"?
- Garden colours (step 9, lean taken): a garden's colour comes from its id, so nothing is stored and two gardens can share one. That drops the board's "next free, change it any time". Say if you want a chosen colour; it needs a stored field and a verb.
- New garden's scarf picks list every base agent scarf except Home's, and that includes keeper, safety-reviewer and tracer. Should some of those be hidden?
- Scarf colours (step 9, lean taken): agent scarves take slots 1-6, cycling in catalogue order, so a seventh shares the first's colour. Code-only scarves are grey; Home keeps blue. The design says how colours are handed out doesn't matter. Say if you want it otherwise.
- With Pantry out, the design system draws the plan's due-date ask as the code Tendy's ask. Its option is coded "Move the date" (`dioxus/scarves/plan/src/lib.rs:110`) and the sheet says "Change the date". Is the word only for scarves, or should that label change too?
- Store writes made outside a run land after a 200 ms wait, so a burst is one write. One made in the last 200 ms before the daemon dies or hands over is lost; writes inside a run are not affected. Lean: keep it. Say if you want a final landing step at handover.
- Scarf colours: the daemon gives each scarf its place in the catalogue as its slot, so the first scarf and any past the sixth wear grey, though Home is matched by name. Thirteen scarves are compiled and there are six colours. Which scarf gets which colour?
- A face with no edition (a code-only scarf, a session that has gone) is grey, leaf and body too. Taken without a ruling; say if you want something else.
- Sprite display budget: without the ring `feet` reads about .30, so its budget went from .30 to .40, and `uneven` now counts a pair of late refreshes as one, with a 5% budget. Main failed at 41-44% uneven; this reads 0%.
- Picks (step 5): does Home still hold every scarf the person may start there? The rulings stop new gardens inheriting Home's scarves but don't say what Home itself holds, so Home keeps today's behaviour: it holds every compiled scarf. Should it narrow too, and to what?
- Picks (step 5): Errands picks builder, reviewer, scout and spec-writer (`tend-daemon/src/catalog.rs`). No ruling names its list; this is one-off work without Home's or the Safety reviewer's scarf. Right list?
- The window never draws the tab bar and the top bar together on `design/system/10-shell.html`, and a split pane's head shows only its path. In the app each pane's head still holds the asks and working counts and New agent. Lean for step 9's top bar: one bar (lights, tabs, ⌘K, counts, clock), and the head keeps the path alone.
- A Home tab has no close on the board. In the app every tab has one, because ＋ opens more Home tabs and each must close. Should a sole Home tab lose it?
- Dark `--color-card` is `#2b2730` on the design system and `#26222b` in the kit, whose test holds one paper for every surface. The Rust app's sheet takes the design's value and `--color-dot` beside the copied kit block; the kit is untouched. Should the kit follow when TS goes?
- A real pointer drag of a pane or tab was not tried: the screen was locked all night. The handlers ran on real DOM drag events and moved the pane. Try it once by hand.
- Peers (step 10, lean taken): TS finds peers by a shared ref; this version has no refs, so a session's peers, and whose transcript and board it may read, are the live sessions in its garden. Home's Tendy therefore reads only Home's sessions until "Home's Tendy can read the plan and boards". Say if refs should come back.
- Who picks the agent tools (step 10, lean taken): `port-rebuild` says monitors are "a core tool every Tendy has", but the Scout and Spec writer cards say "nothing else" and their tests pin that, so I kept them narrow: the Scout reads peers only, the Spec writer picks none. A code Tendy still owns no monitor (D24). Only the Builder starts workflows. Say if the Scout or Spec writer should watch.
- A workflow started by tool (step 10): a tool must answer in 60 s, so `workflows.run` answers its run and mails the end, cut at 4,000 characters. While automations are off the mail waits, as a monitor's wake does, so with automations off an agent never hears its workflow ended. Say if an agent's own workflow should mail regardless.
- File gates (step 10): TS filed under the shared Workers directory; here the file is on the setter's desk, so a gate whose setter has ended waits for you. Is that right?
- Ruled 2026-11-03, agent's heading: always the callsign, the name beside it. The first-message name is kept on the session's record, so a restart loses neither.
- Ruled 2026-11-03, ending an agent: End on its board rises to its garden, and the ended agent stays on no path. Another pane open on it still says "gone".
- Ruled 2026-11-03, log groups: showing nowhere until an Upkeep garden exists is fine. Nothing to build; the daemon's log still holds them.
- Ruled 2026-11-03, scarf and restart presses: "staying quiet is better, but the agent should be told what changed when woken up (for another reason) because it should be aware of its tools and role." A scarf change on a resting agent starts no turn. What wakes it next carries one notice first: its scarf now and the tools Tend answers for it. It survives a rest, a restart and a handover, and a later change replaces it. Revive, and Restart now on an agent with no running turn, start no turn and add no words; words it held still go. Restart now on a working agent carries on with "Continue the interrupted work."
- Ruled 2026-11-03, a scarf change on a working agent, replacing "the notice waits behind the turn and starts the next one": "no, it should only be told on the real next turn. Not spend a turn. We already have a similar logic on TS for the PR Station, look for it." A notice never starts a turn and never steers, whatever state the agent is in. A running turn ends, and with nothing else queued the agent goes idle with the notice held; it goes first in whichever turn really comes next (the person's words, mail, a wake). Words steered into a running turn leave it held. It is not queued words: the agent still reads idle, and neither Stop's kept words, a rest's held words nor a revive see it. The tools list still publishes at the change itself. The idea is the PR station's `say` (`examples/stations/brian/stations/prs/lib/lanes/store.ts`): words left with no worker to hear them stay in one slot of its memory, spending no wake, and ride the next brief. There they ride at the brief's end, because the brief is the turn; here there is no brief, so the notice stays first, as Brian accepted.
- Codex and a scarf change: every other program hears the tool list changed, but Codex lists its tools only at launch, and nothing relaunches it. A running Codex agent keeps its old list until its next launch, so it can't call a tool the new scarf adds; the old tools are refused. The notice names the right tools either way. Should a resting Codex relaunch quietly on a scarf change?
