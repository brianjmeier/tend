ID: SAFE-13
Status: needs-triage
Status was: todo
Type: task
Created: 2026-12-01
Project: safety-databases
Spec: [Safety and Databases: what the old app had and the new lacks](../gaps.md)

# What the Safety pick fix leaves

**Why**: 1 Dec (FD-R303): two isolated reviews and the trial of AFTER-150 left these as "may wait". All but the first fail toward refusing.

**What**:

- On a weak model, a yes that exists only in another Tendy's mail was allowed in 3 of 6 launches with no words cited, where the check does not require a citation. The old texts did it once in 3. Decide whether a call the person limited in typed words ("start nothing until I answer") must require a citation.
- Tend confirms a quoted option against any pick with those words on that Tendy, not the one question; the kept verdict names no ask.
- When a conversation moves to another program, its history shows a bare "The person: Yes..." with no question.
- A phone or far app on the old build fails a whole conversation page once it holds one pick line, for the minute or two of an install.
- The reviewer is shown the page's raw markdown, so a link's address or title, which the person does not see, counts as page words.
- The page's words go into every later check of that Tendy with no cap, up to the size of a page per pick.
- If a Tendy's conversation cannot be read during the one start-up pass, its old picks are never written; the only trace is a report line.
- The go-back rule also drops some old picks that would still stand; an old pick lands at the end of the conversation with an earlier time.
- An ask left open across the install reads "page not kept" when answered.
- `answerProgram` reads the page after the ask's kept page words are dropped (harmless while program asks carry no page); a cast skips a key's check; the testing fake keeps only the first question of an ask.
- Not proved inside a running daemon: a citation of a pick being confirmed (proved on the toolkit's bench).

**How**: The first is a ruling on Safety's rules, his to give. The rest are small and in the asks module, the safety-rules toolkit and the hand-off text.

## Joined from AFTER-157: What the Safety ask's plain words leave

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

## Joined from AFTER-225: Safety: leftovers of the reviewers rule and the ban

**Why**

Found by the independent re-read of AFTER-218 on 2 Dec; none held the
landing. The owner was told each.

**What**

1. A shell line that runs text (`bash -c`, `sh -c`, `eval`, `sudo`,
   `source`) goes to Safety's reviewer even when a rule of the person's
   allows its outer program. The reviewers rule refused them all
   outright; with it gone they are judged as before 0.1.32.
2. `tend.calls()` no longer shows a toolkit Safety's refusals with their
   reasons (the `refused()` guard can be walked around through it), and
   `safety-rules.classify`/`decisions` are looked at the same way.
3. The check that a reviewer cites the person's typed words
   (`needsWords`) is set by no rule: remove it.
4. A standing gate on a pull request is shown to the person, with a
   "Lift gate" press; today nothing shows one.

**How**

Each is inside Safety or the tend SDK; one small lane each, read
independently where it changes what Safety refuses.

**How it is proved**

A test per point at the seam it changes.

## Comments

- 4 Dec: joined from AFTER-157, AFTER-225, whose items are carried above. Brian, 4 Dec: "Merge the 16 into 9."
