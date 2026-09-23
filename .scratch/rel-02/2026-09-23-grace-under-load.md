# REL-02 — the workerd grace under load: 100 ms against 1 s (2026-09-23)

The measurement behind `WALL_CLOCK_SUITE_AUTH_GRACE_MS` (`apps/relay/relay-suite.ts`)
and the relay entry of `2026-09-23-removed-tests.md` §7.5.

## Method

A probe test file beside `worker.test.ts` (deleted afterwards; the worktree is
clean) ran the shared relay suite (`runRelaySuite`) against a `wrangler dev`
worker on port 18790 with `TEND_RELAY_AUTH_GRACE_MS` read from the
environment, exactly as `worker.test.ts` does with its constant. Load: six
busy loops (`bun -e` spinning on `Math.sqrt`) on this machine's four cores for
the whole run. Eight runs at 100 ms (main's value), then eight at 1 000 ms
(the branch's), each `bun test <probe>` in sequence.

## Result

| grace | runs | passed | failed |
|---|---|---|---|
| 100 ms | 8 | 4 | 4 |
| 1 000 ms | 8 | 8 | 0 |

Every failure at 100 ms was the same refusal, `error: closed 4401 auth
first`, in a case whose client had authenticated on its own `open`: the
host's grace, run from its accept, had elapsed before the auth landed. Seven
different cases lost it across the four failing runs:

- run 3: "browser guidance replaces every page and API request is never forwarded", "a home's application heartbeat gets its matching pong"
- run 4: "the hello names the relay's build and the doors it offers", "absent and departed endpoints close sealed pipes as home-away"
- run 5: "every door the hello names answers, and every door it does not name refuses", "a home pipe carries opaque bytes both ways and closes from either end"
- run 8: "an unfenced departed home remains reclaimable by generation-less A"

The failing case's own duration was 180–325 ms each time: the socket's
`open`, the auth and the refusal all inside a third of a second, and the
100 ms already gone.

## The wait's cost, before and after §7.5

With the grace case waiting the 1 s inside the case, each workerd host
(`worker.test.ts`, `worker-fenced.test.ts`) paid it in full: 2 s in all
against main's 0.2 s. With the silent socket opened by the first case to
reach the host and awaited by the last (§7.5), the grace runs under the
suite's other cases, and the grace case waits what remains of it after them.
`worker.test.ts` on this machine, unloaded, three runs each:

| | wall time |
|---|---|
| grace case waits inside the case | 4.19 s, 4.03 s, 4.53 s |
| silent socket opened first, awaited last | 3.38 s, 3.34 s, 3.34 s |

What remains is most of the grace, because the cases between are quick.
Per case, `--reporter=junit`, three runs of each workerd host file:

| | the cases between, summed | the grace case |
|---|---|---|
| `worker.test.ts` | 0.48 s, 0.46 s, 0.46 s | 0.53 s, 0.54 s, 0.54 s |
| `worker-fenced.test.ts` | 0.45 s, 0.48 s, 0.47 s | 0.56 s, 0.53 s, 0.55 s |

So each workerd host still waits about 0.55 s of the 1 s in its grace case,
about 1.1 s across the two, against main's 0.2 s at its 100 ms grace. The
arrangement takes the suite's own running time off the wait and no more;
the rest is the cost of the 1 s the table above sets. An earlier revision of
§7.5 put the grace case at "under 10 ms", which holds only on a machine
where the cases between outlast the grace, and was wrong for this one.

The grace case alone (`-t "never authenticates"`) still opens its own socket
and waits the 1 s: 3.04 s for the file, of which the `wrangler dev` start is
the rest.
