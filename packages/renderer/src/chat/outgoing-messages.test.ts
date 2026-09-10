import { expect, test } from "bun:test"
import { textFingerprint } from "../../../protocol/src/conversation-pages"
import { OutgoingMessages } from "./outgoing-messages"

/* Two prompts that open alike are two messages. A page carries only the head
   they share, so the head cannot be what claims a pending send (Brian's
   review of PR #118). */
const shared = "I think we should list the tickets that I have in progress. ".repeat(40)
const first = `${shared}FIRST`
const second = `${shared}SECOND`

test("a shared opening never claims another message's custody", () => {
  const outgoing = new OutgoingMessages()
  outgoing.add("k1", first)
  outgoing.add("k2", second)
  // The whole payload, observed: exact equality names it, and only it.
  expect(outgoing.confirm(second)?.key).toBe("k2")
  expect(outgoing.confirm(first)?.key).toBe("k1")
})

test("a head claims its own message only through the daemon's witness", () => {
  const outgoing = new OutgoingMessages()
  outgoing.add("k1", first)
  outgoing.add("k2", second)
  const head = shared.slice(0, 600)
  // A head alone is evidence of nothing.
  expect(outgoing.confirm(head)).toBeUndefined()
  // With the witness for the whole payload it names exactly one.
  expect(outgoing.confirm(head, textFingerprint(second))?.key).toBe("k2")
  expect(outgoing.confirm(head, textFingerprint(first))?.key).toBe("k1")
  expect(outgoing.entries()).toHaveLength(0)
})

test("two identical sends keep one claim each", () => {
  const outgoing = new OutgoingMessages()
  outgoing.add("k1", first)
  outgoing.add("k2", first)
  const witness = textFingerprint(first)
  expect(outgoing.confirm(first.slice(0, 600), witness)?.key).toBe("k1")
  expect(outgoing.entries()).toHaveLength(1)
  expect(outgoing.confirm(first.slice(0, 600), witness)?.key).toBe("k2")
  expect(outgoing.entries()).toHaveLength(0)
})
