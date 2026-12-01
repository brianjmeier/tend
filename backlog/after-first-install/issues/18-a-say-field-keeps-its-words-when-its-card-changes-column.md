ID: AFTER-18
Status: done
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# A "Say…" field keeps its words when its card changes column

**Why**: On a lead's board each column is its own section, so a Tendy's card that moves to another column while its "Say…" field is open is drawn anew and the words typed so far are gone, with nothing said. Home's list does not do this.

**What**: A card that changes column while its field is open keeps the field open with its words and the id they will be sent under.

**How it is proved**: A page test on a lead's board: open "Say…" on a card, type, move the Tendy to another column through the data, and find the field still open with the same words; Enter sends them once.

**Ref**: `apps/app/src/descriptions/region-kinds/say.tsx`; `/Users/brianmeier/dev/tend-worktrees/night-say-REPORT.md`, "Review fixes", item 7.

## Comments

- 2026-11-28: The columns stay as they are; the open field's words and id are kept by the page (SayingsKept in Surface), so a card drawn anew in another column finds them; Enter sends them once under the same id (brian/night-smalls).
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
