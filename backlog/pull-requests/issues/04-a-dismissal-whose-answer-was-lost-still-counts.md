ID: PULL-4
Status: backlog
Landed:
Type: bug
Created: 2026-12-24
Project: pull-requests

# A dismissal the watch made still counts when GitHub's answer to it was lost, and the merge retry's checks are tested

**Why**: PULL-3 gave pr's watch a receipt for each dismissal it makes, kept
only once GitHub confirms it (`dismissReview` in `toolkits/pr/writes.ts`).
When GitHub's answer is lost, or the receipt cannot be kept, the watch's next
look finishes from what GitHub shows, but no receipt is ever written. The
gates then ask the person to confirm a dismissal Tend made itself, as before
PULL-3.

The retry PULL-3 added for a merge refused while checks re-run
(`checksRunAgain` in `toolkits/pr/landing.ts`) is tested only on the path
that retries. Nothing proves it keeps GitHub's no when the head moved, or
when the refusal was not a denial.

**What**:

- A dismissal the watch sent and GitHub shows as made gets its receipt on
  the watch's next look, so the gates count it without the person. A
  dismissal Tend never sent still asks the person.
- Tests cover the head check and the `refusing !== "denied"` check in
  `checksRunAgain`.

**How to verify**:

- The watch dismisses a change request, GitHub's answer is lost, and on the
  next look `pr.gates` counts the dismissal.
- A merge refused while checks run, read again at a newer head, is kept as
  GitHub's no; so is a refusal that is not a denial.
