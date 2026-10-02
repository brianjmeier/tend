import { expect, test } from "bun:test"
import { textFingerprint } from "../../../protocol/src/conversation-pages"
import { OutgoingMessages } from "./outgoing-messages"

const counted = (): (() => string) => {
  let n = 0
  return () => `invocation-${++n}`
}

/* Two prompts that open alike are two messages. A page carries only the head
   they share, so the head cannot be what claims a pending send (Brian's
   review of PR #118). */
const shared = "I think we should list the tickets that I have in progress. ".repeat(40)
const first = `${shared}FIRST`
const second = `${shared}SECOND`

test("a shared opening never claims another message's custody", () => {
  const outgoing = new OutgoingMessages(counted())
  outgoing.add("k1", first, null)
  outgoing.add("k2", second, null)
  // The whole payload, observed: exact equality names it, and only it.
  expect(outgoing.confirm(second)?.key).toBe("k2")
  expect(outgoing.confirm(first)?.key).toBe("k1")
})

test("a head claims its own message only through the daemon's witness", () => {
  const outgoing = new OutgoingMessages(counted())
  outgoing.add("k1", first, null)
  outgoing.add("k2", second, null)
  const head = shared.slice(0, 600)
  // A head alone is evidence of nothing.
  expect(outgoing.confirm(head)).toBeUndefined()
  // With the witness for the whole payload it names exactly one.
  expect(outgoing.confirm(head, { whole: textFingerprint(second) })?.key).toBe("k2")
  expect(outgoing.confirm(head, { whole: textFingerprint(first) })?.key).toBe("k1")
  expect(outgoing.entries()).toHaveLength(0)
})

test("two identical sends keep one claim each", () => {
  const outgoing = new OutgoingMessages(counted())
  outgoing.add("k1", first, null)
  outgoing.add("k2", first, null)
  const witness = { whole: textFingerprint(first) }
  expect(outgoing.confirm(first.slice(0, 600), witness)?.key).toBe("k1")
  expect(outgoing.entries()).toHaveLength(1)
  expect(outgoing.confirm(first.slice(0, 600), witness)?.key).toBe("k2")
  expect(outgoing.entries()).toHaveLength(0)
})

/* Re-review of 9a58b76a: a head that IS another pending message's whole text,
   and a prompt the daemon enriched with an attachment manifest. */
test("a witness stands alone: the words on the page never override it", () => {
  const outgoing = new OutgoingMessages(counted())
  const short = "x".repeat(4096)
  const long = "x".repeat(9000)
  outgoing.add("k-short", short, null)
  outgoing.add("k-long", long, null)
  // long's head is exactly short's whole text; only the witness tells them apart.
  expect(outgoing.confirm(short, { whole: textFingerprint(long) })?.key).toBe("k-long")
  expect(outgoing.confirm(short, { whole: textFingerprint(short) })?.key).toBe("k-short")
})

test("a prompt the daemon enriched with a manifest is still claimed by its sender", () => {
  const outgoing = new OutgoingMessages(counted())
  const words = "x".repeat(9000)
  outgoing.add("k1", words, null, [{ type: "file", machine: "local", id: "f1", name: "shot.png", mimeType: "image/png", sizeBytes: 12 }])
  const enriched = `${words}\n\n[tend attachments]\n[Attached file "shot.png" (image/png, 12 bytes) is saved at: /tmp/shot.png]`
  const head = enriched.slice(0, 4096)
  expect(outgoing.confirm(head, { whole: textFingerprint(enriched), submitted: textFingerprint(words) })?.key).toBe("k1")
  expect(outgoing.entries()).toHaveLength(0)
})

test("an image-only send is claimed under Tend's own sentence", () => {
  const outgoing = new OutgoingMessages(counted())
  outgoing.add("k1", "", null, [{ type: "file", machine: "local", id: "f1", name: "shot.png", mimeType: "image/png", sizeBytes: 12 }])
  const sentence = "Please inspect the attached files."
  expect(outgoing.confirm("", { whole: textFingerprint(`${sentence}\n\n[tend attachments]\nx`), submitted: textFingerprint(sentence) })?.key).toBe("k1")
})

test("a plain send is never claimed by the words under another send's manifest", () => {
  const outgoing = new OutgoingMessages(counted())
  const words = "inspect the screenshot"
  outgoing.add("plain", words, null)
  outgoing.add("attached", words, null, [{ type: "file", machine: "local", id: "f1", name: "shot.png", mimeType: "image/png", sizeBytes: 12 }])
  const enriched = `${words}\n\n[tend attachments]\n[Attached file "shot.png" (image/png, 12 bytes) is saved at: /tmp/shot.png]`
  const claimed = outgoing.confirm(enriched.slice(0, 4096), { whole: textFingerprint(enriched), submitted: textFingerprint(words) })
  expect(claimed?.key).toBe("attached")
  // …and the plain send is untouched, still waiting for its own occurrence.
  expect(outgoing.entries().map(entry => entry.key)).toEqual(["plain"])
})
