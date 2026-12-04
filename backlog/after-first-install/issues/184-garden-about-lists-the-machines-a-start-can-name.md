ID: AFTER-184
Status: done
Status was: todo
Landed: 0f79c48a9d
Type: improvement
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# garden.about lists the machines a start can name

**Why**: AFTER-104 lets a Tendy's `garden.start` name a linked machine, as the form can. But `garden.about` with "you" says only "You run on the machine X", so a Tendy learns the linked machines' names only by naming a wrong one and reading the closest names in the refusal. Second review of 1 Dec, finding 7.

**What**: `garden.about` with "you" lists the machines this daemon links, by the names a start takes, beside the one the Tendy runs on, and says which are reached now.

**How**: Read the names from the same machines list the start's refusal reads its closest names from, so the two never differ. Test through the tool on the two-machine bench: about lists devbox, and a start naming the listed name starts there.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 0f79c48a9d; `garden.machines` does this. Read from the code, not from a run.
