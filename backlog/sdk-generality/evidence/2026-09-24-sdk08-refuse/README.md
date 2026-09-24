# SDK-08 evidence: Refuse by hand

Captured 2026-09-24 from `claude/sdk08-durable-requests-on-main`, on the
visual harness (`visual.html?state=requests&layout=requests`, headless
Chromium, device scale 1). The harness stands the Workers page up on a fake
client whose `listRequests` and `refuseRequest` are the fixture's rows, so
the frames show the page's own flow: the same `ContextPage`, `RequestList`
and client port the desktop and the phone run.

Brian's ruling (2026-09-24): the person can refuse a pending request in the
app. Each pending row gets a Refuse action that asks for a one-line reason,
and the request is refused as the person.

## Files

| File | What it shows |
|---|---|
| `01-refuse-reason-desktop-light.png` | The desk, light. The station header's neutral count is open. The first pending row's Refuse was pressed: the row asks "Why not, in one line", the reason is typed, and the danger Refuse and the Keep stand under it. The other pending row keeps its own Refuse; the settled row offers nothing. |
| `01-refuse-reason-desktop-dark.png` | The same frame, dark. |
| `02-refused-by-you-desktop-light.png` | The desk after Enter: the reason went to `requests.settle` as the person, the rows were read again, and the row stands "refused by you" with its refusal printed. The header's count is the fixture's static snapshot; on a real daemon it moves with the next snapshot. |
| `03-refuse-reason-phone-light.png` | The phone (390 px), light: the list spans the screen inside its gutters, the reason field is full width, and the presses are touch sized. |
| `04-refused-by-you-phone-dark.png` | The phone, dark, after the refusal. |

The daemon side is the same verb the person holds through `tend call`:
`requests.settle` with `{ id, refusal }`, stamped `by: { kind: "user" }`.
`apps/daemon/src/transport/procedures.test.ts` ("Refuse by hand") proves the
person, from the desk or a paired phone, refuses a request addressed to any
station, and that a session on another station may not.
