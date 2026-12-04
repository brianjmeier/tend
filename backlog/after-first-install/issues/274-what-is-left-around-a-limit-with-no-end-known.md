ID: AFTER-274
Status: wontfix
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# What is left around a limit with no end known

**Joined into AFTER-102** (Small faults seen while setting up fallbacks on 0.1.22) on 4 Dec. Its items are carried there; this file stays as the record.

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
- 4 Dec: joined into AFTER-102. Brian, 4 Dec: "Merge the 16 into 9."
