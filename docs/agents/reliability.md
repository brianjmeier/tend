# Bun recovery and release checks

The product runs a single Bun daemon. No native runtime, model checker or network service is required by the recovery suite. Run from the root with the pinned Bun. The process probes use macOS sandbox-exec and disposable homes.

```sh
tooling/reliability/check --quick
tooling/reliability/check
tooling/reliability/check --inventory
tooling/reliability/check --full
```

The quick run tests the changed boundaries. The default adds process interruption, a real file edit, memory receipt controls and deliberate changes to isolated copies. The inventory enumerates the shipped registry without calling any tool. The full option also runs local stand-ins, checks Stop under load, measures 1, 10, 50 and 100 concurrent Tendies and sustains 100 for at least one minute. Run it separately from the rest of verification to avoid competing for CPU and memory. It can reach 201 processes and around 10 GiB of summed resident memory on a Mac.

## What is durable

For an identified personal message, the daemon records a paused handoff in the held file before calling the program. The same ID appears among waiting and unseen messages. This uses existing fields. An ordinary queue entry alone retains normal scheduling. If the program may have taken the input but delivery cannot be established after interruption, Tend keeps the person's words in the transcript, warns that delivery is unconfirmed and pauses. It preserves the remaining queue. Stop can withdraw that queue. Sending a fresh message or resuming is a deliberate choice. Inspect the destination before asking again.

An explicit report that the adapter exited before attempting a write can permit relaunch. A failed pipe write, lost reply or ambiguous adapter exit cannot. Stop revokes pending local admissions, including permission checks started before a later Resume. Already started actions can complete. A paused page retires its own pending sends on Stop. Another device can still have a request in flight.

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

## Acceptance criteria

- Run the repository verification on the actual commit, including the Codex privacy check for shipping toolkits.
- Require no missing acknowledged transcript entries, false completion, premature execution after Stop, duplicate automatic edits in the covered histories, mismatched receipts or leaked test workers. Every deliberate fault must fail the intended assertion. Unexpected errors and timeouts invalidate a check.
- Check the app in light and dark themes at wide and phone widths. Check send, Stop, a fresh send, restart, and the distinction between unconfirmed and refused delivery.
- Record the machine, commit, workload, sample count, turn and roster latency, CPU and memory. Treat slower throughput at higher concurrency or a 95th-percentile roster read above 250 ms as a reason to profile before making a capacity claim. This is a proposed investigation threshold for this benchmark, not a service guarantee.
- Distinguish the daemon's persisted response time from the time a person sees it. The load runner decodes a live stream. It does not render the page, contact a model or simulate provider cost.
