# UPK-496 — Upkeep is set up in Gardens and tested: the Gardener of this repository's garden, on this Mac

ID: UPK-496
Status: ready-for-agent
Type: task
Created: 2026-11-27
Project: upkeep
Priority: first after the install tests green
Blocked by: the first install tested green on the Mac, the devbox and the phone app in the simulator (FD-R38 to FD-R40)

## Why

Brian, 27 November 2026: "the first ticket after installing and testing
comes out green should be to setup upkeep and test it. It will be the
Gardener of the garden running on this repo, on this mac. The other top
garden will be on Theo, on the devbox. Reporting should work cross
machine, just like before gardens and all these tickets should be on
upkeeps' backlog to implement."

Upkeep was not carried into Gardens: asked which of the old app's
self-running jobs come first he said "they are all going to have
equivalents but they are totally different so I'm saying none as they
are" (RQ3 in `backlog/decisions-2026-11-23.md`). The old one's 495
tickets in this folder are all closed.

## What

1. **The garden.** Under Home there are two top gardens. One is this
   repository's, on this Mac; its head is a Gardener, and that Gardener
   is Upkeep. The other is Theo's repository, on the devbox.
2. **Reporting crosses machines, as before Gardens.** A Tendy anywhere,
   the devbox garden included, that hits a problem with Tend files a
   report. It reaches Upkeep on the Mac carrying what the daemon knows
   (the build, the program and model, the machine, the last calls), and
   the same trouble reported again folds into the one report.
3. **Upkeep's backlog is this repository's backlog.** It starts with the
   tickets parked on 27 November, each marked `Project: upkeep`, in the
   order of "Parked until the first install is tested" in
   `backlog/README.md`. A report becomes a ticket here.
4. **How Upkeep works**, as he ruled for the old one on 21 October, to be
   confirmed for this one: one keeper owns the backlog (no agent per
   report); it folds duplicates, asks the reporting agent for facts and
   asks Brian only product decisions; a ticket with no product decision
   is built and lands without his go-ahead; installs stay his; three
   builders at once.

## Open before it is built (his to answer)

- **What is Tend's and what is his setup's.** He ruled that his flows
  are toolkits of his setup, not Tend (FD-R18, FD-R22). The lean: the
  Upkeep garden, its Gardener's words and the backlog flow are a toolkit
  in his folder; Tend gains only what a toolkit cannot do today. Find
  that out first: can a tool called on the devbox reach a garden on the
  Mac, and which of the daemon's facts can a toolkit read.
- **Do the 21 October rulings carry** (landing without his go-ahead,
  three builders).
- **Automations.** Upkeep needs to look by itself; automations are off
  until he says otherwise.
- **What "like before" must keep**: only filing and folding, or also the
  watcher that read the daemons' logs for trouble.

## How it is proved

On the installed build: a Tendy in the devbox garden files a report and
it shows with Upkeep on the Mac, naming the devbox and its build; the
same trouble filed again folds into it; Upkeep writes it as a ticket in
this backlog; one parked ticket is built by a builder Upkeep started and
reaches review.

## Ref

The old Upkeep: `examples/stations/brian/stations/upkeep/` and core
`reports.file` / `reports.list` on `origin/backup/main-before-gardens`;
its triage at `.scratch/upkeep/triage-2026-10-21.md`. Project gardens
and the Reviewers garden: FD-R16, FD-R22.

## Comments
2026-11-28: Brian answered U1 to U4 (FD-R114): "All in your folder"; "Rule them again" (his 21 October rulings for the old Upkeep do not carry over: go through them one by one with him before anything is set up); "Off everywhere first" (Automations); "Also a Health watcher now" (UPK-501 is built first).
2026-11-28, evening (FD-R130, FD-R131): the five 21 October rulings all carry over ("Yes, one keeper", "Yes, as it was", "Yes, it lands", "Installs yours, three Builders"). Set up "As soon as its parts are on main", with the first install that holds them; ask him before the real step.
2026-11-29: asked again by mistake (they were answered on 28 Nov) and answered the same: the Upkeep toolkit is his setup's, in his folder ("you assume correctly"); the 21 October rulings "carry over"; "like before" includes the log watcher ("yes it does"). His setup, in his words: "the forking planner into builders for building projects and they builder into fixers. Then there will be a Reviewers garden for other's prs, and upkeep. Those last two will be stable gardens." A garden's lifetime is AFTER-82; the marked-screenshot mode is UPK-504. Both later.
- 2 Dec, 21:20 (FD-R492): "Is upkeep ready? I think we should stop adding load here and move to upkeep and allow agents to report themselves". Not ready: no tool lets a Tendy report. 
- 2 Dec, 21:27 (FD-R495): "Let's pause. Just do upkeep and be really aware of the backlog management it did on the stations version." Everything else is paused. Being built now: the report slice, and a design of the old station's backlog management for the rebuilt Tend with a board that shows the whole backlog. Nothing here is open with him: FD-R114, FD-R130 and FD-R188 ruled it.
2026-12-02, 21:46 (FD-R497): nothing here was ever open with him after 29 Nov; the status said needs-info by the lead's mistake. Its parts are UPK-506 to UPK-513; this ticket is the set-up on his machine and the proof below, last. The old station's backlog management, read from its code, is `../old-backlog.md`; the design is `../design.md`.
- 2 Dec, 22:17 (FD-R501): the garden's repository is given to Home in its owner/name form, not as a folder. A folder gives a row no address, and a ticket would not open from the board.
- 3 Dec, 01:29: both of Upkeep's first slices are on main (3f2b1d8481). Copying the toolkit to his folder waits for a build that carries SDK interface 11, installed on both machines. The garden's repository is given in its owner/name form, since a folder gives rows no address to open.
- 3 Dec, 05:54 (FD-R518): the toolkit now calls `tend.openAsks()`, so it needs a build with SDK interface 12 installed on both machines before it is copied to the shelf. The role `upkeep` is in `tests/own/roles/upkeep.ts` and is copied with it.
