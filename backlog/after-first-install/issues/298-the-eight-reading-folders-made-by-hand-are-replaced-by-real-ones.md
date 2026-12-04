ID: AFTER-298
Status: needs-triage
Type: task
Created: 2026-12-04
Project: upkeep
Spec: [After the first install](../spec.md)

# The eight reading folders made by hand are replaced by real ones

**Why**: After the devbox lost its state on 3 Dec, eight garden heads had a folder on record and none on disk. On his word ("add heads") the lead made eight empty folders by hand so the heads could start. They are not checkouts: a head that reads its project there finds nothing. Three builders were left without a folder on purpose.

**What**: Each of the eight garden heads stands in a real reading folder that Tend made, and no folder made by hand is left on that machine.

**How**: Two ways, his to choose. One: on his word for that action, the eight empty folders are removed over ssh and Tend remakes each reading folder at the head's next start. Two, with no step by hand: Tend treats a recorded folder that exists but is not a checkout as missing and remakes it, which also covers any later case. The second is the lean: manual steps should not be a thing. Before either, read on the devbox (names and shapes only) whether the eight are still empty.

**How it is proved**: On the devbox each of the eight heads' folders is a checkout of its project; a head asked what its project holds reads real files.

- 4 Dec, 09:53 (FD-R565): filed on his word from the questions left open after the picker and the fallback fix landed. Not begun; his to rule.
