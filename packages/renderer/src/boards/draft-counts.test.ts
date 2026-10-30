import { expect, test } from "bun:test"

import { sentWords, toSendWords } from "./draft-counts"

test("drafts are counted as comments to send", () => {
  expect(toSendWords(2)).toBe("2 comments to send")
  expect(toSendWords(1)).toBe("1 comment to send")
  expect(toSendWords(0)).toBe("Nothing to send")
})

test("a send names how many went and to whom", () => {
  expect(sentWords(2, "Planner")).toBe("Sent 2 to Planner")
})
