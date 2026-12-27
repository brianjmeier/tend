# Bun recovery and release checks

The product runs a single Bun daemon. No native runtime, model checker or network service is required by the recovery suite. Run from the root with the pinned Bun. The process probes use macOS sandbox-exec and disposable homes.

```sh
tooling/reliability/check --quick
tooling/reliability/check
tooling/reliability/check --inventory
tooling/reliability/check --full
```

The quick run tests the changed boundaries. The default adds process interruption, a real file edit, memory receipt controls and deliberate changes to isolated copies. A separate child process accepts a prompt or a steer through the real adapter pipe, writes the input to a file and exits before acknowledging it. The check counts file entries again after opening a replacement owner. The inventory enumerates the shipped registry without calling any tool. The full option also runs local stand-ins, checks Stop under load, measures 1, 10, 50 and 100 concurrent Tendies and sustains 100 for at least one minute. Run it separately from the rest of verification to avoid competing for CPU and memory. It can reach 201 processes and around 10 GiB of summed resident memory on a Mac.

For the properties, scopes, counterexamples and optional direct model checker, see [Formal verification](formal-reliability.md).

## What is durable

For an identified personal message, the daemon records a paused handoff in the held file before calling the program. The same ID appears among waiting and unseen messages. This uses existing fields. An ordinary queue entry alone retains normal scheduling. If the program may have taken the input but delivery cannot be established after interruption, Tend keeps the person's words in the transcript, warns that delivery is unconfirmed and pauses. It preserves the remaining queue. Stop can withdraw that queue. Sending a fresh message or resuming is a deliberate choice. Inspect the destination before asking again.

An explicit report that the adapter exited before attempting a write can permit relaunch. A failed pipe write, lost reply or ambiguous adapter exit cannot. Stop revokes pending local admissions, including permission checks started before a later Resume. A nested tool, a new SDK command or fetch, and a local decision to forward work to another machine still need a valid permission. Already started actions can complete. A paused page retires its own pending sends on Stop. Another device can still have a request in flight.

A child exiting after taking a prompt or steer does not establish that it left the input unread. Tend pauses those identified messages even when the daemon stayed up. It checks for a retained handoff on owner replacement and startup. A failed recovery can leave delivery blocked until storage is writable and the conversation can be reopened. A Stop racing recovery can produce another stopped marker around the warning.

An identified message sent into a running turn can still lack a receipt when Tend interrupts the turn or a person starts over. Tend preserves the warning and keeps that message out of automatic replay. A share begun before Stop cannot resume a later program when its upload completes, even if no program was active during Stop. If Start Over fails while saving a warning or the held state, the next owner, Stop, Resume or Start Over must reconcile the interrupted delivery before changing the queue. A replacement that cannot read the saved state may retry on the next operation. Until recovery succeeds, it cannot start work with an empty queue.

Stop also covers long drafts and speech still being prepared on the page. A window can see another window’s Stop before the upload claim settles. When ownership is unclear, Tend can keep the draft parked even after that other claim is denied. Use Retry to send it. Take back restores an editable draft.

The machine where the person writes remembers the last 256 distinct chat and overlay message IDs per recipient, including messages sent to a linked machine. Retrying a remembered ID keeps the original writing time, so the retry cannot lift a later computer Stop or Not now. Earlier versions recorded only the time. An ID first sent before upgrading or outside this window can count as fresh writing.

The usual duplicate check is bounded to recent IDs, the current queue and the last 256 transcript rows. A new ID is a new submission. Neither a transcript row nor a tool permission proves that an external effect happened. The handoff tests cover identified personal input before the program reports a start. Ordinary mail, later continuations, machine rollback, indefinite duplicate suppression and power-loss durability remain separate questions.

## Retrying tools

The [inventory](../../tooling/reliability/delivery/operations.ts) is conservative review guidance. It never authorizes a retry. New writes default to inspecting the destination.

| Group   | Decision after a lost reply                                                                                                                                                         |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| read    | The toolkit declares only reads. Repeat when a fresh answer is acceptable. Authorization, cost and freshness still matter.                                                          |
| receipt | Only repeat memory.keep with the original operation ID, normalized payload, garden and intact destination store. Without an ID a second call can add another memory.                |
| once    | Use the same explicit start key, caller and exact request while the start record is retained. Unkeyed starts are separate.                                                          |
| person  | A person chooses whether to mark a matching review posted or allow another attempt. A stale button cannot authorize a new submission.                                               |
| inspect | Check actual destination state and documented receipts. If no trustworthy answer exists, keep the outcome uncertain and request a decision before repeating a consequential effect. |

Local memory issuance shares the transaction with the review decision. GitHub submission has a different commit point. The GitHub client stops on write redirects or sign-in loss. A new operation can obtain a new credential. A shared GitHub login cannot establish that a specific client authored a matching review. Keep automatic attribution disabled.

A held review and a held draft have their own approval IDs. Replacing the text at the same commit changes the ID. Starting a new round needs fresh approval words. The approval on a board or in a question must still match when the Reviewer claims the submission. A new assignment retires an older held draft in the same transaction. A stale review list cannot rewind an active assignment to an earlier round. A new request for changes withdraws the old approval while preserving its hold reasons. An automatic approval cannot pass a hold added before the last local dispatch check. After upgrading, use the refreshed board if an older prompt is refused.

A public review needs a positive review ID and the submitted state for the requested verdict. A returned commit must match, and a returned submission time must be valid. Missing optional fields leave less evidence. The Reviewer refuses a fallback to a public comment when it asked for a verdict. A private handoff to another Tendy is labeled separately.

Tend retains up to 16 unresolved attempts on different commits per pull request. At that limit it refuses another submission. Changing commits or observing a close and reopen does not clear the old uncertainty. Closing a pull retires the Reviewer and keeps a compact record of any unanswered attempts without their pending memory text. These records have no automatic expiry and can accumulate across pulls. A replacement Reviewer cannot accept an old decision. Inspect GitHub directly when the original Reviewer is unavailable.

While the pull stays open, Tend keeps the last settled round, verdict and provenance for each distinct reviewed commit. A stale observation of an earlier round cannot authorize another submission. A request that arrives before the previous review becomes visible can still be handled when the next round is visible. This costs one small record per reviewed commit, with no second copy of the body. Closure clears settled history. Earlier builds may reject the new record shape. The upgrade cannot reconstruct older rounds that a previous build already discarded.

## Acceptance criteria

- Run the repository verification on the actual commit, including the Codex privacy check for shipping toolkits.
- Require no missing acknowledged transcript entries, false completion, premature execution after Stop, duplicate automatic edits in the covered histories, mismatched receipts or leaked test workers. Every deliberate fault must fail the intended assertion. Unexpected errors and timeouts invalidate a check.
- Check the app in light and dark themes at wide and phone widths. Check send, Stop, a fresh send, restart, and the distinction between unconfirmed and refused delivery.
- Record the machine, commit, workload, sample count, turn and roster latency, CPU and memory. Treat slower throughput at higher concurrency or a 95th-percentile roster read above 250 ms as a reason to profile before making a capacity claim. This is a proposed investigation threshold for this benchmark, not a service guarantee.
- Distinguish the daemon's persisted response time from the time a person sees it. The load runner decodes a live stream. It does not render the page, contact a model or simulate provider cost.
