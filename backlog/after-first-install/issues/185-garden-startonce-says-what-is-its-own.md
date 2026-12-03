ID: AFTER-185
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# garden.startOnce's words say what is its own

**Why**: Since AFTER-104, `garden.start` and `garden.startOnce` are derived from the one start and carry the same words, word for word, and both take `once`. Two tool names now do one thing, and an agent reading both cannot tell why it would pick either. Second review of 1 Dec, finding 5.

**What**: Either `garden.startOnce` goes from the derived tools, with the roles that pick it moved to `garden.start`, or its words say what it alone is for: a start that may be asked twice, whose `once` key it needs.

**How**: Bring him the two choices with what each changes for the roles that hold it today; build the one he picks, test first through the derived toolkit (the words, and that a role holding it still starts once).
