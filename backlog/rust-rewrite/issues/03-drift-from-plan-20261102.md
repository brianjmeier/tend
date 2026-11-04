# 03 · Drift from the plan, found 2026-11-02

Status: ready-for-agent

## Why
Brian found the UI was built against the TS screens instead of the Tend Gardens design, and asked
what else drifted. Three checks ran at 848be9dd2: real-window screenshots against
`design/gardens.html`, every Port or Rebuild row, and the bb and SDK review items. The plan check
read code only. The screen check ran no agent turn, so the ask card, chat turns and phone layouts
were judged from code. Rulings that answer these are in `gardens-build-plan.md`.

## What to do, in order
Tick each off here with its commit.

### 1. Foundation
- [x] Gardens are real: create, confirm, delete; per-garden settings and lifecycle; no `gardens.list`-only surface; New garden.
- [x] Upkeep is an ordinary garden with reach over every machine; no `KEEPER` in core.
  Slices for the two boxes above (each lands alone, gates green; tools and scarves push apart from core):
  1. `gardens.create` and `gardens.end` on the person's credential alone: New garden, Confirm and close, Delete garden. The id comes from the name.
  2. End met and suggestions in D20: `Garden.endMet` with its why, `endCondition` optional, `gardens.keepOpen`, `gardens.suggestions`, `gardens.accept`, `gardens.dismiss`, and two verbs an agent reaches. An agent can suggest and say the end is met; only the person's credential creates or closes.
  3. Tools: `overseer.suggest_garden`, `overseer.end_met`, picked by the Home scarf.
  4. Per-garden settings: `gardens.settings` (what a garden reads, what it changed) and `settings.write` at Home or a garden. A setting Tend reads for all of Home is refused in a garden.
  5. Per-garden lifecycle: the sweep reads each garden's archive and idle windows; no daemon "one garden".
  6. Sessions and code Tendies sit in a named garden: `sessions.spawnOn` and `tendies.start` name it, the board stream groups by it, and ending a garden stops its Tendies.
  7. Reach: a read of every machine's code Tendies and log groups, and the tool `overseer.machines`.
  8. Upkeep scarf: `upkeep.outages` hands each new outage on any machine to its own garden's `keeper` role, once. Its scarves pick `overseer.machines`.
  9. `KEEPER`, `tell_keeper` and `outages.rs` leave core; `keeper` joins the leak list; D20, D24 and S19 cards follow the ruling.

  Upkeep is not seeded: only the person starts a garden, so a fresh install has no Upkeep until it is created. No C9 scenario: gardens answer no known-issues group, and C9 takes no new card lines. Tests sit in `tend-gardens` and `tend-daemon`.
- [x] State survives restart and handover: scarf stores, asks, monitors, mail outbox, pairing, memory floor.
  Confirmed at 7082d760e: each of the six is memory-only (`tend-runtime/src/host.rs:33`, `tend-asks/src/lib.rs:87`, `tend-monitors/src/lib.rs:22`, `tend-mail/src/lib.rs:119`, `tend-phone/src/lib.rs:121`, `tend-machines/src/lib.rs:192`), and so are words a resting or working conversation still held (`tend-daemon/src/sessions.rs:100`, `tend-turns/src/conversation.rs:70`). Slices, one store each, each with a restart test and a handover test where the module has that seam:
  1. Two rungs, schema 3: `endMet` as a flag and an empty or "It never ends" `endCondition`, and a Tendy record with no `garden`. The read shims in `tend-gardens` and `tend-tendies` go.
  2. Memory floor: `memory.configure` commits it, the next daemon reads it (D16).
  3. Mail outbox: a letter is kept before it answers queued, and who collects here with it (D26).
  4. Pairing: the seal, the phones and access on or off kept in the state document; the gateway is composed over the writer (D17, N2's `HomeSeal` kept and restored).
  5. Held words: a conversation's queue kept in its own folder, so what it held through a rest or a restart reaches it, and a session resting since before this daemon reads its rows (D5, R2).
  6. Monitors: each kept with its next moment and last answer, run again at boot, ended with its owner (D23).
  7. Asks: open, answered and settled kept; an answer inside its Undo still goes, once; a code Tendy waits on its ask again (D27, D24).
  8. Scarf and toolset stores on the state document, one part per key, named by toolset id, written before a run answers (D3).
- [x] Code Tendies start at boot and from the app (`tendies.start`, `tendies.press`, `Actions` provider); a code Tendy can draw: landed 5169c8d73, 24a276a33.
- [x] The Home Tendy starts: landed 9381b3d24, ca674ed1c.
  Slices for the two boxes above and the run sheet's step 3 (each lands alone, gates green; tools and scarves push apart from core):
  1. Upkeep under the real gate: S17 decides a code Tendy's call in code (the shared rules' deny stands; no model is asked), so `upkeep.outages`, Pantry and Tunnels stop failing every tick. A test on the real gate fails on the old behaviour.
  2. While automations are off, a code Tendy's tool call on its own is held unless the tool only reads: once slice 1 lets it through, `pool.reclaim` would run docker and `closeTunnel` would close a tunnel.
  3. A wedged link stalls one Tendy only: `Tendies::run` runs each Tendy's work apart, in order per Tendy, a tick it is still busy for skipped.
  4. The Safety gate's store is one wherever the call came from, and a held reviewer start is no outage, so it can run as a Tendy in Home.
  5. Boot: Home's code Tendies (Pantry, Tunnels, GitHub, Safety gate) start in Home unless the state document says they stopped.
  6. From the app: `Tendies` and `Actions` on the desktop's link; a press on a code Tendy's board reaches `tendies.press`; the app's start reaches `tendies.start`.
  7. A code Tendy draws: D21 holds its fills, the `Hand::Tendy` arm goes, the app reads them.
  8. The Home Tendy: a resting session wearing `home` in Home, kept across restarts, no turn until the person's words reach it; R1 fills `home_tendy`. One real turn on Haiku in a throwaway folder.
- [x] Core leaks gone; the leak list also names keeper, station, pantry, coderabbit. CodeRabbit nudge not hard-coded (`github.bot_nudge`). `station` stays only in crates that speak today's wire, each kept with why in `xtask/leaks.toml`, until the wire stops being generated from the TS catalogue.
- [x] Direct `Cx::verdict` limited to a scarf that picks the verdict tool.

### 2. Stylesheet
- [x] Compile and load `tend-app/tailwind.css`, set `data-appearance`, load fonts (96d2c4837).
- [x] Commit the design page's sprites, from the export Brian supplied. They are in `backlog/rust-rewrite/design/`.
- [x] Window base: sprite carried in the sheet (no `asset!`), boards fill the window, traffic lights placed in the tab strip with room kept for them, a panic's words on the window.
- [x] Window look: tab looks, a pane moved by its head and its focus border, region frame and padding, visible fields.

### 3. Screens, smallest first, a real-window screenshot for each
- [x] Top bar: ⌘K box, dotted counts, clock; quiet tabs; New agent out. One bar; a pane's head keeps only the path; New agent on Errands' Goal; tab marks and "A + B". Left: the tilted drag ghost.
- [x] Faces and colours: D2 slots, real scarf per session. Agent scarves cycle slots 1-6 in catalogue order, code-only grey, Home blue; an agent wears what `sessions.hosting` names.
- [x] Code Tendies region: one line each. The board (`14-code-tendy.html`) says "no face" and wins over this line's old "faces". Regions now wear the board's titled head. Left: Pantry's amber with no ask needs a state the wire doesn't have (`TendyState` has amber only for `WaitingOnYou`).
- [x] Code Tendy board: state, facts, Buttons, Log, Scarf, as `14-code-tendy` draws them; a Tendy draws its `state` with a new `word` entry whose tone turns its Home row amber with no ask. `tendies.log` and `scarves.words` serve the log and the scarf; Pantry, Tunnels and GitHub draw their state. Left: the Safety gate says "working", as nothing counts its calls; log lines have no green "finished" kind; tools read by their descriptions' first sentences, longer than the board's.
- [x] Home foot: one band pinned along the window's foot, served by `health.foot`; the build, log groups and held work moved to the end of Settings. Left: Main says "ready" or "spent", not "71% of window", as no program reports its use (run sheet, For Brian); your hours are whole hours, as `hours.week` holds them.
- [x] Stand-up: the Home Tendy's note under its byline, or "Tendy draws this at 09:00."; Home in the design's three columns, each column its own stack. Left: nothing wakes Tendy at 09:00 yet, and the Home Tendy itself waits on step 3.
- [x] Gardens region: card shape, Home not listed, end met only with an end condition, New garden with its dialog, suggestions. A garden's colour comes from its id (`Garden::slot_of`), nothing stored; its tile also on tabs, crumbs, Goal and ⌘K. Left: the track and "2 of 6 shipped" wait on the plan grid; "on track" says "N working" until then; the line a Tendy writes on a card has no source.
- [x] Asks region: two groups, past-time wording, Open, code-Tendy asks on top in a wash; one press answers a one-question ask; the first ask of each group shows its options, the rest open their asker; the top bar's count scrolls here. Left: Pantry's amber (no Tendy draws its state yet, see the run sheet's For Brian); "Tendy raised it once" has no source on the wire; own words in an answer; the Answered row is unit-tested only, as a fake ask can't be answered.
- [x] Tendy region: the Home Tendy's chat, under Gardens as the window draws it; 60 by 64 face in blue, "Talk to Tendy". A turn says Started at delivery. Left: in a chat past the 320 px cap the face scrolls away with its first turn.
- [x] Agent board: State across the top, the agent's regions left, chat right; four states in State's word, the word in red when stalled, no banner; other verbs and "Scarf" and "Pin" in the three-dots menu (drawn in `04-menus-feedback`); Desk hidden with no worktree (`sessions.hosting` says); an open blocking ask makes the agent wait on you, in the app; mail and refusal rows, and the terminal on paper and ink, as the boards draw them. Left: `sessions.attach` isn't served, so Take over says "not reachable" live (section 4); no source for the context bar, "last step", "Tendy restarted it at", Open PR; the composer's model chip; a drawn region heads itself inside; Refused's head can't say "by the Safety gate", as the chat's refusal rows are the model's.
- [x] Settings: Agent programs (accounts), Models, Home's scarves, Phone, Integrations (the secrets), Your hours, Base scarves, plus This Mac and Machines, in two stacks; less-used settings fold at a region's foot. Refused calls moved to the Safety gate's board, log groups to Upkeep's. Machines and the fold are drawn in `05-forms-settings` and `gardens.html`, the two regions in `14-code-tendy`. Left: Models lists ladders with the faces they serve, not a select per scarf, as a scarf never names a ladder (A20); Agent programs has no usage bar or Fallback switch (no source); Your hours is one day's hours, as `hours.week` holds it; Integrations' rows are the secrets, with no "connected" source; no "Pair another phone" (section 5), no base-scarf promotion, no "hands to" words on a card; Updates says the daemon doesn't serve it yet.
- [x] Garden board: goal, plan grid (columns, Auto per step), notes, scarves, drawn on `13-gardens` and `gardens.html` first where the board lacked it (a Start press off Auto, Auto merge in a row's ⋯, wearers under their scarf). `Source::PlanGrid` reads the plan's kept state with no Tendy (`Garden.plan`, filled when a machine lists its gardens, so a far garden's comes with what Home last read of it); `Source::Notes` is state on the garden; `gardens.press` runs only a press the plan drew, with the input it was drawn with, in the person's hand alone; Delete garden and the plan's count on Goal; a garden's code Tendies on Scarves; a plan's track, "N of M shipped" and "on track" on Home's cards. Left: the row's "PR" link comes from `plan.rows` only; "2 rounds" and "landed"; a cell has no "last asked at" time; no agent picks `plan.claim`, so the plan's refusal note has nobody to fire it yet; nothing starts the `plan` code Tendy from the board.
- [x] Phone pass: asks first, plan rows. One column under 640 px: `board/phone.css` over the same DOM. Title row with back and the asks count, no tabs; a stopped Safety gate takes a row above it (drawn on `10-shell`). Home: asks first, two showing and the rest counted, Stand-up without its byline, gardens as rows (an end met keeps its two answers, drawn), code Tendies name and word. Garden: Auto as settings rows at the head of Plan, a row per ticket with its track and holder, Start under the track (drawn on `13-gardens`). Faces on the web build (`BundledAtlases`); the web build compiles again (jiff and base64 had gone behind a native-only table). The floating face stands on a phone as on a window, its chat taking the width (drawn on `gardens.html`, `11-platform`). Left: the phone root (section 5) is what brings the system back gesture and the atlases to a real phone; "all connected" on Settings' title and "landed" on a row have no source.
- [x] Phone polish: Home's "N more" names each open their agent; garden and code Tendy rows at the board's 29 px; the foot one run of words. The phone's rules ask a named `pane`, as a Gardens container had turned a Mac's garden cards into rows. The fixture refuses presses in words and reads a foot instead of fading and going silent. Open: rows are 29 px on touch where `09-states-density` says 44; the foot has no percent, as no program reports one.

Root cause in `tend-view/src/fill.rs`: `Source::Standup`, `PlanGrid`, `Notes`, `Log` and `Buttons`
return none, and `tend-app/src/desktop/live.rs` never fills `home_tendy`. Keep the board engine,
`face`, `ask`, `grid`, `conversation`, `desk`, `palette`, `press`, `time_left` and the
`live.rs` ports; rewrite the regions, the templates and Settings' presentation.

### 4. Agent tools and daily habits
- [x] Agent tools: monitors, `files.give`, reveal, `workflows.run`, peers, transcript reads, `board.read`. Toolset `session` (T17). The daemon already did the work behind each; nothing let an agent reach it. Left: revealing a line or a board part, mail among peers, per-PR-head monitors (a check on any PR read does it, no shorthand), reading an archived peer.
- [x] PR work: Auto merge press, file gates, named gates, setter ownership. Named gates and setter ownership were already there (`tools/pr/src/locks.rs`). `pr.auto_merge` is the person's verb, which Home presses on their word; left: the press drawn on a row, which waits for the plan grid (Garden board).
- [x] Composer: attachments, slash commands, stash, history, @mentions, model at start. Drawn on `03-conversation` and `13-gardens` first. Files go by paste, drop or the clip through `machines.upload.*`; an image goes with the words to Claude Code and Pi, every other file by a line naming its path; Send never waits on a file. Left: a far session's files (a refusal in words), files on words a Stop takes back, the model menu lists only Pi's catalog, `/compact` is the literal words, proven on Claude Code only.
- [x] Take over: dropped by Brian's ruling of 2026-11-03 (run sheet, For Brian). There is no flow; typing to an agent is a plain message, stalled included.
- [x] CodeMirror, ask notices, retry policy connected, one ladder per scarf set. CodeMirror sits over the desk's textarea, `editor/editor.js` built into a committed bundle. A new ask out of view raises one notice with Answer, and a system notification while the app is away. A refused turn is asked again by `retry_of`, four times at most; a refused request takes its ladder's `onRefusal`. `models.ladders` holds a ladder per set of scarves beside `models.agents`. Left: returning to the app does not open the asker; the notification comes from `osascript`; ladders are written as JSON in Settings, where the board draws a menu per scarf.

### 5. Devices and releases
- [x] Phone root, pairing door, phone edit menu. `tend-app --features phone` builds under dx for the iOS simulator and pairs with a real daemon: the door draws Scan, the camera's read pairs over a real WebSocket, the pairing is kept across launches, and Home's boards come over the sealed line through `BundledAtlases`. The daemon's door listens only while phone access is on, on the network for a named install and on this computer for one under a folder. Settings' "Pair another phone" turns access on, shows the QR, offers New code, and closes when the phone pairs. The system's back walks the page's history, which stands one entry per board below Home. The edit menu is the system's own, with Dioxus's release-build block lifted. Left: the relay link (D17), so today a phone reaches home only on its network; a real camera, gesture and long press have not been tried (the simulator has none of them and can't be touched headlessly); the Keychain; deep links reaching the root; revoking a phone from Settings; "This phone" appearance.
- [ ] Signing. Needs Brian's accounts, untouched here. iOS: the Apple team, `dev.tend` registered in it with an App Store Connect app record and an external TestFlight group, an Apple Distribution `.p12` and its password, an App Store Connect provisioning profile for `dev.tend`, and an App Manager team API key (`AuthKey_….p8`, key id, issuer id), as `docs/releases.md` lists them for the TS app. Android: an upload keystore, its alias and passwords. Also a ruling on adding `aarch64-apple-ios,aarch64-apple-ios-sim,aarch64-linux-android` to `mise.toml`'s `rust` targets: mise's 1.99.1 has none, so these builds ran on the installed `stable` (1.93.1) with `--ignore-rust-version`, which a release must not.
- [x] Updates running, Rust release pipeline (`issues/05-updates-and-release.md`). The app checks its own feed, stages a signed build (N3 now reads the daemon's `tend-daemon-<version>` build id and keeps the programs' x bits through C3's `write_program`), shows "X is ready. You're on Y." with Install and restart in Settings › This Mac as `05-forms-settings` draws it, then holds until idle, swaps and relaunches. `cargo xtask release` exports HEAD, stamps the version into tend-app and tend-daemon, builds, packs `Tend-X.app.tar.gz`, signs it with minisign and writes `latest.json`, all into a local folder; proven by a dry run on a throwaway key. Left: Brian's release key, where releases are served and the publish step, Developer ID signing and notarization, a Finder-launched bundle has no `--under` (R1/D32), download progress, far daemons' update, Switch now.
- [x] Devbox tested live; away banner; slow, busy, updating; reload, restart, sync with TS meanings. The link reads slow when a probe goes a heartbeat (5 s) unanswered on a connection that spoke, busy when a lane its daemon took says nothing for a heartbeat (never down, so nobody restarts it), and updating from a Sync until the new daemon answers on a fresh connection, the sync is called off, or the far daemon has been gone two minutes. `machines.press` runs Reconnect (dials now, past the grown wait), Restart (starts a stopped daemon), Reload (starts a running one again, the new one taking over) and Sync (points the machine at Home's build, staged there, and starts it); Settings › Machines offers only the presses a link can take. A chat whose agent's machine is away wears the banner: reconnecting for two minutes, then unreachable with Last heard and Reconnect, or signed out. "Live" is two `tend-daemon` binaries on one Mac with a stand-in ssh (`machine_presses_two_binaries`) and the real window driven against them; the real devbox was not touched. Left: a run on the real devbox (run sheet, For Brian); Sync needs the build staged on the machine already, nothing copies it there; updating is set only by this daemon's Sync, not by a far daemon updating itself; Gardens draws no away mark; no Sign in press; a Restart can race the keeper's own start.

### Smaller
- [ ] Merged work ends at once, not at the 3-day sweep; storage line has sizes per machine.
  Storage built: `sessions.storage` answers a line per machine, this one's and each linked machine's read over its link (`Unread` with why when it does not answer), each with what its sessions and clones take beside its disk's size (`du` and `df` through the world's processes); This Mac's Storage row says "Sessions and clones: 41 GB of 512 GB" per machine, as `05-forms-settings` draws it, with no Clean up press as the daemon serves none. Left: merged work ending at once waits on who may end a role holder (run sheet, For Brian).
- [ ] Board images, who-is-looking, saved filters, report filing, reports reads.
  Built: a pane showing a board looks at it (`boards.look`, renewed every 10 s), a look lasts 30 s unless renewed, so a board no pane shows lapses, and an agent's `board.read` answers who is `looking`. ⌘K's filters reach the daemon (`boards.saveFilter`) and come back when ⌘K opens on that board (`boards.filter`), across a restart of both app and daemon. Report a problem in ⌘K files through `reports.file` in the person's hand, and the Builder, Reviewer, Scout and Home scarves pick a `reports.file` tool; `reports.kept` reads the reports this machine and each linked machine keep. Left: board images (`board.read` as an image is still refused: the daemon has no page renderer, and the ADR's app capture over `boards.capture.listen` is not built); no screen draws `reports.kept` yet, as no design board shows reports; a report carries no calls, as no journal of a session's last calls exists here.
- [ ] Codex and OpenCode recordings; question and auth failure recorded per program.
- [ ] Separate dev instances via `for_checkout`; `narrowed_to` used by adapters.
- [x] The app's own `document::eval(...).join()` calls (`desktop.rs`, `standing.rs`, others) can lose their answer: Dioxus drops its hold on the channel before sending, and a GC in between returns `EvalError::Finished`. Seen 6 in 100 runs in the gate; the test harness `unseen::ask` keeps the channel alive, the app does not yet.

### After the screen round: the model (README "Gardens all the way down")
- [ ] Agents can start helpers: a tool a scarf can pick; the helper's garden sits inside the caller's. Each scarf lists the scarves its helpers may wear, often just itself.
- [ ] A Tendy's garden: every session tends one; the session tree and garden tree become one.
- [ ] Looking upwards: hand-offs, settings and scarf stores find the garden above (`caller().garden` sites).
- [ ] Code gardens: each garden's rules in one code scarf; empty rules for a garden with none. `plan` and `lander` combine.
- [ ] Gardens may show their gardens, by template; roster and shown gardens become one source.
- [ ] `goal` optional on `Garden` (`tend-wire/src/next/garden.rs:14`).
- [ ] Home's Tendy can read the plan and boards; its notes reach a garden (`overseer.note` writes only the caller's own).
- [x] Home has a colour no scarf or garden gets.
- [ ] A lower garden can only add rules: a garden's rules cover everything below it (ruled below).
- [ ] A worker's garden ends with the worker, and its helpers' gardens with it (ruled below).
- [ ] Colours tell gardens and scarves apart (Brian, 2026-11-02: "1. As long as colors are a way to identify gardens and scarfs this is fine. How we get there is not that importnat."). A garden takes the next free colour and stores it, as the board's "next free, change it any time" draws; today it comes from its id, so two gardens can share one. The scarves a garden picks get distinct colours inside that garden; today a seventh scarf shares the first's. The builder picks the method. Then strike the colour lines in the run sheet's For Brian.
- [ ] Monitors for every agent Tendy, the Scout and the Spec writer included, whatever its scarf picks (Brian, 2026-10-28: "I agree that monitors and clones, should be there."; `known-issues` "monitors belong to every Tendy"). Then strike the run sheet's "Who picks the agent tools" line.
- [ ] A Fixer scarf, to which the Lander hands owed review sets (Brian, 2026-11-03: "On things like PR Reviews there will a scarf for fixers, one for reviewers."). Today the Lander hands every fix to the Builder (`scarves/lander/src/lib.rs:98`), and `catalog::pickable` offers no Fixer.
- [x] The Workers scarf is the Builder, and keeps the name Builder (Brian, 2026-11-04: "is builder and I like builder as name better"). Nothing to build.
- [ ] `Board` renamed to garden in code (Brian, 2026-11-03: "the board is no longer, the view we have is the garden").
- [ ] Knitting: propose a scarf or tool; Brian locks it in. Garden-only scarves wait for this. Layouts are not knitting: a garden's Tendy saves components and templates with its tools (run sheet 9g (c)).

Ruled by Brian 2026-11-02:
- A garden's rules cover everything below it, and a lower garden can only add rules.
- A garden's "end met" appears only with an end condition; a worker's garden ends with the worker, and its helpers with it.
- A new garden does NOT inherit its parent's scarf picks: that would hand every agent Home's scarves. (Built: run sheet step 5.) The planter's scarf lists what its helpers may wear, often just itself. As in TS today: PR reviews have one scarf for fixers and one for reviewers, and agents that just build things wear a Workers scarf, likely a very common one.

Open, from the second debate:
- [ ] Was D5 meant literally? The model now answers it (a garden's rules are one code scarf; the view survives from state), unless Brian remembers a stricter ruling.
- [x] Home's notes can't reach a garden: a note only writes to the caller's own board and a code Tendy's draw is refused. Notes become state. `overseer.note` with a `garden` keeps it on that garden (`GardensCall::Note`). The wider read below stays open.
- [ ] Home can't read the plan: its scarf has no plan or board read tool.
- [ ] Spend at Home: trouble reaches Home as mail, the pattern behind 76% of spend, and one conversation over many gardens may bottleneck. Measure it in Rust.
- [x] One garden, one machine (ruled below). Port from TS: rows and the last snapshot surviving a restart; away marks with last seen on rows; refusing ambiguous ids (`find` takes the local match, then the first far one); answering a far ask; hand-offs across machines (`Garden` needs its machine); separate rules for updating, signed out and away. Hold mail to an away Mac durably, unlike TS.
  Slices (run sheet step 6; each lands alone, gates green; fake-world tests, two local daemons where a real far end is needed):
  1. Ambiguous ids refused: `Joined::find` answers a callsign or id only when one machine claims it; two claims are refused naming both machines (`find` took the local match, then the first far one).
  2. A far ask answered: the app's `asks.answer` forwards to the machine that raised it, as `sessions.answerAsk` does.
  Landed in order; slice 6 was already true (`tend-mail` `letters_waiting_for_home_and_who_collects_them_survive_the_daemon_that_kept_them`). Left for the screens: drawing the away mark (slice 4) and a machine in the New garden dialog, which the design does not show.
  3. Rows and the last snapshot survive a restart: what each machine last listed and drew is kept on the state document, read at boot, and a machine gone from the links lets its rows go.
  4. Away marks: each far row names when its machine was last heard; `Agent` carries the machine and the mark. The screen draws it in step 9 (Agent board, Gardens region).
  5. Separate rules: updating lets reads through and refuses changes; signed out refuses saying sign in; away refuses saying since when. One owner of the rule, read by every forward.
  6. Mail to an away Mac held durably: a restart test across the far outbox, Mac away the whole time.
  7. `Garden` names its machine, chosen at creation and never moved; schema rung; a garden on another machine is created on that machine and Home shows it from its last read, so a far session's `Verb::Start` finds its garden, and `far.rs`'s move checks again there.
  8. Hand-offs across machines: from Home over the link; from a far machine up through the home mail path, held like mail. Two gardens crossing through Home, as the README rules.
- [x] Garden cards show only agents' faces, so a garden's code Tendies don't appear. The Garden board's Scarves lists them, with the code chip, opening their board; Home's card still draws only agents' faces, as the design's card does.
- [ ] `port-rebuild.md` cites "design Q2" for dropping leads; the page has no Q2. `coverage-check.md:151` is what is left. Correct the citation.

Sprites, ruled by Brian 2026-11-02 and landed: Home is blue; slot 6 is indigo; faces wear their scarf's edition, no rings. Left: a phone has no atlas route yet.
