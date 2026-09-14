import { describe, expect, test } from "bun:test"

import { mailDeliveryMessage } from "./mail-delivery"
import {
  deliveredMail,
  MAIL_DELIVERY_HEADER,
} from "../../../../packages/protocol/src/conversation-pages"
import type { SessionMessage } from "../../../../packages/tend/src/index"

/**
 * What a delivered message SAYS. The watcher's own behaviour is exercised
 * against the real host in `session-mail.test.ts`; this is the wording both
 * sides of the wire agree on — the agent reads it, the transcript prints it,
 * and neither may mistake it for the person speaking.
 */

const message = (
  revision: number,
  from: SessionMessage["from"],
  body: string,
): SessionMessage => ({
  id: `msg-${revision}`,
  from,
  body,
  createdAt: "2026-09-11T00:00:00.000Z",
  revision,
})

describe("mailDeliveryMessage", () => {
  test("it is a coordination message, not ordinary human chat — and says so to the agent", () => {
    const text = mailDeliveryMessage([
      message(3, { kind: "user" }, "ship it"),
    ])

    expect(text.startsWith(MAIL_DELIVERY_HEADER)).toBe(true)
    expect(text).toContain("Coordination messages delivered to this session")
    expect(text).toContain("not ordinary human chat in this conversation")
    expect(text).toContain("from the user · message 3")
    expect(text).toContain("ship it")
  })

  test("every author prints as the wire stamped it, never as a name", () => {
    const text = mailDeliveryMessage([
      message(1, { kind: "agent", sessionId: "sess-judge" }, "lane one green"),
      message(2, { kind: "context", contextId: "workers" }, "wave 0 is ready"),
    ])

    expect(text).toContain("from session sess-judge · message 1")
    expect(text).toContain("from context workers · message 2")
  })

  test("mail committed together arrives as one turn, in revision order", () => {
    const text = mailDeliveryMessage([
      message(1, { kind: "user" }, "first"),
      message(2, { kind: "user" }, "second"),
    ])

    expect(text.indexOf("first")).toBeLessThan(text.indexOf("second"))
    /* One delivery, not two: six implementation mails are six messages and
       one reading, which is the difference between a lane that works and a
       lane that spends its turns being told it has mail. */
    expect(text.split(MAIL_DELIVERY_HEADER)).toHaveLength(2)
  })

  test("the transcript reads back the mail without Tend's own line", () => {
    const text = mailDeliveryMessage([
      message(4, { kind: "user" }, "carry on"),
    ])

    const shown = deliveredMail(text)
    expect(shown).toBeDefined()
    expect(shown).not.toContain(MAIL_DELIVERY_HEADER)
    expect(shown!.startsWith("from the user · message 4")).toBe(true)
    expect(shown).toContain("carry on")
  })

  test("the person's own words are not mail", () => {
    expect(deliveredMail("ship it")).toBeUndefined()
    expect(deliveredMail("a note about [tend mail] in passing")).toBeUndefined()
  })
})
