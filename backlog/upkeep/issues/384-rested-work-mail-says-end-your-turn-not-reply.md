# UPK-384 — Workers' rested-work mail tells a Worker to end its turn with its reason, not to "reply", so its answer stops being refused

ID: UPK-384
Status: done
Type: bug
Created: 2026-11-08
Project: upkeep

## Why

R-521 (report 283). Since 3 Nov, sessions on the devbox called `sessions.send` with id "workers" 58 times, and the daemon refused every call. Before that, one sender used "prs" and was refused too. The mail is from station workers, which is not a session, so each answer was lost. `lib/rested-work.ts` `wakeNoteOf` said "or reply with why this work should not become a PR". The station never reads a reply. What it uses is the Worker's next rest: `supervisor-mail.ts` relays the final message to the supervisor as "Worker lane … rested with …".

To find the cause, each refusal in the devbox `daemon.log` (`.1` has none) was matched to the sender's transcript (Claude Code, Pi or Tend conversation) within 30 s. The last station mail before each refused call was:

- 14 refusals followed a `workers/rested-work` wake note.
- 2 followed a `workers/rest-notice` mail, sent to a supervisor.
- 1 followed a Pantry "database is ready" mail.
- 1 followed a monitor mail.
- 40 had no transcript left on the devbox.

That makes 14 of the 18 refusals that could be matched (78%), or 14 of all 58, rested-work. The one "prs" refusal in that window (sess-3ef67d90-4d53, 2 Nov) answered the Pull Requests lease mail's "When will you release it?". That question also has no route, and nothing reads its answer.

## What

- `wakeNoteOf`: "You rested with <what>. Open the PR (or commit and push first). If this work should not become a PR, end your turn saying why: your supervisor reads it with your rest."
- `lib/pr-station/leases.ts` `wantedWords` (the PR stations' lease mail): the question "When will you release it?" is dropped, and the mail ends "…let it go with actions.<station>.releaseLease({ pr }); the station needs no answer."
- The rest-notice, Pantry and monitor mails do not ask for an answer, so they are unchanged. `sessions.send` and the daemon are unchanged too: the briefs cover the senders that could be traced.
- The Rust port `dioxus/scarves/plan/src/rested.rs` still has the old text. There, the second rest asks the person and does not relay the final message, so the new sentence would not be true. Its wording belongs with that port.

## Comments

- Tests: `lib/rested-work.test.ts` ("the wake note for unpushed commits never asks the Worker to reply…", plus the three pinned wake texts), `lib/pr-station/leases.test.ts` ("stalled on its lease…", the mail has no question and no "reply").
