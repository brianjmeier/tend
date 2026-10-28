import { expect, test } from "bun:test"

import type { BoardComment } from "../../../boards/src/board-comments"
import { draftCountsOf, toSendWords } from "./draft-counts"

const draft = (id: string, answer?: BoardComment["answer"]): BoardComment => ({
  id,
  target: { shape: "tend-asks", at: { x: 0, y: 0 } },
  author: "user",
  body: "words",
  state: "draft",
  revision: 1,
  createdAt: "2026-10-28T16:00:00.000Z",
  ...(answer === undefined ? {} : { answer }),
})

test("answers and comments are counted apart in one line", () => {
  const drafts = [draft("a", { ask: "ask:1", values: ["x"] }), draft("b", { ask: "ask:2", values: ["y"] }), draft("c", { ask: "ask:3", values: ["z"] }), draft("d"), draft("e")]
  expect(toSendWords(draftCountsOf(drafts))).toBe("3 answers · 2 comments to send")
  expect(toSendWords(draftCountsOf([draft("a", { ask: "ask:1", values: ["x"] })]))).toBe("1 answer to send")
  expect(toSendWords(draftCountsOf([draft("d")]))).toBe("1 comment to send")
  expect(toSendWords(draftCountsOf([]))).toBe("Nothing to send")
})
