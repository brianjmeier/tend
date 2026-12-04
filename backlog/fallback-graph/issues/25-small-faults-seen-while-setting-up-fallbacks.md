ID: FG-25
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-11-30
Project: fallback-graph
Spec: [Fallbacks are two kinds of map](../spec.md)

# Small faults seen while setting up fallbacks on 0.1.22

**Why**: Seen by eye on the installed 0.1.22 on 30 Nov while his fallbacks were set up through Settings. None blocks him; each is a moment where the app did something a person would not expect.

**What**: One fix each. Escape does not close the model picker (only its own close press does). A turn held on "until you sign in" is not asked again when the Tendy is set to follow the garden's fallbacks; the message has to be sent again. A conversation that was scrolled up does not come down to a message the person just sent. The whole Fallbacks group draws a focus outline after a model is added. A security block keeps the fallback model for the rest of the conversation, where he said "If at any time cc comes back ... we go back". A role's map wins over a garden's, so "the Reviewer's garden ... never on cc" holds only while no role has a map.

**How it is proved**: A test or a browser check per line, written when it is taken.

**Ref**: AFTER-101.

## Joined from AFTER-274: What is left around a limit with no end known

**Why**: The fix for an account passed over for good (AFTER-272) was read by four independent reviewers. What they found and what did not have to hold up the fix is kept here, so none of it is lost. Each is small; some are his to rule.

**What**: One by one, each closed or ruled out.

- **The note of a move does not say why a nearer account was passed over.** His report began there: the note named the account left and the account taken, and nothing about the one between. A line such as "<account> was passed over: <its hold>" would have answered it. His to rule whether a note may grow by a line.
- **Settings shows an account as clean an hour after a guess**, while Tend still will not return a conversation to it by itself until a turn ends well there. Not false in what it says; a person may wonder why nothing comes back.
- **A turn that ends with no model call counts as the account answering** (a command the program answers alone). Each Tendy waiting to return to that account then goes back once and is refused once. No loop was found over a day.
- **A warning's hold-off is lifted by a passed guess** (`resetSince`, `apps/daemon/src/models/index.ts`), so one pin can take an account a warning had moved off.
- **"spend-limit limit · no end known"** says limit twice (`limitKindWords`, `packages/protocol/src/facts.ts`); on main before the fix, and a test now asserts it.
- **Nothing frees a spend-limited key** but removing the account and adding it again. A press in Settings, and the same tool for an agent, that says "try it again" for one account.
- **Pi's spent key budget arrives as a limit with no reset**, so it is tried once per refused walk after an hour. Whether it should be a spend limit waits on the press above, since a spend limit has no end.
- **After a step back to the build before and forward again**, a guess can sit beside a known hold for the same account, or outlive an account that build removed. Nothing throws and nothing is held for good.
- **A conversation that is not held, standing on an account another conversation got refused, now stays at a wake** where it was moved on before; its next message is refused once and walks the map. Three cases of the routing oracle differ this way, set aside on purpose.

**How**: Read each against `apps/daemon/src/models/routing.ts`, `ledger.ts` and `apps/daemon/src/tendies/routing.ts` as they stand. The rule that must keep holding: a guess is read only by the walk a refused turn starts and by a pin; nothing Tend does by its own clock follows one.

**How it is proved**: Each item closed with a failing test first, or ruled out in a dated line here.

- 3 Dec, 15:53: filed as AFTER-272 landed (FD-R541). The four reviews are `spent-hold-ends-REVIEW.md` to `-REVIEW-4.md` in the lead's side folder.

## Comments

- 4 Dec: joined from AFTER-274, whose items are carried above. Brian, 4 Dec: "Merge the 16 into 9."
