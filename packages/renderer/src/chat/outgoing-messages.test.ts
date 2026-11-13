import { expect, test } from "bun:test"
import { textFingerprint, withOpenQuestions } from "../../../protocol/src/conversation-pages"
import { OutgoingMessages, type SendFacts } from "./outgoing-messages"

const SENT: SendFacts = { held: false, anchor: { kind: "unseen" }, at: "2026-10-14T12:00:00.000Z", wakes: false }

const counted = (): (() => string) => {
  let n = 0
  return () => `invocation-${++n}`
}

const shared = "I think we should list the tickets that I have in progress. ".repeat(40)
const first = `${shared}FIRST`
const second = `${shared}SECOND`

test("a shared opening never claims another message's custody", () => {
  const outgoing = new OutgoingMessages(counted())
  outgoing.add("k1", first, null, [], "queue", false, SENT)
  outgoing.add("k2", second, null, [], "queue", false, SENT)
  expect(outgoing.confirm(second)?.key).toBe("k2")
  expect(outgoing.confirm(first)?.key).toBe("k1")
})

test("a head claims its own message only through the daemon's witness", () => {
  const outgoing = new OutgoingMessages(counted())
  outgoing.add("k1", first, null, [], "queue", false, SENT)
  outgoing.add("k2", second, null, [], "queue", false, SENT)
  const head = shared.slice(0, 600)
  expect(outgoing.confirm(head)).toBeUndefined()
  expect(outgoing.confirm(head, { whole: textFingerprint(second) })?.key).toBe("k2")
  expect(outgoing.confirm(head, { whole: textFingerprint(first) })?.key).toBe("k1")
  expect(outgoing.entries()).toHaveLength(0)
})

test("two identical sends keep one claim each", () => {
  const outgoing = new OutgoingMessages(counted())
  outgoing.add("k1", first, null, [], "queue", false, SENT)
  outgoing.add("k2", first, null, [], "queue", false, SENT)
  const witness = { whole: textFingerprint(first) }
  expect(outgoing.confirm(first.slice(0, 600), witness)?.key).toBe("k1")
  expect(outgoing.entries()).toHaveLength(1)
  expect(outgoing.confirm(first.slice(0, 600), witness)?.key).toBe("k2")
  expect(outgoing.entries()).toHaveLength(0)
})

test("pending earlier sends stay before later confirmed echoes", () => {
  const outgoing = new OutgoingMessages(counted())
  outgoing.add("first", "first", null, [], "queue", false, SENT)
  outgoing.add("second", "second", null, [], "queue", false, SENT)
  expect(outgoing.confirm("second")?.key).toBe("second")

  expect(outgoing.mergeEntries([{ kind: "user", key: "second", text: "second", imageCount: 0, turn: { words: "second", blocks: [], board: null, files: [] }, local: false, entryId: "e2" }]).map(entry => entry.key)).toEqual(["first", "second"])
})

test("a witness stands alone: the words on the page never override it", () => {
  const outgoing = new OutgoingMessages(counted())
  const short = "x".repeat(4096)
  const long = "x".repeat(9000)
  outgoing.add("k-short", short, null, [], "queue", false, SENT)
  outgoing.add("k-long", long, null, [], "queue", false, SENT)
  expect(outgoing.confirm(short, { whole: textFingerprint(long) })?.key).toBe("k-long")
  expect(outgoing.confirm(short, { whole: textFingerprint(short) })?.key).toBe("k-short")
})

test("a prompt the daemon enriched with a manifest is still claimed by its sender", () => {
  const outgoing = new OutgoingMessages(counted())
  const words = "x".repeat(9000)
  outgoing.add("k1", words, null, [{ type: "file", machine: "local", id: "f1", name: "shot.png", mimeType: "image/png", sizeBytes: 12 }], "queue", false, SENT)
  const enriched = `${words}\n\n[tend attachments]\n[Attached file "shot.png" (image/png, 12 bytes) is saved at: /tmp/shot.png]`
  const head = enriched.slice(0, 4096)
  expect(outgoing.confirm(head, { whole: textFingerprint(enriched), submitted: textFingerprint(words) })?.key).toBe("k1")
  expect(outgoing.entries()).toHaveLength(0)
})

test("a send carrying the Board file is claimed by its echo, whose manifest line carries the Board's note", () => {
  const outgoing = new OutgoingMessages(counted())
  const board = { type: "file" as const, machine: "local", id: "b1", name: "tend-board-state.txt", mimeType: "text/plain", sizeBytes: 8000 }
  outgoing.add("k1", "review this", "review this", [board], "queue", false, SENT)
  outgoing.add("k2", "review this", "review this", [board], "queue", false, SENT)
  const echo = 'review this\n\n[tend attachments]\n[Attached file "tend-board-state.txt" (text/plain, 8000 bytes) is saved at: /tmp/b1.txt] The Board state snapshot. Read the complete file before acting on the Board.'
  expect(outgoing.confirm(echo)?.key).toBe("k1")
  expect(outgoing.confirm(echo, { whole: textFingerprint(echo), submitted: textFingerprint("review this") })?.key).toBe("k2")
  expect(outgoing.entries()).toHaveLength(0)
})

test("an image-only send is claimed under Tend's own sentence", () => {
  const outgoing = new OutgoingMessages(counted())
  outgoing.add("k1", "", null, [{ type: "file", machine: "local", id: "f1", name: "shot.png", mimeType: "image/png", sizeBytes: 12 }], "queue", false, SENT)
  const sentence = "Please inspect the attached files."
  expect(outgoing.confirm("", { whole: textFingerprint(`${sentence}\n\n[tend attachments]\nx`), submitted: textFingerprint(sentence) })?.key).toBe("k1")
})

test("a plain send is never claimed by the words under another send's manifest", () => {
  const outgoing = new OutgoingMessages(counted())
  const words = "inspect the screenshot"
  outgoing.add("plain", words, null, [], "queue", false, SENT)
  outgoing.add("attached", words, null, [{ type: "file", machine: "local", id: "f1", name: "shot.png", mimeType: "image/png", sizeBytes: 12 }], "queue", false, SENT)
  const enriched = `${words}\n\n[tend attachments]\n[Attached file "shot.png" (image/png, 12 bytes) is saved at: /tmp/shot.png]`
  const claimed = outgoing.confirm(enriched.slice(0, 4096), { whole: textFingerprint(enriched), submitted: textFingerprint(words) })
  expect(claimed?.key).toBe("attached")
  expect(outgoing.entries().map(entry => entry.key)).toEqual(["plain"])
})

test("only failed, unconfirmed messages can be deleted, without touching another send", () => {
  const outgoing = new OutgoingMessages(counted())
  const first = outgoing.add("first", "first message", null, [], "queue", false, SENT)
  const next = outgoing.add("next", "next message", null, [], "queue", false, SENT)
  expect(outgoing.deleteFailed("first")).toBe(false)
  outgoing.failed(first, new Error("not delivered"))
  expect(outgoing.deleteFailed("first")).toBe(true)
  expect(outgoing.entries().map(entry => entry.key)).toEqual(["next"])
  expect(outgoing.retry("first")).toBeUndefined()
  outgoing.accept(next, outgoing.attempt(next))
  expect(outgoing.deleteFailed("next")).toBe(false)
})

test("a failed queued message can be deleted without dropping a confirmed queue item", () => {
  const outgoing = new OutgoingMessages(counted())
  const failed = outgoing.add("failed", "not sent", null, [], "queue", true, SENT)
  outgoing.failed(failed, new Error("offline"))
  outgoing.observeQueue([{ delivery: "queue", message: "already queued" }])
  expect(outgoing.deleteFailed("failed")).toBe(true)
  expect(outgoing.queue().map(row => row.text)).toEqual(["already queued"])
})

test("a queued send Tend told about open questions is claimed by the daemon's queue and steers by the daemon's words", () => {
  const outgoing = new OutgoingMessages(counted())
  const told = withOpenQuestions("read linear", 'ask:a "Can it?"')
  outgoing.add("k1", "read linear", null, [], "steer", true, SENT)
  outgoing.observeQueue([{ delivery: "steer", message: told }])
  expect(outgoing.queue().map(row => ({ key: row.key, text: row.text, words: row.turn.words }))).toEqual([{ key: "k1", text: told, words: "read linear" }])
})
