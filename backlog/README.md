# Backlog

[Approved scoped goal and definition of success](success.md)

[Autonomous delivery decisions and delegation rules](decisions.md)

[Decisions taken without Brian from 22 November 2026](decisions-2026-11-23.md): what was chosen over what, why, and what each costs to change.

[Full sweep: delivery constraints, decisions and execution plan](sweep.md)

[A board, not a chat](board-not-chat/README.md): the review of a recording where an agent restated two decisions fifteen times ([`fifteen-asks.html`](board-not-chat/fifteen-asks.html)), and the work that would make a stateful board hold in a conversation's place.
What "hold" means: [board-not-chat/spec.md](board-not-chat/spec.md). The blocks, in lanes: [board-not-chat/plan.md](board-not-chat/plan.md). What was decided, by debate on 25 November: [board-not-chat/rulings.md](board-not-chat/rulings.md).

| Ticket | Type | Status |
| --- | --- | --- |
| [BNC-01 — The test of a board in a chat's place, run on what is built](board-not-chat/issues/01-the-test-run-on-what-is-built.md) | task | ready-for-human |
| [BNC-02 — Needs you shows what a Tendy went ahead on apart from what blocks it](board-not-chat/issues/02-what-a-tendy-went-ahead-on-stands-apart.md) | task | in-review |
| [BNC-03 — A question changes in place, says why, and says what it holds up](board-not-chat/issues/03-a-question-changes-in-place.md) | task | in-review |
| [BNC-04 — A question opens the page that holds its argument](board-not-chat/issues/04-a-question-opens-its-argument.md) | task | in-review |
| [BNC-05 — Words you write on a question reach the Tendy as your typed line](board-not-chat/issues/05-words-on-a-question-are-your-typed-line.md) | task | in-review |
| [BNC-06 — A question past its time tells you again, once](board-not-chat/issues/06-a-question-past-its-time-tells-you-again.md) | task | in-review |
| [BNC-07 — A Tendy says where it stands in one line that replaces the last](board-not-chat/issues/07-a-tendy-says-where-it-stands.md) | task | in-review |
| [BNC-08 — A drawing says who drew it and how long ago, and tells its agent it is shown](board-not-chat/issues/08-a-drawing-says-it-is-shown-and-how-old.md) | task | in-review |
| [BNC-09 — The Builder, the Fixer and the Gardener ask once and keep their standing](board-not-chat/issues/09-the-roles-that-report-ask-once-and-keep-their-standing.md) | task | in-review |
| [BNC-10 — "Say…" on a Tendy's line sends your typed line without opening its transcript](board-not-chat/issues/10-say-on-a-tendys-line-sends-your-typed-line.md) | task | in-review |
| [BNC-11 — The finish line: 45 minutes away, every question answered from the board](board-not-chat/issues/11-the-finish-line.md) | task | ready-for-human |

## Review of 4 December 2026

Simplify in chunks over the whole tree, two refactors chosen by debate, and properties that found and fixed bugs in Safety, the relay, the state store, version order and store keys: [review-2026-12-04/README.md](review-2026-12-04/README.md). The evidence (the architecture candidates, the debate, the verification scout, the two pull requests weighed) is in [review-2026-12-04/evidence](review-2026-12-04/evidence/).

| Ticket | Type | Status |
| --- | --- | --- |
| [REV-01 — Roster reads go through one indexed view a pulse, once measured](review-2026-12-04/issues/01-the-roster-is-read-through-one-view-a-pulse.md) | improvement | needs-triage |
| [REV-02 — One serial queue and keyed single flight for the daemon: Effect or plain TypeScript](review-2026-12-04/issues/02-one-serial-queue-effect-or-plain.md) | question | ready-for-agent |
| [REV-03 — Whether Continue applies is decided once, by the daemon](review-2026-12-04/issues/03-continue-is-decided-once.md) | improvement | needs-triage |
| [REV-04 — The fake garden suggests the closest calls the way the daemon does](review-2026-12-04/issues/04-the-fake-garden-suggests-as-the-daemon-does.md) | bug | ready-for-agent |
| [REV-05 — The fake garden refuses what the daemon refuses: a push without a worktree, and ask, revise and listen by a supervisor](review-2026-12-04/issues/05-the-fake-garden-refuses-what-the-daemon-refuses.md) | bug | ready-for-agent |
| [REV-06 — A plain deny under a reserved word or another shell stays a refusal](review-2026-12-04/issues/06-a-deny-under-a-reserved-word.md) | question | needs-info |
| [REV-07 — What ssh, find's sh -c and parallel's arguments run is judged](review-2026-12-04/issues/07-what-ssh-and-a-shell-line-run.md) | bug | needs-triage |
| [REV-08 — A PR train stays consistent under concurrent edits](review-2026-12-04/issues/08-the-train-under-concurrent-edits.md) | bug | needs-triage |
| [REV-09 — Rollback prints every step it takes, so its last words are true](review-2026-12-04/issues/09-rollback-prints-every-step-it-takes.md) | bug | ready-for-agent |
| [REV-10 — Claude Code refuses the root as a Tendy's folder, as the other programs do](review-2026-12-04/issues/10-claude-codes-folder-is-never-the-root.md) | bug | ready-for-agent |
| [REV-11 — install's remove says what it did when the agent will not stop](review-2026-12-04/issues/11-removing-says-what-it-did.md) | bug | ready-for-agent |
| [REV-12 — The phone asks again when the door says busy](review-2026-12-04/issues/12-the-phone-asks-again-when-busy.md) | feature | needs-triage |
| [REV-13 — Close pull requests #550 and #557, which gardens replaced](review-2026-12-04/issues/13-close-the-pull-requests-gardens-replaced.md) | task | done |
| [REV-14 — Does a forked Tendy reuse its starter's prompt cache](review-2026-12-04/issues/14-does-a-fork-reuse-the-prompt-cache.md) | question | needs-info |
| [REV-15 — A durable write cut short leaves no draft behind](review-2026-12-04/issues/15-a-durable-write-cut-short-leaves-no-draft.md) | bug | needs-triage |
| [REV-16 — Run the window's checks on the Mac for this review's Rust lines](review-2026-12-04/issues/16-run-the-rust-checks-on-the-mac.md) | task | ready-for-human |
| [REV-17 — The relay's stop ends sessions still waiting to claim, and a woken relay counts bytes in flight](review-2026-12-04/issues/17-the-relay-ends-what-stop-leaves.md) | bug | needs-triage |
| [REV-18 — Tests that need a Mac say so instead of failing elsewhere](review-2026-12-04/issues/18-tests-that-only-pass-on-a-mac.md) | task | needs-triage |
| [REV-19 — Model the link's at-most-once calls and the Home move's liveness](review-2026-12-04/issues/19-model-the-link-and-the-home-move.md) | improvement | needs-triage |
| [REV-20 — The link lets go of a wire it lost, and a served call that throws answers](review-2026-12-04/issues/20-the-link-lets-a-lost-wire-go.md) | bug | needs-triage |
| [REV-21 — TypeScript and Rust order versions the same way](review-2026-12-04/issues/21-one-version-order-on-both-sides.md) | bug | needs-triage |
| [REV-22 — Properties for the pure helpers that today have only examples](review-2026-12-04/issues/22-properties-for-the-pure-helpers.md) | improvement | needs-triage |
| [REV-23 — The shell's updater holds one phase, not three flags](review-2026-12-04/issues/23-the-updater-holds-one-phase.md) | improvement | needs-triage |

## Parked until the first install is tested — 27 November 2026

The order these are built in from 28 November, with what waits for Brian and what is left out: [night-2026-11-28.md](night-2026-11-28.md) (FD-R48 to FD-R61); the questions for him, each with the lean taken: [night-2026-11-28-questions.md](night-2026-11-28-questions.md).

Brian asked for the bare minimum so testing can start (FD-R38 to FD-R40 in [decisions-2026-11-23.md](decisions-2026-11-23.md)). Only the frame's top and foot fix and PLUG-01 stayed in front of the install. Everything below was planned or picked that day and is parked, not dropped; why and what gates it: [after-first-install/spec.md](after-first-install/spec.md).

**First, once the install has tested green: [UPK-496 — Upkeep is set up in Gardens and tested](upkeep/issues/496-upkeep-set-up-in-gardens.md).** Brian: "It will be the Gardener of the garden running on this repo, on this mac. The other top garden will be on Theo, on the devbox. Reporting should work cross machine, just like before gardens and all these tickets should be on upkeeps' backlog to implement." Every ticket below carries `Project: upkeep` and is Upkeep's to build, in this order.

**Next after Upkeep: [AFTER-260 — A Backyard garden keeps gardens for later, and any garden can be moved into another](after-first-install/issues/260-a-backyard-garden-keeps-gardens-for-later.md).** Brian, 3 Dec: "first priority after upkeep".

The render layer, slices 4 to 11. The plan: [render-layer/spec.md](render-layer/spec.md). Slices 0 to 3 are joined.

| Ticket | Type | Status |
| --- | --- | --- |
| [RENDER-04 — Test gardens carry a description, and `shipped/` holds the frame](render-layer/issues/04-fixtures-carry-descriptions.md) | task | in-review |
| [RENDER-05 — Health, the archive, Start a Tendy and Settings are shipped descriptions](render-layer/issues/05-shipped-screens.md) | task | in-review |
| [RENDER-06 — The Outlet only places: the old garden layout code is deleted](render-layer/issues/06-the-outlet-only-places.md) | task | ready-for-agent |
| [RENDER-07 — Folders say what they are, and the gate's carried list is empty](render-layer/issues/07-names-and-pass-throughs.md) | task | ready-for-agent |
| [RENDER-08 — Dialogs and whole-page states are shipped descriptions](render-layer/issues/08-dialogs-and-whole-page-states.md) | task | needs-triage |
| [RENDER-09 — Keys move between stops that parts register, with no DOM query](render-layer/issues/09-keys-move-between-stops.md) | task | needs-triage |
| [RENDER-10 — The overlay window and the phone's pairing screens are shipped descriptions](render-layer/issues/10-overlay-and-phone-pairing.md) | task | needs-triage |
| [RENDER-11 — Home is the root garden inside the app, resolved once](render-layer/issues/11-home-is-the-root-garden-in-the-app.md) | task | needs-triage |

Safety and Databases gaps. What the old app had and the new lacks: [safety-databases/gaps.md](safety-databases/gaps.md).

| Ticket | Type | Status |
| --- | --- | --- |
| [SAFE-01 — A Safety outage shows in Health](safety-databases/issues/01-an-outage-shows-in-health.md) | task | in-review |
| [SAFE-02 — Safety rules are rows that add up](safety-databases/issues/02-safety-rules-as-rows-that-add-up.md) | task | in-review |
| [SAFE-03 — Home lists the calls Safety refused](safety-databases/issues/03-the-list-of-refused-calls.md) | task | done |
| [SAFE-04 — The list of refused calls is empty after a daemon restart, and once missed a refusal](safety-databases/issues/04-refused-calls-survive-a-restart.md) | bug | in-review |
| [SAFE-05 — Keep on a held database stops its idle take-back](safety-databases/issues/05-keep-on-a-held-database.md) | task | in-review |
| [SAFE-06 — The Databases region says how many it holds; disk and memory need new reads](safety-databases/issues/06-databases-figures.md) | task | in-review |
| [SAFE-07 — The Databases recipe is set in fields, not a box of JSON](safety-databases/issues/07-the-databases-recipe-as-fields.md) | task | needs-triage |
| [SAFE-08 — A role finds its program on any machine it runs on, the Safety reviewer included](safety-databases/issues/08-a-role-finds-its-program-on-any-machine.md) | bug | done |

Sharing toolkits as plugins, all six rulings answered (FD-R35): [toolkit-plugins/plan.md](toolkit-plugins/plan.md).

| Ticket | Type | Status |
| --- | --- | --- |
| [PLUG-01 — Your folder refuses the one broken toolkit, not all of them](toolkit-plugins/issues/01-a-folder-refuses-one-toolkit.md) | task | done |
| [PLUG-02 — The SDK has an ordered interface number a toolkit can name](toolkit-plugins/issues/02-an-ordered-sdk-interface-number.md) | task | in-review |
| [PLUG-03 — An id that arrives twice refuses the newcomer, naming both](toolkit-plugins/issues/03-an-id-that-arrives-twice.md) | task | in-review |
| [PLUG-04 — `saving.where` and Settings say where each toolkit came from and whether it still matches](toolkit-plugins/issues/04-where-a-toolkit-came-from.md) | task | in-review |
| [PLUG-05 — A plugin has a manifest, and your folder a lock file](toolkit-plugins/issues/05-the-manifest-and-the-lock.md) | task | in-review |
| [PLUG-06 — Install a plugin from a git address, on your press](toolkit-plugins/issues/06-install-a-plugin.md) | task | in-review |
| [PLUG-07 — Update and remove a plugin](toolkit-plugins/issues/07-update-and-remove-a-plugin.md) | task | in-review |
| [PLUG-08 — Saving a way of working can end by writing its `plugin.json`](toolkit-plugins/issues/08-publish-a-plugin.md) | task | needs-triage |
| [PLUG-09 — A change to the shape of the toolkit interface forces a raise of its number](toolkit-plugins/issues/09-interface-number-follows-shapes.md) | task | needs-triage |
| [PLUG-10 — An update of a plugin checks, after the press, what its new code defines](toolkit-plugins/issues/10-an-update-checks-ids-after-the-press.md) | task | in-review |

What is left of the frame.

| Ticket | Type | Status |
| --- | --- | --- |
| [FRAME-10 — The sidebar's tree leaves a larger gap between Home and the first garden](kit-frame/issues/10-the-sidebar-tree-gap.md) | task | in-review |
| [FRAME-11 — The frame names Jump once](kit-frame/issues/11-jump-named-once-in-the-frame.md) | task | in-review |
| [FRAME-12 — The Theme press in the phone's sheet is offered and refused](kit-frame/issues/12-the-theme-press-in-the-phones-sheet.md) | task | in-review |
| [FRAME-13 — A kanban by workflow steps, as a kit part beside the kanban by state](kit-frame/issues/13-a-kanban-by-workflow-steps.md) | task | needs-triage |
| [FRAME-14 — A Fixer's garden has no Open terminal press](kit-frame/issues/14-a-fixers-garden-has-no-open-terminal-press.md) | task | in-review |
| [FRAME-15 — A narrow pane's presses wrap onto a row above its tabs](kit-frame/issues/15-a-narrow-panes-presses-wrap-above-its-tabs.md) | task | in-review |
| [FRAME-16 — The foot on a phone takes three rows](kit-frame/issues/16-the-phones-foot-is-three-rows-tall.md) | task | in-review |
| [FRAME-17 — A garden opens on its board with the talk beside it](kit-frame/issues/17-a-garden-opens-on-its-board-with-the-talk-beside-it.md) | task | done |
| [FRAME-18 — The Start sheet's "Runs on" value is cut](kit-frame/issues/18-the-start-sheets-runs-on-value-is-cut.md) | bug | in-review |
| [FRAME-19 — The talk panel's composer is clipped at the panel's bottom at times](kit-frame/issues/19-the-talk-panels-composer-is-clipped.md) | bug | in-review |
| [FRAME-20 — Two things that wait on the person sit only behind Details](kit-frame/issues/20-what-waits-on-the-person-behind-details.md) | task | in-review |
| [FRAME-21 — A lead's garden starts with a canvas its Tendy can fill](kit-frame/issues/21-a-leads-garden-starts-with-a-canvas.md) | task | in-review |
| [FRAME-22 — The conversation beside the board stops following new words after a scroll](kit-frame/issues/22-the-conversation-beside-the-board-follows-new-words.md) | bug | in-review |
| [FRAME-23 — The board and the conversation read as two apps side by side](kit-frame/issues/23-the-board-and-the-talk-read-as-one-surface.md) | task | in-review |
| [FRAME-24 — What a Tendy draws does not feel in place](kit-frame/issues/24-a-drawing-sits-in-place.md) | task | in-review |
| [FRAME-25 — The garden's head takes a third of the page](kit-frame/issues/25-the-gardens-head-takes-a-third-of-the-page.md) | task | in-review |
| [FRAME-26 — The garden's presses are spread over five places, and Say… repeats the composer](kit-frame/issues/26-the-gardens-presses-in-one-place.md) | task | in-review |
| [FRAME-27 — Comment sits in a strip above the board, far from what it comments on](kit-frame/issues/27-comment-on-a-drawing-sits-in-its-region.md) | task | in-review |
| [FRAME-28 — The foot is too big, and its presses may belong inside the board](kit-frame/issues/28-the-foot-is-too-big.md) | task | in-review |
| [FRAME-29 — On a narrow pane, the pane's presses take a row of their own under the tabs](kit-frame/issues/29-a-narrow-panes-presses-move-into-more.md) | task | in-review |
| [FRAME-30 — Dragging a tab does not split a pane or open a window](kit-frame/issues/30-dragging-a-tab-splits-or-opens-a-window.md) | feature | in-review |
| [FRAME-31 — Nothing but its outline points at a drawing you have not seen](kit-frame/issues/31-tend-takes-you-to-what-you-have-not-seen.md) | feature | needs-info |

What follows the install.

| Ticket | Type | Status |
| --- | --- | --- |
| [AFTER-01 — A build for a real phone, signed with your Apple team](after-first-install/issues/01-a-build-for-a-real-phone.md) | task | ready-for-human |
| [AFTER-02 — The acceptance test: his real pull requests, projects and tickets loaded into Tendies](after-first-install/issues/02-the-acceptance-test-with-real-pull-requests.md) | task | needs-info |
| [AFTER-03 — The Tendy he plans with forks its own session into one builder per ticket](after-first-install/issues/03-the-planner-forks-one-builder-per-ticket.md) | task | done |
| [AFTER-04 — A fresh review of everything that went to main for the first install](after-first-install/issues/04-a-review-of-the-whole-join.md) | task | needs-triage |
| [AFTER-05 — Remove the worktrees and branches this push left behind](after-first-install/issues/05-worktrees-and-parked-branches.md) | task | ready-for-agent |
| [AFTER-06 — A setting kept in an older shape is read in one declared place](after-first-install/issues/06-a-setting-kept-in-an-older-shape.md) | task | done |
| [AFTER-07 — A setting written to a Home on another machine reads back at once on this one](after-first-install/issues/07-a-setting-written-across-machines-reads-back-at-once.md) | bug | done |
| [AFTER-08 — First run asks about programs again in every new window until one is added](after-first-install/issues/08-first-run-asks-again-in-a-new-window.md) | task | done |
| [AFTER-09 — The board names every fault of a call at once](after-first-install/issues/09-the-board-names-every-fault-of-a-call-at-once.md) | task | in-review |
| [AFTER-10 — On the phone, a page a Tendy drew reads "This is done on the Mac."](after-first-install/issues/10-the-phone-reads-a-tendys-page.md) | bug | done |
| [AFTER-11 — The phone's pairing words send the person to a place Settings no longer has](after-first-install/issues/11-the-phones-pairing-words-name-settings-as-it-is.md) | bug | done |
| [AFTER-12 — The composer names the model as the Start sheet does](after-first-install/issues/12-the-composer-names-the-model-as-the-start-sheet-does.md) | bug | needs-triage |
| [AFTER-13 — The ask toast sits over the composer's context line](after-first-install/issues/13-the-ask-toast-sits-over-the-composers-context-line.md) | bug | needs-triage |
| [AFTER-14 — A link Tend will not open is drawn as plain text](after-first-install/issues/14-a-link-tend-will-not-open-is-plain-text.md) | bug | done |
| [AFTER-15 — The phone's Settings choices have room for a thumb](after-first-install/issues/15-the-phones-settings-choices-have-room-for-a-thumb.md) | bug | done |
| [AFTER-16 — Settings reopens on the tab you left](after-first-install/issues/16-settings-reopens-on-the-tab-you-left.md) | improvement | done |
| [AFTER-17 — Every refused setting names the setting by its title](after-first-install/issues/17-every-refused-setting-names-the-setting-by-its-title.md) | bug | done |
| [AFTER-18 — A "Say…" field keeps its words when its card changes column](after-first-install/issues/18-a-say-field-keeps-its-words-when-its-card-changes-column.md) | bug | done |
| [AFTER-19 — A program that cannot start is named without its whole path](after-first-install/issues/19-a-program-that-cannot-start-is-named-without-its-whole-path.md) | bug | needs-triage |
| [AFTER-20 — Ending a Tendy answers its name](after-first-install/issues/20-ending-a-tendy-answers-its-name.md) | improvement | needs-triage |
| [AFTER-21 — An Accounts map may have a space in its name](after-first-install/issues/21-an-accounts-map-may-have-a-space-in-its-name.md) | improvement | done |
| [AFTER-22 — Start a Tendy offers the roles of your folder](after-first-install/issues/22-start-a-tendy-offers-the-roles-of-your-folder.md) | improvement | done |
| [AFTER-23 — A Tendy's head says where it grows](after-first-install/issues/23-a-tendys-head-says-where-it-grows.md) | bug | needs-triage |
| [AFTER-24 — A Tendy named with an everyday word is not linked in every sentence](after-first-install/issues/24-a-tendy-named-with-an-everyday-word-is-not-linked-in-every-sentence.md) | bug | needs-triage |
| [AFTER-25 — The archive's More press has a word](after-first-install/issues/25-the-archives-more-press-has-a-word.md) | bug | done |
| [AFTER-26 — A line typed to a Tendy is never lost without a word](after-first-install/issues/26-a-line-typed-to-a-tendy-is-never-lost-without-a-word.md) | bug | done |
| [AFTER-27 — The plugin sheet closes on Escape and gives focus back](after-first-install/issues/27-the-plugin-sheet-closes-on-escape-and-gives-focus-back.md) | bug | done |
| [AFTER-28 — Every control in Settings has room for a thumb](after-first-install/issues/28-every-control-in-settings-has-room-for-a-thumb.md) | improvement | done |
| [AFTER-29 — A board's head line is not covered by the bar above it](after-first-install/issues/29-a-boards-head-line-is-not-covered-by-the-bar-above-it.md) | bug | needs-triage |
| [AFTER-30 — First run is hosted by Tendy](after-first-install/issues/30-first-run-is-hosted-by-tendy.md) | feature | needs-info |
| [AFTER-31 — A card's age counts from when its Tendy last acted](after-first-install/issues/31-a-cards-age-counts-from-when-its-tendy-last-acted.md) | bug | done |
| [AFTER-32 — An ask shows once in a garden](after-first-install/issues/32-an-ask-shows-once-in-a-garden.md) | bug | done |
| [AFTER-33 — What the old garden layout showed and no description does](after-first-install/issues/33-what-the-old-garden-layout-showed-and-no-description-does.md) | improvement | needs-triage |
| [AFTER-34 — A sent line never comes back as a draft, and a long unbroken line never pushes Send off the edge](after-first-install/issues/34-a-sent-line-never-comes-back-as-a-draft.md) | bug | in-review |
| [AFTER-35 — The sidebar never says a machine is in reach while Tend itself is unreachable](after-first-install/issues/35-the-sidebar-never-says-in-reach-while-tend-is-unreachable.md) | bug | done |
| [AFTER-36 — Start over acts at once and nothing brings the conversation back](after-first-install/issues/36-start-over-has-no-way-back.md) | improvement | done |
| [AFTER-37 — A page a Tendy drew shows as an empty place on the phone](after-first-install/issues/37-every-page-a-tendy-drew-crosses-to-the-phone.md) | feature | done |
| [AFTER-38 — A Fixer says each step twice, on the pull request and as its standing](after-first-install/issues/38-a-fixers-standing-comes-from-the-step-it-reports.md) | task | done |
| [AFTER-39 — An ask that names a page cannot take you to that page](after-first-install/issues/39-an-asks-page-opens-on-the-canvas.md) | feature | done |
| [AFTER-40 — A Gardener's program stands in an empty folder and cannot read its garden's code](after-first-install/issues/40-what-a-gardener-stands-in.md) | task | done |
| [AFTER-41 — The app has nowhere to keep a small fact that follows the person across devices](after-first-install/issues/41-the-daemon-keeps-small-facts-under-a-key.md) | feature | done |
| [AFTER-42 — The repository picker offers Tendies' worktrees as repositories](after-first-install/issues/42-the-repository-picker-offers-tendies-worktrees.md) | bug | done |
| [AFTER-43 — After Archive the pane shows whichever tab was beside the garden's](after-first-install/issues/43-after-archive-the-pane-shows-the-next-tab.md) | bug | done |
| [AFTER-44 — A refused rename leaves an empty field where the garden's name was](after-first-install/issues/44-a-refused-rename-leaves-an-empty-field.md) | bug | done |
| [AFTER-45 — The repository picker's heading names the garden where it should name the machine](after-first-install/issues/45-the-repository-pickers-heading-names-the-garden-as-a-machine.md) | bug | done |
| [AFTER-46 — A role says what is special about it, and nothing reads its place in a list](after-first-install/issues/46-a-role-says-what-is-special-about-it.md) | task | done |
| [AFTER-47 — A message sent to a Tendy after it called garden.fork waits until the fork is launched](after-first-install/issues/47-a-message-sent-after-the-fork-call-waits-for-the-fork.md) | bug | done |
| [AFTER-48 — A card that does not serve the map's model is refused in words that say so, not as the fence's refusal](after-first-install/issues/48-a-card-that-does-not-serve-the-maps-model-is-not-the-fences-refusal.md) | bug | done |
| [AFTER-49 — A model picked in the Models map applies when it is picked](after-first-install/issues/49-a-model-picked-in-the-models-map-applies-when-picked.md) | bug | done |
| [AFTER-50 — An Accounts card moved to another program drops the models it served](after-first-install/issues/50-an-accounts-card-moved-to-another-program-drops-the-models-it-served.md) | bug | done |
| [AFTER-51 — A fork that waits for its starter's turn says so where the person looks](after-first-install/issues/51-a-fork-that-waits-says-so-where-the-person-looks.md) | task | done |
| [AFTER-52 — A Tendy whose role is not listed is named in words, not by the role's id](after-first-install/issues/52-a-tendy-whose-role-is-not-listed-is-named-in-words.md) | bug | done |
| [AFTER-53 — An ask's tool row in the conversation reads as words, not as raw input](after-first-install/issues/53-an-asks-tool-row-in-the-conversation-reads-as-words.md) | bug | in-review |
| [AFTER-54 — A long message turned into a file is named in words, not by a file name with an id](after-first-install/issues/54-a-long-message-turned-into-a-file-is-named-in-words.md) | bug | ready-for-agent |
| [AFTER-55 — Archive lists what was archived, and archiving says so every time](after-first-install/issues/55-archive-lists-what-was-archived-and-says-so-every-time.md) | bug | ready-for-agent |
| [AFTER-56 — A card in the garden's own canvas is headed by a name, not by the page's id](after-first-install/issues/56-a-card-in-the-gardens-own-canvas-is-headed-by-a-name.md) | task | done |
| [AFTER-57 — A listener whose next look is overdue looks at once, without a negative timer](after-first-install/issues/57-a-listener-whose-next-look-is-overdue-looks-at-once.md) | bug | done |
| [AFTER-58 — A message held for a fork says so on the page, and offers no steer](after-first-install/issues/58-a-message-held-for-a-fork-says-so-on-the-page.md) | bug | done |
| [AFTER-59 — The theme changes in every window at once, and a reload reopens the garden in view](after-first-install/issues/59-the-theme-changes-in-every-window-at-once.md) | bug | ready-for-agent |
| [AFTER-60 — The sidebar's waits-on-you dot shows as soon as the ask opens](after-first-install/issues/60-the-sidebars-waits-dot-shows-when-the-ask-opens.md) | bug | done |
| [AFTER-61 — What the looks by eye check runs as a test of real boxes](after-first-install/issues/61-the-looks-by-eye-run-as-a-test-of-boxes.md) | task | done |
| [AFTER-62 — On a phone, a drawing counts as seen at the zoom the garden opens at](after-first-install/issues/62-on-a-phone-a-drawing-can-be-seen-at-the-zoom-the-garden-opens-at.md) | bug | done |
| [AFTER-63 — An ask is headed by the Tendy that asks, not by its program](after-first-install/issues/63-an-ask-is-headed-by-its-tendy-not-by-the-program.md) | bug | done |
| [AFTER-64 — The fold press's tooltip names Esc whenever Esc folds](after-first-install/issues/64-the-fold-tooltip-names-esc-whenever-esc-folds.md) | bug | in-review |
| [AFTER-65 — A refusal says to tick a model only when the card's program lists it](after-first-install/issues/65-a-refusal-says-tick-only-when-the-cards-program-lists-the-model.md) | bug | done |
| [AFTER-66 — A Tendy on a linked machine is not called "not loaded" for a role that machine has](after-first-install/issues/66-a-tendy-on-a-linked-machine-is-not-called-not-loaded-for-a-role-that-machine-has.md) | bug | done |
| [AFTER-67 — A words page can be read to its end, and its text copied](after-first-install/issues/67-a-words-page-can-be-read-to-its-end-and-its-text-copied.md) | bug | done |
| [AFTER-68 — The name in the head strip says how it is renamed](after-first-install/issues/68-the-name-in-the-head-strip-says-how-it-is-renamed.md) | bug | done |
| [AFTER-69 — Three small looks: the folder picker's path twice, the zoom presses' steps, the comment field's focus ring](after-first-install/issues/69-three-small-looks-the-folder-pickers-path-the-zoom-steps-the-focus-ring.md) | bug | done |
| [AFTER-70 — A window left open across an install says to reload, not which part is missing](after-first-install/issues/70-a-window-left-open-across-an-install-says-to-reload.md) | bug | in-review |
| [AFTER-71 — The rename field in the head strip shows where the focus is](after-first-install/issues/71-the-rename-field-shows-where-the-focus-is.md) | bug | done |
| [AFTER-72 — Every kit field shows where the focus is](after-first-install/issues/72-every-kit-field-shows-where-the-focus-is.md) | bug | done |
| [AFTER-73 — Four small things left on a comment at a spot](after-first-install/issues/73-four-small-things-left-on-a-comment-at-a-spot.md) | bug | done |
| [AFTER-74 — A role only a linked machine has finds where it works](after-first-install/issues/74-a-role-only-a-linked-machine-has-finds-where-it-works.md) | bug | done |
| [AFTER-75 — What the fourth look by eye left](after-first-install/issues/75-what-the-fourth-look-by-eye-left.md) | bug | done |
| [AFTER-76 — A borderless field in a box of its own shows where the focus is](after-first-install/issues/76-a-borderless-field-in-a-box-shows-where-the-focus-is.md) | bug | in-review |
| [AFTER-77 — A page is never named by its id, while it loads or where it did not cross](after-first-install/issues/77-a-page-is-never-named-by-its-id.md) | bug | ready-for-agent |
| [AFTER-78 — After Stop, a program that is still working reads Idle](after-first-install/issues/78-after-stop-a-program-still-working-reads-idle.md) | bug | in-review |
| [AFTER-79 — What the first look at the installed canvas found](after-first-install/issues/79-what-the-first-look-at-the-installed-canvas-found.md) | bug | in-review |
| [AFTER-80 — A proposed card shows what it will hold, and its Tendy goes on when it is kept](after-first-install/issues/80-a-proposed-card-shows-what-it-will-hold.md) | feature | in-review |
| [AFTER-81 — No test takes longer than 2 seconds](after-first-install/issues/81-no-test-takes-longer-than-two-seconds.md) | task | in-review |
| [AFTER-82 — A garden has a lifetime: a project's garden goes when the project is finished, on his word, and a stable one stays](after-first-install/issues/82-a-garden-has-a-lifetime.md) | feature | needs-triage |
| [AFTER-83 — A new Tendy's garden opens in a new tab, and ⌘N and ⌘T act while typing](after-first-install/issues/83-a-new-tendys-garden-opens-in-a-new-tab.md) | feature | in-review |
| [AFTER-84 — A machine on another build says so on its line, and an older window's sentence carries a Restart press](after-first-install/issues/84-a-machine-on-another-build-says-so-and-an-older-window-can-be-restarted.md) | feature | in-review |
| [AFTER-85 — The phone says "the computer", never "the Mac"](after-first-install/issues/85-the-phone-says-the-computer-never-the-mac.md) | bug | done |
| [AFTER-86 — Home's row for an ask carries Show, and Home's own pages get the same press](after-first-install/issues/86-homes-row-for-an-ask-carries-show.md) | feature | needs-triage |
| [AFTER-87 — The seal bed's row for a comment's spot line fails one run in three](after-first-install/issues/87-the-seal-beds-row-for-a-comments-spot-line-fails-one-run-in-three.md) | bug | done |
| [AFTER-88 — The linked-pair tests run on a fake pipe and the fake world, with no real-time pace](after-first-install/issues/88-the-linked-pair-tests-run-on-a-fake-pipe-and-the-fake-world.md) | chore | needs-triage |
| [AFTER-89 — The seal bed says what it was waiting on, and two of its one-off failures are found](after-first-install/issues/89-the-seal-bed-says-what-it-was-waiting-on-and-two-of-its-failures-are-found.md) | bug | in-review |
| [AFTER-90 — Tendy's place and the map's width are measured once and never again](after-first-install/issues/90-tendys-place-and-the-maps-width-are-measured-once.md) | bug | needs-triage |
| [AFTER-91 — What a Tendy reads about Tend: first words, a glossary tool, tools that explain themselves, fewer skills](after-first-install/issues/91-what-a-tendy-reads-about-tend.md) | feature | in-review |
| [AFTER-92 — A Tendy names the program, model and effort of a Tendy it starts](after-first-install/issues/92-a-tendy-names-what-a-tendy-it-starts-runs-on.md) | feature | needs-triage |
| [AFTER-93 — A Gardener sets up a garden with tools: its repository, its Automations, the toolkits its roles carry](after-first-install/issues/93-a-gardener-sets-up-a-garden-with-tools.md) | feature | needs-triage |
| [AFTER-94 — Tend's documentation is written for agents first, drawn from the texts a Tendy reads](after-first-install/issues/94-tends-documentation-is-written-for-agents-first.md) | feature | needs-triage |
| [AFTER-95 — A model picked in the route picker is not kept until an effort is picked too, and nothing says so](after-first-install/issues/95-a-model-picked-without-an-effort-is-not-kept.md) | bug | needs-triage |
| [AFTER-96 — Home's Tendy is named "Tendy", so the word for every agent is drawn as its name](after-first-install/issues/96-homes-tendy-is-named-by-the-word-for-every-agent.md) | bug | needs-triage |
| [AFTER-97 — A Tendy on Claude Code reads the person's whole own set-up: their instructions, skills, agent types and hooks](after-first-install/issues/97-what-a-tendy-on-claude-code-loads-from-the-persons-own-folder.md) | decision | needs-triage |
| [AFTER-98 — Ending a Tendy strands work it never committed, and nothing says so](after-first-install/issues/98-ending-a-tendy-strands-work-it-never-committed.md) | bug | needs-triage |
| [AFTER-99 — A program is shown by its own name, never with its machine in it](after-first-install/issues/99-a-program-is-shown-by-its-own-name-never-with-its-machine-in-it.md) | improvement | done |
| [AFTER-100 — The composer shows the model it runs, and its focused frame is soft](after-first-install/issues/100-the-composer-shows-the-model-it-runs.md) | improvement | done |
| [AFTER-101 — Fallbacks can be set up without being told how](after-first-install/issues/101-fallbacks-can-be-set-up-without-being-told-how.md) | improvement | done |
| [AFTER-102 — Small faults seen while setting up fallbacks on 0.1.22](after-first-install/issues/102-small-faults-seen-while-setting-up-fallbacks.md) | bug | needs-triage |
| [AFTER-103 — Any Tendy can manage tickets, whatever tool holds them](after-first-install/issues/103-any-tendy-can-manage-tickets-whatever-tool-holds-them.md) | improvement | needs-triage |
| [AFTER-104 — A thing that can be done is one tool, called by the page and by an agent](after-first-install/issues/104-a-tendy-starts-a-tendy-with-everything-the-start-form-can-set.md) | improvement | in-review |
| [AFTER-105 — Home moves to another machine by the person's press](after-first-install/issues/105-home-moves-to-another-machine-by-the-persons-press.md) | improvement | done |
| [AFTER-106 — A Reviewers garden that posts by itself and holds only what it cannot stand behind](after-first-install/issues/106-a-reviewers-garden-that-posts-by-itself-and-holds-only-what-it-cannot-stand-behind.md) | feature | in-review |
| [AFTER-107 — A live board of columns that any garden can use](after-first-install/issues/107-a-live-board-of-columns-that-any-garden-can-use.md) | feature | done |
| [AFTER-108 — Back and forward arrows on every pane, always](after-first-install/issues/108-back-and-forward-arrows-on-every-pane-always.md) | bug | done |
| [AFTER-109 — An agent sets up an MCP server, on the person's yes](after-first-install/issues/109-an-agent-sets-up-an-mcp-server-on-the-persons-yes.md) | feature | needs-triage |
| [AFTER-110 — Signing an account in from Settings](after-first-install/issues/110-signing-an-account-in-from-settings.md) | bug | done |
| [AFTER-111 — A credentials module like the one before Gardens](after-first-install/issues/111-a-credentials-module-like-the-one-before-gardens.md) | feature | needs-triage |
| [AFTER-112 — The title bar and stoplights sit inside the window again](after-first-install/issues/112-the-title-bar-and-stoplights-sit-inside-the-window-again.md) | bug | in-review |
| [AFTER-113 — Motion across the app, by one rule](after-first-install/issues/113-motion-across-the-app-by-one-rule.md) | improvement | in-review |
| [AFTER-114 — A Builder refuses the line its lead carries from the person](after-first-install/issues/114-a-builder-refuses-the-line-its-lead-carries-from-the-person.md) | bug | done |
| [AFTER-115 — The trial bed has no GitHub, so a Builder's ending cannot be measured](after-first-install/issues/115-the-trial-bed-has-no-github-so-a-builders-ending-cannot-be-measured.md) | improvement | needs-triage |
| [AFTER-116 — The person's own Claude Code setup reaches every Tendy](after-first-install/issues/116-the-persons-own-claude-code-setup-reaches-every-tendy.md) | bug | needs-triage |
| [AFTER-117 — The chat fills an empty board, and a reveal makes room for what it shows](after-first-install/issues/117-the-chat-fills-an-empty-board-and-a-reveal-makes-room.md) | feature | needs-triage |
| [AFTER-118 — Two programs serving one model name read alike on a Fallbacks map](after-first-install/issues/118-two-programs-serving-one-model-name-read-alike-on-a-fallbacks-map.md) | bug | needs-triage |
| [AFTER-119 — An account card's line says when its model is refused or its account is spent](after-first-install/issues/119-an-account-cards-line-says-when-its-model-is-refused-or-its-account-is-spent.md) | bug | needs-triage |
| [AFTER-120 — A card says where a security block moves it, by the rule routing follows](after-first-install/issues/120-a-card-says-where-a-security-block-moves-it-by-the-rule-routing-follows.md) | feature | needs-triage |
| [AFTER-121 — A design reviewer walks the kit, by eye and by measure](after-first-install/issues/121-a-design-reviewer-walks-the-kit-by-eye-and-by-measure.md) | bug | done |
| [AFTER-122 — The sidebar turns light in the light theme](after-first-install/issues/122-the-sidebar-turns-light-in-the-light-theme.md) | improvement | in-review |
| [AFTER-123 — A Tendy's work folder is Tend's: given at its start and gone when it ends](after-first-install/issues/123-a-tendys-work-folder-is-tends-given-at-its-start-and-gone-when-it-ends.md) | improvement | needs-triage |
| [AFTER-124 — The phone's own back gesture walks the trail](after-first-install/issues/124-the-phones-own-back-gesture-walks-the-trail.md) | improvement | needs-triage |
| [AFTER-125 — The old app's leftovers on the work machine are deleted once the pull requests are ported](after-first-install/issues/125-the-old-apps-leftovers-on-the-work-machine-are-deleted-once-the-pull-requests-are-ported.md) | chore | needs-triage |
| [AFTER-126 — Fixers and Reviewers hold the pull-request tools nobody holds](after-first-install/issues/126-fixers-and-reviewers-hold-the-pull-request-tools-nobody-holds.md) | improvement | done |
| [AFTER-127 — A long model name fits the composer's press on a phone](after-first-install/issues/127-a-long-model-name-fits-the-composers-press-on-a-phone.md) | bug | needs-triage |
| [AFTER-128 — The delete press on a fallbacks map says what it deletes on a phone](after-first-install/issues/128-the-delete-press-on-a-fallbacks-map-says-what-it-deletes-on-a-phone.md) | bug | needs-triage |
| [AFTER-129 — What the review of the roles' pull-request tools left](after-first-install/issues/129-what-the-review-of-the-roles-pull-request-tools-left.md) | improvement | needs-triage |
| [AFTER-130 — What the third review of Home's move left](after-first-install/issues/130-what-the-third-review-of-homes-move-left.md) | improvement | needs-triage |
| [AFTER-131 — The person picks the name of Home's Tendy from a list of plant names](after-first-install/issues/131-the-person-picks-the-name-of-homes-tendy-from-a-list-of-plant-names.md) | improvement | needs-triage |
| [AFTER-132 — A pull request the merge queue dropped for a flaky check goes back in, and the flake gets one ticket](after-first-install/issues/132-a-pull-request-the-merge-queue-dropped-for-a-flaky-check-goes-back-in-and-the-flake-gets-one-ticket.md) | feature | needs-triage |
| [AFTER-133 — What the look at 0.1.23 in the real app found](after-first-install/issues/133-what-the-look-at-0-1-23-in-the-real-app-found.md) | bug | needs-triage |
| [AFTER-134 — Open the sign-in page goes to the person's browser](after-first-install/issues/134-open-the-sign-in-page-goes-to-the-persons-browser.md) | bug | done |
| [AFTER-135 — Answered asks have their own place on the board](after-first-install/issues/135-answered-asks-have-their-own-place-on-the-board.md) | feature | done |
| [AFTER-136 — An oversized page is refused with what to drop](after-first-install/issues/136-an-oversized-page-is-refused-with-what-to-drop.md) | bug | done |
| [AFTER-137 — What agents read about asks and pages, after the page judgment](after-first-install/issues/137-what-agents-read-about-asks-and-pages-after-the-page-judgment.md) | feature | needs-triage |
| [AFTER-138 — A comment on an ask's page shows that ask's presses](after-first-install/issues/138-a-comment-on-an-asks-page-shows-that-asks-presses.md) | feature | needs-triage |
| [AFTER-139 — The person takes a pull request off a Tendy's watch himself](after-first-install/issues/139-the-person-takes-a-pull-request-off-a-tendys-watch-himself.md) | feature | needs-triage |
| [AFTER-140 — An answer does not wake a Tendy that works on an assumption](after-first-install/issues/140-an-answer-does-not-wake-a-tendy-that-works-on-an-assumption.md) | feature | needs-triage |
| [AFTER-141 — A page changed since he last saw it is marked](after-first-install/issues/141-a-page-changed-since-he-last-saw-it-is-marked.md) | feature | needs-triage |
| [AFTER-142 — Who joins the results when a Tendy sent out several helpers](after-first-install/issues/142-who-joins-the-results-when-a-tendy-sent-out-several-helpers.md) | feature | needs-triage |
| [AFTER-143 — An agent calls for his attention when what he asked for is there to see](after-first-install/issues/143-an-agent-calls-for-his-attention-when-what-he-asked-for-is-there-to-see.md) | feature | needs-triage |
| [AFTER-144 — A rename test in the compose suite fails once in a while](after-first-install/issues/144-a-rename-test-in-the-compose-suite-fails-once-in-a-while.md) | bug | needs-triage |
| [AFTER-145 — What the Answered part leaves](after-first-install/issues/145-what-the-answered-part-leaves.md) | feature | needs-triage |
| [AFTER-146 — Three tests of the client over real HTTP fail once beside another suite](after-first-install/issues/146-three-tests-of-the-client-over-real-http-fail-once-beside-another-suite.md) | bug | done |
| [AFTER-147 — The real-webview bed proves the app marks a phone and a sample stays in its box](after-first-install/issues/147-the-real-webview-bed-proves-the-app-marks-a-phone-and-a-sample-stays-in-its-box.md) | task | needs-triage |
| [AFTER-148 — What the kit samples leave](after-first-install/issues/148-what-the-kit-samples-leave.md) | task | needs-triage |
| [AFTER-149 — What the small-fixes batch leaves](after-first-install/issues/149-what-the-small-fixes-batch-leaves.md) | task | needs-triage |
| [AFTER-150 — Safety counts an option picked on an ask as the person's word](after-first-install/issues/150-safety-counts-an-option-picked-on-an-ask-as-the-persons-word.md) | bug | done |
| [AFTER-151 — What the touch-sizes batch leaves](after-first-install/issues/151-what-the-touch-sizes-batch-leaves.md) | task | needs-triage |
| [AFTER-152 — A Safety ask reads in plain words, and one yes covers the calls it was for](after-first-install/issues/152-a-safety-ask-reads-in-plain-words-and-one-yes-covers-the-calls-it-was-for.md) | bug | done |
| [AFTER-153 — What the Safety pick fix leaves](after-first-install/issues/153-what-the-safety-pick-fix-leaves.md) | task | needs-triage |
| [AFTER-154 — What the Reviewers garden build leaves](after-first-install/issues/154-what-the-reviewers-garden-build-leaves.md) | task | needs-triage |
| [AFTER-155 — What the Reviewers look found in the kit](after-first-install/issues/155-what-the-reviewers-look-found-in-the-kit.md) | task | needs-triage |
| [AFTER-156 — A person's press starts a part's Tendy at once](after-first-install/issues/156-a-persons-press-starts-a-parts-tendy-at-once.md) | feature | needs-triage |
| [AFTER-157 — What the Safety ask's plain words leave](after-first-install/issues/157-what-the-safety-ask-words-leave.md) | task | needs-triage |
| [AFTER-158 — A "Sign in" press where a machine's sign-in has run out](after-first-install/issues/158-a-sign-in-press-where-a-machines-sign-in-has-run-out.md) | bug | done |
| [AFTER-159 — Old asks clear up, by a press or by themselves](after-first-install/issues/159-old-asks-clear-up-by-a-press-or-by-themselves.md) | bug | done |
| [AFTER-160 — A Gardener's board organizes the gardens it starts](after-first-install/issues/160-a-gardeners-board-organizes-the-gardens-it-starts.md) | bug | done |
| [AFTER-161 — The selection's ring closes on its card, and a comment is a dot in place](after-first-install/issues/161-the-selection-ring-closes-and-a-comment-is-a-dot-in-place.md) | bug | in-review |
| [AFTER-162 — The window freezes when it opens on a garden](after-first-install/issues/162-the-window-freezes-when-it-opens-on-a-garden.md) | bug | in-review |
| [AFTER-163 — What the machine sign-in press leaves](after-first-install/issues/163-what-the-machine-sign-in-press-leaves.md) | task | needs-triage |
| [AFTER-164 — What clearing old asks leaves](after-first-install/issues/164-what-clearing-old-asks-leaves.md) | task | needs-triage |
| [AFTER-165 — A comment written on an ask is lost when the ask is answered](after-first-install/issues/165-a-comment-written-on-an-ask-is-lost-when-the-ask-is-answered.md) | bug | in-review |
| [AFTER-166 — Safety judges ordinary work the way the old Tend did](after-first-install/issues/166-safety-judges-ordinary-work-the-way-the-old-tend-did.md) | bug | done |
| [AFTER-167 — Text on the board is selected and copied, and a comment lands on one element of a card](after-first-install/issues/167-text-on-the-board-is-selected-and-copied-and-a-comment-lands-on-one-element-of-a-card.md) | feature | in-review |
| [AFTER-168 — Always allow on a Safety ask does nothing for a garden on a far machine](after-first-install/issues/168-always-allow-on-a-safety-ask-does-nothing-for-a-garden-on-a-far-machine.md) | bug | done |
| [AFTER-169 — A check reaches its reviewer cut to its first 600 characters](after-first-install/issues/169-a-check-reaches-its-reviewer-cut-to-its-first-600-characters.md) | bug | done |
| [AFTER-170 — A page a Tendy draws takes Tend's colours and nothing in it is cut](after-first-install/issues/170-a-page-a-tendy-draws-takes-tends-colours-and-nothing-in-it-is-cut.md) | bug | done |
| [AFTER-171 — A page on a board is not an essay](after-first-install/issues/171-a-page-on-a-board-is-not-an-essay.md) | bug | done |
| [AFTER-172 — A Tendy gives the data and Tend draws it: a table with folds, a graph and a legend](after-first-install/issues/172-a-tendy-gives-the-data-and-tend-draws-it-a-table-with-folds-lanes-and-a-legend.md) | feature | done |
| [AFTER-173 — Safety's reviewers are not listed beside the person's Tendies](after-first-install/issues/173-safetys-reviewers-are-not-listed-beside-the-persons-tendies.md) | feature | done |
| [AFTER-174 — Six tracer tests take four to fifteen seconds each](after-first-install/issues/174-six-tracer-tests-take-four-to-fifteen-seconds-each.md) | bug | needs-triage |
| [AFTER-175 — A Tendy that holds a pull request cannot push its branch](after-first-install/issues/175-a-tendy-that-holds-a-pull-request-cannot-push-its-branch.md) | bug | done |
| [AFTER-176 — Tend asks for no GitHub token: the machine's own sign-in is used](after-first-install/issues/176-tend-asks-for-no-github-token-the-machines-own-sign-in-is-used.md) | bug | done |
| [AFTER-177 — A Tendy explains a thing to the person in one drawn shape](after-first-install/issues/177-a-tendy-explains-a-thing-to-the-person-in-one-drawn-shape.md) | feature | done |
| [AFTER-178 — A Tendy's database works on any machine with nothing to set](after-first-install/issues/178-a-tendys-database-works-on-any-machine-with-nothing-to-set.md) | bug | done |
| [AFTER-179 — Tests that fail now and then on timing](after-first-install/issues/179-tests-that-fail-now-and-then-on-timing.md) | bug | needs-triage |
| [AFTER-180 — A Tendy draws a project's map from data, in the shapes he likes](after-first-install/issues/180-a-tendy-draws-a-projects-map-from-data-in-the-shapes-he-likes.md) | feature | needs-triage |
| [AFTER-181 — Commenting on a board works as it did before Gardens](after-first-install/issues/181-commenting-on-a-board-works-as-it-did-before-gardens.md) | bug | done |
| [AFTER-182 — A sent comment can be deleted, and resolved ones cleared, as before Gardens](after-first-install/issues/182-a-sent-comment-can-be-deleted-and-resolved-ones-cleared.md) | bug | in-review |
| [AFTER-183 — A message steers a Tendy on Claude Code, as it did before Gardens](after-first-install/issues/183-a-message-steers-a-tendy-on-claude-code.md) | bug | done |
| [AFTER-184 — garden.about lists the machines a start can name](after-first-install/issues/184-garden-about-lists-the-machines-a-start-can-name.md) | improvement | needs-triage |
| [AFTER-185 — garden.startOnce's words say what is its own](after-first-install/issues/185-garden-startonce-says-what-is-its-own.md) | improvement | needs-triage |
| [AFTER-186 — A crash between a far start and its once key starts no second Tendy](after-first-install/issues/186-a-crash-between-a-far-start-and-its-once-key-starts-no-second-tendy.md) | bug | needs-triage |
| [AFTER-187 — The test stand-in for a garden uses the real once and helper rules](after-first-install/issues/187-the-test-garden-uses-the-real-once-and-helper-rules.md) | improvement | needs-triage |
| [AFTER-188 — A press record crosses the link with its start](after-first-install/issues/188-a-press-record-crosses-the-link-with-its-start.md) | improvement | needs-triage |
| [AFTER-189 — The plan-to-Fixer flow comes with a skill and a graph of its Tendies](after-first-install/issues/189-the-plan-to-fixer-flow-comes-with-a-skill-and-a-graph-of-its-tendies.md) | feature | done |
| [AFTER-190 — On a phone a card's bar covers its head, and two cards of one page both ring](after-first-install/issues/190-on-a-phone-a-cards-bar-covers-its-head-and-two-cards-of-one-page-both-ring.md) | bug | needs-triage |
| [AFTER-191 — A folder of toolkits written for an older Tend is refused in words when it is read](after-first-install/issues/191-a-folder-of-toolkits-written-for-an-older-tend-is-refused-in-words-when-read.md) | bug | needs-triage |
| [AFTER-192 — The review bot is asked again after a failed answer, and told to resolve on a rate limit](after-first-install/issues/192-the-review-bot-is-asked-again-after-a-failed-answer-and-told-to-resolve-on-a-rate-limit.md) | bug | done |
| [AFTER-193 — A merge train: pull requests wait for others in a tree, and code runs when one merges](after-first-install/issues/193-a-merge-train-pull-requests-wait-for-others-in-a-tree-and-code-runs-when-one-merges.md) | feature | in-review |
| [AFTER-194 — Stepping back is a consideration the Fixer answers, not a forced redesign](after-first-install/issues/194-stepping-back-is-a-consideration-the-fixer-answers-not-a-forced-redesign.md) | feature | done |
| [AFTER-195 — A garden is set up by asking its Tendy: what it could carry, and one press for the whole set](after-first-install/issues/195-a-garden-is-set-up-by-asking-its-tendy-what-it-could-carry-and-one-press-for-the-whole-set.md) | feature | needs-triage |
| [AFTER-196 — A garden asked for from Home stands on the machine that holds its repository, and its builder starts](after-first-install/issues/196-a-garden-asked-for-from-home-stands-on-the-machine-that-holds-its-repository.md) | bug | done |
| [AFTER-197 — An MCP server may bring its own client, so one connection serves every program](after-first-install/issues/197-an-mcp-server-may-bring-its-own-client-so-one-connection-serves-every-program.md) | feature | done |
| [AFTER-198 — The window always draws: nothing the daemon does can leave it empty](after-first-install/issues/198-the-window-always-draws-nothing-the-daemon-does-can-leave-it-empty.md) | bug | done |
| [AFTER-199 — A Tendy is told something without being woken, and reads it when it next wakes](after-first-install/issues/199-a-tendy-is-told-something-without-being-woken-and-reads-it-when-it-next-wakes.md) | feature | needs-triage |
| [AFTER-200 — Toolkits and plugins are one thing](after-first-install/issues/200-toolkits-and-plugins-are-one-thing.md) | spec | needs-triage |
| [AFTER-201 — Home keeps a default for where new gardens start](after-first-install/issues/201-home-keeps-a-default-for-where-new-gardens-start.md) | feature | needs-triage |
| [AFTER-202 — The review bot's rule resolves at once from the bot's own status, and sweeps its records](after-first-install/issues/202-the-review-bots-rule-resolves-at-once-from-the-bots-own-status-and-sweeps-its-records.md) | improvement | needs-triage |
| [AFTER-203 — A refused setting says why once, and keeps what was typed](after-first-install/issues/203-a-refused-setting-says-why-once-and-keeps-what-was-typed.md) | bug | needs-triage |
| [AFTER-204 — A machine whose Home moved away never offers to place a second Home](after-first-install/issues/204-a-machine-whose-home-moved-away-never-offers-to-place-a-second-home.md) | bug | done |
| [AFTER-205 — Only the person takes an author off the Reviewers' list](after-first-install/issues/205-only-the-person-takes-an-author-off-the-reviewers-list.md) | bug | done |
| [AFTER-206 — The Home rule's model check takes over a minute](after-first-install/issues/206-the-home-rules-model-check-takes-over-a-minute.md) | improvement | needs-triage |
| [AFTER-207 — Safety's credential rule judges what a command touches, not how it is written](after-first-install/issues/207-safetys-credential-rule-judges-what-a-command-touches-not-how-it-is-written.md) | improvement | needs-triage |
| [AFTER-208 — After a night the daemon accepts calls and never answers](after-first-install/issues/208-after-a-night-the-daemon-accepts-calls-and-never-answers.md) | bug | needs-triage |
| [AFTER-209 — A tool row's heading is a press of 40 px and carries no left-border accent](after-first-install/issues/209-a-tool-rows-heading-is-a-press-of-40-px-and-carries-no-left-border-accent.md) | improvement | needs-triage |
| [AFTER-210 — Whether a Reviewers garden's list of authors outlives its heading Tendy](after-first-install/issues/210-whether-a-reviewers-gardens-list-of-authors-outlives-its-heading-tendy.md) | decision | needs-triage |
| [AFTER-211 — A brought client's secret is withheld in every encoding, and two first sends record one host](after-first-install/issues/211-a-brought-clients-secret-is-withheld-in-every-encoding-and-two-first-sends-record-one-host.md) | improvement | needs-triage |
| [AFTER-212 — The window's top: matched history arrows, a glyph to collapse, and a sidebar that comes on hover](after-first-install/issues/212-the-windows-top-matched-history-arrows-a-glyph-to-collapse-and-a-sidebar-that-comes-on-hover.md) | improvement | in-review |
| [AFTER-213 — A build removes the builds older than the previous one, on every machine](after-first-install/issues/213-a-build-removes-the-builds-older-than-the-previous-one-on-every-machine.md) | chore | needs-triage |
| [AFTER-214 — The person's list of reviewers is asked by code, and no Tendy asks who reviews](after-first-install/issues/214-the-persons-list-of-reviewers-is-asked-by-code-and-no-tendy-is-asked-who-reviews.md) | bug | in-review |
| [AFTER-215 — A name in a list setting is a press of full height on a phone](after-first-install/issues/215-a-name-in-a-list-setting-is-a-press-of-full-height-on-a-phone.md) | bug | needs-triage |
| [AFTER-216 — A forked Tendy shows the conversation it was forked from](after-first-install/issues/216-a-forked-tendy-shows-the-conversation-it-was-forked-from.md) | bug | in-review |
| [AFTER-217 — A garden whose repository is a folder works against the repository behind it](after-first-install/issues/217-a-garden-whose-repository-is-a-folder-works-against-the-repository-behind-it.md) | bug | in-review |
| [AFTER-218 — Only Safety decides: no tool reads Safety's record of a call](after-first-install/issues/218-only-safety-decides-no-tool-reads-safetys-record-of-a-call.md) | bug | in-review |
| [AFTER-219 — The comments panel is where a comment is read, answered, changed and closed](after-first-install/issues/219-the-comments-panel-is-where-a-comment-is-read-answered-changed-and-closed.md) | bug | in-review |
| [AFTER-220 — Tendy's voice: what leaves Tend for GitHub and Slack sounds like Tendy](after-first-install/issues/220-tendys-voice-what-leaves-tend-for-github-and-slack-sounds-like-tendy.md) | feature | in-review |
| [AFTER-221 — A tall note on a garden's canvas cannot be moved to its top](after-first-install/issues/221-a-tall-note-on-a-gardens-canvas-cannot-be-moved-to-its-top.md) | bug | in-review |
| [AFTER-222 — A garden opens with its chat open, and the chat is where it was left](after-first-install/issues/222-a-garden-opens-with-its-chat-open-and-the-chat-is-where-it-was-left.md) | feature | in-review |
| [AFTER-223 — The window's top strip is one line, evenly spaced, without the two presses](after-first-install/issues/223-the-windows-top-strip-is-one-line-evenly-spaced-without-the-two-presses.md) | feature | in-review |
| [AFTER-224 — The seal bed's layout part runs at nine tenths of its watchdog](after-first-install/issues/224-the-seal-beds-layout-part-runs-at-nine-tenths-of-its-watchdog.md) | bug | needs-triage |
| [AFTER-225 — Safety: leftovers of the reviewers rule and the ban](after-first-install/issues/225-safety-leftovers-of-the-reviewers-rule-and-the-ban.md) | task | needs-triage |
| [AFTER-226 — Comments: leftovers after the panel](after-first-install/issues/226-comments-leftovers-after-the-panel.md) | task | needs-triage |
| [AFTER-227 — Starting a Reviewer reads the garden's recorded origin](after-first-install/issues/227-starting-a-reviewer-reads-the-gardens-recorded-origin.md) | bug | needs-triage |
| [AFTER-228 — "Use a subagent" means a Tendy, by a line in the instructions and not by a block](after-first-install/issues/228-use-a-subagent-means-a-tendy-by-a-line-in-the-instructions-not-a-block.md) | improvement | done |
| [AFTER-229 — A Tendy compacts its own conversation, with a note of what to keep](after-first-install/issues/229-a-tendy-compacts-its-own-conversation-with-a-note-of-what-to-keep.md) | feature | in-review |
| [AFTER-230 — A toolkit declares the gardens it makes (cancelled)](after-first-install/issues/230-a-toolkit-declares-the-gardens-it-makes.md) | decision | done |
| [AFTER-231 — A Tendy moved to the next rung is shown as Idle while it works](after-first-install/issues/231-a-tendy-moved-to-the-next-rung-is-shown-as-idle-while-it-works.md) | bug | in-review |
| [AFTER-232 — The chat cannot be grown to the top of a garden](after-first-install/issues/232-the-chat-cannot-be-grown-to-the-top-of-a-garden.md) | bug | in-review |
| [AFTER-233 — What Home's Tendy could not do on its own board](after-first-install/issues/233-what-homes-tendy-could-not-do-on-its-own-board.md) | feature | in-review |
| [AFTER-234 — A Gardener makes a board region live](after-first-install/issues/234-a-gardener-makes-a-board-region-live.md) | feature | in-review |
| [AFTER-235 — The sidebar's movement blinks and stutters](after-first-install/issues/235-the-sidebars-movement-blinks-and-stutters.md) | bug | in-review |
| [AFTER-236 — A Fixer is not woken for a comment that asks nothing](after-first-install/issues/236-a-fixer-is-not-woken-for-a-comment-that-asks-nothing.md) | feature | in-review |
| [AFTER-237 — A Fixer is told when the pull request it holds is merged](after-first-install/issues/237-a-fixer-is-told-when-the-pull-request-it-holds-is-merged.md) | feature | in-review |
| [AFTER-238 — Tend's record of a folder's branch goes stale when a Tendy uses git](after-first-install/issues/238-tends-record-of-a-folders-branch-goes-stale-when-a-tendy-uses-git.md) | bug | in-review |
| [AFTER-239 — A Tendy can tell whether its own listener works](after-first-install/issues/239-a-tendy-can-tell-whether-its-own-listener-works.md) | feature | in-review |
| [AFTER-240 — Tend marks a pull request ready when its CI turns green](after-first-install/issues/240-tend-marks-a-pull-request-ready-when-its-ci-turns-green.md) | feature | in-review |
| [AFTER-241 — A letter from Tend shows a raw ask id and a UTC time](after-first-install/issues/241-a-letter-from-tend-shows-a-raw-ask-id-and-a-utc-time.md) | bug | needs-triage |
| [AFTER-242 — Closed sets are unions of literals, and a Tendy's code is checked against them](after-first-install/issues/242-closed-sets-are-unions-of-literals-and-a-tendys-code-is-checked-against-them.md) | feature | in-review |
| [AFTER-243 — A Fixer rebases a conflict at once, and never asks about it](after-first-install/issues/243-a-fixer-rebases-a-conflict-at-once-and-never-asks-about-it.md) | feature | in-review |
| [AFTER-244 — A Tendy working when Tend restarts is working again after](after-first-install/issues/244-a-tendy-working-when-tend-restarts-is-working-again-after.md) | bug | in-review |
| [AFTER-245 — A role says when to leave words that wake nobody](after-first-install/issues/245-a-role-says-when-to-leave-words-that-wake-nobody.md) | improvement | needs-triage |
| [AFTER-246 — A roster entry names its program as a person reads it](after-first-install/issues/246-a-roster-entry-names-its-program-as-a-person-reads-it.md) | improvement | ready-for-agent |
| [AFTER-247 — A toolkit's own tool is not offered to Tendies, and a tool knows which toolkit calls it](after-first-install/issues/247-a-toolkits-own-tool-is-not-offered-to-tendies-and-knows-which-toolkit-calls.md) | improvement | ready-for-agent |
| [AFTER-248 — A toolkit can list the machines linked to Home](after-first-install/issues/248-a-toolkit-can-list-the-machines-linked-to-home.md) | improvement | ready-for-agent |
| [AFTER-249 — check-deps refuses an import that leaves tests/own](after-first-install/issues/249-check-deps-refuses-an-import-that-leaves-tests-own.md) | improvement | ready-for-agent |
| [AFTER-250 — A cut ends everything the process started](after-first-install/issues/250-a-cut-ends-everything-the-process-started.md) | bug | ready-for-agent |
| [AFTER-251 — A test of the idle stream waits fifteen real seconds](after-first-install/issues/251-a-test-of-the-idle-stream-waits-fifteen-real-seconds.md) | bug | ready-for-agent |
| [AFTER-252 — A clock stepped back does not refuse the Again press](after-first-install/issues/252-a-clock-stepped-back-does-not-refuse-the-again-press.md) | bug | ready-for-agent |
| [AFTER-253 — The fake garden accepts a role that picks a base toolkit's tools, and the daemon refuses it](after-first-install/issues/253-the-fake-garden-accepts-a-role-that-picks-a-base-toolkits-tools.md) | bug | ready-for-agent |
| [AFTER-254 — The fake garden's roster is not in the daemon's order](after-first-install/issues/254-the-fake-gardens-roster-is-not-in-the-daemons-order.md) | bug | ready-for-agent |
| [AFTER-255 — A desk in another garden shows a ticket with an open question by its file alone](after-first-install/issues/255-a-desk-in-another-garden-shows-an-open-question-by-the-file-alone.md) | feature | ready-for-agent |
| [AFTER-256 — A role's listener mails its own Tendy as "another Tendy"](after-first-install/issues/256-a-roles-listener-mails-its-tendy-as-another-tendy.md) | bug | ready-for-agent |
| [AFTER-257 — On a phone an ask's card runs past the right edge of the canvas](after-first-install/issues/257-on-a-phone-an-ask-card-runs-past-the-canvas-edge.md) | bug | ready-for-agent |
| [AFTER-258 — A listener whose work hangs stops all its later looks](after-first-install/issues/258-a-listener-that-hangs-stops-its-later-looks.md) | bug | ready-for-agent |
| [AFTER-259 — A toolkit's code can land its Tendy's head on the default branch, fast-forward only](after-first-install/issues/259-a-worktree-lands-its-head-on-the-default-branch.md) | feature | done |
| [AFTER-260 — A Backyard garden keeps gardens for later, and any garden can be moved into another](after-first-install/issues/260-a-backyard-garden-keeps-gardens-for-later.md) | feature | needs-info |
| [AFTER-261 — The banner's "Sign in" blanks the whole window](after-first-install/issues/261-the-banners-sign-in-blanks-the-whole-window.md) | bug | done |
| [AFTER-262 — A garden with its own repository cannot start a Reviewer](after-first-install/issues/262-a-garden-with-its-own-repository-cannot-start-a-reviewer.md) | bug | done |
| [AFTER-263 — A brief that mentions a tool is refused as if it told the Tendy to call it](after-first-install/issues/263-a-brief-that-mentions-a-tool-is-refused-as-if-it-told-the-tendy-to-call-it.md) | bug | needs-triage |
| [AFTER-264 — A Tendy cannot read what a role is before it starts one](after-first-install/issues/264-a-tendy-cannot-read-what-a-role-is-before-it-starts-one.md) | feature | needs-triage |
| [AFTER-265 — One rule broken in many rows is said once](after-first-install/issues/265-one-rule-broken-in-many-rows-is-said-once.md) | bug | needs-triage |
| [AFTER-266 — The fake garden lands and moves unlike the real one](after-first-install/issues/266-the-fake-garden-lands-and-moves-unlike-the-real-one.md) | bug | needs-triage |
| [AFTER-267 — A Tendy that heads a garden reads the settings of the garden above, not its own](after-first-install/issues/267-a-tendy-that-heads-a-garden-reads-the-settings-of-the-garden-above.md) | bug | needs-info |
| [AFTER-268 — The bench's clock tells a call's deadline from a sleep by the code that armed it](after-first-install/issues/268-the-benchs-clock-tells-a-deadline-from-a-sleep-by-the-code-that-armed-it.md) | improvement | needs-triage |
| [AFTER-269 — "Grows in" lists every Tendy on the machine in one flat list](after-first-install/issues/269-grows-in-lists-every-tendy-in-one-flat-list.md) | bug | needs-triage |
| [AFTER-270 — A Builder skips what its brief asks about its pull request and asks him for words](after-first-install/issues/270-a-builder-skips-what-its-brief-asks-about-its-pull-request.md) | bug | needs-info |
| [AFTER-271 — A Builder cannot stand on its ticket's branch](after-first-install/issues/271-a-builder-cannot-stand-on-its-tickets-branch.md) | feature | done |
| [AFTER-272 — An account held as spent with no reset time is passed over for good](after-first-install/issues/272-an-account-held-as-spent-with-no-reset-time-is-passed-over-for-good.md) | bug | done |
| [AFTER-273 — Code that still takes a Builder's branch to be its id](after-first-install/issues/273-code-that-still-takes-a-builders-branch-to-be-its-id.md) | bug | needs-triage |
| [AFTER-274 — What is left around a limit with no end known](after-first-install/issues/274-what-is-left-around-a-limit-with-no-end-known.md) | bug | needs-triage |
| [AFTER-275 — A Reviewer's verdict is a real verdict on GitHub](after-first-install/issues/275-a-reviewers-verdict-is-a-real-verdict-on-github.md) | bug | done |
| [AFTER-276 — The landing act takes the commit that was checked](after-first-install/issues/276-the-landing-act-takes-the-commit-that-was-checked.md) | bug | needs-triage |
| [AFTER-277 — What a Reviewer's real verdict leaves open](after-first-install/issues/277-what-a-reviewers-real-verdict-leaves-open.md) | bug | needs-triage |
| [AFTER-278 — The screen for a Home that is away tells the truth and gives a way out](after-first-install/issues/278-the-screen-for-a-home-that-is-away-tells-the-truth-and-gives-a-way-out.md) | bug | done |
| [AFTER-279 — A daemon's state survives a power cut, and it never starts empty in silence](after-first-install/issues/279-a-daemons-state-survives-a-power-cut-and-it-never-starts-empty-in-silence.md) | bug | done |
| [AFTER-280 — Home does not restart a far daemon that is only slow](after-first-install/issues/280-home-does-not-restart-a-far-daemon-that-is-only-slow.md) | bug | done |
| [AFTER-281 — A Tendy cut off is carried on when its record is older than its conversation](after-first-install/issues/281-a-tendy-cut-off-is-carried-on-when-its-record-is-older-than-its-conversation.md) | bug | done |
| [AFTER-282 — What holds a far daemon's main thread on a machine out of CPU](after-first-install/issues/282-what-holds-a-far-daemons-main-thread-on-a-machine-out-of-cpu.md) | bug | done |
| [AFTER-283 — A repository clone survives a power cut](after-first-install/issues/283-a-repository-clone-survives-a-power-cut.md) | bug | ready-for-agent |
| [AFTER-284 — An agent can read where Home is and what each machine holds](after-first-install/issues/284-an-agent-can-read-where-home-is-and-what-each-machine-holds.md) | feature | needs-triage |
| [AFTER-285 — Folders nobody owns are listed with a way to remove them](after-first-install/issues/285-folders-nobody-owns-are-listed-with-a-way-to-remove-them.md) | feature | ready-for-agent |
| [AFTER-286 — A turn's start and end are kept with the conversation](after-first-install/issues/286-a-turns-start-and-end-are-kept-with-the-conversation.md) | task | needs-triage |
| [AFTER-287 — A start of a far daemon that never returns ends](after-first-install/issues/287-a-start-of-a-far-daemon-that-never-returns-ends.md) | bug | needs-triage |
| [AFTER-288 — Tend answers on a machine that is out of CPU](after-first-install/issues/288-tend-answers-on-a-machine-that-is-out-of-cpu.md) | task | needs-info |
| [AFTER-289 — A refusal is charged to the account that gave it](after-first-install/issues/289-a-refusal-is-charged-to-the-account-that-gave-it.md) | bug | done |
| [AFTER-290 — The picker of what a Tendy runs on shows one truth](after-first-install/issues/290-the-picker-of-what-a-tendy-runs-on-shows-one-truth.md) | bug | done |
| [AFTER-291 — A push to a branch the worktree does not hold says the way there](after-first-install/issues/291-a-push-to-a-branch-the-worktree-does-not-hold-says-the-way-there.md) | bug | done |
| [AFTER-292 — The conversation says when every card of the map is held](after-first-install/issues/292-the-conversation-says-when-every-card-of-the-map-is-held.md) | feature | needs-triage |
| [AFTER-293 — The window is told which map a Tendy follows](after-first-install/issues/293-the-window-is-told-which-map-a-tendy-follows.md) | feature | needs-triage |
| [AFTER-294 — A pick refused on its account is not asked again on every message](after-first-install/issues/294-a-pick-refused-on-its-account-is-not-asked-again-on-every-message.md) | bug | needs-triage |
| [AFTER-295 — An answer from a turn that began before a limit does not clear it](after-first-install/issues/295-an-answer-from-a-turn-that-began-before-a-limit-does-not-clear-it.md) | bug | needs-triage |
| [AFTER-296 — A sign-in kept outside the account's home is not read as signed out](after-first-install/issues/296-a-sign-in-kept-outside-the-account-s-home-is-not-read-as-signed-out.md) | bug | needs-triage |
| [AFTER-297 — A level change keeps the Tendy following its fallbacks](after-first-install/issues/297-a-level-change-keeps-the-tendy-following-its-fallbacks.md) | feature | needs-triage |
| [AFTER-298 — The eight reading folders made by hand are replaced by real ones](after-first-install/issues/298-the-eight-reading-folders-made-by-hand-are-replaced-by-real-ones.md) | task | needs-triage |
| [AFTER-299 — Two accounts that share one limit are held together](after-first-install/issues/299-two-accounts-that-share-one-limit-are-held-together.md) | research | needs-triage |
| [AFTER-300 — A flow called onboard of the train replaces the prompt typed to each Tendy](after-first-install/issues/300-a-flow-called-onboard-of-the-train-replaces-the-prompt-typed-to-each-tendy.md) | feature | needs-triage |
| [AFTER-301 — A Gardener's listener can read a pull request and keep its board true](after-first-install/issues/301-a-gardeners-listener-can-read-a-pull-request-and-keep-its-board-true.md) | bug | needs-triage |
| [AFTER-302 — A write the gate refuses is not done through the shell](after-first-install/issues/302-a-write-the-gate-refuses-is-not-done-through-the-shell.md) | bug | needs-triage |
| [AFTER-303 — A Tendy running a long check does not read as idle to its Gardener](after-first-install/issues/303-a-tendy-running-a-long-check-does-not-read-as-idle-to-its-gardener.md) | bug | needs-triage |
| [AFTER-304 — What a pull request waits on is said once, derived from its head](after-first-install/issues/304-what-a-pull-request-waits-on-is-said-once-derived-from-its-head.md) | bug | needs-triage |

[What is Tend's, and what is yours](concepts.md) — the vocabulary a ticket
should be written in: a worker, a context, the conversation and the board are
Tend's own concepts; contexts, their actions, their views and one person's
naming conventions are the user's. Read it before writing a ticket that
decouples Tend from a personal setup.

One issue per file under `<feature>/issues/NN-slug.md`. Feature specs retain
context; this index links to the actionable tickets. Ticket files own status,
acceptance criteria, dependencies and open questions. Append discussion under
`Comments` and record the result when closing a ticket.

**280 open tickets of 356 ticket files** (index refreshed 2026-10-07; 75 done, 1 wontfix; built statuses still count as open until closed). **[Launch priorities](launch-priorities.md)** ranks what is agent-ready and closest to launch, updated 2026-09-16. EFF-01–03 are complete in [PR #1](https://github.com/brianjmeier/tend/pull/1). The [implementation passes](implementation-passes.md)
define sequencing and safe parallel work; the sections below group features. `needs-triage` means evaluate scope and priority;
`needs-info` means information from Brian is still needed. Readiness is being updated during the sweep. A ready research ticket authorizes
a bounded investigation; it does not claim its dependent feature is built. UX tickets combine outstanding audit hypotheses with assigned Fable implementation
proposals; the [design delivery map](research/2026-09-05-fable-design-audit.md) owns their coverage. WC-01 (mailbox capacity) is excluded by Brian; AG-01 (non-Pi support) was excluded earlier and remains in progress under its ticket. PR #282 is closed and historical.

Use the [local issue conventions](../docs/agents/issue-tracker.md) and
[triage labels](../docs/agents/triage-labels.md). [Rebuild-plan retirement](research/2026-10-02-rebuild-plan-retirement.md) preserves the remaining requirements in their existing tickets.

New ideas become tickets here;
completed work can be removed once its history is committed, as Brian requested.

## Current design focus — October 4, 2026

Brian prioritized the [UI and information architecture audit](ui-audit-2026-10-04/spec.md), then authorized autonomous isolated quick wins. The October 5 pass has 24 scoped implementations, 3 verified existing capabilities and 5 deferred architecture findings. [Before/after review](ui-audit-2026-10-04/execution/index.html), [coverage and deferred decisions](ui-audit-2026-10-04/execution/coverage.md), [original work order](ui-audit-2026-10-04/priorities.md). The broader audit remains open for documented native/external and architecture gaps.

| Ticket | Type | Status |
| --- | --- | --- |
| [UIA-01 — Prototype and discuss Day's settings destination and persistence](ui-audit-2026-10-04/issues/01-day-settings-prototype.md) | prototype | in-review |
| [UIA-02 — Complete and refresh the remaining flow evidence](ui-audit-2026-10-04/issues/02-complete-flow-evidence.md) | research | in-review |
| [UIA-03 — Discuss the remaining proposals through concrete prototypes](ui-audit-2026-10-04/issues/03-prototype-remaining-proposals.md) | prototype | in-review |
| [SSC-01 — Preserve settings values after prepared source replacement](station-settings-cache/issues/01-preserve-values-after-source-replacement.md) | bug | needs-triage |
| [MR-01 — An agent mails only a session it shares a ref with](mail-reach/issues/01-send-reach-by-shared-ref.md) | task | needs-triage |
| [CA-01 — Claude Code: account fallbacks and sign-in again when auth expires](claude-accounts/issues/01-account-fallbacks-and-relogin.md) | task | ready-for-agent |

## Fallbacks as a map — 2026-11-27

Brian asked for model and program fallbacks (today's ladders) set up as a map he connects by hand on a small canvas in Settings, through conditions such as 429s, out of usage and a refused request. [Spec](fallback-graph/spec.md): the conditions from the code, the kept shape, how every ladder reads as a map, the editor, and the questions for Brian.

| Ticket | Type | Status |
| --- | --- | --- |
| [FG-01 — Every kept ladder is read as a map, and `decide` walks the map](fallback-graph/issues/01-ladders-are-read-and-walked-as-maps.md) | task | done |
| [FG-02 — "Stay on the fallback" stays at the reset's wake too](fallback-graph/issues/02-stay-on-the-fallback-stays-at-the-wake.md) | bug | done |
| [FG-03 — `models.ladders` takes a map, and a Tendy comes back the way it came](fallback-graph/issues/03-a-map-is-kept-and-written-as-a-map.md) | task | done |
| [FG-04 — Settings › Models draws each map on a canvas, and its cards are changed from their menus](fallback-graph/issues/04-settings-draws-each-map-on-a-canvas.md) | task | done |
| [FG-05 — Cards are placed by dragging or from the keyboard, and Tidy lays a map out](fallback-graph/issues/05-cards-move-by-hand-and-by-keyboard.md) | task | done |
| [FG-06 — Lines are made by dragging from one card to another, or by Connect…, and changed from their label](fallback-graph/issues/06-lines-are-made-by-hand-and-by-menu.md) | task | done |
| [FG-07 — The window says "fallback map", and the code says what it is](fallback-graph/issues/07-the-word-ladder-leaves-the-code.md) | task | needs-info |
| [FG-08 — Fallbacks are kept as Accounts maps and Models maps, and everything kept before still reads](fallback-graph/issues/08-two-kinds-of-map-are-kept-and-read.md) | task | done |
| [FG-09 — A Tendy walks an Accounts map and a Models map, and a security block locks its model](fallback-graph/issues/09-decide-walks-two-maps.md) | task | done |
| [FG-10 — A map applies to roles, gardens or everything, and a role's map wins wherever it is kept](fallback-graph/issues/10-which-maps-a-tendy-gets.md) | task | done |
| [FG-11 — Settings › Fallbacks draws Accounts maps and Models maps, with the restore mark on the card](fallback-graph/issues/11-settings-draws-accounts-and-models.md) | task | ready-for-agent |
| [FG-12 — No line's words cover a card's words or another line's](fallback-graph/issues/12-no-label-covers-a-card.md) | task | ready-for-agent |

## Agent spend — 2026-10-21 budget-out

Both $400 LiteLLM keys ran out on 2026-10-21. Turns woken by mail between agents were 76% of Pi cost; Leads themselves were 11%. [Review and debate](https://claude.ai/artifact/Wz8vSRjnzNHmVfCFzMuk4q).

| Ticket | Type | Status |
| --- | --- | --- |
| [SPEND-01 — A session warns at 300k tokens and is compacted at 600k](agent-spend/issues/01-context-warning-at-300k.md) | task | needs-triage |
| [SPEND-02 — Mail from an agent waits for the receiver's next turn instead of waking it](agent-spend/issues/02-agent-mail-waits-for-next-turn.md) | task | wontfix |
| [SPEND-03 — Within its station, a Worker can mail only its supervisor, its own children and its station's Lead](agent-spend/issues/03-worker-mail-reach-within-a-station.md) | task | needs-triage |
| [SPEND-04 — A brief already delivered at the same head is not delivered again](agent-spend/issues/04-brief-once-per-head.md) | bug | needs-triage |
| [SPEND-05 — Brian's go to start work is a press that shows on the board](agent-spend/issues/05-go-is-a-press-on-the-board.md) | task | needs-triage |
| [SPEND-06 — A Lead can watch each Worker's context size and spend](agent-spend/issues/06-lead-watches-context-and-spend.md) | task | needs-triage |
| [SPEND-07 — Safety holds back wide fan-out unless Brian asked for it](agent-spend/issues/07-fan-out-cap.md) | task | needs-triage |
| [SPEND-08 — Tend tells Brian before the daily budget runs out](agent-spend/issues/08-global-spend-tripwire.md) | task | needs-triage |
| [SPEND-09 — "Supervisor" is a relation the station records, not a role a brief gives](agent-spend/issues/09-supervisor-is-a-roster-relation.md) | task | needs-triage |
| [SPEND-10 — Brian's go travels down the delegation, and Safety reads it there](agent-spend/issues/10-go-is-a-scoped-grant.md) | task | needs-triage |
| [SPEND-11 — A station's bulletins reach a session once per pass, not one turn each](agent-spend/issues/11-bulletins-once-per-pass.md) | task | needs-triage |

## Tendy path — 2026-10-22 run without an orchestrator

sandy-bear organized Document Identity, Part II and RLS as lanes with a handoff folder and two narrow watchers, then stopped watching. The herald cost $0.86, the status board $0.73, the organizer $22. The status board's log is the spec. [Evidence and build plan](https://claude.ai/artifact/7hEnngQsEPRGB1uY6MMXGc).

| Ticket | Type | Status |
| --- | --- | --- |
| [TP-01 — A question exists only if it is recorded, and an unrecorded one is flagged](tendy-path/issues/01-ask-exists-only-if-recorded.md) | task | needs-triage |
| [TP-02 — The roster says when a session last turned, last got mail and last pushed, and what it waits on](tendy-path/issues/02-roster-activity-signal.md) | task | needs-triage |
| [TP-03 — Starting a session takes its kit folder and who it answers to as fields the station enforces](tendy-path/issues/03-delegate-takes-kit-and-reports-to.md) | task | needs-triage |
| [TP-04 — A brief is a file the organizer edits, and the session learns of the change at its next wake](tendy-path/issues/04-brief-is-live.md) | task | needs-triage |
| [TP-05 — A session told to watch other sessions can read them](tendy-path/issues/05-watcher-read-grant.md) | task | needs-triage |
| [TP-06 — A monitor's check can be replaced without losing its state, and a check can fire on change](tendy-path/issues/06-monitor-replace-and-wake-on-change.md) | task | needs-triage |
| [TP-07 — A board write answers with what it wrote, one shape can be read back, and nothing is cut at 8 KB silently](tendy-path/issues/07-board-writes-confirm.md) | bug | needs-triage |
| [TP-08 — Archiving a session checks for unpushed work, and a stop asks where the session stopped](tendy-path/issues/08-archive-and-stop-carry-the-work.md) | task | needs-triage |
| [TP-09 — A session has one transcript path whatever program runs it](tendy-path/issues/09-one-transcript-per-session.md) | bug | needs-triage |
| [TP-10 — Asking a reviewer is a PRs station flow: a ready predicate plus words rules, no session between](tendy-path/issues/10-reviewer-asks-are-a-prs-flow.md) | task | needs-triage |
| [TP-11 — The Workers status board is a kit view filled from station state](tendy-path/issues/11-status-board-as-a-kit-view.md) | task | needs-triage |

## Saved code — a session keeps code it reuses

A session saves a renderer, a gather or a check once and runs it again with new arguments through its own tools; it goes when the session is archived, and the person's press locks it into a kit. Brief: [tendy-path/saved-code-brief.md](tendy-path/saved-code-brief.md). [Spec, options and debate](https://claude.ai/artifact/4GZwthmYkcHAUCfBLxcUE1) · [folder README](saved-code/README.md).

| Ticket | Type | Status |
| --- | --- | --- |
| [SC-01 — Pi sessions are told that codemode keeps code as well as cursors](saved-code/issues/01-pi-guidance-names-saved-code.md) | task | in-review |
| [SC-02 — Saved code is a session resource Tend keeps, next to the session's boards](saved-code/issues/02-saved-code-is-a-session-resource.md) | task | in-review |
| [SC-03 — Both code modes run saved code by name, through the session's own permission gate](saved-code/issues/03-code-modes-run-saved-code.md) | task | in-review |
| [SC-04 — Brian sees what a session saved and what its monitors are doing](saved-code/issues/04-saved-code-is-visible.md) | task | in-review |
| [SC-05 — Locking a session's saved code copies its exact bytes into a kit, on the person's press](saved-code/issues/05-lock-saved-code-into-a-kit.md) | task | needs-triage |
| [SC-06 — A locked render is a board component filled from station state, with no model per refresh](saved-code/issues/06-locked-render-is-a-board-component.md) | task | needs-triage |
| [SC-07 — A locked check is a monitor the scarf gives each of its sprouts](saved-code/issues/07-locked-check-is-a-scarf-monitor.md) | task | needs-triage |
| [SC-08 — A monitor's commands meet the same permission gate as its Worker's own](saved-code/issues/08-monitor-commands-meet-the-gate.md) | bug | in-review |
| [SC-09 — tool_code's saved snippets are not a second mechanism for the same job](saved-code/issues/09-one-saved-code-mechanism.md) | task | needs-triage |
| [SC-10 — A monitor's check runs in an isolate that reaches only api](saved-code/issues/10-monitor-checks-run-in-an-isolate.md) | bug | in-review |

## Tendy — eleven scoped projects

[Project map and completion gates](tendy-companion/projects.md) ·
[Handoff](tendy-companion/HANDOFF.md) ·
[Preserved candidate](tendy-companion/implementation/README.md).
Six UI/platform projects and five separate policy/research/capability projects
adopt the canonical tickets below. The design library is complete; production
work keeps its own scope and gates. TENDY-01 coordinates the program.

| Project | State | Canonical tickets |
| --- | --- | --- |
| [Design language and specimen library](tendy-companion/projects/design-language/spec.md) | done | TENDY-14 |
| [Compact Tendy presence and source notices](tendy-companion/projects/companion-presence/spec.md) | needs-triage | TENDY-04, TENDY-06 |
| [Station and board interaction prototype](tendy-companion/projects/station-board-interaction/spec.md) | ready-for-agent | TENDY-13 |
| [Generic live station views and portability](tendy-companion/projects/live-views-portability/spec.md) | needs-triage | TENDY-05, TENDY-07, TENDY-10 |
| [Native mobile station editing](tendy-companion/projects/native-mobile-editing/spec.md) | needs-info | TENDY-08 |
| [Shared UI and station visual rollout](tendy-companion/projects/shared-ui-station-rollout/spec.md) | needs-triage | TENDY-15 |
| [Per-session tending policy](tendy-companion/projects/session-tending-policy/spec.md) | needs-triage | TENDY-03 |
| [Guarded work review and uncertain outcomes](tendy-companion/projects/guarded-work-review/spec.md) | needs-triage | TENDY-09 |
| [Reviewable station authoring and repair](tendy-companion/projects/station-authoring-repair/spec.md) | needs-triage | TENDY-11 |
| [User-controlled interruptions and handback](tendy-companion/projects/interruptions-handback/spec.md) | needs-triage | TENDY-12 |
| [Shared MCP and tool promotion](tendy-companion/projects/shared-tool-promotion/spec.md) | needs-triage | TENDY-02 |

| Ticket | Type | Status |
| --- | --- | --- |
| [TENDY-01 — Coordinate inherited Tendy, session tending and live station boards](tendy-companion/issues/01-revisit-companion.md) | feature | ready-for-agent |
| [TENDY-02 — Promote MCP or tool to Tend interactively](tendy-companion/issues/02-promote-mcp-or-tool.md) | feature | needs-triage |
| [TENDY-03 — Per-session tending controls](tendy-companion/issues/03-session-tending-controls.md) | feature | needs-triage |
| [TENDY-04 — Compact Tendy presence and source notices](tendy-companion/issues/04-instance-appearance.md) | feature | needs-triage |
| [TENDY-05 — Strict live-view integration](tendy-companion/issues/05-integrate-live-view-contract.md) | task | done |
| [TENDY-06 — Inherited Tendy continuity](tendy-companion/issues/06-prove-inherited-assistant.md) | task | done |
| [TENDY-07 — Real Goals on Today board](tendy-companion/issues/07-live-goals-today-board.md) | feature | ready-for-agent |
| [TENDY-08 — Isolated mobile live views](tendy-companion/issues/08-isolated-mobile-live-views.md) | task | needs-info |
| [TENDY-09 — Guarded work review](tendy-companion/issues/09-guarded-work-review.md) | feature | needs-triage |
| [TENDY-10 — Board/station portability](tendy-companion/issues/10-board-station-portability.md) | research | needs-triage |
| [TENDY-11 — Station authoring and repair](tendy-companion/issues/11-station-authoring-and-repair.md) | research | needs-triage |
| [TENDY-12 — Interruptions and handback](tendy-companion/issues/12-interruptions-and-handback.md) | prototype | needs-triage |
| [TENDY-13 — Station/board interaction prototype](tendy-companion/issues/13-station-board-interaction.md) | prototype | ready-for-agent |
| [TENDY-14 — Local design-language library](tendy-companion/issues/14-design-language-library.md) | task | done |
| [TENDY-15 — Shared UI and eight station visual rollout](tendy-companion/issues/15-shared-kit-station-rollout.md) | feature | needs-triage |

The current Tendy [HTML design system](tendy-companion/design-system-2026-10-07/index.html),
[discussion](tendy-companion/design-discussion-2026-10-07.md) and
[NIGHT integration](tendy-companion/night-integration-2026-10-07.md) are committed
backlog design/spec artifacts. NIGHT source is pinned to freshly fetched main
`eefa7d2ae`; existing NIGHT-01–12 owners are linked from the integration note.
The NIGHT canonical project is now adopted locally from checked main
`26301a3e9` for scope routing. Its evidence, ticket IDs and acceptance criteria
are preserved; project grouping does not reclassify those outcomes.

## Upkeep

Reports Brian and the daemons file from inside Tend, worked by an uplifter and
landed with the fix ([skill](../examples/stations/brian/stations/upkeep/skill.ts)).

| Ticket | Type | Status |
| --- | --- | --- |
| [UPK-496 — Upkeep is set up in Gardens and tested: the Gardener of this repository's garden, on this Mac](upkeep/issues/496-upkeep-set-up-in-gardens.md) | task | ready-for-agent |
| [UPK-497 — A toolkit's code reads the build of the daemon it runs in](upkeep/issues/497-a-toolkit-reads-the-build-it-runs-in.md) | task | in-review |
| [UPK-498 — A toolkit's code reads which program and model a Tendy runs on](upkeep/issues/498-a-toolkit-reads-a-tendys-program-and-model.md) | task | in-review |
| [UPK-499 — A toolkit's tool on a linked machine runs one of its own tools on the machine keeping Home, and is told in words when the link is down](upkeep/issues/499-a-tool-on-a-linked-machine-runs-on-the-mac.md) | task | in-review |
| [UPK-500 — A toolkit's code reads a Tendy's last calls with their outcomes](upkeep/issues/500-a-toolkit-reads-a-tendys-last-calls.md) | feature | in-review |
| [UPK-501 — A toolkit's code reads Health's troubles on its machine](upkeep/issues/501-a-toolkit-reads-healths-troubles.md) | feature | in-review |
| [UPK-502 — What a Tendy runs on crosses the link](upkeep/issues/502-what-a-tendy-runs-on-crosses-the-link.md) | task | needs-triage |
| [UPK-503 — A refused far call says Home's machine, not `local` or `tools.run`](upkeep/issues/503-a-refused-far-call-says-homes-machine.md) | bug | in-review |
| [UPK-504 — Upkeep sees the window as the person does, and takes notes drawn over it](upkeep/issues/504-upkeep-sees-the-window-and-takes-notes-drawn-over-it.md) | feature | needs-triage |
| [UPK-505 — No procedure's name in the unread, mail and tunnels words a person reads](upkeep/issues/505-no-procedures-name-in-the-unread-mail-and-tunnels-words.md) | bug | done |
| [UPK-506 — A Tendy on any machine reports trouble with Tend, and the same trouble is one row](upkeep/issues/506-a-tendy-on-any-machine-reports-trouble-with-tend.md) | feature | done |
| [UPK-507 — He opens the Upkeep garden and sees the whole backlog, by who must act next](upkeep/issues/507-he-opens-the-upkeep-garden-and-sees-the-whole-backlog.md) | feature | done |
| [UPK-508 — One commit rewrites every Status line to the tracker's seven words](upkeep/issues/508-one-commit-rewrites-every-status-line-to-the-trackers-seven-words.md) | task | done |
| [UPK-509 — The keeper: one Tendy keeps the backlog, and every ticket is in one state with one mover](upkeep/issues/509-the-keeper-one-tendy-keeps-the-backlog.md) | feature | done |
| [UPK-510 — Builders start by themselves, three at once, and land on main after review](upkeep/issues/510-builders-start-by-themselves-three-at-once-and-land.md) | feature | done |
| [UPK-511 — A landed fix reads done once his installed build carries it, and its reporters hear once](upkeep/issues/511-a-landed-fix-reads-done-once-his-build-carries-it.md) | feature | done |
| [UPK-512 — Tend files a report itself for a Health trouble and for a refusal hit three times](upkeep/issues/512-tend-files-a-report-itself-for-a-health-trouble-and-a-refusal-hit-three-times.md) | feature | ready-for-agent |
| [UPK-513 — The repository's own docs say how the Upkeep garden lands, and hold his rules](upkeep/issues/513-the-repositorys-docs-say-how-the-upkeep-garden-lands.md) | task | done |
| [UPK-514 — The hand-over is sorted: every ask the audits found unwritten or stale has a ticket or a correction](upkeep/issues/514-the-hand-over-is-sorted.md) | task | ready-for-agent |
| [UPK-515 — The keeper asks a reporter for facts, and the question needs nobody to end](upkeep/issues/515-the-keeper-asks-a-reporter-for-facts.md) | feature | ready-for-agent |
| [UPK-516 — A trouble reported again after its ticket was done reaches the keeper](upkeep/issues/516-a-trouble-reported-again-after-its-ticket-was-done-reaches-the-keeper.md) | feature | done |
| [UPK-517 — Facts of troubles that no machine reports any more are pruned](upkeep/issues/517-facts-of-troubles-no-machine-reports-any-more-are-pruned.md) | task | wontfix |
| [UPK-518 — A build whose release commit was rebased can be checked](upkeep/issues/518-a-build-whose-release-commit-was-rebased-can-be-checked.md) | bug | needs-triage |
| [UPK-01 — The prs loop retries a read a moving pull request interrupted](upkeep/issues/01-pr-loop-retries-when-a-pull-request-changes.md) | bug | done |
| [UPK-02 — Upkeep's keeper and builders receive their station actions](upkeep/issues/02-grant-upkeep-actions-to-its-workers.md) | bug | done |
| [UPK-03 — A Safety verdict that arrives after the reviewer prompt failed is kept, not dropped](upkeep/issues/03-safety-keeps-verdict-after-failed-prompt.md) | bug | done |
| [UPK-04 — The Workers database call answers within the agent's tool timeout and says what Pantry is waiting on](upkeep/issues/04-workers-database-answers-within-tool-timeout.md) | bug | done |
| [UPK-05 — PR Workers are granted the board and report actions their brief tells them to use](upkeep/issues/05-prs-workers-get-their-board-and-report-actions.md) | bug | done |
| [UPK-06 — Pantry copies email templates readable, so Kong serves them](upkeep/issues/06-pantry-copies-email-templates-readable.md) | bug | done |
| [UPK-07 — Workers in a workflow stage find next/leave, get the database actions their stage needs, and can delegate](upkeep/issues/07-workflow-stage-workers-find-next-leave-and-delegate.md) | bug | done |
| [UPK-08 — A delegate that falls back from a spent program says so, in its answer and in the child's first message](upkeep/issues/08-fallback-delegate-says-where-it-runs.md) | bug | done |
| [UPK-09 — A Fix press answers only once a fixer can run, and "Pushing" never outlives its fixer](upkeep/issues/09-fix-press-answers-only-when-a-fixer-can-run.md) | bug | done |
| [UPK-10 — Rest notices say finished only for a report, interrupted for a restart, and never repeat or claim a running Worker left](upkeep/issues/10-rest-notices-say-what-happened-once.md) | bug | done |
| [UPK-11 — A bare Review press starts a reviewer, and no press is answered with an empty success](upkeep/issues/11-bare-review-press-starts-a-reviewer.md) | bug | done |
| [UPK-12 — A session's capability refusal says which check failed, and a live session is not refused as stopped](upkeep/issues/12-capability-refusal-names-the-check.md) | bug | done |
| [UPK-13 — A supervisor can read and wait on its own children and grandchildren wherever they stand](upkeep/issues/13-supervisor-reaches-its-whole-tree.md) | bug | done |
| [UPK-14 — A Worker blocked on something outside its reach parks its assignment until a condition the station can check](upkeep/issues/14-blocked-work-parks-until-its-condition-changes.md) | bug | done |
| [UPK-15 — A session may hold up to 3 named database leases, and fresh: true gives a clean seeded database](upkeep/issues/15-named-database-leases-and-fresh.md) | bug | done |
| [UPK-16 — A Worker started along a workflow arrow starts with its stage brief and handoff, on the previous stage's branch](upkeep/issues/16-spawned-worker-starts-briefed-on-its-branch.md) | bug | done |
| [UPK-17 — Erasing a workflow arrow on the board removes that edge](upkeep/issues/17-erased-workflow-arrow-removes-the-edge.md) | bug | done |
| [UPK-18 — Monitors wake a session at a time and watch PRs per head, and every lead can hold them](upkeep/issues/18-monitors-wake-at-a-time-and-watch-prs.md) | bug | done |
| [UPK-19 — The Review hold covers approvals only, and the Review press says so up front](upkeep/issues/19-review-hold-covers-approvals-only.md) | bug | done |
| [UPK-20 — sessions.send's schema and description say who can be mailed and accept their callsigns](upkeep/issues/20-sessions-send-names-who-may-be-mailed.md) | bug | done |
| [UPK-21 — Naming a folder or root Worker lets the Lead archive and file every Worker in it, never reply to them](upkeep/issues/21-lead-archives-a-named-folder-or-root.md) | bug | done |
| [UPK-22 — An HTML page reflows instead of clipping when its shape is narrowed, and its image is never an empty box](upkeep/issues/22-page-reflows-and-never-draws-empty.md) | bug | done |
| [UPK-23 — An invalidation of an already-closed machine connection is not logged as a second failure](upkeep/issues/23-closed-connection-invalidation-not-logged.md) | bug | done |
| [UPK-24 — A refused input names the shape the action takes now](upkeep/issues/24-refused-input-names-the-shape-it-takes-now.md) | bug | done |
| [UPK-25 — An act refused before the board's first read says it was refused and when to try again](upkeep/issues/25-seeded-refusal-says-nothing-queued.md) | bug | done |
| [UPK-26 — A finished review is kept as the PR's record when its PR merged or its own push moved the head](upkeep/issues/26-late-review-kept-as-the-prs-record.md) | bug | done |
| [UPK-27 — Backlog's spec and spec-review briefs fit the message limit, like its build brief already does](upkeep/issues/27-backlog-spec-briefs-fit-the-message-limit.md) | bug | done |
| [UPK-28 — A fresh database's seed runs where the Worker's own shell would, and a failed seed leaves .env on the database the Worker still holds](upkeep/issues/28-fresh-seed-runs-in-agent-shell-and-keeps-held-env.md) | bug | done |
| [UPK-29 — An explicit pi pick only falls back when its own provider's account is spent](upkeep/issues/29-pi-spent-marks-keyed-by-provider.md) | bug | done |
| [UPK-30 — tend main is the one source of Brian's stations, and a sync copies it into the live setup whole](upkeep/issues/30-tend-main-syncs-the-live-setup.md) | bug | done |
| [UPK-31 — Safety holds a session's push limit in its own state, and under a limit refuses git forms that push without saying push](upkeep/issues/31-safety-holds-push-limits.md) | bug | done |
| [UPK-32 — A woken conversation clears "waiting for an agent" before it re-sends the failed prompt](upkeep/issues/32-woken-conversation-clears-waiting-before-resend.md) | bug | done |
| [UPK-33 — Upkeep marks a landed fix installed by itself once the running build carries its commit](upkeep/issues/33-installed-by-itself-when-the-running-build-carries-it.md) | bug | done |
| [UPK-34 — The Pull requests list scans at a glance: one quiet action per row, status in words, settings on demand, amber only for "needs you"](upkeep/issues/34-pr-list-scans-at-a-glance.md) | bug | done |
| [UPK-35 — A report folds into another only when it is about the same failure](upkeep/issues/35-report-folds-only-on-same-failure.md) | bug | done |
| [UPK-36 — The PRs visual fixtures render the current Pull Requests view again](upkeep/issues/36-prs-visual-fixtures-render.md) | bug | done |
| [UPK-37 — A station header names stuck requests in plain words, and says nothing when none are stuck](upkeep/issues/37-station-header-names-stuck-requests.md) | bug | done |
| [UPK-38 — check-station-rules sees what a factory returned from a factory reads](upkeep/issues/38-station-rules-follows-returned-factories.md) | bug | done |
| [UPK-39 — Upkeep's mail to the keeper always fits the message limit](upkeep/issues/39-keeper-mail-fits-message-limit.md) | bug | done |
| [UPK-40 — A slow Safety review arrives late instead of reading as "checker down", and quoted greps are allowed by rule](upkeep/issues/40-slow-safety-review-arrives-late.md) | bug | done |
| [UPK-41 — A fresh database's seed gets the time it needs, runs outside the asking call, and every Pantry answer reaches its Worker](upkeep/issues/41-database-seed-runs-outside-the-call.md) | bug | done |
| [UPK-42 — A session moved off a spent program says so wherever peers look, and a released one goes home at the reset](upkeep/issues/42-moved-session-says-so-and-goes-home.md) | bug | done |
| [UPK-43 — An agent that takes over from a spent program is told the limit isn't its own and to carry on now](upkeep/issues/43-takeover-agent-told-limit-is-not-its-own.md) | bug | done |
| [UPK-44 — Findings Workers could not take are handed over once, and the PR keeps the refusal as trouble for Brian](upkeep/issues/44-refused-findings-handed-once.md) | bug | done |
| [UPK-45 — One Safety reviewer per gated session, started with the session, so no session's checks wait behind another's](upkeep/issues/45-one-safety-reviewer-per-session.md) | bug | done |
| [UPK-46 — A Safety reviewer whose model errors tells the agent "checker unavailable" right away and is replaced, instead of holding checks for 30 minutes](upkeep/issues/46-failed-safety-reviewer-reported-and-replaced.md) | bug | done |
| [UPK-47 — A lane start that finds an orphaned assignment at the head gives it up and starts once, instead of failing on it every pass](upkeep/issues/47-orphaned-assignment-never-duplicated.md) | bug | done |
| [UPK-48 — A Pi conversation launches on any model the picker offered, because both wait for the providers' own listings](upkeep/issues/48-pi-launch-sees-the-listing-the-picker-showed.md) | bug | done |
| [UPK-49 — Safety deletes a reviewer it no longer needs, instead of archiving it](upkeep/issues/49-safety-deletes-retired-reviewers.md) | bug | done |
| [UPK-50 — A reviewer the daemon stopped (restart, rest, memory stop) is revived or replaced at once, not reported as "could not run"](upkeep/issues/50-daemon-stopped-reviewer-is-revived.md) | bug | done |
| [UPK-51 — Workers archives an exited worker once its PR is merged or closed, so its clone is reclaimed](upkeep/issues/51-workers-archives-finished-pr-workers.md) | bug | done |
| [UPK-52 — Tend sweeps its own stale temporary workspace folders (.spare-*.tmp, .<slot>-remove-*.tmp)](upkeep/issues/52-sweep-stale-temporary-workspaces.md) | bug | done |
| [UPK-53 — A clone Tend cannot verify is kept with the reason it failed, not stuck as "could not verify: not owned state"](upkeep/issues/53-unverifiable-clone-kept-with-reason.md) | bug | done |
| [UPK-54 — One landing notice per fix: a keeper who also reported the trouble hears it once, and each mail arrives once](upkeep/issues/54-one-landing-notice-per-fix.md) | bug | done |
| [UPK-55 — The PRs station archives every worker a PR remembers when the PR merges or closes, even one it lost track of](upkeep/issues/55-prs-retires-every-remembered-worker.md) | bug | done |
| [UPK-56 — A Claude Code steer that missed its turn's last read waits for the next turn instead of going again](upkeep/issues/56-claude-code-steer-outlives-turn.md) | bug | done |
| [UPK-57 — PRs offers every session complete PR reads: find, view, diff and check logs (slice 1 of the pr-tools replacement)](upkeep/issues/57-prs-reads-for-every-session.md) | bug | done |
| [UPK-58 — Moving a PR to Workers posts what needs more work; handing it back posts what changed and updates the description](upkeep/issues/58-prs-says-why-it-went-to-workers-and-what-came-back.md) | bug | done |
| [UPK-59 — actions.prs.find can no longer be steered to other repositories through search qualifiers](upkeep/issues/59-prs-find-stays-in-its-repository.md) | bug | done |
| [UPK-60 — `tend call` and `tend action` refuse stray arguments instead of dropping them](upkeep/issues/60-cli-refuses-stray-arguments.md) | bug | done |
| [UPK-61 — PRs offers every session the PR writes: edit, reply, review, merge, close, request review, dismiss, attach (slice 2 of the pr-tools replacement)](upkeep/issues/61-prs-writes-for-every-session.md) | bug | done |
| [UPK-62 — A station can cap its model price, and Safety's $0.50 per 1M input cap is enforced in the model picker and again in the daemon](upkeep/issues/62-station-model-price-ceiling.md) | bug | done |
| [UPK-63 — A Safety reviewer that cannot reach its verdict tool is replaced at once, not left to time out every check after 30 minutes](upkeep/issues/63-safety-replaces-a-reviewer-that-cannot-reach-its-verdict-tool.md) | bug | done |
| [UPK-64 — actions.prs.resolve only touches the named PR's own review threads](upkeep/issues/64-prs-resolve-stays-on-its-pr.md) | bug | done |
| [UPK-65 — Every Worker is granted the PRs station's session reads and writes, so actions.prs.* reaches its catalogue](upkeep/issues/65-workers-granted-prs-session-verbs.md) | bug | done |
| [UPK-66 — A fix round with nothing to do leaves the head alone; a bot that answered the nudge is not nudged again](upkeep/issues/66-fix-round-with-nothing-to-do-leaves-the-head-alone.md) | bug | done |
| [UPK-67 — The setup carry never writes into a git checkout reached through ~/.pi or ~/.claude](upkeep/issues/67-carry-never-links-into-a-git-checkout.md) | bug | done |
| [UPK-68 — One shared cheap-model seam, used first to triage standalone PR comments before a full fixer starts](upkeep/issues/68-cheap-model-triages-standalone-pr-comments.md) | bug | done |
| [UPK-69 — A ready update installs and switches from the daemon: `updates.install`, `updates.switch`, `tend update install\|switch`](upkeep/issues/69-install-and-switch-a-ready-update-from-the-daemon.md) | bug | done |
| [UPK-70 — The sign-in notice test waits for the notice instead of asserting it before the host delivers it](upkeep/issues/70-sign-in-notice-test-waits-for-the-notice.md) | bug | done |
| [UPK-71 — A worker the Safety checker could not judge waits out a wall; the PR is not given up at its head](upkeep/issues/71-checker-outage-is-a-wall-not-a-give-up.md) | bug | done |
| [UPK-72 — The tab strip stays where you scroll it, and its tooltip hides while it scrolls](upkeep/issues/72-tab-strip-keeps-its-scroll-and-drops-a-stale-tooltip.md) | bug | done |
| [UPK-73 — A failed last call folds a report only when the report quotes its answer](upkeep/issues/73-a-failed-last-call-folds-only-reports-that-quote-it.md) | bug | done |
| [UPK-74 — Auto merge Tend dropped by drafting or retargeting a PR comes back once the PR is ready](upkeep/issues/74-auto-merge-tend-dropped-comes-back.md) | bug | done |
| [UPK-75 — Safety honours Brian's word given in another session by asking that session's own reviewer](upkeep/issues/75-safety-asks-the-reviewer-where-brian-spoke.md) | bug | done |
| [UPK-76 — A Safety outage mails the PRs lead once, and the lane wakes when the checker answers](upkeep/issues/76-safety-outage-mails-once-and-wakes-when-the-checker-answers.md) | bug | done |
| [UPK-77 — The PRs lead reports a refused press as refused, and the ADR refusal names the adr label](upkeep/issues/77-lead-reports-refused-press-as-refused.md) | bug | done |
| [UPK-78 — When Safety keeps answering "unavailable", one alert reaches Brian and the keeper within minutes](upkeep/issues/78-safety-outage-alerts-once.md) | bug | done |
| [UPK-79 — Builders run the repo-wide tests that read station source before they push](upkeep/issues/79-builders-run-station-source-gates.md) | bug | done |
| [UPK-80 — Safety's "did Brian say it" question shows what each of his replies answered, so "do both" counts](upkeep/issues/80-safety-shows-what-brian-replied-to.md) | bug | done |
| [UPK-81 — The moved-conversation test checks the move line is gone, not that the run home is silent](upkeep/issues/81-moved-conversation-test-waits-for-thinking.md) | bug | done |
| [UPK-82 — A devbox hiccup no longer costs local sessions their tools, and a builder that stops mid-build is woken](upkeep/issues/82-devbox-hiccup-keeps-local-tools-and-wakes-builders.md) | bug | done |
| [UPK-83 — Prune tests that add little, debating every chunk before it goes](upkeep/issues/83-prune-low-value-tests.md) | bug | done |
| [UPK-84 — The test gate runs each shard's files in parallel, and a flaky file costs one rerun, not the whole gate](upkeep/issues/84-test-gate-parallel-and-rerun.md) | bug | done |
| [UPK-85 — Tests clean up their temp dirs, and two contended test files get fast](upkeep/issues/85-tests-clean-temp-dirs-and-contended-files.md) | bug | done |
| [UPK-86 — Each test shard isolates its files only when that is measured to pay, and a shard's wall time is its own](upkeep/issues/86-test-gate-isolation-by-shard.md) | bug | done |
| [UPK-87 — checkLogs reads CI logs that hold terminal color codes, and strips them](upkeep/issues/87-check-logs-terminal-escapes.md) | bug | done |
| [UPK-88 — Released conversations go back to their agent at boot once the stations are hosted](upkeep/issues/88-released-returns-arm-after-stations-live.md) | bug | done |
| [UPK-89 — The PRs station's restore hook answers before the worker's clone is back, and prs.send retries a failed restore once](upkeep/issues/89-prs-restore-hook-answers-before-the-clone.md) | bug | done |
| [UPK-90 — Auto-merge refused for missing workflow scope is silent: name the PR and tell Brian once](upkeep/issues/90-workflow-scope-refusal-names-the-pr.md) | bug | done |
| [UPK-91 — askBrianSaid finds the session from the label Safety itself prints](upkeep/issues/91-ask-brian-said-accepts-safety-labels.md) | bug | done |
| [UPK-92 — The PRs nudge retries a failed CodeRabbit answer, resolves on a rate limit, and asks only when CodeRabbit can run](upkeep/issues/92-prs-nudge-retries-and-resolves-coderabbit.md) | bug | done |
| [UPK-93 — Upkeep frees a builder's clone when its report is finished, and sweeps the clones it left behind](upkeep/issues/93-upkeep-frees-finished-builders-clones.md) | bug | done |
| [UPK-94 — Backlog: a usage limit is not a failure, a given-up lane rests its worker, and a late report waits on the ticket](upkeep/issues/94-backlog-usage-limits-are-not-give-ups.md) | bug | done |
| [UPK-95 — Pantry stops an exited Worker's database after a grace, starts it on revive, and releases leases Workers no longer names](upkeep/issues/95-pantry-pauses-exited-holders-releases-unknown-ones.md) | bug | done |
| [UPK-96 — sync-setup runs the station tests through the install gate's shard runner, not plain `bun test`](upkeep/issues/96-sync-setup-runs-station-tests-through-the-shard-runner.md) | bug | done |
| [UPK-97 — Questions for Brian always go on the board, carry enough to backtrack, and sit in one place he can answer them all](upkeep/issues/97-questions-go-on-the-board-and-carry-enough-to-backtrack.md) | bug | done |
| [UPK-98 — Clones of finished, ended and unnamed workers are freed: tool output is not the owner's, and a kept clone names the path that kept it](upkeep/issues/98-idle-worker-clones-are-reclaimed.md) | bug | done |
| [UPK-99 — Board pages can link an element to a session, as boxes can](upkeep/issues/99-board-pages-link-an-element-to-a-session.md) | bug | done |
| [UPK-100 — Pantry skips port blocks something else holds, and moves a start whose ports are taken to the next free block instead of refusing](upkeep/issues/100-pantry-skips-port-blocks-something-else-holds.md) | bug | done |
| [UPK-101 — Stations respect Brian's working hours: no Slack posts off-hours, only the allowed bots review, and an at-risk due date gets asked about](upkeep/issues/101-stations-respect-working-hours.md) | bug | done |
| [UPK-102 — Pantry's page shows only real database trouble, cleans failed databases, ends paused leases, and reads row by row](upkeep/issues/102-pantry-page-shows-real-trouble-and-cleans-up.md) | bug | done |
| [UPK-103 — One holder per PR: the PR lease, with every write fed](upkeep/issues/103-one-holder-per-pr-the-pr-lease.md) | bug | done |
| [UPK-104 — Sending while a file is still attaching sends at once and finishes attaching behind a loader](upkeep/issues/104-send-while-attaching.md) | bug | done |
| [UPK-105 — Upkeep runs as many builders at once as its buildersAtOnce setting allows, six unless set](upkeep/issues/105-builders-at-once-is-a-setting.md) | bug | done |
| [UPK-106 — A project's workflow file can't hand a Worker the PRs station's jobs](upkeep/issues/106-project-files-never-hand-workers-prs-jobs.md) | bug | done |
| [UPK-107 — Nothing in an ask, its answer or a mail is refused for length: long text is attached the way a long message is](upkeep/issues/107-long-text-in-asks-and-mail-is-attached.md) | bug | done |
| [UPK-108 — A project lead is a desk and a board: its chat beside a status page the station keeps, linking every session](upkeep/issues/108-project-lead-desk-and-board.md) | bug | done |
| [UPK-109 — Stop is always there while a message is on its way, and Stop before any output pulls the message back into the composer](upkeep/issues/109-stop-pulls-an-unanswered-message-back.md) | bug | done |
| [UPK-110 — The questions widget redraws after a board revision clash instead of dropping the draw](upkeep/issues/110-questions-widget-redraws-after-revision-clash.md) | bug | done |
| [UPK-111 — Upkeep's pass, health run and actions stop when told, and no pass runs for 10 minutes](upkeep/issues/111-upkeep-stops-when-told.md) | bug | done |
| [UPK-112 — A fresh Safety reviewer is handed Brian's standing words in the conversation it gates](upkeep/issues/112-safety-reviewer-keeps-brians-standing-words.md) | bug | done |
| [UPK-113 — Monitor checks can read GitHub again: a refused command fails at once naming what's allowed, and timeoutMs bounds Safety's judgement too](upkeep/issues/113-monitors-read-github-again.md) | bug | done |
| [UPK-114 — A brief timeout reaching the devbox no longer drops its actions from agents' tool lists](upkeep/issues/114-remembered-remote-discovery.md) | bug | done |
| [UPK-115 — Code blocks in chat get a Copy press, so text an agent hands over lands on the person's own clipboard](upkeep/issues/115-code-blocks-have-a-copy-press.md) | bug | done |
| [UPK-116 — Gates are locks: a gated PR stays a draft and does not merge](upkeep/issues/116-gates-are-locks.md) | bug | done |
| [UPK-117 — An agent hands the person a file: it downloads to the Mac by itself, with progress, listed per session](upkeep/issues/117-agents-give-the-person-files.md) | bug | done |
| [UPK-118 — Stop wins over everything in flight: a tool result, queued delivery, steer or wake never restarts a stopped turn](upkeep/issues/118-stop-wins-over-everything-in-flight.md) | bug | done |
| [UPK-119 — watchSlack reads the Slack login in the station, not through a shell command Safety refuses](upkeep/issues/119-watch-slack-reads-login-in-station.md) | bug | done |
| [UPK-120 — Each build carries its station types and installs them when it starts, so the station sync checks against what is running](upkeep/issues/120-station-types-ship-with-the-build.md) | bug | done |
| [UPK-121 — One lock keeper per project, and restacks told bottom-up](upkeep/issues/121-one-lock-keeper-per-project.md) | bug | done |
| [UPK-122 — Safety's cross-session check allows a step that serves an order Brian gave in the other session](upkeep/issues/122-brian-said-covers-steps-serving-his-order.md) | bug | done |
| [UPK-123 — A station reloading under live work never kills the daemon](upkeep/issues/123-a-station-reload-never-kills-the-daemon.md) | bug | done |
| [UPK-124 — Safety's own model passes its price rule even when the catalog has no price for it](upkeep/issues/124-safety-pins-declared-model-prices.md) | bug | done |
| [UPK-125 — PRs actions on a merged or untracked PR say so, instead of "Only your pull requests…"](upkeep/issues/125-pr-refusals-say-why.md) | bug | done |
| [UPK-126 — Safety's judge and Pantry's loop stop when told](upkeep/issues/126-safety-judge-and-pantry-loop-stop-when-told.md) | bug | done |
| [UPK-127 — checkLogs reads the end of a CI log over 8 MiB instead of failing](upkeep/issues/127-check-logs-reads-the-end-of-a-huge-log.md) | bug | done |
| [UPK-128 — After a restart, Upkeep revives resting builders at once instead of holding them two hours later](upkeep/issues/128-resting-builders-revived-after-restart.md) | bug | done |
| [UPK-129 — PRs fixers do not hold a squash or force-with-lease push a reviewer asked for](upkeep/issues/129-requested-branch-rewrites-are-not-held.md) | bug | done |
| [UPK-130 — Brian hears about a new question from an agent he isn't looking at, in Tend and on macOS](upkeep/issues/130-new-questions-notify.md) | bug | done |
| [UPK-131 — The log watcher says when each error last happened and files only errors that are still happening](upkeep/issues/131-log-watcher-files-only-current-errors.md) | bug | done |
| [UPK-132 — The Questions page keeps its questions, and half-typed answers, through a dropped connection](upkeep/issues/132-questions-survive-a-dropped-connection.md) | bug | done |
| [UPK-133 — Safety's gated-sessions pass stops when told, like its judge](upkeep/issues/133-safety-gated-pass-stops-when-told.md) | bug | done |
| [UPK-134 — Questions page: open the asking agent and its board, group or filter by session, and sort](upkeep/issues/134-questions-page-opens-the-asker-groups-filters-and-sorts.md) | bug | done |
| [UPK-135 — The devbox connection stays up while it still carries data, and reads retry across a reconnect](upkeep/issues/135-devbox-connection-stays-up-while-it-carries-data.md) | bug | done |
| [UPK-136 — A station refusing bad input is logged as an answer, not as a daemon error the log watcher files](upkeep/issues/136-station-refusals-log-as-answers.md) | bug | done |
| [UPK-137 — Mail to a session whose checkout is gone stops retrying, and its sender hears why](upkeep/issues/137-mail-to-a-gone-checkout-stops-retrying.md) | bug | done |
| [UPK-138 — A session moved to another station keeps its Tend tools](upkeep/issues/138-moved-session-keeps-its-tend-tools.md) | bug | done |
| [UPK-139 — permissions.judge stops waiting for the checker when its call is cancelled](upkeep/issues/139-permissions-judge-stops-waiting-when-its-call-is-cancelled.md) | bug | done |
| [UPK-140 — A tool call that arrives while its session is moving keeps its Tend tools](upkeep/issues/140-call-during-a-move-keeps-its-tend-tools.md) | bug | done |
| [UPK-141 — A tools listing that races its session's move is not logged as a stuck session](upkeep/issues/141-a-move-in-flight-is-not-logged-as-a-stuck-session.md) | bug | done |
| [UPK-142 — The usage-limit handoff tells the new agent it owns the work, not that it fills in until the old one returns](upkeep/issues/142-handoff-tells-the-new-agent-it-owns-the-work.md) | bug | done |
| [UPK-143 — A PRs press that worked on GitHub reports success when its follow-up mail fails](upkeep/issues/143-a-press-that-worked-reports-success-when-its-follow-up-mail-fails.md) | bug | done |
| [UPK-144 — The Backlog loop stops when told](upkeep/issues/144-backlog-loop-stops-when-told.md) | bug | done |
| [UPK-145 — Questions page filters live in ⌘K like every other page, with sessions you can tell apart](upkeep/issues/145-questions-filters-live-in-cmd-k.md) | bug | done |
| [UPK-146 — A garbled GitHub reply shrinks the PRs page instead of failing the pass](upkeep/issues/146-a-garbled-github-reply-shrinks-the-page-instead-of-failing-the-pass.md) | bug | done |
| [UPK-147 — PRs page names who holds a PR's lease, what for and since when](upkeep/issues/147-prs-page-names-who-holds-a-prs-lease.md) | bug | done |
| [UPK-148 — Backlog asks about due dates only on projects Brian leads](upkeep/issues/148-backlog-asks-about-due-dates-only-on-projects-brian-leads.md) | bug | done |
| [UPK-149 — sessions.transcript stops when its call is cancelled](upkeep/issues/149-sessions-transcript-stops-when-cancelled.md) | bug | done |
| [UPK-150 — PRs page: Running shows only PRs a worker is on; queued and stuck PRs get their own groups](upkeep/issues/150-prs-running-shows-only-live-workers.md) | bug | done |
| [UPK-151 — A session can learn its own callsign, so it knows when the board names it](upkeep/issues/151-a-session-learns-its-own-callsign.md) | bug | done |
| [UPK-152 — A lane worker whose checkout was freed is replaced, not retried forever](upkeep/issues/152-a-worker-whose-checkout-was-freed-is-replaced-not-retried.md) | bug | done |
| [UPK-153 — A stacked PR rebased before the PRs station saw its base merge is marked ready](upkeep/issues/153-a-stack-rebase-done-before-the-station-saw-the-merge-is-done.md) | bug | done |
| [UPK-154 — One filter library, in ⌘K and the Filters button, saved by the daemon per page](upkeep/issues/154-one-filter-library-saved-in-the-daemon.md) | bug | done |
| [UPK-155 — A PR's finished fixer lets go of its lease, and a short head is refused](upkeep/issues/155-a-prs-finished-fixer-lets-go-of-its-lease.md) | bug | done |
| [UPK-156 — Sidebar: a folded station shows only the path to the selected row; rows hold their own station's sessions](upkeep/issues/156-folded-sidebar-shows-only-the-path-to-the-selected-row.md) | bug | done |
| [UPK-157 — Every PR of Brian's either moves or asks him: the PRs station enforces a progress invariant with an unblock ladder](upkeep/issues/157-prs-every-pr-moves-or-asks.md) | bug | done |
| [UPK-158 — Boot revive skips a session that was removed before its turn, and does not log it as an error](upkeep/issues/158-boot-revive-skips-a-removed-session.md) | bug | done |
| [UPK-159 — PRs ladder asks once per reason, offers "Request review from …", and shows why a PR is stalled](upkeep/issues/159-prs-ladder-asks-once-per-reason.md) | bug | done |
| [UPK-160 — PRs reviewer rule: Brian sets "request @login on my ready, green PRs", shown on the PRs page until he clears it](upkeep/issues/160-prs-reviewer-rule.md) | bug | done |
| [UPK-161 — Filters part 2: Backlog and PRs use only the filtering library; their own filter code is deleted](upkeep/issues/161-backlog-and-prs-use-only-the-filtering-library.md) | bug | done |
| [UPK-162 — Mail to a session that is archiving or put to rest says plainly what happens, and senders hear once the archive finishes](upkeep/issues/162-mail-to-archiving-or-rested-session.md) | bug | done |
| [UPK-163 — Menu items never overlap: long labels truncate with a tooltip; PR rebase says "Rebase onto #<parent>"](upkeep/issues/163-menu-items-never-overlap.md) | bug | done |
| [UPK-164 — A secret ask with a sign-in address shows an "Open sign-in page" link, and a failed auto-open is not final](upkeep/issues/164-secret-asks-show-a-sign-in-link.md) | bug | done |
| [UPK-165 — A PR's settled lane hands its lease back, and Push names why it refuses](upkeep/issues/165-a-prs-settled-lane-hands-its-lease-back-and-push-names-its-refusal.md) | bug | done |
| [UPK-166 — Only Brian names reviewers: the PRs station and its workers refuse reviewer requests he didn't make](upkeep/issues/166-only-brian-names-reviewers.md) | bug | done |
| [UPK-167 — An agent's sessions.send reaches a session on another machine, signed with the sender's callsign](upkeep/issues/167-agent-mail-reaches-a-session-on-another-machine.md) | bug | done |
| [UPK-168 — The PRs loop skips a worker whose session vanished mid-tick instead of failing whole](upkeep/issues/168-prs-roster-skips-a-worker-whose-session-vanished.md) | bug | done |
| [UPK-169 — A reload landing can't be reported while the setup checkout holds unsynced station or lib files; sync-setup names everything it wrote](upkeep/issues/169-a-reload-landing-needs-a-committed-pushed-setup.md) | bug | done |
| [UPK-170 — A session's tool list keeps its station's grants when a move or a program switch overtakes the declaration](upkeep/issues/170-tools-listing-survives-a-declaration-overtaken-by-a-move-or-switch.md) | bug | done |
| [UPK-171 — A Worker whose idle clone was freed is a Worker again when its session works again, grants included](upkeep/issues/171-a-revived-worker-whose-idle-clone-was-freed-gets-its-grants-back.md) | bug | done |
| [UPK-172 — A peer daemon's admission of a forwarded agent call is final, for station actions and sessions.send alike](upkeep/issues/172-a-peer-daemons-admission-of-forwarded-agent-calls-is-final.md) | bug | done |
| [UPK-173 — Mail to a session that is compacting or switching its program waits quietly, and surfaces once only if that sticks](upkeep/issues/173-mail-waits-out-a-busy-program-quietly.md) | bug | done |
| [UPK-174 — A worker's active monitors live on its board as a Workers-drawn box, and a firing monitor shows as one quiet line in its conversation](upkeep/issues/174-monitors-on-the-worker-board-and-one-quiet-line-per-firing.md) | bug | done |
| [UPK-175 — Every press on a question card works or says why: an asker that's gone, replaced or out of reach is named](upkeep/issues/175-every-press-on-a-question-card-works-or-says-why.md) | bug | done |
| [UPK-176 — PRs station: one progress comment per review or fix run, edited in place, naming what we check and the experiments we run](upkeep/issues/176-prs-progress-comment-edited-in-place.md) | bug | done |
| [UPK-177 — Log groups keep each failure's reason and its subjects apart, and mail to a resting session revives it or waits quietly](upkeep/issues/177-log-groups-keep-reasons-and-subjects-apart.md) | bug | done |
| [UPK-178 — A provider's content_filter refusal hands the conversation to a configured refusal fallback (Kimi K3 by default)](upkeep/issues/178-provider-refusal-hands-over-to-refusal-fallback.md) | bug | done |
| [UPK-179 — A builder start stopped or reloaded between spawn and lease never leaves a second builder on the case](upkeep/issues/179-one-builder-per-case-even-when-a-start-is-stopped.md) | bug | done |
| [UPK-180 — A fix lane whose worker went quiet without reporting settles as pushed, or asks Brian once](upkeep/issues/180-a-fix-lane-whose-worker-went-quiet-settles-or-asks.md) | bug | done |
| [UPK-181 — Workers and workflow sub-Workers can ask for a PR's lease, so a lease hand-off no longer waits on Brian](upkeep/issues/181-workers-and-workflow-sub-workers-ask-for-pr-leases.md) | bug | done |
| [UPK-182 — Mail from an agent on a remote machine reaches a session on the Mac, and a refusal says unreachable instead of "does not exist"](upkeep/issues/182-agent-mail-from-a-remote-machine-reaches-the-mac.md) | bug | done |
| [UPK-183 — The PRs page shows who holds each PR's lease, and Brian gives, grants or denies it there](upkeep/issues/183-prs-page-shows-and-hands-over-a-prs-lease.md) | bug | done |
| [UPK-184 — A person's or a station's message held behind a turn waits through a rest and goes when the session wakes](upkeep/issues/184-held-prompts-wait-through-a-rest.md) | bug | done |
| [UPK-185 — PR comments: quieter leaves, a loading phrase and a sign-off that change each time, and no "(running as @brian)"](upkeep/issues/185-pr-comments-quieter-leaves-varied-words.md) | bug | done |
| [UPK-186 — An agent can request the reviewer Brian named in its own conversation, checked by its Safety reviewer against his words](upkeep/issues/186-request-review-on-brians-words.md) | bug | done |
| [UPK-187 — A self-review is told not to report progress, and a stray call is answered quietly](upkeep/issues/187-self-review-keeps-no-progress-quietly.md) | bug | done |
| [UPK-188 — files.given stops waiting when its call is cancelled](upkeep/issues/188-files-given-stops-when-cancelled.md) | bug | done |
| [UPK-189 — The questions widget's retry waits for queued board patches before it re-reads](upkeep/issues/189-questions-widget-retry-waits-for-the-writer-queue.md) | bug | done |
| [UPK-190 — Pantry frees databases leased to gone sessions, caps how many run, and says why a start failed](upkeep/issues/190-pantry-frees-gone-leases-and-caps-running.md) | bug | done |
| [UPK-191 — A filing's title is clipped before it is stored, and one bad filing no longer takes the PRs station down](upkeep/issues/191-filings-store-clipped-and-heal-on-read.md) | bug | done |
| [UPK-192 — A finding cut mid-emoji stays whole, and one PR's GitHub throw troubles that PR instead of failing every PRs pass](upkeep/issues/192-one-prs-github-throw-no-longer-fails-the-pass.md) | bug | done |
| [UPK-186 — files.given stops waiting when its call is cancelled](upkeep/issues/186-files-given-stops-when-cancelled.md) | bug | done |
| [UPK-193 — A fresh named Pantry lease is seeded like main and answers with its own env file](upkeep/issues/193-named-pantry-lease-seeded-with-env-file.md) | bug | done |
| [UPK-194 — A stall question the PRs station asked is withdrawn once its PR no longer needs it](upkeep/issues/194-stall-questions-withdrawn-once-cleared.md) | bug | done |
| [UPK-195 — Pi gets Tend's presence like every other program, so its workers give files with files.give instead of pointing at a path on their machine](upkeep/issues/195-pi-gets-tends-presence-and-gives-files.md) | bug | done |
| [UPK-196 — A Worker standing in a workflow node holds Workers' monitor actions](upkeep/issues/196-workflow-node-workers-hold-monitors.md) | bug | done |
| [UPK-197 — A monitor's GitHub read is answered as it arrives, and a monitor can wake another session](upkeep/issues/197-monitor-gh-reads-answered-at-once-and-monitors-wake-sessions.md) | bug | done |
| [UPK-198 — A Pi conversation moves back to its returned agent while that agent is mid-turn](upkeep/issues/198-pi-prompts-queue-behind-a-running-turn.md) | bug | done |
| [UPK-199 — The install gate decides by events, not by how fast a busy Mac is](upkeep/issues/199-install-gate-decides-by-events-not-wall-clock.md) | bug | done |
| [UPK-200 — install:local lands its release commit even when a builder landed during the install](upkeep/issues/200-release-push-rebases-onto-a-moved-main.md) | bug | done |
| [UPK-201 — A LiteLLM key tag is its own credential, and each limit window keeps its own mark](upkeep/issues/201-pi-key-tags-are-credentials-and-each-window-keeps-its-mark.md) | bug | done |
| [UPK-202 — Each reason to leave has its own way back, and Tend shows "free again at"](upkeep/issues/202-each-reason-to-leave-has-its-own-way-back.md) | bug | done |
| [UPK-203 — One routing module decides when a conversation leaves and comes back, and moves it up to the best free rung at every reset](upkeep/issues/203-one-routing-module-moves-up-to-the-best-free-rung.md) | bug | done |
| [UPK-204 — PRs station rebases a conflicting draft on its own, rebase only](upkeep/issues/204-prs-rebases-a-conflicting-draft-on-its-own.md) | bug | done |
| [UPK-205 — A cancelled tools listing stops waiting on station moves and declarations](upkeep/issues/205-a-cancelled-tools-listing-stops-waiting.md) | bug | done |
| [UPK-206 — A session moved to another station lists that station's actions before its mail is spoken, and says so on its row when it can't](upkeep/issues/206-a-moved-session-lists-its-new-stations-actions-before-its-mail.md) | bug | done |
| [UPK-207 — A station's request line reads in plain words, not its own name and an internal kind](upkeep/issues/207-station-request-line-reads-in-plain-words.md) | bug | done |
| [UPK-208 — A cancelled station action call leaves at once with the stop's reason](upkeep/issues/208-a-cancelled-station-action-call-leaves-at-once.md) | bug | done |
| [UPK-209 — The Pull Requests list holds in a narrow pane: every title shows, the press and ⋯ stay inside](upkeep/issues/209-prs-list-holds-in-a-narrow-pane.md) | bug | done |
| [UPK-210 — A hosted station whose source moves on mid-transfer, or whose machine's channel drops, syncs again instead of showing "refused"](upkeep/issues/210-a-moved-source-or-down-channel-retries-the-hosted-sync.md) | bug | done |
| [UPK-211 — A PR lease follows its holder's handoff to Pull Requests, so a waiting asker gets it](upkeep/issues/211-a-pr-lease-follows-its-handoff-to-pull-requests.md) | bug | done |
| [UPK-212 — A large PRs ledger no longer saturates the daemon's main thread](upkeep/issues/212-a-large-prs-ledger-no-longer-saturates-the-daemon.md) | bug | done |
| [UPK-213 — Named ladders serve stations, station fences bound every route, and a spawn resolves its agent where it lands](upkeep/issues/213-named-ladders-serve-stations-inside-their-fences.md) | bug | done |
| [UPK-214 — An approved PR's comments and threads go to follow-ups, never to a fixer whose push dismisses the approval](upkeep/issues/214-approved-pr-comments-go-to-follow-ups-not-a-fixer.md) | bug | done |
| [UPK-215 — A shutdown's let-gos are noted as shutdown's, not filed as trouble](upkeep/issues/215-shutdown-let-gos-are-shutdown-notes-not-errors.md) | bug | done |
| [UPK-216 — A sent New worker draft is finished: the next New worker press starts a new Worker](upkeep/issues/216-a-sent-new-worker-draft-is-finished.md) | bug | done |
| [UPK-217 — Answers to a board's questions are drafted beside its comments and go out with one Send](upkeep/issues/217-board-answers-draft-and-send-with-comments.md) | bug | done |
| [UPK-218 — Pin a conversation to a named ladder; the pin holds until unpinned](upkeep/issues/218-pin-a-conversation-to-a-named-ladder.md) | bug | done |
| [UPK-219 — The remote agents.policy test expects each station's `pinnable`](upkeep/issues/219-remote-agents-policy-expects-pinnable.md) | bug | done |
| [UPK-220 — Stop interrupts the agent at once, every time](upkeep/issues/220-stop-interrupts-at-once.md) | bug | done |
| [UPK-221 — Brian's ladders, credentials and fences: a spent LiteLLM key falls back to the backup key](upkeep/issues/221-brian-ladders-credentials-and-fences.md) | bug | done |
| [UPK-222 — A devbox call that times out names the devbox and the procedure, never "no daemon"](upkeep/issues/222-a-remote-timeout-names-the-remote-machine.md) | bug | done |
| [UPK-223 — The lock keeper hears when a contest settles, and a late ruling is harmless](upkeep/issues/223-lock-keeper-hears-a-settled-contest.md) | bug | done |
| [UPK-224 — The main-thread watch names what held the thread, and a transcript read decodes once](upkeep/issues/224-main-thread-watch-names-what-held-the-thread.md) | bug | done |
| [UPK-225 — One test budget per machine: the install gate goes first, and the named tests stop timing the machine](upkeep/issues/225-one-test-budget-per-machine.md) | bug | done |
| [UPK-226 — The PRs tick names its phase and pull request, and skips a PR whose wait never answers](upkeep/issues/226-prs-tick-names-its-phase-and-skips-a-stalled-pr.md) | bug | done |
| [UPK-227 — A request timeout probes the devbox's link instead of marking it "reconnecting"](upkeep/issues/227-a-request-timeout-probes-the-link-instead-of-marking-the-machine.md) | bug | done |
| [UPK-228 — Pantry pauses holders that are off the board or finished, and a waiting ask names its place and who holds the room](upkeep/issues/228-pantry-pauses-holders-off-the-board.md) | bug | done |
| [UPK-229 — A fix press whose last fixer is gone starts a new fixer instead of refusing](upkeep/issues/229-a-gone-fixer-is-replaced-not-refused.md) | bug | done |
| [UPK-230 — A station's actions stay in a session's tools when a catalogue read fails](upkeep/issues/230-station-actions-survive-a-failed-catalogue-read.md) | bug | done |
| [UPK-231 — A failed update prepare names why the running build could not be read, and tries again on the schedule](upkeep/issues/231-a-failed-prepare-names-its-cause-and-tries-again.md) | bug | done |
| [UPK-232 — Every Pi session is told Tend's actions are in `codemode`, and `tool_code` does not reach them](upkeep/issues/232-pi-names-codemode-as-tends-place.md) | bug | done |
| [UPK-233 — A ladder that a station's fence refuses is surfaced on the station and in its spawn refusal](upkeep/issues/233-a-ladder-its-fence-refuses-is-surfaced.md) | bug | done |
| [UPK-234 — A busy daemon names its callers, reads each session's sent turns once, and stops re-walking an unchanged carry](upkeep/issues/234-busy-daemon-names-its-callers-and-stops-rereading.md) | bug | done |
| [UPK-235 — A reload computes ladder crossings in its one atomic write](upkeep/issues/235-a-reload-folds-ladder-crossings-into-its-one-write.md) | bug | done |
| [UPK-236 — The PRs source read names the step it stalls on and skips a stalled PR instead of the pass](upkeep/issues/236-prs-source-read-names-its-stalled-step.md) | bug | done |
| [UPK-237 — A Claude sign-in whose code is still being checked says so, offers Start over, and shows Claude's refusal](upkeep/issues/237-a-sign-in-code-being-checked-offers-start-over.md) | bug | done |
| [UPK-238 — An account is saved before Tend remembers it, a rung naming a missing account is passed over, and a start the agent settings refuse waits for them to change](upkeep/issues/238-accounts-save-first-and-missing-rungs-are-passed-over.md) | bug | done |
| [UPK-239 — The devbox Workers ladder uses the machine's own Claude sign-in, and the setup names a default ladder so a re-apply replaces the seed](upkeep/issues/239-devbox-workers-uses-own-claude-and-names-default-ladder.md) | bug | done |
| [UPK-240 — The string-built acceptance daemons give station hosting its accounts, so a reload no longer crashes them](upkeep/issues/240-string-built-acceptance-daemons-pass-accounts.md) | bug | done |
| [UPK-241 — A Worker that comes back gets its actions again, a Worker that never reports is briefed twice, and a re-brief names the head just read](upkeep/issues/241-a-returned-worker-gets-its-actions-and-a-silent-one-is-briefed-twice.md) | bug | done |
| [UPK-242 — A probe watches a spent mark that has a reset time, and Settings › Credentials can try a spent account now](upkeep/issues/242-probes-watch-dated-marks-and-try-it-now.md) | bug | done |
| [UPK-243 — A tools listing in an unchanged world answers from caches keyed on what it depends on, and the Mac stops re-reading the devbox's catalogue on every listing](upkeep/issues/243-tools-listings-answer-from-revision-keyed-caches.md) | bug | done |
| [UPK-244 — Brian's setup: the devbox ladders keep their Pi-key probes when the setup is re-applied](upkeep/issues/244-devbox-ladders-keep-their-pi-key-probes.md) | bug | done |
| [UPK-245 — A ladder can serve "every station no other ladder names", so workflow stations keep a fallback when the setup is re-applied](upkeep/issues/245-a-ladder-serves-the-rest.md) | bug | done |
| [UPK-246 — PRs: a review filed at a head the author force-pushed away reviews again, and a review GitHub refuses is told to the lead once](upkeep/issues/246-a-review-at-a-gone-head-reviews-again.md) | bug | done |
| [UPK-247 — PRs: a reload never leaves a red line on a row, and a card refusal clears once the card is drawn](upkeep/issues/247-a-reload-is-not-a-red-line-on-a-pr.md) | bug | done |
| [UPK-248 — Upkeep's writeSpec answers as soon as the spec is saved, not after every queued builder has started](upkeep/issues/248-keeper-actions-answer-before-their-follow-up.md) | bug | done |
| [UPK-249 — A gh write that times out is retried or checked instead of refused, and the PRs station batches its GitHub calls](upkeep/issues/249-github-writes-retry-and-batch.md) | bug | done |
| [UPK-250 — A session's bridge stops asking for tools on every change feed frame, and a session that owes a listing is asked again only when it changes](upkeep/issues/250-a-bridge-lists-tools-once-per-real-change.md) | bug | done |
| [UPK-251 — PRs: GitHub calls run four at a time, and a pass that waits in line says so](upkeep/issues/251-github-calls-run-side-by-side.md) | bug | done |
| [UPK-252 — PRs: a watch can fire on a new push, so "on every push, comment X" runs without a session](upkeep/issues/252-a-pr-watch-fires-on-a-new-head.md) | bug | done |
| [UPK-253 — The session archive is a slim index over one cold record per session, and sessions.archived answers by revision](upkeep/issues/253-the-archive-is-a-slim-index-over-cold-records.md) | bug | done |
| [UPK-254 — PRs: a narrow resolveCodeRabbit action the lead holds, so a watch asks CodeRabbit to resolve on every push](upkeep/issues/254-prs-resolve-coderabbit-action.md) | bug | done |
| [UPK-255 — Lanes: card-refusal and dead-worker errors saved before R-355 clear when the memory is read](upkeep/issues/255-saved-card-and-dead-worker-errors-clear-on-load.md) | bug | done |
| [UPK-256 — A PRs Worker the roster archived, or one just handed over from Workers, keeps its PRs actions; a stranger gets only report](upkeep/issues/256-a-prs-worker-the-roster-lost-keeps-its-actions.md) | bug | done |
| [UPK-257 — A session's bridge announces "tool list changed" only when its own scope revision moves](upkeep/issues/257-a-bridge-announces-only-its-own-scope-revision.md) | bug | done |
| [UPK-258 — PRs takes back a lease whose holding Worker has stopped](upkeep/issues/258-prs-takes-back-a-lease-from-an-exited-worker.md) | bug | done |
| [UPK-259 — Approval follow-ups are titled "[Follow-up from THE-X]" and related to the PR's ticket in Linear, and the ones already filed are backfilled](upkeep/issues/259-approval-followups-name-and-relate-the-prs-ticket.md) | bug | done |
| [UPK-260 — Backlog's lane follows a Workers retry to the replacement session](upkeep/issues/260-backlog-follows-a-workers-retry-to-the-replacement-session.md) | bug | done |
| [UPK-261 — A Worker gives back its own Pantry database: releaseDatabase no longer demands a holder](upkeep/issues/261-a-worker-gives-back-its-own-pantry-database.md) | bug | done |
| [UPK-262 — A posted Tend review deletes its progress comment, so the PR shows its checklist once](upkeep/issues/262-a-posted-review-deletes-its-progress-comment.md) | bug | done |
| [UPK-263 — Station change detection walks both records once instead of round-tripping them through JSON](upkeep/issues/263-station-change-detection-walks-records-once.md) | bug | done |
| [UPK-264 — Retiring finished fixers never stops a PRs pass: each archive gets the subject limit and a pass archives at most eight](upkeep/issues/264-retiring-finished-fixers-never-stops-a-prs-pass.md) | bug | done |
| [UPK-265 — A released PR lease stays released until its old holder asks or pushes](upkeep/issues/265-a-released-pr-lease-stays-released.md) | bug | done |
| [UPK-266 — The report mailbox and Backlog's lane state are never written in place, and a torn mailbox no longer stops every settle](upkeep/issues/266-report-mailbox-and-lane-state-are-never-written-in-place.md) | bug | done |
| [UPK-267 — A workflow ends with its orchestrator, however the orchestrator went, and the Lead can end one on Brian's word](upkeep/issues/267-workflow-stations-end-with-their-orchestrator.md) | bug | done |
| [UPK-268 — Upkeep never loses a machine's reports quietly, and asks each machine only for reports changed since it last read](upkeep/issues/268-upkeep-never-loses-a-machines-reports-quietly.md) | bug | done |
| [UPK-269 — PR leases follow the Worker that holds them, and Brian can list and reassign them](upkeep/issues/269-pr-leases-follow-the-worker-lifecycle.md) | bug | done |
| [UPK-270 — A station whose owner left sends its sessions home, and its former owner or Brian can clear it](upkeep/issues/270-a-station-whose-owner-left-sends-its-sessions-home.md) | bug | done |
| [UPK-271 — PR merge rules in code: merge order, a preconditions banner and draft/undraft, and no merge or auto-merge while a rule is unmet](upkeep/issues/271-pr-merge-rules-in-code.md) | bug | done |
| [UPK-272 — Safety names a provider refusal and holds while the key is out of budget](upkeep/issues/272-safety-names-a-provider-refusal-and-holds-while-the-key-is-out-of-budget.md) | bug | done |
| [UPK-273 — Upkeep's keeper messages any Worker on any machine and reads every machine's reports and logs through Tend, with no ssh](upkeep/issues/273-keeper-reaches-every-machine-through-tend.md) | bug | done |
| [UPK-274 — Only starting an agent waits for memory: a PRs pass never waits on a queued session, a station write shows as itself, and a Safety judgment starts ahead](upkeep/issues/274-only-starting-an-agent-waits-for-memory.md) | bug | done |
| [UPK-275 — The memory line counts memory that really exists: reservations end when the work runs, agent starts ask what their program uses, and small asks go ahead](upkeep/issues/275-the-memory-line-counts-memory-that-really-exists.md) | bug | done |
| [UPK-276 — "N new questions" notices no longer stack; a new one replaces the one standing](upkeep/issues/276-new-questions-notices-replace-the-one-standing.md) | bug | done |
| [UPK-277 — Safety reads the provider's real refusal from a failed reviewer, so the budget outage is named and held](upkeep/issues/277-safety-reads-the-providers-real-refusal-from-a-failed-reviewer.md) | bug | done |
| [UPK-278 — Upkeep mails its keeper when any station on any machine starts failing in its own code](upkeep/issues/278-upkeep-mails-its-keeper-when-a-station-fails.md) | bug | done |
| [UPK-279 — A session held for its agent's limit wakes when the limit resets, even if its process was released while held](upkeep/issues/279-a-session-released-while-held-wakes-at-the-reset.md) | bug | done |
| [UPK-280 — PRs reads a live worker as running, and never gives up on one it could not see](upkeep/issues/280-prs-reads-live-workers-as-running-and-never-fails-an-unseen-one.md) | bug | done |
| [UPK-281 — When a model key answers again after an outage, everyone it blocked hears once that Safety and the PRs workers are back](upkeep/issues/281-safety-tells-every-refused-session-the-key-is-back.md) | bug | done |
| [UPK-282 — Off-hours Slack refusal offers scheduling, allows a send scheduled into working hours, and honors Brian's in-session override](upkeep/issues/282-off-hours-slack-refusal-offers-scheduling-and-honors-override.md) | bug | done |
| [UPK-283 — Messages sent while a conversation moves to another agent queue and are delivered after the move, instead of being refused](upkeep/issues/283-messages-during-a-move-queue-instead-of-being-refused.md) | bug | done |
| [UPK-284 — A Worker keeps its PR leases while its checkout holds unpushed work on the branch, and a dropped lease goes to its supervisor, not the PRs pool](upkeep/issues/284-a-worker-keeps-leases-while-it-holds-unpushed-work.md) | bug | done |
| [UPK-285 — A session resting between turns keeps its PR leases, and a stopped one is told once](upkeep/issues/285-a-resting-session-keeps-its-pr-leases.md) | bug | done |
| [UPK-286 — The usage-limit chip and Settings row name the account, the provider's reason and what Tend does next](upkeep/issues/286-usage-limit-names-account-reason-and-next-step.md) | bug | done |
| [UPK-287 — A spent account is tried again automatically, not only when a ladder names a probe or Brian presses Try it now](upkeep/issues/287-a-spent-account-is-tried-again-automatically.md) | bug | done |
| [UPK-288 — Any agent can close a stale or already-answered question, and questions of archived sessions close themselves](upkeep/issues/288-any-agent-closes-a-stale-question-and-archived-asks-close.md) | bug | done |
| [UPK-289 — Follow-ups of a follow-up-built PR wait for Brian's spec; only first-generation quick wins build at once](upkeep/issues/289-followups-of-a-followup-wait-for-brians-spec.md) | bug | done |
| [UPK-290 — The devbox stays connected when busy: one missed probe no longer redials, a reconnect doesn't re-sync unchanged stations, and the hot polling is cut](upkeep/issues/290-a-busy-devbox-stays-connected-and-a-redial-resyncs-nothing.md) | bug | done |
| [UPK-291 — Answer answers in one press; it no longer drafts a board comment that needs Send](upkeep/issues/291-answer-answers-in-one-press.md) | bug | done |
| [UPK-292 — The Mac's station hosting pass costs nothing for an unchanged station and never blocks the main thread](upkeep/issues/292-hosting-pass-skips-unchanged-stations-and-is-named.md) | bug | done |
| [UPK-293 — A missing local forward to the devbox re-opens only the forward; the SSH master stays up](upkeep/issues/293-a-missing-forward-reopens-only-the-forward.md) | bug | done |
| [UPK-294 — An unchanged station never re-syncs after a relink, even when the publication grant is re-minted](upkeep/issues/294-a-relink-that-re-mints-a-grant-resyncs-nothing.md) | bug | done |
| [UPK-295 — Tend runs Claude Code and Codex only on accounts it added, and an expired sign-in raises the same flow as gcloud's](upkeep/issues/295-claude-code-and-codex-run-only-on-added-accounts.md) | bug | done |
| [UPK-301 — Pi gets a "chatgpt" account on the ChatGPT subscription, signed in like Claude Code; Safety and PRs start on it and fall back to the automations key](upkeep/issues/301-pi-runs-on-the-chatgpt-subscription.md) | bug | done |
| [UPK-296 — Board and view streams to and from the devbox go over the bulk connection, so small requests never wait behind megabytes](upkeep/issues/296-bulk-transfers-ride-the-bulk-forward.md) | bug | done |
| [UPK-297 — A PR watch armed after a push waits for the new head and never fires for the one before it](upkeep/issues/297-a-pr-watch-armed-after-a-push-waits-for-the-new-head.md) | bug | done |
| [UPK-298 — Tool catalogues and capability declarations are rebuilt only when an input they read changes](upkeep/issues/298-catalogues-and-declarations-rebuild-only-on-their-inputs.md) | bug | done |
| [UPK-299 — Backlog's due-date questions reach Brian only for projects he leads, once per project and date, never for a past date, and a closed one never notifies again](upkeep/issues/299-backlog-due-date-asks-only-for-led-projects-and-closed-asks-never-notify.md) | bug | done |
| [UPK-300 — A station declaration that grants none of its actions is asked again, so a session's actions come back within a minute, not twenty](upkeep/issues/300-a-declaration-that-grants-none-is-asked-again.md) | bug | done |
| [UPK-302 — A freed PR lease goes straight to the session waiting on askLease, never to a supervisor that didn't ask, and never back to the session that released it](upkeep/issues/302-a-freed-pr-lease-goes-to-the-waiting-asker-never-a-supervisor.md) | bug | done |
| [UPK-303 — Pull Requests asks Brian itself for the reviewers an agent requested, and tells the agent his answer](upkeep/issues/303-pull-requests-asks-brian-for-an-agents-reviewers.md) | bug | done |
| [UPK-304 — The lease and custody tests that spawn real processes pass whatever the machine load, so a busy Mac never blocks a release](upkeep/issues/304-lease-and-custody-tests-pass-whatever-the-load.md) | bug | done |
| [UPK-305 — An added Claude Code account shares Brian's Claude Code setup and keeps only its sign-in and usage state to itself](upkeep/issues/305-claude-code-account-shares-brians-setup.md) | bug | done |
| [UPK-306 — One PRs reviewer question covers every PR a session asked for the same reviewers, and Brian's own words count for exactly the logins they name](upkeep/issues/306-one-reviewer-question-covers-a-sessions-prs-and-reads-names.md) | bug | done |
| [UPK-307 — A PR lease whose holder is archived goes free on the next reconcile, wherever and however the holder was archived](upkeep/issues/307-an-archived-holder-frees-its-pr-lease-wherever-it-was-archived.md) | bug | done |
| [UPK-308 — The 'unpushed work' lease notice counts against the PR's real head, so a checkout that is only behind is never reported as holding work](upkeep/issues/308-lease-notice-counts-unpushed-against-the-prs-real-head.md) | bug | done |
| [UPK-309 — A PR lease Brian reassigns to Pull Requests stays with Pull Requests until its lead or Brian hands it on](upkeep/issues/309-a-lease-brian-gives-to-pull-requests-holds-for-its-lead.md) | bug | done |
| [UPK-310 — sessions.send and every session-id input take a unique id prefix, and a miss names the closest sessions](upkeep/issues/310-a-session-id-prefix-reaches-its-session.md) | bug | done |
| [UPK-311 — Safety reads pushes wrapped in timeout or an env prefix, and a refusal quotes the part it couldn't read](upkeep/issues/311-safety-reads-wrapped-pushes-and-names-what-it-cannot-read.md) | bug | done |
| [UPK-312 — The relay worker tests take a free port each run and never leave wrangler running](upkeep/issues/312-relay-worker-tests-take-a-free-port-and-stop-their-process-group.md) | bug | done |
| [UPK-313 — The Workers overview lists only questions still open, and a question answered in chat gets closed by its asker](upkeep/issues/313-board-questions-answered-in-chat-get-closed.md) | bug | done |
| [UPK-314 — A PR ready to merge always shows under Ready to merge with its Merge press, never under 'Landed'](upkeep/issues/314-a-ready-pr-is-ready-to-merge-never-landed.md) | bug | done |
| [UPK-315 — The program-preflight and visual-harness tests pass whatever the machine load, so a busy Mac never blocks a release](upkeep/issues/315-preflight-and-visual-harness-tests-pass-whatever-the-load.md) | bug | done |
| [UPK-316 — Safety reads Brian's words again when the conversation moves under it, so "yes, request him and Alan" counts](upkeep/issues/316-safety-rereads-a-moving-conversation-and-names-reviewers.md) | bug | done |
| [UPK-317 — A Claude Code conversation keeps working when Tend moves it to another account on the same machine](upkeep/issues/317-a-claude-code-conversation-resumes-on-another-account.md) | bug | done |
| [UPK-318 — An uncertain station write can be settled by the person or a lead, and the refusal says how](upkeep/issues/318-a-cut-off-station-write-can-be-settled.md) | bug | done |
| [UPK-319 — The settleEffect example in the cut-off-write refusal includes reason, so it can be called as written](upkeep/issues/319-the-settle-example-can-be-called-as-written.md) | bug | done |
| [UPK-320 — Rosters move archived Workers out to their archive file, so the PRs station never stops on a full roster](upkeep/issues/320-rosters-move-archived-workers-to-their-archive.md) | bug | done |
| [UPK-321 — A damaged line in a PR lease feed is skipped and named, so reading leases never fails on it](upkeep/issues/321-a-damaged-lease-feed-line-is-skipped-and-named.md) | bug | done |
| [UPK-322 — Merge-rule chains run themselves: the station turns auto-merge on for each PR in a chain as its turn comes](upkeep/issues/322-merge-rule-chains-run-themselves.md) | bug | done |
| [UPK-323 — The PRs lead is granted every action its guidance names, starting with releaseLease](upkeep/issues/323-the-prs-lead-is-granted-every-action-its-guidance-names.md) | bug | done |
| [UPK-324 — 'Give lease to…' offers the PR's own sessions first, labelled, and keeps the rest behind a search](upkeep/issues/324-give-lease-offers-the-prs-own-sessions-first.md) | bug | done |
| [UPK-325 — Agents' test runs and builds can't run a machine out of memory: each session gets a memory share, and heavy commands wait for memory](upkeep/issues/325-sessions-get-a-memory-share-and-heavy-commands-wait-for-memory.md) | bug | done |
| [UPK-326 — A Worker resting with work outside a PR is woken once to finish it, then flagged to its supervisor and lead](upkeep/issues/326-a-worker-resting-with-work-outside-a-pr-is-woken-then-flagged.md) | bug | done |
| [UPK-327 — An over-long requests.progress note is clipped at its source and never turns a station to "Failing"](upkeep/issues/327-a-refused-progress-note-never-turns-a-station-to-failing.md) | bug | done |
| [UPK-328 — A call Safety was stopped before judging is answered as unjudged and retryable, never as a final denial](upkeep/issues/328-a-call-safety-never-judged-is-unjudged-and-retryable.md) | bug | done |
| [UPK-329 — One author Worker and one reviewer per PR](upkeep/issues/329-one-worker-per-pr.md) | bug | done |
| [UPK-330 — A read the checker allows after its call stopped waiting runs and mails its answer, and late allowances collapse into one mail](upkeep/issues/330-a-late-allowed-read-runs-and-late-outcomes-collapse.md) | bug | done |
| [UPK-331 — Small tickets queue to one sequential Worker and one PR, agents can compact themselves, and each Worker records its tickets](upkeep/issues/331-small-tickets-queue-to-one-batch-worker.md) | bug | done |
| [UPK-332 — The Mac reconnects to a healthy machine by itself, a hung connect attempt is bounded, and Retry connection starts a new attempt](upkeep/issues/332-the-mac-reconnects-to-a-healthy-machine-by-itself.md) | bug | done |
| [UPK-333 — A station reading another station's roster survives fields it doesn't know yet](upkeep/issues/333-a-station-reading-another-stations-roster-survives-fields-it-doesnt-know.md) | bug | done |
| [UPK-334 — Archiving says what actually happened, archived Workers aren't shown as open work, and kept clones with unsaved work get one view](upkeep/issues/334-archiving-says-what-happened-and-kept-clones-get-one-view.md) | bug | done |
| [UPK-335 — Decisions: Brian saves a dated fact once, and any Worker can read it and Safety can check against it until it expires](upkeep/issues/335-decisions-brian-saves-once-any-worker-reads-safety-checks.md) | bug | done |
| [UPK-336 — A fixer stops after 3 rounds in a row that only answer review bots, and batches the rest for a person](upkeep/issues/336-a-fixer-stops-after-3-bot-only-rounds-and-batches-the-rest.md) | bug | done |
| [UPK-337 — Words Brian typed in a lead's chat are confirmed by matching them, and a "not said" answer says why](upkeep/issues/337-words-brian-typed-in-a-leads-chat-are-confirmed-by-matching-them.md) | bug | done |
| [UPK-338 — A station's page on a lead creates its board when missing, and a failure logs once instead of on every pass](upkeep/issues/338-a-stations-page-on-a-lead-creates-its-board-and-a-failure-logs-once.md) | bug | done |
| [UPK-339 — Answering a question whose Worker is gone keeps the answer for the next Worker instead of failing](upkeep/issues/339-answering-a-question-whose-worker-is-gone-keeps-the-answer.md) | bug | done |
| [UPK-340 — Merge rules stay inside Tend: no status or banner on GitHub, and a PR with an unmet rule stays a draft until every rule holds](upkeep/issues/340-merge-rules-stay-inside-tend.md) | bug | done |
| [UPK-341 — Hand-dispatched CI counts on stacked PRs: a failed required-ci no longer reads as green in the view or on the board](upkeep/issues/341-a-failed-required-ci-no-longer-reads-green-on-stacked-prs.md) | bug | done |
| [UPK-342 — A lead's mute and the bot-round pause hold across head moves until Brian lifts them](upkeep/issues/342-a-mute-and-the-bot-round-pause-hold-until-brian-lifts-them.md) | bug | done |
| [UPK-343 — Workers compact themselves through Workers, which runs the compaction once they rest and tells them to carry on](upkeep/issues/343-workers-compact-themselves-through-workers.md) | bug | done |
| [UPK-344 — Ogidoc runs on a Tend board: a station drives Ogidoc's own server, and the board replaces its browser editor](upkeep/issues/344-ogidoc-runs-on-a-tend-board.md) | bug | done |
| [UPK-345 — Agents find boardPlace when placing free shapes, and it can place beside or below a page](upkeep/issues/345-agents-find-boardplace-and-it-places-beside-a-page.md) | bug | done |
| [UPK-346 — The Tend MCP proxies the MCP servers a machine chooses, with the daemon holding their sign-in](upkeep/issues/346-the-tend-mcp-proxies-chosen-mcp-servers.md) | bug | done |
| [UPK-347 — board.read as image draws a page that has no captured face at its stored size, and says it is a text stand-in](upkeep/issues/347-board-images-draw-text-pages-at-their-stored-size.md) | bug | done |
| [UPK-348 — A shape placed below or right of another keeps its place when that shape grows](upkeep/issues/348-a-placed-shape-keeps-its-place-when-its-reference-grows.md) | bug | done |
| [UPK-349 — When a page grows after drawing and now covers other shapes, Tend tells the conversation that holds the board](upkeep/issues/349-a-page-that-grows-over-shapes-tells-its-conversation.md) | bug | done |
| [UPK-350 — A leftover self-compactions.json no longer blocks every Worker's compactMe](upkeep/issues/350-a-leftover-self-compactions-file-no-longer-blocks-compactme.md) | bug | done |
| [UPK-351 — When tickets a Worker is building are squashed into another, Backlog tells the Worker and moves its work to the new ticket](upkeep/issues/351-squashed-tickets-carry-their-builder-to-the-new-ticket.md) | bug | done |
| [UPK-352 — A Worker runs Ogidoc on its own board and takes the agent's turns itself; the separate Ogidoc station goes](upkeep/issues/352-ogidoc-runs-on-the-workers-board-and-the-worker-takes-its-turns.md) | bug | done |
| [UPK-353 — The daemon names every main-thread hold over 50 ms and a test fails when a request family goes over; skill folders are checked once per launch](upkeep/issues/353-main-thread-holds-over-50ms-are-named-and-gated.md) | bug | done |
| [UPK-354 — A Worker retries a temporary provider error for 10 minutes, then moves to another route for the same model, and every failure reaches its supervisor](upkeep/issues/354-a-worker-retries-a-temporary-provider-error-then-switches-route.md) | bug | done |
| [UPK-355 — One self-compaction tool: sessions.compact runs once the session rests, and Workers drops compactMe](upkeep/issues/355-sessions-compact-runs-once-the-session-rests.md) | bug | done |
| [UPK-356 — actions.workers.logs shows each tool call's input and output, the mail a Worker got, and only what is new since the last beat](upkeep/issues/356-workers-logs-show-tool-calls-mail-and-what-is-new.md) | bug | done |
| [UPK-357 — When merge rules draft a PR or mark it ready, the PR gets a comment saying why and what releases it](upkeep/issues/357-merge-rule-moves-leave-a-note-on-the-pr.md) | bug | done |
| [UPK-358 — A lead's fix with words on a draft runs as Brian's ask only when Safety finds his words, and the lead hears how the round ended](upkeep/issues/358-a-leads-fix-with-words-runs-as-brians-ask-only-when-safety-finds-his-words.md) | bug | done |
| [UPK-359 — Ogidoc board pages follow the light or dark theme instead of hardcoding light-theme colours](upkeep/issues/359-ogidoc-pages-follow-the-theme.md) | bug | done |
| [UPK-360 — Follow-ups collect on one Backlog-held ticket that starts its own build when it is big enough or has gone quiet](upkeep/issues/360-follow-ups-collect-on-one-ticket-and-build-by-size-or-quiet.md) | bug | done |
| [UPK-361 — stack-babysit retires: Fixers babysits Brian's PRs in-station, and the skills name Fixers instead of the PRs station](upkeep/issues/361-stack-babysit-retires.md) | bug | done |
| [UPK-362 — When the station's own push fails, Fixers keeps the accepted commit and retries the push itself instead of blaming and re-briefing the second pass](upkeep/issues/362-station-push-failure-is-station-trouble.md) | bug | done |
| [UPK-363 — Fixers pushes a commit rebased onto the base's head, and sends a refused second pass back to its fixer](upkeep/issues/363-fixers-pushes-a-first-pass-rebase-and-tells-the-fixer-what-it-refuses.md) | bug | done |
| [UPK-364 — A fallback names every rung it skipped and why, not only that the first account is spent](upkeep/issues/364-fallback-names-every-skipped-rung.md) | bug | done |
| [UPK-365 — A station can declare which removed stations it succeeds, and restore their archived sessions](upkeep/issues/365-successors-restore-archived-sessions-of-removed-stations.md) | bug | done |
| [UPK-366 — A supervisor releases the lease its archived Worker holds, and archiving a Worker frees its leases before it answers](upkeep/issues/366-supervisor-releases-an-archived-workers-lease.md) | bug | done |
| [UPK-367 — requestReview reads Brian's answer to Fixers' reviewer question itself, instead of waiting for a station pass](upkeep/issues/367-request-review-reads-brians-answer-itself.md) | bug | done |
| [UPK-368 — A release rebased onto newer main names the commits its build missed, and Upkeep reads what is installed from the build's own commit](upkeep/issues/368-a-rebased-release-names-what-its-build-missed.md) | bug | done |
| [UPK-369 — Pantry hands a fresh database to the Worker only after its own seed (and retry) has finished](upkeep/issues/369-pantry-hands-over-a-fresh-database-after-its-seed.md) | bug | done |
| [UPK-370 — An archived Worker's clone is reclaimed when its local commits landed under rebased shas, and a supervisor can retry a kept clone](upkeep/issues/370-kept-clones-reclaimed-when-rebased-commits-landed.md) | bug | done |
| [UPK-371 — The "main thread was busy" warning measures only the main thread and names the call that held it longest; the archive listing is built once per revision](upkeep/issues/371-main-thread-busy-names-its-holder-and-measures-the-main-thread.md) | bug | done |
| [UPK-372 — A Worker on a PR's branch takes its lease only once it has commits to push](upkeep/issues/372-a-worker-takes-a-pr-lease-only-with-commits-to-push.md) | bug | done |
| [UPK-373 — A lease the lead grants stays with its session, and that session pushes the branch forward itself](upkeep/issues/373-a-lead-granted-lease-stays-and-its-holder-pushes.md) | bug | done |
| [UPK-374 — A Fixers worker with nothing to change still closes its lane with a report, and Fixers doesn't brief a lane that owes nothing](upkeep/issues/374-a-worker-with-nothing-to-change-still-closes-its-lane.md) | bug | done |
| [UPK-375 — Fixers' overview and inspectPr show each PR's merge rules, met or unmet, who set them, and whether they hold draft](upkeep/issues/375-fixers-overview-and-inspectpr-show-merge-rules.md) | bug | done |
| [UPK-376 — A board comment sent to a slow remote ends with a confirmed sent or not sent, and draft autosaves don't flood a slow remote](upkeep/issues/376-a-board-comment-send-ends-sent-or-not-sent-on-a-slow-remote.md) | bug | done |
| [UPK-377 — The source-collection tests bundle each station once and fit the release gate under load](upkeep/issues/377-source-collection-tests-bundle-each-station-once.md) | bug | done |
| [UPK-378 — Fixers' roster read draws only changed worker cards, and the draws no longer hold up the read](upkeep/issues/378-fixers-roster-read-draws-only-changed-cards-off-the-read.md) | bug | done |
| [UPK-379 — Pantry keeps a briefly unnamed holder's lease, and tells a holder whose lease it takes back](upkeep/issues/379-pantry-keeps-a-briefly-unnamed-holders-lease-and-tells-a-holder-it-loses.md) | bug | done |
| [UPK-380 — A PR station's give-up mail names the head it stopped at](upkeep/issues/380-give-up-mails-name-the-head.md) | bug | done |
| [UPK-381 — Pantry gives each database lease its own fake GCS, so Workers stop sharing one storage emulator on 4443](upkeep/issues/381-pantry-gives-each-lease-its-own-fake-gcs.md) | bug | done |
| [UPK-382 — A leased database's fake GCS advertises its own port, so resumable uploads stay on the lease's emulator](upkeep/issues/382-leased-fake-gcs-advertises-its-own-port.md) | bug | done |
| [UPK-383 — A coordinator in any station archives the Workers it started, and only those](upkeep/issues/383-coordinators-anywhere-archive-their-own-workers.md) | bug | done |
| [UPK-384 — Workers' rested-work mail tells a Worker to end its turn with its reason, not to "reply", so its answer stops being refused](upkeep/issues/384-rested-work-mail-says-end-your-turn-not-reply.md) | bug | done |
| [UPK-385 — The Workers loop pass stops when it is told to, and says which step it was in when it ran long](upkeep/issues/385-workers-pass-stops-when-told-and-names-its-step.md) | bug | done |
| [UPK-386 — A cancelled loop pass's own Tend calls end with it, so every station's loop stops when told](upkeep/issues/386-cancelled-loop-pass-tend-calls-end-with-it.md) | bug | done |
| [UPK-387 — Reloading a station while its loop pass runs no longer crashes the daemon on an unhandled AbortError](upkeep/issues/387-reloading-a-station-mid-pass-never-drains-the-daemon.md) | bug | done |
| [UPK-388 — Model discovery in a hosted station waits out that station's publish, and a missing folder is named as the folder](upkeep/issues/388-hosted-discovery-waits-out-publish-and-names-missing-folder.md) | bug | done |
| [UPK-389 — A Worker can lease a database without the fake GCS, for runs that must reach real sandbox GCS](upkeep/issues/389-a-lease-can-leave-out-the-fake-gcs.md) | bug | done |
| [UPK-390 — Watching another machine's given files backs off while that machine is out of reach, and logs only when it starts failing and when it recovers](upkeep/issues/390-watching-an-unreachable-machines-files-backs-off-and-logs-changes.md) | bug | done |
| [UPK-391 — Deferred PR-body handbacks cannot overwrite newer edits](upkeep/issues/391-deferred-pr-body-handbacks-cannot-overwrite-newer-edits.md) | bug | done |
| [UPK-392 — Worker inspect resolves short ids only to matching Workers](upkeep/issues/392-worker-inspect-resolves-short-ids-only-to-matching-workers.md) | bug | done |
| [UPK-393 — A station load waiting on the configuration owner says so, never "no daemon", and the connection keeps answering](upkeep/issues/393-a-load-waiting-on-the-owner-is-never-no-daemon.md) | bug | done |
| [UPK-394 — One undeletable leftover workspace no longer stops the Workers loop, and a stuck timer reads late](upkeep/issues/394-a-stuck-leftover-workspace-no-longer-stops-workers-monitors.md) | bug | done |
| [UPK-395 — A cancelled Worker is ended and cannot be woken](upkeep/issues/395-a-cancelled-worker-is-ended-and-cannot-be-woken.md) | bug | done |
| [UPK-396 — A fresh database from a checkout with no node_modules is refused at once with "run bun install", never an hour of waiting](upkeep/issues/396-a-fresh-database-from-an-uninstalled-checkout-says-run-bun-install.md) | bug | done |
| [UPK-397 — A lease holder can decline a station write, and the PRs station stops retrying "mark ready"](upkeep/issues/397-a-lease-holder-declines-a-station-write.md) | bug | done |
| [UPK-398 — A ready the lease holder refused stays refused once the holder lets the lease go](upkeep/issues/398-a-refused-ready-stays-refused-once-the-holder-lets-go.md) | bug | done |
| [UPK-399 — Brian answers a question with a board comment on it, and a station's question closes by itself when its case moves on](upkeep/issues/399-questions-are-answered-with-board-comments.md) | bug | done |
| [UPK-400 — PR descriptions are edited in a file through openBody and saveBody, never round-tripped through view and edit](upkeep/issues/400-pr-descriptions-are-edited-in-a-file-never-round-tripped-through-view.md) | bug | done |
| [UPK-401 — Delegate refuses a model's full id, a Worker an agent starts is that agent's child, and a Worker still running background tasks is not quiet](upkeep/issues/401-delegate-refuses-full-model-ids-and-agent-delegations-are-supervised.md) | bug | done |
| [UPK-402 — Board pages get readable tables and step flows](upkeep/issues/402-board-pages-get-readable-tables-and-step-flows.md) | bug | done |
| [UPK-403 — Pantry silently takes back a lease when its holder sits idle and its database goes unused for 2 hours](upkeep/issues/403-pantry-takes-back-idle-unused-leases.md) | bug | done |
| [UPK-404 — A preview round is a step the PRs station records and tracks: starting one holds the merge, preview events wake it, and its pass is recorded at its head](upkeep/issues/404-preview-rounds-are-a-recorded-pr-step.md) | bug | done |
| [UPK-405 — Closing a comment box never scrolls the board, so pins, pages, fit and zoom stay lined up](upkeep/issues/405-closing-a-comment-box-never-scrolls-the-board.md) | bug | done |
| [UPK-406 — Cmd K: typing a session's exact name lists only that session](upkeep/issues/406-cmd-k-exact-session-name-lists-only-that-session.md) | bug | done |
| [UPK-407 — Board refusals leave by themselves, never cover the board, and background saves never show one](upkeep/issues/407-board-refusals-leave-by-themselves-and-never-cover-the-board.md) | bug | done |
| [UPK-408 — A resting conversation's transcript is read once, not on every page, and the blocked-thread warning names timers and state writes](upkeep/issues/408-resting-transcript-reads-stop-freezing-the-daemon.md) | bug | done |
| [UPK-409 — A daemon stopped during start-up exits 0: the installer is killed first and sign-in watchers are left to the OS](upkeep/issues/409-a-daemon-stopped-during-start-up-exits-cleanly.md) | bug | done |
| [UPK-410 — Every item a Lead puts before Brian on its board stands on its own](upkeep/issues/410-lead-board-items-stand-on-their-own.md) | bug | done |
| [UPK-411 — The pid-file wait re-probes on a short interval, so a missed file-watch event cannot hang a test for 60 s](upkeep/issues/411-the-pid-file-wait-re-probes-so-a-missed-watch-event-cannot-hang-it.md) | bug | done |
| [UPK-412 — Cmd K: the list scrolls only when the selection moves, so a wheel scroll stays put](upkeep/issues/412-cmd-k-list-scrolls-only-when-the-selection-moves.md) | bug | done |
| [UPK-413 — Cmd K: the highlight stays on its row, order holds while open, IME-safe Enter, focus returns, Backspace leaves a sub-menu](upkeep/issues/413-cmd-k-highlight-holds-its-row-ime-enter-focus-backspace.md) | bug | done |
| [UPK-414 — A builder that Upkeep wakes mid-build gets its case and its brief again](upkeep/issues/414-a-revived-builder-is-woken-with-its-case-and-brief.md) | bug | done |
| [UPK-415 — Cmd K ranking: word-start matching with one-typo fallback, matched letters shown, other sections trimmed when sessions match, '>' for actions](upkeep/issues/415-cmd-k-ranking-word-starts-typo-matched-letters-trim-actions.md) | bug | done |
| [UPK-416 — A transcript page costs the page, not the whole transcript](upkeep/issues/416-a-transcript-page-costs-the-page-not-the-transcript.md) | bug | done |
| [UPK-417 — Freeing an idle Worker's checkout never archives the Worker](upkeep/issues/417-freeing-an-idle-workers-checkout-never-archives-it.md) | bug | done |
| [UPK-418 — Archive search finds a session by its name, id and subtitle, ranked as Cmd K ranks](upkeep/issues/418-archive-search-finds-a-session-by-name-id-and-subtitle.md) | bug | done |
| [UPK-419 — Cmd K: recently used rows first, and use history lifts ranking](upkeep/issues/419-cmd-k-recently-used-rows-first-and-use-history-lifts-ranking.md) | bug | done |
| [UPK-420 — Station-hosting tests no longer open a recursive file watch per world, so tearing a world down never blocks for seconds](upkeep/issues/420-station-hosting-tests-open-no-recursive-watch-per-world.md) | bug | done |
| [UPK-421 — Archive: a better page, and Cmd K finds archived sessions and restores them in place](upkeep/issues/421-archive-a-better-page-and-cmd-k-restores-archived-sessions.md) | bug | done |
| [UPK-422 — Station-hosting title assertions name why a station stands in for its failed build](upkeep/issues/422-station-hosting-title-assertions-name-why-a-station-stands-in.md) | bug | done |
| [UPK-423 — Zoomed out, board pages show as pictures of themselves, not giant outline text](upkeep/issues/423-zoomed-out-board-pages-show-as-pictures-of-themselves.md) | bug | done |
| [UPK-424 — A Fixers self-reviewer is granted the preview round actions its brief names](upkeep/issues/424-fixers-self-reviewer-is-granted-the-preview-round-actions.md) | bug | done |
| [UPK-425 — A transcript page indexes only the rows appended since the last read, not the whole transcript](upkeep/issues/425-a-transcript-page-indexes-only-appended-rows.md) | bug | done |
| [UPK-426 — Fixers tells a PR's owner Worker, and its Lead, when another session pushes it](upkeep/issues/426-fixers-tells-a-prs-owner-worker-when-another-session-pushes-it.md) | bug | done |
| [UPK-427 — Safety reads a board comment the asker cites, so Brian's own comment counts as his line](upkeep/issues/427-safety-reads-a-cited-board-comment.md) | bug | done |
| [UPK-428 — Safety reviewers run only on pi routes, and a silent reviewer is asked again before it is replaced](upkeep/issues/428-safety-reviewers-run-on-pi-and-are-asked-again-before-replaced.md) | bug | done |
| [UPK-429 — A transcript page holds the main thread in short slices and measures each row once](upkeep/issues/429-a-transcript-page-holds-the-main-thread-in-short-slices.md) | bug | done |
| [UPK-430 — Fixers requestReview counts Brian's saved Safety decision that names the PR and reviewer](upkeep/issues/430-fixers-request-review-counts-saved-safety-decisions.md) | bug | done |
| [UPK-431 — One model picker for Settings > Agents and station model menus shows the last known list at once](upkeep/issues/431-one-model-picker-shows-the-last-known-list-at-once.md) | bug | done |
| [UPK-432 — The person can turn a machine's checks off, and every surface says so](upkeep/issues/432-the-person-can-turn-a-machines-checks-off.md) | bug | done |
| [UPK-433 — Brian can put Safety's reviewers on Claude Code (Haiku first), and a reviewer there delivers its verdict](upkeep/issues/433-brian-can-put-safety-reviewers-on-claude-code.md) | bug | done |
| [UPK-434 — A handoff file parses in short slices, and a freeze names the memory garbage collection freed](upkeep/issues/434-a-handoff-file-parses-in-short-slices.md) | bug | done |
| [UPK-435 — Safety's page and sidebar row show its real reviewers and whether checks are getting verdicts](upkeep/issues/435-safety-counts-its-reviewers-and-says-whether-checks-get-verdicts.md) | bug | done |
| [UPK-436 — A freeze names the garbage collection of memory the block itself made](upkeep/issues/436-a-freeze-names-garbage-collection-of-what-the-block-made.md) | bug | done |
| [UPK-437 — Tend schedules Slack messages, not Slack: they can be seen, edited and cancelled, and are written when they go out](upkeep/issues/437-tend-owns-scheduled-slack-sends.md) | bug | done |
| [UPK-438 — A "Preview live" comment reads as live, and a round moves only on its own head's deploy](upkeep/issues/438-a-live-preview-comment-reads-as-live.md) | bug | done |
| [UPK-439 — Brian's typed "yes" in a Worker's own conversation names its reviewers, and a refusal carries Safety's reason](upkeep/issues/439-brians-typed-yes-in-a-workers-conversation-names-reviewers.md) | bug | done |
| [UPK-440 — Claude Code's own subagents are refused in Tend and sent to Workers' delegate](upkeep/issues/440-claude-code-subagents-go-to-workers-delegate.md) | bug | done |
| [UPK-441 — Fixers takes a PR out of draft on its own only when self-review passed, required CI is green and no blocker is open](upkeep/issues/441-fixers-undrafts-only-when-approved-green-and-unblocked.md) | bug | done |
| [UPK-442 — Fixers lets the Workers Lead block and unblock: an action's caller carries its station and refs](upkeep/issues/442-fixers-knows-a-lead-from-another-station.md) | bug | done |
| [UPK-443 — A plain tend-table never squeezes a column below its longest word](upkeep/issues/443-tend-table-columns-keep-their-longest-word.md) | bug | done |
| [UPK-444 — A program's long output line is read in linear time, and a start-up freeze names its phase](upkeep/issues/444-an-agent-programs-long-output-line-is-read-in-linear-time.md) | bug | done |
| [UPK-445 — A refusal on a model the person picked tries the rung's own model first, and switchProgram changes a Worker's model](upkeep/issues/445-a-refusal-on-a-picked-model-tries-the-rung-first.md) | bug | done |
| [UPK-446 — Agents may request reviewers on their own: requestReview goes through for any login, with no check](upkeep/issues/446-agents-request-reviewers-on-their-own.md) | bug | done |
| [UPK-447 — Start-up samples the main thread by default, and a block names its three hottest frames](upkeep/issues/447-start-up-samples-frames-by-default.md) | bug | done |
| [UPK-448 — A stopped loop pass no longer strands Worker launches: cached services take the caller's handle per call](upkeep/issues/448-a-stopped-loop-pass-no-longer-strands-cached-services.md) | bug | done |
| [UPK-449 — Start-up staggers stations' first passes, samples only after a block, slices the first state save, and stops stringifying every station per reconcile](upkeep/issues/449-start-up-staggers-first-passes-and-samples-cheaply.md) | bug | done |
| [UPK-450 — Read-only git needs no review, and a check says who started a Worker](upkeep/issues/450-read-only-git-needs-no-review.md) | bug | done |
| [UPK-451 — View sheets scan in linear time, outlive a restart on disk, and rebuild in named slices](upkeep/issues/451-view-sheets-scan-linearly-and-outlive-a-restart.md) | bug | done |
| [UPK-452 — Read-only git checks the repo's git config and hooks before skipping review, and a pattern no longer vouches for a shell expansion](upkeep/issues/452-read-only-git-reads-the-repos-git-config-first.md) | bug | done |
| [UPK-453 — A busy minute names its hottest frames, and transcript page reads are counted per read by who asked](upkeep/issues/453-busy-minutes-name-their-frames-and-transcript-readers.md) | bug | done |
| [UPK-454 — A stuck babysit hand-off never rewrites a PR description, and gives up instead of looping](upkeep/issues/454-a-stuck-babysit-handoff-never-rewrites-a-pr-description.md) | bug | done |
| [UPK-455 — The main-thread watch reads the heap only at its beats, and cheaply](upkeep/issues/455-the-main-thread-watch-reads-the-heap-only-at-its-beats.md) | bug | done |
| [UPK-456 — A provider outage moves Safety's reviewers to another upstream](upkeep/issues/456-a-provider-outage-moves-safety-reviewers-to-another-upstream.md) | bug | done |
| [UPK-457 — A scheduled send reads its PRs small, re-checks a PR it cannot read, and never skips silently](upkeep/issues/457-a-scheduled-send-reads-prs-small-and-never-skips-silently.md) | bug | done |
| [UPK-458 — A switch keeps only the conversation folder it just left](upkeep/issues/458-a-switch-keeps-only-the-folder-it-just-left.md) | bug | done |
| [UPK-459 — A Fixers or Reviewers session in a shared checkout gets a database of its own](upkeep/issues/459-a-fixers-or-reviewers-session-gets-a-database-of-its-own.md) | bug | done |
| [UPK-460 — A review round pressed with writes: false makes no commits, pushes or GitHub writes](upkeep/issues/460-a-review-round-pressed-with-writes-false-makes-no-writes.md) | bug | done |
| [UPK-461 — A Workers pass bounds its card redraws and names the steps that took its time](upkeep/issues/461-workers-pass-bounds-chip-redraws-and-names-slow-steps.md) | bug | done |
| [UPK-462 — Safety moves to the next rung when a route is rate-limited, refused or its model is missing](upkeep/issues/462-safety-moves-to-the-next-rung-on-any-route-refusal.md) | bug | done |
| [UPK-463 — A Safety reviewer that hits its usage limit moves its check to the next route instead of failing it](upkeep/issues/463-a-limit-ended-safety-reviewer-moves-its-check-to-the-next-route.md) | bug | done |
| [UPK-464 — A session's processes end with it, and the machine's CPU is shared out and admitted like its memory](upkeep/issues/464-a-sessions-processes-end-with-it-and-cpu-is-shared-and-admitted.md) | bug | done |
| [UPK-465 — A Safety decision replaces the ones it names, and checks carry the Linear project of the call's ticket](upkeep/issues/465-safety-decisions-replace-and-linear-projects.md) | bug | done |
| [UPK-466 — Safety's reviewers are a ladder of steps Brian sets on the Safety page, each showing whether it is up](upkeep/issues/466-safety-reviewers-are-a-ladder-brian-sets.md) | bug | done |
| [UPK-467 — A message Tend tells the agent about its open questions shows once in the chat](upkeep/issues/467-a-message-with-tends-open-questions-line-shows-once.md) | bug | done |
| [UPK-468 — Asking again for a fresh database after a migration changed builds it again from the current migrations](upkeep/issues/468-a-fresh-re-ask-after-a-migration-change-builds-again.md) | bug | done |
| [UPK-469 — An Ogidoc bridge exits once its turns folder is gone, and the Ogidoc tests end every bridge and server they start](upkeep/issues/469-ogidoc-tests-leave-no-bridge-or-server-behind.md) | bug | done |
| [UPK-470 — The daemon's own CPU and memory reservations pass the service proof, and an unreachable machine says why](upkeep/issues/470-the-daemons-own-reservations-pass-the-service-proof.md) | bug | done |
| [UPK-471 — A machine out of reach for 10 minutes tells the person: a banner with the cause and a Try again now press, and one desktop notification each way](upkeep/issues/471-a-machine-out-of-reach-for-10-minutes-tells-the-person.md) | bug | done |
| [UPK-472 — A fresh database request carries one migrations digest, so a monorepo checkout's request fits the 16 KiB input cap](upkeep/issues/472-a-fresh-database-request-carries-one-migrations-digest.md) | bug | done |
| [UPK-473 — Safety's reviewers ride Tend's own fallback ladder, and the core moves every station on a spent budget at any 4xx, a refused key, a missing model or a provider outage](upkeep/issues/473-safety-reviewers-ride-the-core-fallback-ladder.md) | bug | done |
| [UPK-474 — A failed heap or CPU read never takes the daemon down: the main-thread watch treats it as unknown](upkeep/issues/474-a-failed-heap-read-never-takes-the-daemon-down.md) | bug | done |
| [UPK-475 — Cmd K: a wheel or trackpad scroll stays where it was put, through world updates and with the pointer resting on the list](upkeep/issues/475-cmd-k-scroll-stays-where-the-wheel-put-it.md) | bug | done |
| [UPK-476 — A merge rule's setter can always clear it, and the Fixers lead clears one its own Worker set](upkeep/issues/476-a-merge-rules-setter-can-always-clear-its-rule.md) | bug | done |
| [UPK-477 — A listed decision covers a delegated Worker's call, whatever its parent's reviewer says](upkeep/issues/477-a-listed-decision-covers-a-delegated-workers-call-whatever-its-parent-says.md) | bug | done |
| [UPK-478 — The second-pass record and the fix lane stay in step: a re-asked pass's refile is settled, and a closed round's pass is handled](upkeep/issues/478-second-pass-record-and-fix-lane-stay-in-step.md) | bug | done |
| [UPK-479 — A board always takes a new comment; old resolved comments move to its comment history](upkeep/issues/479-a-board-always-takes-a-new-comment.md) | bug | done |
| [UPK-480 — One press clears a board's resolved comments into its history](upkeep/issues/480-clear-a-boards-resolved-comments-at-once.md) | bug | done |
| [UPK-481 — Safety hears Brian's board comments and ask answers, and lets any agent read Linear](upkeep/issues/481-safety-hears-brian-on-boards-and-lets-linear-reads-pass.md) | bug | done |
| [UPK-482 — Safety revives a reviewer that is only resting instead of answering the check unavailable](upkeep/issues/482-safety-revives-a-resting-reviewer-on-demand.md) | bug | done |
| [UPK-483 — A Lead runs every slow command and helper agent in the background, so Brian's next message never waits behind it](upkeep/issues/483-leads-never-wait-in-the-foreground.md) | bug | done |
| [UPK-484 — The sender chooses how queued mail lands: one by one, or folded with everything pending](upkeep/issues/484-queued-mail-lands-one-by-one-or-combined.md) | bug | done |
| [UPK-485 — Asking for Google Cloud access works in every program a Worker runs, not just pi](upkeep/issues/485-every-program-asks-for-google-cloud-access.md) | bug | done |
| [UPK-486 — A ref name that says "push" no longer makes a read-only git command suspect](upkeep/issues/486-ref-names-that-say-push-do-not-make-git-suspect.md) | bug | done |
| [UPK-487 — The main-thread watch reads the heap size for free instead of walking the whole heap](upkeep/issues/487-main-thread-watch-reads-the-heap-for-free.md) | bug | done |
| [UPK-488 — A model or program the person picks stays until the person changes it](upkeep/issues/488-a-model-the-person-picks-stays.md) | bug | done |
| [UPK-489 — Cmd K matches numbers exactly and lists each PR once](upkeep/issues/489-cmd-k-matches-numbers-exactly.md) | bug | done |
| [UPK-490 — A preview round waits for green CI at its head before it comments /preview](upkeep/issues/490-a-preview-round-waits-for-green-ci.md) | bug | done |
| [UPK-491 — actions.fixers.attach uploads images and MP4 demos through gh attach and returns the link](upkeep/issues/491-fixers-attach-uploads-images-and-videos.md) | bug | done |
| [UPK-492 — A failed review rests until something changes, instead of being sent again](upkeep/issues/492-a-failed-review-rests-until-something-changes.md) | bug | done |
| [UPK-493 — Pantry takes down the fake-GCS networks a lease left behind](upkeep/issues/493-pantry-takes-down-storage-networks-left-behind.md) | bug | done |
| [UPK-494 — A self-review that fails during a Safety outage rests until the checker answers](upkeep/issues/494-a-self-review-rests-through-a-safety-outage.md) | bug | done |
| [UPK-495 — A timed-out command settles even when a grandchild holds its output open](upkeep/issues/495-a-timed-out-command-settles-when-a-grandchild-holds-its-output.md) | bug | done |

## NIGHT reliability — seven scoped projects

[Canonical Night program](night-reliability/spec.md) ·
[Seven project charters](night-reliability/projects/README.md) ·
[Design integration](tendy-companion/night-integration-2026-10-07.md).
Diagnostics, bounded feed, existing double decisions, result review, coupled
build ownership, ask-store safety and dependency publication have separate
finish lines. Existing double repairs do not wait for new Tendy policy or
visual adoption.

| Ticket | Type | Status |
| --- | --- | --- |
| [NIGHT-01 — Retain the phase and cause of a provider-launched MCP disconnect](night-reliability/issues/01-retain-mcp-startup-diagnostics.md) | bug | ready-for-agent |
| [NIGHT-02 — Diagnose the provider connection refused by three Claude children](night-reliability/issues/02-diagnose-provider-connection-refusals.md) | research | ready-for-agent |
| [NIGHT-03 — Do not report a child finished resting while its first turn is still starting](night-reliability/issues/03-distinguish-startup-from-terminal-rest.md) | bug | ready-for-agent |
| [NIGHT-04 — Keep Day's worker feed readable and show a failed read](night-reliability/issues/04-bound-worker-feed-and-show-read-failure.md) | bug | ready-for-agent |
| [NIGHT-05 — Record why each double opportunity was dispatched or held](night-reliability/issues/05-explain-double-dispatch-per-opportunity.md) | feature | ready-for-agent |
| [NIGHT-06 — Put a worker's WAIT decision where Brian can answer it](night-reliability/issues/06-make-wait-decisions-visible-and-structured.md) | feature | ready-for-agent |
| [NIGHT-07 — Give coupled Night tickets one reviewed build owner](night-reliability/issues/07-coordinate-coupled-builds-before-fanout.md) | feature | needs-triage |
| [NIGHT-08 — Open Last night results even before its narrative report exists](night-reliability/issues/08-open-last-night-results-before-morning-report.md) | feature | ready-for-agent |
| [NIGHT-09 — Separate an inactive conversation from completed work in Workers](night-reliability/issues/09-separate-inactive-from-completed-work.md) | bug | ready-for-agent |
| [NIGHT-10 — Validate an approval record before it can poison the ask store](night-reliability/issues/10-validate-asks-before-persistence.md) | bug | ready-for-agent |
| [NIGHT-11 — Carry declared dependencies through the standard source publication path](night-reliability/issues/11-publish-dependencies-through-owned-source.md) | architecture | needs-triage |
| [NIGHT-12 — Route Night build decisions through the existing double](night-reliability/issues/12-require-double-build-decision.md) | bug | ready-for-agent |

## Alpha launch

[One cross-project release bar](alpha-launch/spec.md); [proposed choices for Brian](alpha-launch/choices-for-brian.md).

| Ticket | Type | Status |
| --- | --- | --- |
| [AL-01 — Ship a clean, portable stock station set](alpha-launch/issues/01-stock-station-quality.md) | task | ready-for-agent |
| [AL-02 — Explain stations and make Customize and return understandable](alpha-launch/issues/02-customization-and-station-story.md) | task | ready-for-agent |
| [AL-03 — Prove a visual workflow built from the Board](alpha-launch/issues/03-board-based-workflow-proof.md) | feature | ready-for-agent |
| [AL-04 — A Worker can choose its device in the UI and authored action](alpha-launch/issues/04-worker-device-choice.md) | task | ready-for-agent |
| [AL-05 — Serve Tend's one tool catalogue as modern MCP](alpha-launch/issues/05-tend-mcp-server.md) | task | ready-for-agent |
| [AL-06 — Explain and stop the recurring remote reconnect loop](alpha-launch/issues/06-remote-connection-stability.md) | bug | ready-for-agent |
| [AL-07 — A host update brings each enrolled remote daemon forward](alpha-launch/issues/07-remote-daemon-update-proof.md) | task | ready-for-agent |
| [AL-08 — Reconcile the two backlog inventories without losing tickets](alpha-launch/issues/08-reconcile-backlog-branches.md) | task | done |

## Pantry

Shared and isolated databases leased to Workers ([design](pantry/design.md), tend#466).

| Ticket | Type | Status |
| --- | --- | --- |
| [PN-01 — Should Pantry absorb tunnels and clones?](pantry/issues/01-absorb-tunnels-and-clones.md) | grilling | needs-triage |
| [PN-02 — Pantry restores clone settings without cancelling a current lease](pantry/issues/02-restore-clone-settings-without-cancelling-current-lease.md) | bug | done |

## Calendar connector

[Spec](calendar-connector/spec.md). Day alpha reads calendars without writing;
conditional writes and a possible reusable open-source connector follow deeper
research.

| Ticket | Type | Status |
| --- | --- | --- |
| [CAL-01 — Research a solid calendar connector before building one](calendar-connector/issues/01-research-safe-calendar-library.md) | research | ready-for-agent |

## Code quality

| Ticket | Type | Status |
| --- | --- | --- |
| [CQ-01 — Audit and remove unnecessary optionality and default values](code-quality/issues/01-remove-optionality-and-defaults.md) | refactor | ready-for-agent |
| [CQ-02 — Inject the clock and IO interfaces; no wall time or patched globals in tests](code-quality/issues/02-inject-io-interfaces.md) | task | needs-triage |

## Command palette

| Ticket | Type | Status |
| --- | --- | --- |
| [CP-01 — Rethink ⌘K and the command menus](command-palette/issues/01-rethink-command-menus.md) | design | needs-info |

## Day station

[Plan](day-station/plan.md). The alpha station is installed; these tickets
track feedback from using it in the work app.

| Ticket | Type | Status |
| --- | --- | --- |
| [DAY-01 — Open the report Worker chat from Day](day-station/issues/01-open-report-worker-chat.md) | task | done |
| [DAY-02 — Make Day's header actions one clear menu](day-station/issues/02-one-clear-day-actions-menu.md) | design | needs-triage |
| [DAY-03 — Prepare backlog refinement: Backlog by project, specs one by one, Day acts on the meeting](day-station/issues/03-backlog-refinement-prep.md) | feature | ready-for-agent |
| [DAY-04 — After any meeting, turn its Fireflies transcript into action points](day-station/issues/04-meeting-action-points.md) | feature | ready-for-agent |
| [DAY-05 — One action seam for the person and every agent, and the assistant's capabilities](day-station/issues/05-one-action-seam.md) | architecture | ready-for-agent |
| [DAY-06 — Day and its flows improve themselves, with the Retrospective](day-station/issues/06-self-improving-day.md) | feature | ready-for-agent |
| [DAY-07 — Day's cross-station features work across machines](day-station/issues/07-cross-machine-stations.md) | feature | done |
| [DAY-08 — "What the assistant may do" reads as a decision, not a dump of every action](day-station/issues/08-assistant-reach-screen.md) | task | done |
| [DAY-09 — The Day page reads as one calm plan of the day](day-station/issues/09-day-page-layout.md) | task | done |
| [DAY-10 — A station change can be drafted from another machine](day-station/issues/10-replacement-drafts-across-machines.md) | feature | needs-triage |

## Board

[The project](board/spec.md) — Brian, 2026-09-23: "the board is meh and does not make me want to use it
as much." He made it a priority, in this order of pain: direct manipulation, agent drawings, then Apple
Pencil and ink. Filed from a four-part audit of main at `615df5b3` (videos and screenshots on desktop,
iPad touch and a CDP pen, in [board/evidence/](board/evidence/2026-09-23-audit/)). The spec orders the
tickets below, says which existing tickets each one absorbs or depends on (WB-01–11, ST-08, ST-09,
SDK-09, DK-04), and records the four now-answered questions BD-22, BD-29, BD-35 and BD-48. A same-day
review settled how the pen, fingers and mouse share the sheet (the spec's "One input model"), moved
BD-05, BD-10 and BD-23 earlier, and split the Pencil probe into a build (BD-42) and Brian's run (BD-52).
Brian's Mermaid ruling of the same day added BD-53–57: every Mermaid type renders on the board as a
diagram shape that keeps its source (BD-53), and ER, class, state and mindmap diagrams each get native
conversion (BD-54–57). BD-58 gives arrows and lines a head at each end and a dash, for class and ER
diagrams and for drawing by hand. Brian's follow-up rulings settled their three questions. They run
after the current waves and ahead of the rest of the board queue. BD-59, from PR #312, takes the long
task out of releasing a drag on a 384-shape board, where routing takes the time.
Brian's 2026-09-26 ruling replaces new opaque Mermaid insertion with native editable elements or a
specific refusal ([BD-60](board/issues/60-mermaid-native-only.md)); old BD-53 blocks remain readable
and get an explicit conversion path in [BD-61](board/issues/61-convert-existing-mermaid-shapes.md).

| Ticket | Type | Status |
| --- | --- | --- |
| [BD-01 — The visual harness mounts the app once](board/issues/01-harness-mounts-once.md) | bug | ready-for-agent |
| [BD-02 — One script proves a board change with a mouse, a finger and a Pencil](board/issues/02-board-proof-script.md) | task | ready-for-agent |
| [BD-03 — Tool letters switch tools; a keypress never replaces a shape's text](board/issues/03-tool-letters-switch-tools.md) | bug | ready-for-agent |
| [BD-04 — The board opens in Select; a still mouse or finger press picks, and a double-click edits, in any tool](board/issues/04-opens-in-select.md) | bug | ready-for-agent |
| [BD-05 — A drag re-renders what moved, not the whole board](board/issues/05-drag-renders-what-moved.md) | task | ready-for-agent |
| [BD-06 — Moving and resizing show the real shape, and its arrows follow every frame](board/issues/06-live-move-and-connectors.md) | bug | ready-for-agent |
| [BD-07 — Shift while resizing keeps the aspect ratio](board/issues/07-shift-resize-keeps-aspect.md) | bug | ready-for-agent |
| [BD-08 — Arrows can be re-pointed: endpoint handles and a bind-target highlight](board/issues/08-arrow-endpoint-handles.md) | task | done |
| [BD-09 — Snapping and alignment guides when moving, resizing and creating](board/issues/09-snapping-and-guides.md) | task | done |
| [BD-10 — Hit areas are measured in screen pixels, and handles are finger-sized](board/issues/10-hit-areas-in-screen-pixels.md) | bug | done |
| [BD-11 — A double-tap edits a shape's text on touch](board/issues/11-double-tap-edits.md) | bug | ready-for-agent |
| [BD-12 — The text editor selects its text, Enter adds a line, and a double-click on empty sheet writes text](board/issues/12-text-editor-keys.md) | task | ready-for-agent |
| [BD-13 — A Lasso tool selects by loop and drags what it selected](board/issues/13-lasso-selection.md) | task | ready-for-agent |
| [BD-14 — Marquee and hit tests stay linear in the number of shapes](board/issues/14-marquee-stays-linear.md) | task | ready-for-agent |
| [BD-15 — A burst of nudges is one undo step](board/issues/15-nudges-coalesce.md) | task | ready-for-agent |
| [BD-16 — Copy, cut and paste shapes, within a board and across boards](board/issues/16-clipboard.md) | task | ready-for-agent |
| [BD-17 — Alt-drag duplicates, and the bracket keys restack](board/issues/17-alt-drag-and-restack.md) | task | ready-for-agent |
| [BD-18 — A context menu on right-click and long-press](board/issues/18-context-menu.md) | task | ready-for-agent |
| [BD-19 — The shape under the pointer is outlined in Select](board/issues/19-hover-outline.md) | task | ready-for-agent |
| [BD-20 — The selection island is finger-sized on iPad and keeps clear of the board's own chrome](board/issues/20-island-touch-and-placement.md) | bug | ready-for-agent |
| [BD-21 — Keyboard zoom, and zoom presets that keep the view's centre](board/issues/21-keyboard-zoom-and-presets.md) | task | ready-for-agent |
| [BD-22 — Groups: should the board keep them?](board/issues/22-groups.md) | task | ready-for-agent |
| [BD-23 — A geometric scorecard gates agent drawings (the machine half of ST-09)](board/issues/23-drawing-scorecard.md) | task | done |
| [BD-24 — Every source node starts on the first rank, and a join sits below all its parents](board/issues/24-sources-on-first-rank.md) | bug | ready-for-agent |
| [BD-25 — Boxes are sized to their own labels, with compact gaps](board/issues/25-boxes-sized-to-labels.md) | task | ready-for-agent |
| [BD-26 — Parents sit centred over their children, and crossings are reduced](board/issues/26-layered-layout.md) | task | ready-for-agent |
| [BD-27 — Edge labels stay on their arrow and clear of each other](board/issues/27-edge-labels-on-their-arrow.md) | bug | ready-for-agent |
| [BD-28 — Arrows spread along a side and never share a trunk](board/issues/28-ports-and-separate-channels.md) | task | ready-for-agent |
| [BD-29 — An arrow keeps one connector style: flowchart arrows stay elbowed](board/issues/29-one-connector-style.md) | task | ready-for-agent |
| [BD-30 — The flowchart reader accepts the Mermaid agents actually write](board/issues/30-lenient-mermaid.md) | task | done |
| [BD-31 — "Beside" avoids every shape on the board, ink included](board/issues/31-beside-avoids-everything.md) | bug | ready-for-agent |
| [BD-32 — What an agent adds is revealed where the person is looking](board/issues/32-reveal-agent-additions.md) | task | ready-for-agent |
| [BD-33 — A long flow wraps into rows so a diagram reads at Fit](board/issues/33-wrap-long-flows.md) | task | ready-for-agent |
| [BD-34 — Board text measures real glyph widths and balances its lines](board/issues/34-real-glyph-widths.md) | task | ready-for-agent |
| [BD-35 — Box labels take a size](board/issues/35-box-label-sizes.md) | task | ready-for-agent |
| [BD-36 — The board guidance asks agents to check content, not repair layout, and flowcharts take a title](board/issues/36-guidance-checks-content.md) | task | ready-for-agent |
| [BD-37 — `subgraph … end` draws a titled frame around its nodes](board/issues/37-subgraph-frames.md) | task | ready-for-agent |
| [BD-38 — Revising a flowchart keeps the drawing's lines straight](board/issues/38-incremental-revision.md) | bug | ready-for-agent |
| [BD-39 — The file card looks the same in the agent's image and on the canvas](board/issues/39-one-file-card-face.md) | bug | ready-for-agent |
| [BD-40 — Board colours stay distinct in dark mode, and selection has its own colour](board/issues/40-distinct-board-colours.md) | bug | ready-for-agent |
| [BD-41 — Ink is drawn solid while the pen is down](board/issues/41-solid-ink.md) | bug | ready-for-agent |
| [BD-42 — A Pencil probe page reports what Safari gives the board](board/issues/42-pencil-device-probe.md) | task | done |
| [BD-43 — Wet ink is drawn outside React, from every coalesced sample](board/issues/43-wet-ink-layer.md) | task | ready-for-agent |
| [BD-44 — A resting palm never marks the sheet or pans it](board/issues/44-palm-rejection.md) | bug | ready-for-agent |
| [BD-45 — The Pencil keeps its own tool, and fingers navigate](board/issues/45-pen-keeps-its-tool.md) | task | ready-for-agent |
| [BD-46 — Safari cannot scroll, zoom or call out the page from the board's chrome](board/issues/46-safari-touch-safety.md) | bug | ready-for-agent |
| [BD-47 — The eraser catches a fast swipe and shows its reach](board/issues/47-eraser-sweeps.md) | bug | ready-for-agent |
| [BD-48 — Paths keep the pen's pressure per point](board/issues/48-pressure-per-point.md) | task | wontfix |
| [BD-49 — Ink renders as a smooth, variable-width outline on the canvas and in the agent's image](board/issues/49-variable-width-ink.md) | task | ready-for-agent |
| [BD-50 — Pencil hover shows the ink's colour and width, or the eraser's reach](board/issues/50-pencil-hover-mark.md) | task | ready-for-agent |
| [BD-51 — Agents read the person's ink by what it touches](board/issues/51-agents-read-ink.md) | task | ready-for-agent |
| [BD-52 — Brian runs the Pencil probe on his iPad, before and after the ink work](board/issues/52-pencil-probe-runs.md) | task | ready-for-human |
| [BD-53 — Every Mermaid diagram type renders on the board as one diagram shape](board/issues/53-mermaid-diagram-shapes.md) | task | done |
| [BD-54 — `erDiagram` converts to native shapes: entities are boxes and relationships are lines](board/issues/54-mermaid-er-native.md) | task | done |
| [BD-55 — `classDiagram` converts to native shapes: classes are boxes and relations are arrows](board/issues/55-mermaid-class-native.md) | task | done |
| [BD-56 — `stateDiagram-v2` converts to native shapes: states are boxes and transitions are arrows](board/issues/56-mermaid-state-native.md) | task | done |
| [BD-57 — `mindmap` converts to native shapes: nodes are boxes and branches are lines](board/issues/57-mermaid-mindmap-native.md) | task | ready-for-agent |
| [BD-58 — Arrows and lines take a head at each end and an optional dash](board/issues/58-arrow-ends-and-dash.md) | task | done |
| [BD-59 — Releasing a drag on a 384-shape board runs no long task](board/issues/59-release-without-long-task.md) | task | ready-for-agent |
| [BD-60 — Mermaid is an input language for editable Board shapes](board/issues/60-mermaid-native-only.md) | task | done |
| [BD-61 — Convert an existing Mermaid block into native elements explicitly](board/issues/61-convert-existing-mermaid-shapes.md) | task | ready-for-agent |
| [BD-62 — A sequence diagram becomes editable participants and messages](board/issues/62-mermaid-sequence-native.md) | task | ready-for-agent |
| [BD-63 — A connector can attach at an offset on a native shape](board/issues/63-bound-offset-anchors.md) | task | ready-for-agent |
| [BD-64 — Map every remaining Mermaid type to editable Board elements](board/issues/64-mermaid-native-coverage.md) | research | ready-for-agent |

## Board artifacts

[Desktop delivery contract](board-artifacts/desktop-spec.md). A reusable
artifact working view for every board of every worker: ordinary native-board
operations, optional full-width HTML focus, typed shape/element feedback and
the existing agent read/revise/reply lifecycle. BA-06 is ready for an independent
desktop agent; mobile, Pencil, handwriting and new ink attachments are excluded.

| Ticket | Type | Status |
| --- | --- | --- |
| [BA-06 — Desktop artifact view for every worker board](board-artifacts/issues/06-desktop-comment-review.md) | feature | ready-for-agent |
| [BA-07 — Board links: a box or page element goes to another board](board-artifacts/issues/07-board-links.md) | feature | in-review |
| [BA-09 — A station board opens in its own window](board-artifacts/issues/09-station-board-windows.md) | feature | in-review |
| [BA-10 — Pages take input and can run scripts without the network](board-artifacts/issues/10-page-input.md) | feature | ready-for-agent |
| [BA-11 — Your message shows only your words](board-artifacts/issues/11-your-words.md) | feature | in-review |
| [BA-08 — Work fits a board, and closing never loses one](board-artifacts/issues/08-page-fit.md) | feature | ready-for-agent |
| [BA-12 — Docs on boards, with diagrams and marks drawn on them](board-artifacts/issues/12-docs-drawn-on.md) | feature | ready-for-agent |

## Stations

[The project](stations/spec.md) — everything the Tiago and Nakul calls of
2026-09-17, the `poc/dynamic-station` proof and Brian's determinism ruling of
2026-09-18 touched, filed as one project so it is ranked as one. The pitch,
the stock cut, the extension model, the name, and what a model may do inside
a station. Brian's 2026-09-26 choice to use Station in the product, code and
folders has an ordered [migration series](stations/spec.md#station-vocabulary-migration).
The spec also carries the ranked original project tickets and adopted tickets
(LD-02, LD-04, CA-02, CB-01, CFG-01, CFG-02,
WC-02, WB-07, SDK-01, SDK-06, SDK-07, HR-01, HR-02, REL-04, WF-03), which stay
in their own tables here and carry a `Project:` line. The order is a proposal
for Brian to re-rank.

| Ticket | Type | Status |
| --- | --- | --- |
| [ST-01 — The pitch sentence and the five-minute demo](stations/issues/01-pitch-and-demo.md) | task | ready-for-human |
| [ST-02 — The name: choose it](stations/issues/02-the-name.md) | research | done |
| [ST-03 — Two launches: stock first, customizable second](stations/issues/03-two-launches.md) | decision | done |
| [ST-04 — Answer a worker where you are: the quick reply](stations/issues/04-quick-reply.md) | task | ready-for-agent |
| [ST-05 — Two doors on first run / detach](stations/issues/05-two-doors.md) | task | ready-for-agent |
| [ST-06 — Native contexts are switches in Settings](stations/issues/06-native-switches.md) | task | ready-for-agent |
| [ST-07 — Install a context from a URL](stations/issues/07-install-from-url.md) | task | needs-triage |
| [ST-08 — Board authoring is Tend's: boardPlace, boardFlowchart and readDestination leave the examples](stations/issues/08-board-authoring-is-tends.md) | task | done |
| [ST-09 — Is a drawing better than typing: a benchmark for agent diagrams](stations/issues/09-drawing-benchmark.md) | research | ready-for-agent |
| [ST-10 — A context that holds no agent: rows from elsewhere, verbs that are not spawns](stations/issues/10-no-agent-context.md) | research | ready-for-agent |
| [ST-11 — defineContext reads in one screen](stations/issues/11-define-context-one-screen.md) | task | done |
| [ST-12 — The determinism line: an ADR for models in stations](stations/issues/12-determinism-line-adr.md) | decision | ready-for-human |
| [ST-13 — A context without a view: the default decided face](stations/issues/13-words-only-improver.md) | task | ready-for-agent |
| [ST-14 — An honest eval set: labels from the ledger and from Brian's presses](stations/issues/14-honest-eval-set.md) | task | ready-for-agent |
| [ST-15 — Typed verdict tools: one review tool, a verdict the rail checks](stations/issues/15-typed-verdict-tools.md) | task | needs-triage |
| [ST-16 — A first-party inference endpoint for the daemon](stations/issues/16-inference-endpoint.md) | task | needs-info |
| [ST-17 — Jev spike: replay the prs ledger's landings through the six hold criteria](stations/issues/17-jev-ledger-spike.md) | research | ready-for-agent |
| [ST-18 — Rules proposed, not written: the Retrospective opens a PR with a situation, its rule and its fixture](stations/issues/18-rules-proposed-not-written.md) | task | ready-for-agent |
| [ST-19 — Fix with an agent: a station that cannot run still gets one](stations/issues/19-fix-with-an-agent.md) | task | done |
| [ST-20 — A shipped station composed in memory, not on disk](stations/issues/20-compose-in-memory.md) | task | needs-triage |
| [ST-21 — ST-16's inference key is a credential, entered in Settings › Credentials](stations/issues/21-inference-key-as-credential.md) | task | needs-triage |
| [ST-22 — Saved station settings reach the running code](stations/issues/22-settings-reach-running-code.md) | bug | ready-for-agent |
| [ST-23 — Removing a repository from Workers' settings leaves the roster readable](stations/issues/23-roster-survives-repositories-change.md) | bug | ready-for-agent |
| [ST-24 — Fix with an agent reaches a running station that declares no agent program](stations/issues/24-repair-reaches-a-station-without-an-agent.md) | task | needs-triage |
| [ST-25 — The sentences on a station's load path still say "context" and "defineContext"](stations/issues/25-load-path-speaks-station.md) | task | done |
| [ST-26 — The repair-spawn tests wire a whole `ConversationCustody`, not a one-member partial](stations/issues/26-a-whole-custody-for-tests.md) | task | needs-triage |
| [ST-27 — Settings says when the station list cannot be read](stations/issues/27-stations-list-refusal.md) | task | done |
| [ST-28 — One public station contract](stations/issues/28-public-station-contract.md) | task | done |
| [ST-29 — Station names for authored source and its roots](stations/issues/29-authored-station-source.md) | task | done |
| [ST-30 — Name station owners in daemon and renderer code](stations/issues/30-station-code-owners.md) | task | done |
| [ST-31 — Versioned station state and wire across devices](stations/issues/31-versioned-station-state-and-wire.md) | task | done |
| [ST-32 — Cut over the installed stations with a proved rollback](stations/issues/32-installed-station-cutover.md) | task | ready-for-agent |
| [ST-33 — One station vocabulary in current docs and gates](stations/issues/33-station-docs-and-gates.md) | task | done |
| [ST-34 — Retire the legacy Tend-context aliases](stations/issues/34-retire-context-aliases.md) | task | ready-for-agent |
| [ST-35 — Load records from a stations root that moved never stop the daemon](stations/issues/35-stale-load-records-never-stop-the-daemon.md) | bug | done |
| [ST-36 — The PRs station's tests run the report action, not a stand-in](stations/issues/36-tests-run-the-report-action.md) | task | done |

## Core stability

[Launch-grade daemon and connection](core-stability/spec.md) — from the
[core stability audit](research/2026-09-09-core-stability-audit.md), 2026-09-09.

Persisted diagnostics and a surviving daemon, a mechanical error model in
Effect and Rust, a deadline on every connection wait with named states,
ordered build versions, a versioned state document, one home per stability
idiom, and a fault harness. Brian's focus after the audit.

| Ticket | Type | Status |
| --- | --- | --- |
| [CS-01 — Persist daemon diagnostics and survive fatal errors](core-stability/issues/01-diagnostics-and-fatal-errors.md) | task | done |
| [CS-02 — Make the error model mechanical in Effect and Rust](core-stability/issues/02-error-model-rules.md) | task | done |
| [CS-03 — Put a deadline on every connection wait and name the states](core-stability/issues/03-connection-deadlines-and-states.md) | task | done |
| [CS-04 — Order build versions and refuse silent downgrade](core-stability/issues/04-version-skew.md) | task | done |
| [CS-05 — Version and quarantine the state document](core-stability/issues/05-state-document-versioning.md) | task | done |
| [CS-06 — Consolidate the stability idioms into shared modules](core-stability/issues/06-consolidate-idioms.md) | task | done |
| [CS-07 — Fault-injection harness for reconnect and restart](core-stability/issues/07-fault-harness.md) | task | done |
| [CS-08 — Reap the processes a worker leaves behind](core-stability/issues/08-worker-process-reaping.md) | bug | ready-for-human |
| [CS-09 — A refused stream object says why, instead of reading as a dead socket](core-stability/issues/09-stream-refusal-carries-its-reason.md) | bug | ready-for-agent |
| [CS-10 — Every Worker that was running is working again after a reset](core-stability/issues/10-work-resumes-after-reset.md) | feature | needs-triage |
| [CS-11 — An agent hears the daemon's sentence, not "Tend's agent tools are unavailable."](core-stability/issues/11-agent-hears-the-refusal.md) | bug | done |
| [CS-12 — The full suite answers in minutes, not half an hour](core-stability/issues/12-full-suite-in-minutes.md) | task | needs-triage |
| [CS-13 — The boot sweep's revive outlives the remote handover](core-stability/issues/13-boot-revive-outlives-the-handover.md) | bug | needs-triage |
| [CS-14 — A remote spawn or revive waits for the agent to stand, not five seconds](core-stability/issues/14-remote-spawn-waits-for-the-agent.md) | bug | done |
| [CS-15 — The hosting daemon revives what it stopped: an update needs no client](core-stability/issues/15-the-hosting-daemon-revives-what-it-stopped.md) | feature | ready-for-agent |
| [CS-16 — A hosted context's first transfer after a source change is refused without a reason](core-stability/issues/16-hosted-transfer-refused-once-per-change.md) | bug | needs-triage |
| [CS-17 — A SIGTERM during a discovery pass exits 0, not 1](core-stability/issues/17-sigterm-during-discovery-exits-zero.md) | bug | ready-for-agent |
| [CS-18 — A machine Tend refuses says which check failed, instead of "the connection dropped"](core-stability/issues/18-machine-refusal-names-its-check.md) | bug | ready-for-agent |
| [CS-19 — Three full-suite flakes are named, reproducible and gone](core-stability/issues/19-full-suite-flakes-named-and-gone.md) | bug | ready-for-human |
| [CS-19 — The daemon answers a request whose body arrives after its headers](core-stability/issues/19-split-request-body-reset.md) | bug | ready-for-agent |
| [CS-20 — The CLI says "no daemon" on a hosted Worker's first `landReplacement` after the press, though the daemon is up](core-stability/issues/20-false-no-daemon-after-press.md) | bug | ready-for-agent |
| [CS-21 — A station's boards survive reconciliation](core-stability/issues/21-context-boards-survive-reconciliation.md) | bug | done |
| [CS-22 — No test races its result against a short real sleep](core-stability/issues/22-tests-race-short-real-sleeps.md) | bug | done |
| [CS-23 — Mail committed just before a restart is never delivered](core-stability/issues/23-committed-mail-stranded-across-restart.md) | bug | needs-triage |
| [CS-24 — Agents' scratch files and clones pile up in the devbox home folder](core-stability/issues/24-agent-scratch-piles-up-in-home.md) | bug | needs-triage |

## Launch decoupling

[A stranger can install and run Tend](launch-decoupling/spec.md)

The first verified release, a getting-started page, the relay as a chosen
host, personal vocabulary out of core and docs, the machine roles the backlog
assumes, and the chat-surface arc as rankable tickets.

| Ticket | Type | Status |
| --- | --- | --- |
| [LD-01 — Cut and verify the first signed release](launch-decoupling/issues/01-first-release.md) | task | ready-for-human |
| [LD-02 — Desktop getting-started for a stranger](launch-decoupling/issues/02-getting-started.md) | task | ready-for-agent |
| [LD-03 — Make the relay a chosen host, like the terminal](launch-decoupling/issues/03-relay-posture.md) | task | ready-for-agent |
| [LD-04 — Remove personal vocabulary and stale versions from core and docs](launch-decoupling/issues/04-personal-vocabulary.md) | task | ready-for-agent |
| [LD-05 — Generalize the Mac/devbox roles the backlog assumes](launch-decoupling/issues/05-machine-roles.md) | research | ready-for-agent |
| [LD-06 — Bring the chat-surface arc into the backlog](launch-decoupling/issues/06-chat-surface-tickets.md) | task | done |
| [LD-07 — Drop the relay's browser page door](launch-decoupling/issues/07-drop-page-door.md) | task | needs-info |
| [LD-08 — A daemon run from source writes a `tend` launcher that runs](launch-decoupling/issues/08-source-daemon-launcher.md) | bug | needs-triage |
| [LD-09 — A fresh install's Workers draws instead of failing on unset facts](launch-decoupling/issues/09-fresh-workers-draws.md) | bug | done |
| [LD-10 — A phone reaches any remote machine with the Mac off](launch-decoupling/issues/10-phone-reaches-machines-mac-off.md) | feature | ready-for-agent |
| [LD-11 — One Durable Object per home on the Cloudflare relay](launch-decoupling/issues/11-one-durable-object-per-home.md) | task | ready-for-agent |

## SDK generality

["You can build your workflow inside Tend"](sdk-generality/spec.md) — the SDK
is the product: simple, minimal, generic. Seven interface changes, each stated
as code, from the 2026-09-10 SDK audit.

| Ticket | Type | Status |
| --- | --- | --- |
| [SDK-01 — Await a conversation's progress, and an idempotent spawn key](sdk-generality/issues/01-await-and-spawn-key.md) | task | ready-for-agent |
| [SDK-02 — Conversation verbs opaque to the program](sdk-generality/issues/02-opaque-conversation-verbs.md) | task | ready-for-agent |
| [SDK-03 — AgentProgram is pluggable: the transport contract](sdk-generality/issues/03-agent-program-transport.md) | task | ready-for-agent |
| [SDK-04 — Life marks carry a tone and a word, not workflow words](sdk-generality/issues/04-life-marks.md) | task | ready-for-agent |
| [SDK-05 — Names are authored text: delete the join-key parser and the personal examples](sdk-generality/issues/05-names-are-text.md) | task | ready-for-agent |
| [SDK-06 — A durable per-context store](sdk-generality/issues/06-context-store.md) | task | ready-for-agent |
| [SDK-07 — A validate read for context source](sdk-generality/issues/07-validate-read.md) | task | ready-for-agent |
| [SDK-08 — A durable request from one context to another](sdk-generality/issues/08-inter-context-requests.md) | task | done |
| [SDK-09 — Board-authoring verbs in the kit](sdk-generality/issues/09-board-authoring-verbs.md) | task | done |
| [SDK-10 — What belongs to Tend's core, not to a user's configuration](sdk-generality/issues/10-core-not-user-config.md) | task | needs-triage |
| [SDK-14 — Clean up the records a provider keeps after Tend is done with them](sdk-generality/issues/14-provider-record-cleanup.md) | task | needs-triage |
| [SDK-15 — What Pi 1.0 could give Tend: per-feature proposals and verdicts](sdk-generality/issues/15-pi-1-0-opportunities.md) | research | needs-triage |

## Chat surface

[What the arc left for v2](chat-surface/spec.md) — the "v2 backlog" of
`docs/chat-surface-plan.md` and `docs/chat-surface-decisions.md`, made rankable.

| Ticket | Type | Status |
| --- | --- | --- |
| [CH-01 — Promote the chat components to the kit with pins](chat-surface/issues/01-kit-promotion.md) | task | ready-for-agent |
| [CH-02 — Drain an in-flight turn on daemon shutdown](chat-surface/issues/02-drain-on-shutdown.md) | task | ready-for-agent |
| [CH-03 — Fork and branch tree in the transcript](chat-surface/issues/03-fork-tree-ui.md) | task | ready-for-agent |
| [CH-04 — Extension surfaces in the transcript: widgets, highlighting, bash](chat-surface/issues/04-extension-surfaces.md) | task | needs-triage |
| [CH-05 — Floating chat windows](chat-surface/issues/05-floating-windows.md) | task | needs-triage |
| [CH-06 — Remove a queued prompt](chat-surface/issues/06-queue-removal.md) | task | needs-info |
| [CH-07 — Print a skill load as its own trace, not a file read](chat-surface/issues/07-skill-trace.md) | task | done |
| [CH-08 — An attachment sent during a run is queued, not refused](chat-surface/issues/08-attachment-during-run-queues.md) | bug | done |
| [CH-09 — The sidebar "+" starts a conversation on a non-pi station](chat-surface/issues/09-station-plus-starts-conversation.md) | bug | done |
| [CH-10 — An open conversation paints new replies after a daemon restart](chat-surface/issues/10-replies-paint-after-daemon-restart.md) | bug | ready-for-agent |
| [CH-11 — A Pi Worker can open its model catalog from chat](chat-surface/issues/11-resting-model-catalog-visible.md) | bug | ready-for-agent |

## Releases

Cutting and shipping a build. Setup lives in [`docs/releases.md`](../docs/releases.md).

| Ticket | Type | Status |
| --- | --- | --- |
| [REL-01 — Configure signing credentials and verify the first release](releases/issues/01-configure-release-credentials.md) | task | ready-for-human |
| [REL-02 — The alpha gate runs in minutes, not half an hour](releases/issues/02-fast-alpha-gate.md) | task | ready-for-agent |
| [REL-04 — Update Tend without manually replacing the app](releases/issues/04-app-updates.md) | task | in-review |
| [REL-05 — Merge night 2026-10-01/02: QA record (alpha.60 → alpha.62)](releases/issues/05-merge-night-qa-20261002.md) | record | done |
| [REL-06 — A station whose running build the new daemon refuses reloads itself](releases/issues/06-reload-refused-running-station.md) | task | done |
| [REL-07 — The live Pi verification scripts work again](releases/issues/07-live-pi-verification.md) | task | done |
| [REL-08 — The board-proof pointer test does not flake under load](releases/issues/08-board-proof-pointer-flake.md) | task | done |
| [REL-09 — The setup and the installed app read stations/, not contexts/](releases/issues/09-setup-stations-directory.md) | task | ready-for-agent |
| [REL-10 — Settings › Agents says what the "own" account is](releases/issues/10-own-account-label.md) | task | done |
| [REL-11 — Settings › Agents lists Claude Code's models without a conversation](releases/issues/11-claude-code-model-catalog.md) | task | done |
| [REL-12 — Decide whether Workers use Pantry, and turn it on](releases/issues/12-pantry-switch-for-workers.md) | task | ready-for-human |
| [REL-13 — The New worker draft reads as a designed start, not a form with captions](releases/issues/13-new-worker-draft-desk.md) | task | done |
| [REL-14 — Archiving a Worker leaves at the press, with its sub-workers](releases/issues/14-archive-worker-optimistic.md) | task | done |
| [REL-16 — Prove the follow-up fixes together without touching the daily driver](releases/issues/16-followups-integration-qa.md) | record | ready-for-agent |
| [REL-15 — New worker takes the spare clone without waiting on a fetch](releases/issues/15-new-worker-claim-never-fetches.md) | task | done |

## Install handover

Installs that never block: the Mac daemon serves before it reaches the devbox, the Rust updater stages a build silently and swaps on `Refresh to install`, rollback covers both machines, station versions that build activate on their own, and the setup is carried to the devbox. Spec: [install-handover/spec.md](install-handover/spec.md) (approved 2026-10-08; build order and file sets in its §7).

| Ticket | Type | Status |
| --- | --- | --- |
| [IH-01 — The Mac daemon serves before it reaches the devbox (S1)](install-handover/issues/01-serve-before-the-devbox.md) | task | done |
| [IH-02 — The build id carries the source digest (S2)](install-handover/issues/02-build-id-source-digest.md) | task | done |
| [IH-03 — `--prepare`, the `.before-` slot and `tend rollback` for both machines (S7)](install-handover/issues/03-prepare-before-slot-rollback.md) | task | done |
| [IH-04a — The updater has a channel per build, and `bun run release:local` publishes to the local one (S3)](install-handover/issues/04a-updater-channel-release-local.md) | task | done |
| [IH-04b — The updater stages a build silently: download to disk, keep it staged, clone the previous bundle, guard, dry-run (S3)](install-handover/issues/04b-updater-stage.md) | task | done |
| [IH-04c — A hold that waits for idle, one idle predicate, `leaseOpen`, Switch now on the Mac (S3)](install-handover/issues/04c-waiting-hold-idle-predicate.md) | task | done |
| [IH-04d — `alpha.86 ready` and the Refresh to install press (S3)](install-handover/issues/04d-refresh-to-install-row.md) | task | done |
| [IH-05 — A machine that is updating keeps its rows, frozen and read-only, and says so (S5)](install-handover/issues/05-remote-updating-frozen-rows.md) | task | done |
| [IH-06 — A station version that builds activates on its own (S6)](install-handover/issues/06-ready-version-activates.md) | task | done |
| [IH-07a — A station declares the trees it carries; the owner collects and fences them (S8)](install-handover/issues/07a-carries-declaration-fence-collection.md) | task | done |
| [IH-07b — The carried tree reaches its slot on the machine and is applied without overwriting what the machine changed (S8)](install-handover/issues/07b-carry-transfer-apply.md) | task | done |
| [IH-07c — A carried file the machine changed travels back through the station update tool (S8)](install-handover/issues/07c-carry-back-station-load.md) | task | done |
| [IH-07d — Brian's setup declares its carry (S8)](install-handover/issues/07d-setup-declares-its-carry.md) | task | done |

## Workflow visualization

[Original motivation, current capability audit and open design questions](workflow-visualization/spec.md)

Saved context nodes define how work happens. Workers may move with history
intact or spawn distinct sessions for delegated chunks; agents and humans can
decide routes, inspect progress and steer the workflow. Recover this experience using authored
configuration and neutral primitives. Contexts own behavior through their actions/tools; both PR continuation and chunked builds are required.

| Ticket | Type | Status |
| --- | --- | --- |
| [WF-01 — Prove visible collaboration using ordinary contexts](workflow-visualization/issues/01-workflow-model.md) | research | ready-for-agent |
| [WF-02 — Make authored moves and spawns recoverable](workflow-visualization/issues/02-stage-entry-and-routing.md) | task | ready-for-agent |
| [WF-03 — Show context relationships and session movement](workflow-visualization/issues/03-live-workflow-map.md) | task | ready-for-agent |
| [WF-04 — Steer sessions through context-defined controls](workflow-visualization/issues/04-workflow-steering.md) | task | ready-for-agent |
| [WF-05 — Teach agents to compose and evolve contexts](workflow-visualization/issues/05-authoring-and-retention.md) | task | ready-for-agent |

## Effect daemon runtime

[Agreed direction and migration gate](effect-runtime/spec.md)

Expand Effect consistently through daemon orchestration, preserving plain
SDK/configuration/UI boundaries. First prove the complete remote supervisor:
finish adoption if it wins, otherwise remove Effect. No indefinite partial state.
Resolve this gate before substantial telemetry implementation.

| Ticket | Type | Status |
| --- | --- | --- |
| [EFF-01 — Convert the remote supervisor and decide adoption](effect-runtime/issues/01-supervisor-and-decision.md) | research | done |
| [EFF-02 — Establish daemon runtime ownership and integrate supervision](effect-runtime/issues/02-runtime-and-supervision.md) | task | done |
| [EFF-03 — Migrate context activation and managed work](effect-runtime/issues/03-context-lifetimes.md) | task | done |
| [EFF-04 — Migrate session, terminal and stream orchestration](effect-runtime/issues/04-session-and-stream-lifetimes.md) | task | wontfix |
| [EFF-05 — Finish the chosen runtime model and remove transitional machinery](effect-runtime/issues/05-complete-runtime-decision.md) | task | wontfix |
| [EFF-06 — An Effect-native pi client: the child as an acquired resource](effect-runtime/issues/06-effect-native-pi-client.md) | task | wontfix |

## Technical telemetry

[Project context](telemetry/spec.md)

Latency, errors, resources and lifecycle diagnostics in real operation. Share
instrumentation with the performance suite and use its findings workflow.
Feature-usage analytics is outside the requested scope.

| Ticket | Type | Status |
| --- | --- | --- |
| [TEL-01 — Define shared signals and trace one complete interaction](telemetry/issues/01-contract-and-traced-interaction.md) | task | ready-for-agent |
| [TEL-02 — Instrument resources, queues, failures and lifecycle transitions](telemetry/issues/02-resource-and-lifecycle-signals.md) | task | ready-for-agent |
| [TEL-03 — Deliver configurable capture and diagnostic inspection](telemetry/issues/03-configurable-capture-and-inspection.md) | task | ready-for-agent |

## Configuration without forks

[Boundary audit and proposed solution](configuration/spec.md)

Users configure behavior and UI without changing Tend source. Contexts are
one possible configuration scope, not the required owner of every preference.

| Ticket | Type | Status |
| --- | --- | --- |
| [CFG-01 — Customize conversation presentation without a fork](configuration/issues/01-no-fork-configuration.md) | task | ready-for-agent |
| [CFG-02 — Make Pi extension interpretation configurable](configuration/issues/02-pi-extension-integrations.md) | task | ready-for-agent |
| [CFG-03 — Make agent guidance selectable and user-owned](configuration/issues/03-user-owned-guidance.md) | task | ready-for-agent |
| [CFG-04 — Respect authored names, navigation and attention](configuration/issues/04-authored-presentation-facts.md) | task | ready-for-agent |
| [CFG-05 — Provider credentials: one seam, every host](configuration/issues/05-provider-credentials.md) | task | ready-for-agent |
| [CFG-06 — One time zone for every station, held by the daemon](configuration/issues/06-daemon-wide-time-zone.md) | task | needs-triage |

## Context authoring

[Motivation, existing foundations and proposed direction](context-authoring/spec.md)

Make contexts easier to design, adapt across surfaces and integrate with the
sidebar. Keep ordinary code and copy-owned templates; improve examples, preview
tools and author guidance for humans and the Context Builder agent.

| Ticket | Type | Status |
| --- | --- | --- |
| [CA-01 — Audit and measure context-authoring friction](context-authoring/issues/01-authoring-friction.md) | research | ready-for-agent |
| [CA-02 — Ship editable examples that fit Tend across surfaces](context-authoring/issues/02-editable-examples.md) | task | ready-for-agent |
| [CA-03 — Preview arbitrary contexts across layouts and states](context-authoring/issues/03-context-preview.md) | task | ready-for-agent |
| [CA-04 — Teach and verify context authoring for humans and agents](context-authoring/issues/04-authoring-guidance.md) | task | ready-for-agent |
| [CA-05 — A context's sections are born or refuse in their own words](context-authoring/issues/05-rules-not-ifs.md) | task | needs-triage |

## Context Builder

[Feature context](context-builder/spec.md)

| Ticket | Type | Status |
| --- | --- | --- |
| [CB-01 — Create a context through an agent session](context-builder/issues/01-context-builder.md) | task | ready-for-agent |
| [CB-02 — Let authorized workers create and immediately use contexts](context-builder/issues/02-worker-created-contexts.md) | task | ready-for-agent |

## Other agent programs

[Feature context](cli-first-citizen/spec.md)

| Ticket | Type | Status |
| --- | --- | --- |
| [AG-01 — Support a first agent program beyond Pi](cli-first-citizen/issues/01-first-non-pi-agent.md) | task | in-review |
| [AG-02 — Run the Workers station on any program the menu offers](cli-first-citizen/issues/02-workers-on-any-program.md) | task | done |
| [AG-03 — Pick the agent program when a session starts](cli-first-citizen/issues/03-pick-agent-at-start.md) | feature | done |
| [AG-04 — A revive refusal names the real cause, not "does not speak the transport"](cli-first-citizen/issues/04-revive-refusal-names-the-real-cause.md) | bug | done |
| [AG-05 — A Worker model is checked against its selected program](cli-first-citizen/issues/05-worker-model-admission-selected-program.md) | bug | ready-for-agent |

## Session sheets

[Feature context and design artifact](session-sheets/spec.md) ·
[Governing motivation: visual pairing](session-sheets/motivation.md)

Keep the human in the engineering conversation through the board, with code
and browser prototypes visible alongside it. Human code contributions and
agent skills that teach visual pairing are required parts of this work.

Fable 5.1 High builds the frontend, with Opus 5 High availability fallback.
[Both artifacts and the merged audit](research/2026-09-05-fable-design-audit.md) are implementation inputs.

| Ticket | Type | Status |
| --- | --- | --- |
| [SS-01 — Show and discuss files beside a session](session-sheets/issues/01-file-sheets.md) | task | ready-for-agent |
| [SS-02 — Highlight and comment on diffs](session-sheets/issues/02-diff-review.md) | task | ready-for-agent |
| [SS-03 — Show and inspect browser pages beside a session](session-sheets/issues/03-browser-sheets.md) | task | ready-for-agent |
| [SS-04 — Write code and discuss it through the board](session-sheets/issues/04-human-code-contributions.md) | task | ready-for-agent |
| [SS-05 — Teach and verify visual pairing through agent skills](session-sheets/issues/05-visual-pairing-skills.md) | task | needs-triage |

## The Worker desk

[Feature context](desk/spec.md) · [**Design record and build input**](desk/design.html)

The desk is peer regions you size and tuck, not four fixed panes behind a preset switcher. A file
opens without a board; the file is an editor whose selection raises a bubble; the agent's cue is a
mark in the file; and opening a Worker is pairing with it. Governed by
[visual pairing](session-sheets/motivation.md); the design record is self-contained and carries every
artboard.

| Ticket | Type | Status |
| --- | --- | --- |
| [DK-01 — Size and tuck the desk's regions; retire the layout presets](desk/issues/01-peer-regions.md) | task | ready-for-human |
| [DK-02 — Open a file with no board, and give every region a door](desk/issues/02-open-a-region.md) | task | ready-for-agent |
| [DK-03 — The file is an editor: a selection bubble, and the agent's cue as a mark](desk/issues/03-file-surface.md) | task | in-review |
| [DK-04 — Drag a selection, or a whole file, onto the board](desk/issues/04-cards-are-a-drag.md) | task | ready-for-human |
| [DK-05 — One destination from the Worker row, and the stage methods it deletes](desk/issues/05-one-destination.md) | task | ready-for-agent |
| [DK-06 — The desk on iPad, both orientations](desk/issues/06-ipad.md) | task | ready-for-human |
| [DK-07 — One desk: the pairing contexts go, the Worker keeps it](desk/issues/07-one-desk.md) | task | in-review |
| [DK-08 — A new Worker opens as a conversation, and the desk remembers what you opened](desk/issues/08-the-desk-remembers.md) | task | in-review |
| [DK-09 — One way in: opening a session opens its desk, everywhere](desk/issues/09-one-way-in.md) | task | ready-for-human |
| [DK-10 — Half the desk's classes never compile: a `\[` in code swallows the rest of the file](desk/issues/10-classes-that-never-compile.md) | bug | in-review |
| [DK-11 — The row measures its own box, so a desk that is not the screen lays out honestly](desk/issues/11-the-row-measures-itself.md) | task | in-review |
| [DK-12 — A card may name a file that is not on disk, and everyone should know it](desk/issues/12-a-card-can-name-what-is-not-there.md) | task | in-review |
| [DK-13 — A session's desk tab leaves with the session](desk/issues/13-a-session-desk-tab-leaves-with-the-session.md) | bug | done |
| [DK-14 — A restored `s:` or old-key tab also paints the pane's inactive tab under it](desk/issues/14-restored-old-tab-paints-its-neighbour.md) | bug | ready-for-agent |
| [DK-15 — An old-format session tab shows the raw `worker:<slot> · goal` name](desk/issues/15-old-tab-wears-its-raw-name.md) | bug | ready-for-agent |
| [DK-16 — One `usePointerDrag` for the hand-rolled pointer gestures](desk/issues/16-shared-pointer-drag.md) | task | ready-for-agent |
| [DK-17 — Key the editor's touch rules on the screen mark, not a React-toggled class](desk/issues/17-touch-rules-on-the-screen-mark.md) | task | needs-info |
| [DK-18 — The selection bubble is placed by the kit's `useInView`, not a second placement rule](desk/issues/18-bubble-placed-by-useinview.md) | task | ready-for-agent |
| [DK-19 — A test seam for the bubble's re-measure when the editor's box changes](desk/issues/19-bubble-remeasure-test-seam.md) | task | ready-for-agent |
| [DK-20 — Derive the authored session shape from the wire session by omission](desk/issues/20-session-shape-by-omission.md) | task | ready-for-agent |
| [DK-21 — Decide what the shell's B key does over a view's own desk](desk/issues/21-shell-b-key-over-a-desk.md) | task | needs-info |
| [DK-22 — A context can post a line into a session's conversation, so the agent's file-open and the cue leave a trace](desk/issues/22-a-context-posts-a-line-to-a-conversation.md) | task | ready-for-agent |
| [DK-23 — Copy link in the selection bubble's `⋯` copies a link that opens the lines in Tend](desk/issues/23-copy-link-copies-a-link.md) | task | needs-info |
| [DK-24 — A shell-wide keymap takes the desk's keys](desk/issues/24-shell-wide-keymap.md) | task | needs-triage |
| [DK-25 — Bind `⌘L` and `⌘T` on the desk, or record that they stay unbound](desk/issues/25-bind-cmd-l-and-cmd-t.md) | task | needs-info |
| [DK-26 — The desk's terminal region has an owner, and the web region a home](desk/issues/26-terminal-region.md) | task | needs-triage |
| [DK-27 — Shell terminal copy, paste, and application colours](desk/issues/27-shell-terminal-clipboard-and-colour.md) | bug | ready-for-agent |
| [DK-28 — Workers can own several terminals beside their work](desk/issues/28-worker-terminals-and-placement.md) | task | needs-triage |
| [DK-29 — The Worker file explorer reaches paths and creates and renames entries](desk/issues/29-file-explorer-reach-and-authoring.md) | task | needs-triage |
| [DK-30 — Files keeps editor versions and reveal cues for its activation](desk/issues/30-files-activation-owns-state.md) | bug | done |

## Whiteboard

[Feature context](whiteboard/spec.md)

| Ticket | Type | Status |
| --- | --- | --- |
| [WB-01 — Start a session from a whiteboard shape](whiteboard/issues/01-spawn-from-shape.md) | task | ready-for-agent |
| [WB-02 — Place shapes relative to existing shapes](whiteboard/issues/02-relative-placement.md) | task | ready-for-agent |
| [WB-03 — Convert Mermaid diagrams into editable shapes](whiteboard/issues/03-mermaid-to-shapes.md) | task | in-review |
| [WB-04 — Pin file ranges onto a board](whiteboard/issues/04-file-evidence-cards.md) | task | ready-for-agent |
| [WB-05 — Pin browser snapshots onto a board](whiteboard/issues/05-page-evidence-cards.md) | task | needs-triage |
| [WB-06 — Editing a drawing through Mermaid, not only creating one with it](whiteboard/issues/06-mermaid-round-trip.md) | task | in-review |
| [WB-07 — The board helpers re-derive what the boards package already knows](whiteboard/issues/07-board-helper-reuse.md) | task | done |
| [WB-10 — `board.patch` to an unknown board id creates a board silently](whiteboard/issues/10-unknown-board-id-refuses.md) | bug | ready-for-agent |
| [WB-11 — An agent asked to place a shape beside another does not find `boardPlace`](whiteboard/issues/11-agents-find-board-placement.md) | bug | done |
| [WB-12 — Reordering diagrams in a multi-diagram source keeps their shapes](whiteboard/issues/12-reordered-diagrams-keep-their-shapes.md) | task | needs-triage |

## Workers collaboration

[Feature context](workers-collaboration/spec.md)

| Ticket | Type | Status |
| --- | --- | --- |
| [WC-01 — Assess mailbox capacity for long-lived coordinators](workers-collaboration/issues/01-mailbox-capacity.md) | research | needs-info |
| [WC-02 — Clarify delegation across contexts](workers-collaboration/issues/02-cross-context-delegation.md) | research | ready-for-agent |
| [WC-03 — Identify remaining live collaboration checks](workers-collaboration/issues/03-remaining-live-checks.md) | research | ready-for-agent |
| [WC-04 — Clarify agent mail and human conversation](workers-collaboration/issues/04-agent-mail-and-human-chat.md) | task | ready-for-agent |
| [WC-05 — A Worker's PR is self-reviewed before it is undrafted](workers-collaboration/issues/05-self-review-before-undraft.md) | feature | ready-for-agent |
| [WC-06 — A context draft's tests run before the press](workers-collaboration/issues/06-draft-tests-run-somewhere.md) | feature | ready-for-agent |
| [WC-07 — A hosted Worker's `landReplacement` is refused by the publication authority](workers-collaboration/issues/07-hosted-worker-landing-refused.md) | bug | ready-for-human |
| [WC-08 — Every in-place context change carries a commit message and leaves a git-styled record](workers-collaboration/issues/08-context-change-record.md) | feature | ready-for-agent |
| [WC-09 — A Worker standing in a workflow node is away, not departed: sub-workers keep their supervisor and their node](workers-collaboration/issues/09-workflows-on-sub-workers.md) | bug | ready-for-agent |
| [WC-10 — A Worker gone between the glance and the read is a departure, not a naming failure on Workers' frame](workers-collaboration/issues/10-departed-worker-naming-frame.md) | bug | ready-for-agent |
| [WC-11 — A Worker's tool call in flight across a daemon restart wedges the session](workers-collaboration/issues/11-tool-call-lost-across-restart.md) | bug | ready-for-agent |
| [WC-12 — A background Worker that reported by queue mail still triggers "came to rest without reporting"](workers-collaboration/issues/12-reported-by-mail-still-alarms.md) | bug | done |
| [WC-13 — A delegate request replayed after a restart starts a second Worker](workers-collaboration/issues/13-delegate-request-replay-starts-a-second-worker.md) | bug | done |
| [WC-14 — PRs reads nothing from its process environment: `PRS_*` onto the station's declarations](workers-collaboration/issues/14-prs-variables-off-the-environment.md) | task | needs-triage |
| [WC-15 — The Workers gcloud sign-in and CFG-05 credentials: move it, or say why not](workers-collaboration/issues/15-gcloud-sign-in-and-credentials.md) | task | needs-triage |
| [WC-16 — A remote replacement's own history entry reaches its devbox only on the next sync](workers-collaboration/issues/16-remote-history-entry-lags-a-sync.md) | bug | needs-triage |
| [WC-17 — `register-owner` calls from the source publication relay fail in bursts](workers-collaboration/issues/17-register-owner-bursts.md) | bug | needs-triage |
| [WC-18 — Captured source resolves a code module beside settings.json](workers-collaboration/issues/18-captured-source-settings-ambiguous.md) | bug | ready-for-human |
| [WC-19 — The daemon authors a send made inside an agent-called action as that agent](workers-collaboration/issues/19-in-action-send-authored-as-the-agent.md) | feature | done |
| [WC-20 — `tend-replacement-review` commits with the change entry's subject, body and digests](workers-collaboration/issues/20-review-commits-from-the-change-entry.md) | feature | needs-triage |
| [WC-21 — Babysitting starts without a raw request popup](workers-collaboration/issues/21-babysit-starts-without-manual-request.md) | bug | needs-triage |

## Inbox: human requests and replies

[Context-owned agent → human → agent interaction](human-requests/spec.md).
Inbox holds human attention and replies; Mail is agent-to-agent coordination.

| Ticket | Type | Status |
| --- | --- | --- |
| [HR-01 — Prove authored human requests and reliable replies](human-requests/issues/01-authored-request-reply.md) | task | ready-for-agent |
| [HR-02 — Answer a request on every device, where it appears](human-requests/issues/02-requests-surface.md) | task | ready-for-agent |
| [HR-03 — A failed station action shows where it happened](human-requests/issues/03-failures-where-they-happen.md) | task | ready-for-agent |

## Inbox revisit

[The scope of what needs the person](inbox-revisit/spec.md).

| Ticket | Type | Status |
| --- | --- | --- |
| [IR-01 — Revisit: a place for what needs you (an Inbox)](inbox-revisit/issues/01-a-place-for-what-needs-you.md) | research | needs-triage |

## Desktop and mobile UX

[Feature context](ui-ux-audit-2026-09-04/spec.md)

| Ticket | Type | Status |
| --- | --- | --- |
| [UX-01 — Verify touch controls on mobile](ui-ux-audit-2026-09-04/issues/01-touch-targets.md) | task | ready-for-agent |
| [UX-02 — Verify composer and terminal with the software keyboard](ui-ux-audit-2026-09-04/issues/02-software-keyboard.md) | research | ready-for-agent |
| [UX-03 — Verify pairing, scanning and recovery](ui-ux-audit-2026-09-04/issues/03-pairing-recovery.md) | task | ready-for-agent |
| [UX-04 — Verify Home with empty and populated workspaces](ui-ux-audit-2026-09-04/issues/04-home-entry.md) | task | ready-for-agent |
| [UX-05 — Verify session identity in dense navigation](ui-ux-audit-2026-09-04/issues/05-dense-navigation.md) | task | ready-for-agent |
| [UX-06 — Verify process, activity and connection status](ui-ux-audit-2026-09-04/issues/06-status-clarity.md) | research | ready-for-agent |
| [UX-07 — Verify keyboard and assistive navigation](ui-ux-audit-2026-09-04/issues/07-keyboard-accessibility.md) | research | ready-for-agent |
| [UX-08 — Verify hierarchy, type scaling and contrast](ui-ux-audit-2026-09-04/issues/08-type-and-hierarchy.md) | task | ready-for-agent |
| [UX-09 — Recover visibly from a failed context view](ui-ux-audit-2026-09-04/issues/09-context-view-recovery.md) | task | ready-for-agent |
| [UX-10 — Improve the leaf animation and use it as Tend’s shared loader](ui-ux-audit-2026-09-04/issues/10-leaf-loader.md) | task | ready-for-agent |
| [UX-11 — Capture reusable Blender workflow learnings](ui-ux-audit-2026-09-04/issues/11-blender-workflow-learnings.md) | task | ready-for-agent |
| [UX-12 — The live harness boots from the repo: `live.html` points at the real entry](ui-ux-audit-2026-09-04/issues/12-live-harness-boots.md) | bug | ready-for-agent |
| [UX-13 — iPad: the header's recovery verbs are 24px presses on a touch screen](ui-ux-audit-2026-09-04/issues/13-tablet-header-verbs-are-touch-sized.md) | task | ready-for-human |
| [UX-14 — The rail's section label truncates at the 244px rail](ui-ux-audit-2026-09-04/issues/14-rail-section-label-truncates.md) | bug | needs-triage |
| [UX-15 — Harness drift: `state=shell&layout=s2contexts` crashes the example PRs view](ui-ux-audit-2026-09-04/issues/15-harness-s2contexts-crashes-prs.md) | bug | ready-for-agent |
| [UX-16 — A native device pass for the failed-view recovery states (iPhone, iPad, VoiceOver, touch)](ui-ux-audit-2026-09-04/issues/16-native-device-pass-for-recovery.md) | task | ready-for-human |
| [UX-17 — A context reload in flight shows nothing on the page](ui-ux-audit-2026-09-04/issues/17-reload-in-flight-is-visible.md) | task | needs-triage |
| [UX-18 — A Codex review pass for UX-09 (TDA-01 recovery)](ui-ux-audit-2026-09-04/issues/18-codex-review-of-ux09.md) | task | done |
| [UX-19 — A refusal toast wraps to the screen instead of running off it](ui-ux-audit-2026-09-04/issues/19-refusal-toast-wraps.md) | bug | done |
| [UX-20 — On the phone, ⋯ → Move to… lists the destinations](ui-ux-audit-2026-09-04/issues/20-phone-move-to-lists-destinations.md) | bug | ready-for-agent |

## PRs rules engine

Turn the PRs station's lane rules into an engine whose properties (no silent
stall, partition, once per stamp) are checked mechanically, after
get-theo-ai/monorepo#3662 stalled on a conflict that every lane refused.

| Ticket | Type | Status |
| --- | --- | --- |
| [RE-01 — Turn the PRs rules into a rules engine whose properties we can prove](prs-rules-engine/issues/01-provable-rules-engine.md) | research | done |
| [RE-02 — Safely retire retained failed private lab owners](prs-rules-engine/issues/02-retained-private-lab-owners.md) | task | ready-for-human |

## Performance

[Benchmark, load and stress-test project](performance/spec.md)

Build a repeatable performance suite that surfaces issues and improvements:
interaction benchmarks, load/stress scenarios, endurance/recovery and regression
reports feeding the backlog. No current slowdown is assumed; storage changes
depend on evidence. Effect adoption is tracked separately as a lifecycle and
consistency decision, with performance evidence required at its first gate.

| Ticket | Type | Status |
| --- | --- | --- |
| [PERF-01 — Build the benchmark harness and first end-to-end baseline](performance/issues/01-responsiveness-baseline.md) | task | ready-for-agent |
| [PERF-02 — Evaluate persistence growth and the case for SQLite](performance/issues/02-persistence-growth.md) | research | ready-for-agent |
| [PERF-03 — Build configurable load and stress scenarios](performance/issues/03-load-and-stress.md) | task | ready-for-agent |
| [PERF-04 — Add soak and recovery testing](performance/issues/04-soak-and-recovery.md) | task | ready-for-agent |
| [PERF-05 — Report regressions and turn findings into backlog tickets](performance/issues/05-reports-and-findings.md) | task | ready-for-agent |

## Rust rewrite

Tend and its stations move to Rust. Charter and plan: [rust-rewrite/README.md](rust-rewrite/README.md).

| Ticket | Type | Status |
| --- | --- | --- |
| [RR-01 — The Safety gate drops a redirection only when its target ends the word](rust-rewrite/issues/01-safety-gate-redirect-word-boundary.md) | bug | ready-for-agent |

## Sharing toolkits as plugins

Asked on 27 November 2026, to be built after the redesign is installed and on Brian's word. A plugin is a folder laid out like a person's own, with a manifest; installing copies it into the one named folder and records where it came from. The plan, with what Tend must gain first and the six rulings he gave: [toolkit-plugins/plan.md](toolkit-plugins/plan.md). The facts under it, with file and line: [toolkit-plugins/map.md](toolkit-plugins/map.md). Tickets PLUG-01 to PLUG-08 are listed under "Parked until the first install is tested".

## Your own toolkits

Keeping a way of working that worked, as toolkits and roles a person owns. Why: [own-toolkits/spec.md](own-toolkits/spec.md). What gets built, in blocks per module: [own-toolkits/plan.md](own-toolkits/plan.md). Written 20 to 22 November 2026; what is built so far is listed at the top of the plan.

| Ticket | Type | Status |
| --- | --- | --- |
| [OWN-01 — The daemon loads your own folder of toolkits and roles beside the ones Tend ships](own-toolkits/issues/01-your-own-code-folder.md) | task | needs-triage |
| [OWN-02 — A garden says which toolkits its roles also carry](own-toolkits/issues/02-a-garden-says-what-its-roles-also-carry.md) | task | needs-triage |
| [OWN-03 — A role declares the outcomes it may leave](own-toolkits/issues/03-a-role-declares-its-outcomes.md) | task | wontfix |
| [OWN-04 — A toolkit hands each Tendy its part, and no role names another](own-toolkits/issues/04-a-flow-is-one-table.md) | task | needs-triage |
| [OWN-05 — A garden's board shows what its Tendies carry and when each listener last looked](own-toolkits/issues/05-the-board-shows-what-a-garden-carries.md) | task | needs-triage |
| [OWN-06 — "Save this" turns a session into a toolkit with a test](own-toolkits/issues/06-save-this-makes-a-toolkit-with-a-test.md) | task | needs-triage |
| [OWN-07 — Comments and threads wait for a cheap reading before the Fixer is woken](own-toolkits/issues/07-findings-wait-for-a-reading.md) | task | needs-triage |
| [OWN-08 — The review bot is asked again by a listener, on the clock](own-toolkits/issues/08-the-review-bot-is-asked-again-on-the-clock.md) | task | needs-triage |
| [OWN-09 — A stacked pull request owes a rebase when its base moves](own-toolkits/issues/09-a-stacked-pull-request-owes-a-rebase-when-its-base-moves.md) | task | needs-triage |
| [OWN-10 — You are told once when a pull request reaches its bar](own-toolkits/issues/10-you-are-told-once-at-the-bar.md) | task | needs-triage |
| [OWN-11 — A pull request whose holder ended is handed on, and the letter carries what the agent would fetch](own-toolkits/issues/11-a-pull-request-whose-holder-ended-is-handed-on.md) | task | needs-triage |
| [OWN-12 — Example: step back after too many review rounds](own-toolkits/issues/12-example-step-back.md) | task | needs-triage |
| [OWN-13 — Example: follow-ups are filed, collect, and a Builder is put on the batch](own-toolkits/issues/13-example-follow-ups.md) | task | needs-triage |
| [OWN-14 — Example: a project garden, from plan to babysit, as one toolkit](own-toolkits/issues/14-example-a-project-garden.md) | task | needs-triage |
| [OWN-15 — The examples are documented as use cases, in code the tests load](own-toolkits/issues/15-the-examples-are-the-use-cases.md) | task | needs-triage |
| [OWN-16 — The package is a toolkit, and a tool is what an agent calls](own-toolkits/issues/16-the-word-is-toolkit.md) | task | needs-triage |
| [OWN-17 — A board acts as you: a press runs a tool, and Tend knows it was you](own-toolkits/issues/17-a-board-acts-as-you.md) | task | needs-triage |
| [OWN-18 — A toolkit declares components, and a role, a garden or another component picks one by name](own-toolkits/issues/18-a-layout-is-kept-in-a-toolkit.md) | task | needs-triage |
| [OWN-19 — Settings are picked, not typed](own-toolkits/issues/19-settings-are-picked-not-typed.md) | task | needs-triage |

## The phone and the iPad

A phone and an iPad reach Tend Gardens through a relay, as a port of the old phone app. Why, what comes over and the decisions that are Brian's: [phone/spec.md](phone/spec.md). What gets built, in blocks: [phone/plan.md](phone/plan.md). Written 23 November 2026.

| Ticket | Type | Status |
| --- | --- | --- |
| [PHN-01 — The relay and the seal come over from the old app](phone/issues/01-the-relay-and-the-seal.md) | task | done |
| [PHN-02 — A daemon answers a paired phone on a sealed line](phone/issues/02-a-daemon-pairs-with-a-phone.md) | task | needs-info |
| [PHN-03 — The app works on a phone and an iPad, over the relay](phone/issues/03-the-app-on-a-small-screen.md) | task | needs-info |
| [PHN-04 — The phone app builds and is proved end to end in the simulator](phone/issues/04-the-phone-app-in-the-simulator.md) | task | needs-info |
| [PHN-05 — A deployed relay, the devbox, and a real phone and iPad](phone/issues/05-real-relay-devbox-and-devices.md) | task | ready-for-human |

## Home's Tendy over your other windows

Home's Tendy in a small window above other apps, a hotkey from anywhere, and dictation through Handy. Why, the routes chosen and what is Brian's to decide: [tendy-overlay/spec.md](tendy-overlay/spec.md). Written 26 November 2026.

| Ticket | Type | Status |
| --- | --- | --- |
| [OVR-01 — A panel over other apps, tried before it is built on](tendy-overlay/issues/01-a-panel-over-other-apps.md) | prototype | done |
| [OVR-02 — Home's Tendy stands in its own window above other apps](tendy-overlay/issues/02-homes-tendy-in-its-own-window.md) | task | in-review |
| [OVR-03 — A hotkey from anywhere opens Home's Tendy](tendy-overlay/issues/03-a-hotkey-from-anywhere.md) | task | in-review |
| [OVR-04 — Tell Home by voice, through Handy](tendy-overlay/issues/04-tell-home-by-voice.md) | task | needs-triage |
| [OVR-05 — Any Tendy can be brought out of the window, as many as he wants](tendy-overlay/issues/05-any-tendy-comes-out-of-the-window.md) | feature | needs-info |

## Voice mode

A spoken conversation with Home, both ways. Kept so the idea is not lost; nothing is decided: [voice-mode/spec.md](voice-mode/spec.md). Written 26 November 2026.

| Ticket | Type | Status |
| --- | --- | --- |
| [VOX-01 — A spoken conversation with Home](voice-mode/issues/01-a-spoken-conversation-with-home.md) | task | needs-triage |

## The app drawn from the kit

The frame, talk and Home drawn from kit parts so the running app looks like the approved prototype. Why and how: [kit-frame/spec.md](kit-frame/spec.md). Written 27 November 2026.

| Ticket | Type | Status |
| --- | --- | --- |
| [FRAME-01 — Frame parts in the kit, shown on the kit page](kit-frame/issues/01-frame-parts.md) | task | done |
| [FRAME-02 — Talk as a kit part, kept whole](kit-frame/issues/02-talk-and-settings.md) | task | done |
| [FRAME-03 — The app reads descriptions and sends presses](kit-frame/issues/03-descriptions-in-the-app.md) | task | done |
| [FRAME-08 — Keys, as on the design](kit-frame/issues/08-keys.md) | task | done |
| [FRAME-09 — The frame's presses the prototype has](kit-frame/issues/09-frame-presses.md) | task | done |
| [FRAME-07 — Settings rebuilt in the design, every setting kept](kit-frame/issues/07-settings-rebuilt.md) | task | needs-triage |
| [FRAME-04 — Every role's garden from a template](kit-frame/issues/04-templates.md) | task | needs-triage |
| [FRAME-05 — The old drawing retires](kit-frame/issues/05-old-drawing-retires.md) | task | needs-triage |
| [FRAME-06 — The frame at phone width](kit-frame/issues/06-phone-width.md) | task | needs-triage |

## Garden memory

Memory kept where it was learned and read nearest first, and the Reviewers garden as a watcher that hands a review to the Tendy guarding its files. Why and how: [garden-memory/spec.md](garden-memory/spec.md). Written 4 December 2026.

| Ticket | Type | Status |
| --- | --- | --- |
| [MEM-01 — The nearest memories are in a Tendy's first words](garden-memory/issues/01-nearest-memories-in-the-first-words.md) | question | wontfix |
| [MEM-02 — Does the guardian's own conversation review](garden-memory/issues/02-does-the-guardian-itself-review.md) | question | done |
| [MEM-03 — The snapshot carries each Tendy's standing](garden-memory/issues/03-the-snapshot-carries-the-standing.md) | improvement | needs-triage |
| [MEM-04 — A guardian on another machine](garden-memory/issues/04-a-guardian-on-another-machine.md) | feature | needs-triage |
| [MEM-05 — Home's memory under everything that rises](garden-memory/issues/05-homes-memory-under-what-rises.md) | improvement | needs-triage |
| [MEM-06 — The person forgets a memory from the board](garden-memory/issues/06-forget-from-the-board.md) | feature | needs-triage |
| [MEM-07 — A machine seen by no read](garden-memory/issues/07-a-machine-seen-by-no-read.md) | bug | needs-triage |
| [MEM-08 — The Lookout, and a reader that checks each finding before it posts](garden-memory/issues/08-the-reader-checks-the-reviewers-findings.md) | feature | in-review |
| [MEM-09 — The Lookout starts a guardian's Reviewer itself](garden-memory/issues/09-a-toolkit-starts-in-a-garden-that-holds-it.md) | improvement | needs-triage |
| [MEM-10 — Each part of a toolkit keeps its tools' input types](garden-memory/issues/10-each-part-keeps-its-input-types.md) | bug | needs-triage |
| [MEM-11 — A toolkit reads its own store on another machine without a public tool](garden-memory/issues/11-a-toolkits-own-far-read.md) | improvement | needs-triage |
| [MEM-12 — Toolkits read far archived Tendies and the linked machines](garden-memory/issues/12-toolkits-read-far-archives-and-machines.md) | improvement | needs-triage |
| [MEM-13 — Core reads what any hosted Tendy's worktree changed](garden-memory/issues/13-core-reads-a-tendys-changed-paths.md) | improvement | needs-triage |
| [MEM-14 — review.post takes its findings as fields](garden-memory/issues/14-review-post-takes-findings.md) | improvement | needs-triage |
| [MEM-15 — One reader loop for findings, whoever left them](garden-memory/issues/15-one-reader-loop.md) | improvement | needs-triage |
| [MEM-16 — Memory's reads for code and boards are cheap](garden-memory/issues/16-memory-reads-once-per-tick.md) | improvement | needs-triage |
