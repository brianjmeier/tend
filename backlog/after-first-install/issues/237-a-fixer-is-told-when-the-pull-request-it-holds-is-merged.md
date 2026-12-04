ID: AFTER-237
Status: done
Landed: 7b1e4acdec
Type: feature
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A Fixer is told when the pull request it holds is merged

**Why**

The owner, 2 Dec: "fixer should be told when their hold is merged",
"just the fixer", and of stacks: "no, mot the stacdked on the ones
it holds". A Fixer whose pull request
had been merged went on believing it open until he typed to it.

**What**

Code tells the Fixer once when its own pull request is merged or
closed, each pull request it holds told once. Pull requests its own
is stacked on are the merge train's, which tells of them already. It
wakes it; in a turn it is a steer. Nobody else is told. After a merge nothing owed on that pull
request is mailed.

**How**

From the look that already reads the pull request, by code, with no
model. Slice 3 of the Fixer lane.

**How it is proved**

Composed-daemon tests with the fake GitHub: merged tells once and
wakes; a second look tells nothing; closed in its own words; one
telling, not two, where the merge train also looks; a Fixer in a turn
gets a steer;
a restart between the merge and the look still tells exactly once.

- 2 Dec, 18:15 (FD-R466): briefed as slice 3 on `brian/fixer-quiet`.
- 2 Dec, 18:20 (FD-R469): corrected by the owner: only the pull requests it holds, not the ones it is stacked on.
- 2 Dec, 19:02 (FD-R472): read by the independent reviewer with the rest of the lane; a pull request closed through Tend's own close was never told, fixed in the last round.
- 2 Dec, 19:52 (FD-R476): landed on main through 7b1e4acdec.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 7b1e4acdec.
