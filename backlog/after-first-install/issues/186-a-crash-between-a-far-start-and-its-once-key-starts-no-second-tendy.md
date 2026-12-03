ID: AFTER-186
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A crash between a far start and its once key starts no second Tendy

**Why**: A once key is kept in the roster's own commit when the start runs on this machine. For a start sent to a linked machine, the far daemon drops the claim, and the key is written here only after the far answer (`runtime/index.ts` `startKeyed`). If this daemon dies between the far start and that write, the same key asked again starts a second Tendy. No toolkit's once start names another machine today, so it is a crash-only window. Second review of 1 Dec, finding 3; FIX2's "limit 2".

**What**: The key is kept with the new Tendy wherever it starts, so a crash at any point leaves either no Tendy and no key, or both.

**How**: A crash test first, through injected interfaces: stop the daemon after the far start answers and before the key's commit, reopen it on the same folder, ask again with the same key, and expect the first Tendy back and one Tendy under the parent. Then carry the claim across the link so the far roster commits it with the entry.
