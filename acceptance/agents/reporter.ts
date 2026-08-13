/**
 * A background lane: wait for the brief, do the (canned) work, mail the report
 * to the supervisor the brief named, and come to rest by exiting. Nothing here
 * archives itself — the runbook's end state is report, rest, explicit dismiss.
 */

import { awaitMail, goal, guard, log, ok, supervisor } from "./wire"

guard(60_000)
log("start", { goal, supervisor: supervisor ?? null })

log("parked")
const mail = await awaitMail(0, 20_000)
log("briefed", { bodies: mail.messages.map((message) => message.body) })

if (supervisor !== undefined) {
  await ok("sessions.send", {
    id: supervisor,
    body: `report(${goal.slice(0, 60)}): one finding, verified.`,
  })
  log("reported", { to: supervisor })
}
log("rest")
