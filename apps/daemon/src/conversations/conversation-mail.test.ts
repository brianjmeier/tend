import { describe, expect, test } from "bun:test"

import { withQueuedMail, withSaid, withSaidRows } from "./conversation-state"
import { mailDeliveryMessage } from "../sessions/mail-delivery"
import { mailPreviewOf } from "./conversation-pages"
import { sentTurnKey, type DeliveredMail, type SentTurn } from "../../../../packages/protocol/src/conversation-pages"
import { claudeCodeTransport } from "../../../../packages/tend/src/claude-code-transport"
import { codexTransport } from "../../../../packages/tend/src/codex-transport"
import { piTransport } from "../../../../packages/tend/src/pi-transport"
import type { ConversationItem, SessionMessage } from "../../../../packages/tend/src/index"

const letter = (revision: number, from: SessionMessage["from"], body: string, meta: SessionMessage["meta"] = { delivery: "queue" }): SessionMessage =>
  ({ id: `msg-${revision}`, from, body, createdAt: "2026-10-14T00:00:00.000Z", meta, revision })

const CALLSIGNS: Readonly<Record<string, string>> = { "sess-lead": "brisk-heron" }
const callsignOf = (sessionId: string): string => CALLSIGNS[sessionId] ?? sessionId

const MAIL = mailDeliveryMessage([
  letter(2, { kind: "agent", sessionId: "sess-lead" }, "Rebase onto main.\n\nThen run the gates.", {
    delivery: "steer", via: { stationId: "workers", action: "reply" }, tags: ["brief"],
  }),
  letter(3, { kind: "station", stationId: "prs" }, "PR #12 is green."),
], callsignOf)

const DELIVERED: DeliveredMail = {
  letters: [
    {
      stamp: { sender: { kind: "session", name: "brisk-heron" }, via: "workers/reply", tags: ["workers/brief"], revision: 2 },
      body: "Rebase onto main.\n\nThen run the gates.",
    },
    { stamp: { sender: { kind: "station", stationId: "prs" }, via: null, tags: [], revision: 3 }, body: "PR #12 is green." },
  ],
}

const user = (text: string): ConversationItem => ({ role: "user", parts: [{ kind: "text", text }] })
const NO_TURNS = new Map<string, SentTurn>()

describe("mail Tend spoke into a conversation is marked on its row, never the person's turn", () => {
  test("a user row carrying Tend's mail framing carries its letters, each with its stamp", () => {
    expect(withSaid(NO_TURNS, { item: user(MAIL), cursor: "c1" })).toEqual({ item: user(MAIL), cursor: "c1", mail: DELIVERED })
  })

  test("the person's own words carry no mail, and keep the turn Tend kept for them", () => {
    const turn: SentTurn = { words: "ship it", blocks: [], board: null, files: [] }
    const row = withSaid(new Map([[sentTurnKey("ship it"), turn]]), { item: user("ship it") })
    expect(row).toEqual({ item: user("ship it"), turn })
    expect(withSaid(NO_TURNS, { item: user("a note about [tend mail] in passing") })).toEqual({ item: user("a note about [tend mail] in passing") })
  })

  test("a program cannot claim a row is mail: only Tend's own framing marks it", () => {
    expect(withSaid(NO_TURNS, { item: user("plain words"), mail: DELIVERED })).toEqual({ item: user("plain words") })
    expect(withSaid(NO_TURNS, { item: { role: "agent", parts: [{ kind: "text", text: MAIL }] }, mail: DELIVERED }))
      .toEqual({ item: { role: "agent", parts: [{ kind: "text", text: MAIL }] } })
  })

  test("two deliveries held and joined into one turn read back as every letter, in order", () => {
    const later = mailDeliveryMessage([letter(4, { kind: "user" }, "Stop after the gates.")], callsignOf)
    const row = withSaid(NO_TURNS, { item: user(`${MAIL}\n\n${later}`) })
    expect(row.mail?.letters.map(each => each.stamp?.revision)).toEqual([2, 3, 4])
    expect(row.mail?.letters[2]).toEqual({ stamp: { sender: { kind: "user" }, via: null, tags: [], revision: 4 }, body: "Stop after the gates." })
  })

  test("waiting mail in the queue carries its letters too; the person's queued words do not", () => {
    expect(withQueuedMail({ delivery: "queue", message: MAIL })).toEqual({ delivery: "queue", message: MAIL, mail: DELIVERED })
    expect(withQueuedMail({ delivery: "steer", message: "also the tests" })).toEqual({ delivery: "steer", message: "also the tests" })
  })

  test("an oversized mail row ships its letters under the preview budget, stamps whole", () => {
    const cut = mailPreviewOf(DELIVERED, 10)
    expect(cut.letters.map(each => each.body)).toEqual(["Rebase ont", ""])
    expect(cut.letters.map(each => each.stamp)).toEqual(DELIVERED.letters.map(each => each.stamp))
  })
})

describe("the mark survives each program's own record of the turn", () => {
  const stamped = (rows: readonly { item: ConversationItem; cursor?: string }[]) =>
    withSaidRows(NO_TURNS, rows).filter(row => row.item.role === "user").map(row => row.mail)

  test("Claude Code", () => {
    const lines = [{ type: "user", uuid: "u1", message: { role: "user", content: MAIL } }]
    expect(stamped(claudeCodeTransport().transcript!.select(lines, { limit: 10 }).items)).toEqual([DELIVERED])
  })

  test("Codex", () => {
    const lines = [{ type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: MAIL }] } }]
    expect(stamped(codexTransport().transcript!.select(lines, { limit: 10 }).items)).toEqual([DELIVERED])
  })

  test("Pi", () => {
    const lines = [{ type: "message", id: "u1", parentId: null, message: { role: "user", content: MAIL } }]
    expect(stamped(piTransport().transcript!.select(lines, { limit: 10 }).items)).toEqual([DELIVERED])
  })
})
