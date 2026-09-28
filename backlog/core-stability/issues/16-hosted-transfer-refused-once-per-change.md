# CS-16 — A hosted context's first transfer after a source change is refused without a reason

ID: CS-16
Status: needs-triage
Type: bug
Priority: unprioritized
Created: 2026-09-22
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

On alpha.47, every commit to a context hosted on dev-brian put that context's frame into
`reload-failing · The hosted context transfer was refused.` on the first try. Then, about a
minute later, the change showed as a `pendingVersion`, and `host.reload
{contextId, expectedFingerprint}` over the Mac socket took it at once. Seen three times in a
row on 2026-09-22 (prs, ai-sharing commits `603a6e1ae`, `c720b86d3`, `6083ec523`):

| Commit (UTC) | First read of the board | ~1 min later | `host.reload` |
|---|---|---|---|
| 19:5x | `pendingVersion` → reloaded fine (the first commit touched all six contexts' `lib/lanes/memory.ts`) | — | 200 |
| ~20:00 | prs `reload-failing · The hosted context transfer was refused.` | `pending 2517541695890026528` | 200, frame clean |
| ~20:05 | the same refusal again | `pending 18284311921466708222` | 200, frame clean |

The refusal says nothing about why. That same sentence is thrown from about fifteen places
in two files, and none of them logs:

- `apps/daemon/src/machines/remote-contexts.ts`: the two reply decoders (`fingerprint` /
  `transferDigest` / `activeFingerprint` or `revision` did not match what was sent, around
  lines 445 and 467), and the collection loop (line 943: no files or no digest after the
  retries, e.g. the tree changed during collection).
- `apps/daemon/src/machines/remote-hosting.ts`: `refused()` for about a dozen staging checks
  (lines 152–318: `EEXIST`, a short read, a size over the maximum, …), plus the serial
  worker's `closedMessage` when the hosting worker is shutting down (line 446).

## Lead

Each refusal sits among publication-gate contention on the Mac daemon (`daemon.log`):

```
19:57:10 context reconciliation failed: Publication authority reconciliation is busy; retry.
20:01:04 a source publication relay pass failed: Remote context ownership is busy; publication recovery will retry.
20:01:20 the source publication relay recovered after 3 failed pass(es).
20:01:58 … busy … / 20:02:14 recovered after 3
20:04:00 … busy … / 20:04:15 recovered after 3
20:04:32 … busy … / 20:04:40 recovered after 2
```

Just before, at 19:54, dev-brian was unreachable for a moment (`Was there a typo in the url
or port?` on `host.sync`, `register-owner`, `boards.present`). The working guess: the change
watcher's transfer races the relay/reconciliation for `withPublicationAuthorityGate`.
Whichever side loses answers with the generic refusal, and the next pass wins. The guess has
not been checked. It is equally possible that the tree was still settling (edits, then
`bun test`, then `git commit` within a minute) and the collection loop gave up, as with
[[context builds fail on symlink cycles]]: "changed during transfer collection".

Related: WC-07 (`landReplacement` refused by the publication authority, also without a
reason) — possibly the same missing-reason pattern on the neighbouring path.

## Outcome

A refused hosted transfer says which check refused it, both in `daemon.log` and on the
frame. If the cause is contention on the gate, a busy gate is waited out or retried by the
transfer itself, and never surfaces as `reload-failing`. The person should never have to
reload by hand after a commit.

## Acceptance criteria

- [ ] Every "The hosted context transfer was refused." site carries a distinct reason
  (`cause` or a reason code), logged once on the daemon that refused. The Mac logs the
  remote's reason when it gets one.
- [ ] Reproduce: commit to a remote-hosted context while the publication relay is mid-pass
  (or with a test double that holds `withPublicationAuthorityGate`). The refusal's reason is
  named.
- [ ] If it is contention: the transfer waits on the busy gate, or retries within its own
  pass, and the frame never reads `reload-failing` for it. Test: a held gate, then released,
  and the transfer lands without a second change.
- [ ] If it is collection: a tree still being written is retried until it settles, and a
  failure names the path that kept changing.
- [ ] Live proof: three commits to `contexts/prs` in the ai-sharing checkout, each picked up
  as `pendingVersion` → active with no `reload-failing` frame and no manual `host.reload`.

## How to look

- The board over the Mac socket is ndjson: `hello`, `status`, then per object
  `begin` / `block` (gzip, base64) / `end`. Join the blocks and read
  `contexts[].{pendingVersion, frame}`.
- `POST /v1/rpc/host.reload {"contextId":"prs","expectedFingerprint":"<pending>"}` on
  `~/Library/Application Support/dev.michiadas.tend/tend.sock`.
- The remote side: `ssh -S /tmp/tend-ssh-501/<id>.ctl brian_theoai_ai@dev-brian`, and
  `journalctl --user -u dev.michiadas.tend.daemon` around the refusal.

## Comments

### 2026-09-22 — spec review

Spec: **major-gaps**. Proposed status: **needs-triage**.
Ranked **#39 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Opus 5.5 · high effort — Verified in code: all ~7 'was refused' throw sites in remote-contexts.ts and remote-hosting.ts still carry no distinct reason exactly as described. Requires live daemon debugging across the publication-authority gate and the collection loop with an unconfirmed root cause — real diagnostic ambiguity, not a bounded fix.

Definition gaps:

- The ticket's own 'Lead' section states the root-cause guess (publication-authority-gate contention racing the change watcher) 'has not been checked' and offers an equally plausible alternative (collection racing a still-settling tree) — an agent cannot pick which fix path (wait-on-gate vs. retry-on-settling-tree) to build without first reproducing and diagnosing, which the ticket flags as the first step, not a decision already made.
- Acceptance criteria 3 and 4 are conditional ('If it is contention... If it is collection...') — the spec is deliberately two branches pending diagnosis, which is appropriate for a bug ticket but means 'done' cannot be assessed until the branch is chosen.

Proposed acceptance criteria:

- [ ] Reproduce first (as the ticket says) using a test double that holds withPublicationAuthorityGate, confirm which of the two guessed causes (gate contention vs. collection racing a settling tree) is real, and only then pick the corresponding fix branch already described in criteria 3/4.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
