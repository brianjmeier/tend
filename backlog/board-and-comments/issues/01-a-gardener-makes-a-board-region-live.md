ID: BOARD-01
Status: in-review
Status was: doing
Type: feature
Created: 2026-12-02
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# A Gardener makes a board region live

**Why**

The owner, 2 Dec, after Home's Tendy drew his standup as a page with
about 200 tickets typed into it: "the next layer of tend boards
should be that is easy for home (and any gardener) to make those
component stateful. They should not have (in this case for eample)
linear tickets hardcoded. They should use listener to connect to
linear and by dynamic. Same with connecting to the deamon to link
gardens, prs on github, etc etc".

**What**

A Gardener asked to show tickets as cards by status, linked to the
gardens working on them, sets up a region that stays true by itself:
read on a clock with no agent turn, saying its age when a read fails,
its rows naming gardens and pull requests as chips with their state,
narrowed later without redrawing.

**How**

Main already reads a toolkit's published source on a clock and draws
it as a list. Five slices: (1) a columns component, a tool that lists
the sources a board can show, and a made-up source to prove one
region end to end; (2) a time on every reading, kept rows and words
on a failed read, backoff, a floor of 60 s; (3) a row's references to
gardens and pull requests, and a read of the gardens with their
state and branch for a source's code; (4) narrowing a kept region as
one proposal, parameters picked not typed; (5) reading-only hands for
a source. A person's own source is a toolkit in their folder.

**How it is proved**

Slice 1: a tracer where a Tendy adds the region, the person keeps it,
the source's rows change and the region changes with no turn; a
browser check at 1440 px and 390 px.

- 2 Dec, 15:08 (FD-R450): planned read-only. The lead's leans on the
  three choices: a toolkit in the owner's folder first; loading it
  waits for his press; the tracker adapter in core stays. Slice 1
  starts when the board lane (AFTER-233) reports.
- 2 Dec, 15:55 (FD-R454): slice 1 started on `brian/live-columns`, on top of the board lane.
- 2 Dec, 17:33 (FD-R458): slice 1 (columns fed by a source) landed on main through cc8cf0cdb4. Slice 2 (honest age) is being built on the same branch, on the quiet link (FD-R459).
- 2 Dec, 18:00 (FD-R465): slice 2 built on the quiet link; one fix round from the lead's look at its pictures.
- 2 Dec, 19:08 (FD-R470): slice 2 (honest age) landed on main through bdcb313490. Slices 3 to 5 (live references, tune and pickers, reader hands) are not started.
