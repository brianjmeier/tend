# UPK-551 — A slow GitHub read delays one review, not the whole review loop

ID: UPK-551
Status: ready-for-agent
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P1

## Why

Four filings on 0.1.79 report `review-loop.look` failing on GitHub timeouts after UPK-546. That fix moves the next look on to the next pull request. It does not prevent a single timed-out read from failing the listener.

A bounded head read can return a refusal before the listener’s own deadline. `looked` returns the first refusal as a failure. The daemon also records refused calls inside a listener, so changing only the final answer would still report failure.

## How it is proved

With a controlled clock and GitHub replies, let one head read time out on successive looks while a second hand-in is ready. Check the listener outcome and mail, not just the order of requests. The healthy hand-in gets one review and the slow one stays pending, with its delay visible, not a failure of the whole loop. Once GitHub answers, review the current head exactly once.

Never act on stale or missing facts. Keep the existing deadlines, surface real failures such as a rejected sign-in, and keep explicit tool calls honest about timeouts. Do not silence refusals across listeners.

## Reports

Five filings under two keys:

- 192 `0f3c02add595` × 4, revisions 187, 188, 189 and 192 (0.1.79)
- `4a0398cf3e80` — one filing on 0.1.82, 14 December 2026 at 22:02 UTC. It also mentions `reviewers.look`. The separate 60-second warning for that listener is tracked in UPK-556; the two listeners need not be failing at the same step.

## Comments

14 December 2026. Tracked separately, as Codex asked. It follows UPK-546, which stays done until triage shows the same cause. Nobody holds it yet.
