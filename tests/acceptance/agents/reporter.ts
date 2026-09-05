/**
 * A background lane: wait for the brief, do the (canned) work, mail the report
 * to the supervisor the brief named, and come to rest by exiting. Nothing here
 * archives itself — the runbook's end state is report, rest, explicit dismiss.
 */

import { awaitUntil, goal, guard, log, ok, supervisor } from "./wire"

guard(60_000)
log("start", { goal, supervisor: supervisor ?? null })

/* It parks until a brief is really there. An expired park is not a brief, so
   this never reports on an empty inbox — `guard()` is the only way out. */
log("parked")
const mail = await awaitUntil(0, (messages) => messages.length > 0)
log("briefed", {
  parks: mail.parks,
  bodies: mail.messages.map((message) => message.body),
})

if (supervisor !== undefined) {
  await ok("sessions.send", {
    id: supervisor,
    body: `report(${goal.slice(0, 60)}): one finding, verified.`,
  })
  log("reported", { to: supervisor })
}
log("rest")
