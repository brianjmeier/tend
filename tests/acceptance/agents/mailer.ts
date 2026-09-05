/**
 * A9's peer: it learns one peer id from the user, proves it cannot read that
 * peer's inbox, speaks to it, waits until the peer has spoken back, and only
 * then parks — so the wake that follows can only have come from the wire, and
 * the time it spent parked is the proof it parked rather than polled.
 *
 * Each wait says what it needs of the whole conversation and reads before it
 * decides to park. Waiting for a message this session is already holding is
 * what made this script burn a full park for nothing.
 */

import { awaitUntil, call, goal, guard, inbox, log, ok, parkForMessage } from "./wire"

const PEER = /^peer:(\S+)$/

guard(60_000)
log("start", { goal })

const introduction = await awaitUntil(0, (messages) =>
  messages.some((message) => PEER.test(message.body)),
)
const peer = introduction.messages
  .map((message) => message.body.match(PEER)?.[1])
  .find((found) => found !== undefined)!

/* An agent credential reads its own inbox and no other. */
const trespass = await call("sessions.messages", { id: peer })
log("trespass", { status: trespass.status, body: trespass.body })

await ok("sessions.send", { id: peer, body: `hello from ${goal}` })
log("sent", { to: peer })

/* The peer's hello may have landed before the introduction was even read, so
   this asks the whole mailbox and parks only if it truly is not there yet. */
const synced = await awaitUntil(0, (messages) =>
  messages.some((message) => message.body.startsWith("hello from")),
)
log("synced", { revision: synced.after, parks: synced.parks })

log("parked", { revision: synced.after })
const started = Date.now()
const woken = await parkForMessage(synced.after)
log("woken", {
  elapsedMs: Date.now() - started,
  parks: woken.parks,
  answer: woken.answer,
})

log("tail", {
  messages: (await inbox(synced.after)).messages.map((message) => message.body),
})
