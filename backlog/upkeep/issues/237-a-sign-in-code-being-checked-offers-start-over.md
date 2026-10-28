# UPK-237 — A Claude sign-in whose code is still being checked says so, offers Start over, and shows Claude's refusal

ID: UPK-237
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-346 (report 202). Brian signed in the Claude Code account "personal" from Settings › Credentials. After he pasted a code the row never turned signed in, and every later code answered "That sign-in already has its code." `run.answer` in `apps/daemon/src/conversations/agent-accounts.ts` accepted one code per run and waited for `claude auth login` to settle; a child that stayed silent after a wrong, expired or foreign code held the run pending for the ten-minute deadline. `completeSignIn` let further codes reach `answer`, which refused them in words that gave no way forward, and the panel kept showing a code field. Anything Claude printed on rejection was not shown unless the child exited.

## What

- Once a code is sent the run's status is `checking` (`{ state: "checking", startOver }`). After `CHECKING_START_OVER_MS` (20 s) with no outcome, `startOver` turns true and `completeSignIn` answers with it instead of waiting out the deadline.
- A second code while checking is refused with "This sign-in is still checking its first code; press Start over for a new link." (`SignInStillChecking`, which replaces `SignInAlreadyAnswered`).
- Output after the code is read: a line that reads as a rejection (invalid, expired, error, failed, denied, rejected, not accepted, unauthorized) stops the child and settles the run failed with Claude's own line, redacted; a non-zero exit settles failed with its last line as before.
- The Settings panel replaces the code field with "Checking the code…" and, once the daemon offers it, a "Start over" press that calls `beginSignIn` (which already stops the pending run by its ladder). A late answer from the replaced run is ignored.
- A session's sign-in question keeps waiting for the run's outcome when the account answers `checking`.
- Not built: the optional note that a login equals the machine's own sign-in.

## Comments

- Landed in the commit carrying `R-346 · UPK-237`.
