ID: AFTER-125
Status: needs-triage
Status was: todo
Type: chore
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# The old app's leftovers on the work machine are deleted once the pull requests are ported

**Why**: 30 Nov: "let's keep the leftovers until we have run prs and we have overthing ported to the new checkouts. By then I will know we have everything we need recovered and we can delete everything else." The old app's archive there holds its workers', fixers' and reviewers' checkouts, some with changes never committed and commits never pushed, and the hand-over notes the port reads; the system's temp folder holds the pull requests' live worktrees and review files beside some 14,000 test leftovers.

**What**: Waits for his word, after the pull requests run in Tend and every one is ported to a new checkout. Then, on the work machine: first a read of every checkout in the archive and in the temp folder for changes never committed and commits never pushed, shown to him as a list by pull request; what he names is recovered into the new checkouts; then the archive, the old worktrees and review files in the temp folder, the test leftovers and the agents' old work folders in the home folder are removed, each looked at before it goes. The disk is at 89% with 29 GB free on 30 Nov.

**How it is proved**: The list of unsaved work is empty or every line of it is answered by him before anything is removed; after, the disk's free room and what is left in the home and temp folders are read back and reported.

**Ref**: FD-R268, FD-R271. "A Tendy's work folder is Tend's: given at its start and gone when it ends" (AFTER-123) is the root fix that stops new leftovers.

## Comments
