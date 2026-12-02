ID: AFTER-237
Status: doing
Type: feature
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A Fixer is told when the pull request it holds is merged

**Why**

The owner, 2 Dec: "fixer should be told when their hold is merged",
"or their parents", "just the fixer". A Fixer whose pull request
had been merged went on believing it open until he typed to it.

**What**

Code tells the Fixer once when its own pull request is merged or
closed, and once for each pull request its own is stacked on, with
what GitHub now shows as its base. It wakes it; in a turn it is a
steer. Nobody else is told. After a merge nothing owed on that pull
request is mailed.

**How**

From the look that already reads the pull request, by code, with no
model. Slice 3 of the Fixer lane.

**How it is proved**

Composed-daemon tests with the fake GitHub: merged tells once and
wakes; a second look tells nothing; closed in its own words; a
parent's merge told once per parent; a Fixer in a turn gets a steer;
a restart between the merge and the look still tells exactly once.

- 2 Dec, 18:15 (FD-R466): briefed as slice 3 on `brian/fixer-quiet`.
