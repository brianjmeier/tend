ID: PULL-25
Status: backlog
Landed:
Type: bug
Created: 2026-12-28
Project: pull-requests

# A yes on a change covers everything Tend would ask about it

**Why**: A person turned on "every change waits for your yes" and pressed yes on a change's card before Tend's next look. The yes covered only what the card listed, so the same change asked again at the same commit.

**What**:

- A yes on a change's card also answers the question that setting adds, for that change and the content the person saw.
- A change whose content moved afterwards asks as it does today.
- The yes has one owner, `sayYes` in `toolkits/pr/yes.ts`. No second record of it.

**How to verify**:

- Save the setting, answer yes before the next look: no second card comes at that commit, and it lands once the rest is in.
- Push a change of content after the yes: it asks.
- With no yes at all, nothing leaves draft or lands.
- The fix's commit ends with `Fixes-report: 3b0e33761781`.
