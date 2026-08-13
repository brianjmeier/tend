/**
 * A9's peer: it learns one peer id from the user, proves it cannot read that
 * peer's inbox, speaks to it, waits until the peer has spoken back, and only
 * then parks — so the wake that follows can only have come from the wire, and
 * the time it spent parked is the proof it parked rather than polled.
 */

import { awaitMail, call, goal, guard, inbox, log, ok, park } from "./wire"

guard(60_000)
log("start", { goal })

const introduction = await awaitMail(0, 20_000)
const peer = introduction.messages
  .map((message) => message.body.match(/^peer:([0-9a-f-]{36})$/)?.[1])
  .find((found) => found !== undefined)
if (peer === undefined) {
  log("no-peer")
  process.exit(1)
}

/* An agent credential reads its own inbox and no other. */
const trespass = await call("sessions.messages", { id: peer })
log("trespass", { status: trespass.status, body: trespass.body })

await ok("sessions.send", { id: peer, body: `hello from ${goal}` })
log("sent", { to: peer })

let after = introduction.nextRevision
for (;;) {
  const mail = await awaitMail(after, 20_000)
  if (mail.messages.length === 0) break
  after = mail.nextRevision
  if (mail.messages.some((message) => message.body.startsWith("hello from"))) break
}
log("synced", { revision: after })

log("parked", { revision: after })
const started = Date.now()
const woken = await park(after, 20_000)
log("woken", { elapsedMs: Date.now() - started, answer: woken })

log("tail", { messages: (await inbox(after)).messages.map((message) => message.body) })
