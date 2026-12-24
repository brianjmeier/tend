ID: PULL-3
Status: landed
Landed: 62a6b4a32
Type: bug
Created: 2026-12-24
Project: pull-requests
Reports: e4dc0a49994b45ee4221cf8993167071c717a43ce8315b480b1f2ee77fb2856f, bee53b76f5b31b096205ac14510a6c9fe70aeeafc25c4781149db946c754b89b

# Tend knows the dismissals it made itself, and lands once the checks they re-ran pass

**Why**: Tend acts on GitHub under the person's login. When a garden lets an
outvoted change request go (`toolkits/pr/outvoted-landing.ts`), pr's watch
dismisses it under that login. `pr.gates`, `pr.owes` and `pr.merge` then read
the dismissal as one made under "the login Tend also uses"
(`toolkits/pr/gates.ts`) and ask the person to confirm it, because nothing
records which actions on that login were Tend's own. An approved, green pull
request waited more than 14 hours for a confirmation of Tend's own act.

The same dismissal re-ran a required check. The watch tried to merge a few
seconds later, GitHub refused because the check was queued, and the watch
does not try again at that head, though the check passed within 30 seconds.

**What**:

- What Tend's watch does under the shared login it records as its own, where
  verified dismissals already live, and the gates count a dismissal Tend made
  under the garden's rule. A dismissal Tend has no record of is still asked
  about.
- A merge refused only because a required check is queued or running is
  tried again once the checks finish at the same head.

**How to verify**:

- A pull request with two approvals on its head and a change request on an
  older head, in a garden that lets outvoted requests go: the watch dismisses
  the request, and `pr.gates`, `pr.owes` and `pr.merge` count the dismissal
  without the person.
- The same login dismissing a review with no record of Tend's own still asks
  the person to confirm it.
- A merge refused while a required check is queued lands after the check
  passes, at the same head, with no call from a Tendy.
