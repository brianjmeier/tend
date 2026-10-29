# UPK-264 — Retiring finished fixers never stops a PRs pass: each archive gets the subject limit and a pass archives at most eight

ID: UPK-264
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-376 (report 222). On dev-brian, PRs' "retiring finished fixers" phase grew from 5 s to 40 s and hit its 180 s limit at 19:35Z on 2026-10-29, so that 379 s tick stopped there and "settling quiet fixers" never ran. `retireFinishedFixers` (`examples/stations/brian/stations/prs/store.ts`) read the roster once, then awaited `io.workers.retire` (`tend.sessions.archive`) for every finished fixer in turn with no per-fixer limit. Each archive pays a daemon state commit, slow while R-374 stood, so a batch of finished fixers ran the phase past its limit.

## What

- Each archive runs under the tick watch's `attempt`, so one that outlasts the 45 s subject limit is skipped this pass and tried again on the next. Once one archive is skipped, the pass makes no more archives: the daemon is slow, and eight skipped archives would run 360 s, past the 180 s phase limit.
- A pass makes at most eight archives (`RETIRES_PER_PASS`), so a backlog drains over several passes.
- A fixer leaves `finishedFixers` only once its archive answered, or once the roster no longer lists it. An archive that throws is logged and retried next pass.
- The roster is still read once per pass.

Tests: `stations/prs/retire-fixers.test.ts` on the PRs testing world's controlled clock: twenty finished fixers whose archives each take longer than the subject limit leave every pass inside the phase limit with no PhaseOverran, and all twenty retire over the following passes; a quick daemon retires eight, sixteen, then twenty over three passes; a fixer whose archive throws stays finished and is archived once the daemon answers. The existing retire tests in `ticks.test.ts` and `leases.test.ts` stay green, and so does the examples shard.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
