import { expect, test } from "bun:test"

import { decodeConversationWithdrawAnswer } from "./conversation-wire"

const refuse = (message: string): never => {
  throw new Error(message)
}
const decode = (value: unknown) => decodeConversationWithdrawAnswer(value, "withdraw", refuse)

const picture = { type: "file", machine: "local", id: "f1", name: "shot.png", mimeType: "image/png", sizeBytes: 4 }

test("every withdrawn message reads whole, in order", () => {
  const answer = { withdrawn: [
    { message: "first spoken", recall: "first typed", attachments: [] },
    { message: "second", recall: null, attachments: [picture] },
  ] }
  expect(decode(answer)).toEqual(answer as never)
})

test("a stranger key, a missing recall or a malformed file is refused", () => {
  expect(() => decode({ withdrawn: [{ message: "x", recall: null, attachments: [], extra: 1 }] })).toThrow("withdraw.withdrawn[0]")
  expect(() => decode({ withdrawn: [{ message: "x", attachments: [] }] })).toThrow('withdraw.withdrawn[0] is missing "recall"')
  expect(() => decode({ withdrawn: [{ message: "x", recall: null, attachments: [{ ...picture, sizeBytes: "4" }] }] })).toThrow("withdraw.withdrawn[0].attachments[0].sizeBytes")
  expect(() => decode({ withdrawn: "all" })).toThrow("withdraw.withdrawn must be an array")
})
