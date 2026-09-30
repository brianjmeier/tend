# files — rooted file actions a desk can stand on

An authored example station (§9 deal: copy it, own it) that publishes the five
file actions a file surface needs — and no view. It composes the public SDK and
the `examples/file-authoring` helpers, adds no SDK verb and no workflow model.

Until 2026-09-10 this directory was the `pairing` station: these actions plus a
~1000-line desk of its own. The desk belonged to the Worker, not to a station
of its own, so [DK-07](../../../backlog/desk/issues/07-one-desk.md) deleted the
view and kept the half that was never about pairing. The Worker desk lives at
`examples/stations/brian/lib/worker-desk.tsx`.

| File | Role |
| --- | --- |
| `types.ts` | The draw (`FilesDraw`), the card, and every action's input/answer shape — imported type-only by both halves. |
| `backend.ts` | The owner: rooted list/read/save/complete over `examples/file-authoring`, and the agent's reveal. |
| `backend.test.ts` | Custody behaviour: saves and completion are independent, conflicts are exact, forged authority is refused, replies are bounded. |
| `tend.station.ts` | `filesStation(...)`: the actions' declared contract — `filesList`, `filesRead`, `filesSave` (user-only), `filesComplete`, `filesReveal`. |

## What it does

**Rooted custody.** Every action resolves against the configured roots and the
activation's canonical machine (`ctx.machine`), never a local literal, and never
follows a link out of a root. `filesSave` is `access: 'user'` — an agent cannot
call it — and takes the expected saved revision, so a conflict is reported and
never overwritten. Reads and completion replies are bounded before they are
encoded.

**The reveal.** `filesReveal` is the agent's cue: a file, an optional range, a
note and the revision it read. It publishes a fact on the draw. It opens
nothing and moves nothing — what a surface does with a cue is the surface's
own business (on the Worker desk, DK-03's mark in the file).

**A verified platform only.** The file half refuses where the platform is not
verified (Darwin arm64, Linux x64); completion refuses additionally where owned
process-group retirement is unproven. Both refuse in a sentence that names the
reason rather than failing silently.

## What it does not claim

- `backend.test.ts` runs against temporary roots on this machine.
  `tests/acceptance/files-actions.test.ts` exercises the daemon RPC and the completion
  transport with isolated local fixtures, and `tests/acceptance/files-actions-remote.test.ts`
  hosts these same sources on a second owned daemon reached through its Unix
  socket, proving that daemon's file custody. SSH transport itself remains unproven.
- Phone/iPad keyboard, IME and native behaviour are unproven here (D-07).

## Running the tests

```
bun test examples/stations/files/backend.test.ts
TEND_ACCEPTANCE=1 bun test tests/acceptance/files-actions.test.ts
```
