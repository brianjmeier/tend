ID: AFTER-157
Status: wontfix
Status was: todo
Type: task
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# What the Safety ask's plain words leave

**Joined into AFTER-153** (What the Safety pick fix leaves) on 4 Dec. Its items are carried there; this file stays as the record.

**Why**: 1 Dec: the isolated review and the design look of AFTER-152 left these. The first is his to rule; the rest are small, and most are in the kit or were already so on main.

**What**:

- **His ruling**: the gate stops a Tendy's turn at the fifth refusal since he last spoke, and five garden starts reach exactly that. It is the likely cause of Claude Code's own "The user doesn't want to proceed... STOP" (not proved). Either a refusal he was asked about keeps counting, as now (a Tendy cannot raise asks without end, but one yes to five things can stop the turn), or it does not count while its ask is open (the turn goes on, but nothing bounds how many asks one turn raises).
- Five asks at once become one corner notice, "5 new questions", whose Open goes to Home and not to the Tendy.
- A Safety ask's notice has no "waiting" chip and leaves after 8 seconds, because the ask is filed as one the Tendy went ahead on.
- The notice and Home's card say "Moss asks:" where Safety asked about Moss.
- The Tendy is told the person was asked even when raising the ask failed (the failure is only in the log).
- Calls that differ only in a list input, or in "42" against 42, read alike in the question; each still has its own ask.
- A tool's input names are shown as declared (`file_path`, `how`).
- A brief that opens with quoted words reads with a curly quote against an apostrophe.
- On a phone the board is drawn at 46 %, so each Open press is 20 px tall (with AFTER-155).
- Claude Code puts its own "PreToolUse:Bash hook error:" before Tend's reason for a refused shell or program call; Tend does not control it.
- Not proved: the ask card drawn in the overlay (its test only); a real refusal in a live session on each program; that the trial's launches were billed to the subscription (they went through the sign-in proxy in his settings, with no API key).

**How**: The first needs his word. The notice items are in the kit's notice and Home's card; the rest in `apps/daemon/src/gate/asked.ts`. Pictures: `safety-ask-LOOK` beside the worktrees.

- 4 Dec: joined into AFTER-153. Brian, 4 Dec: "Merge the 16 into 9."
