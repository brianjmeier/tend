import { expect, test } from "bun:test"

import currentAnswers from "../../../../packages/protocol/fixtures/procedure-answers.json"
import { decodeWith, PROCEDURES, type Decoder } from "../../../../packages/protocol/src/index"
import priorAnswers from "./test-support/wire-0-1-76/procedure-answers.json"

test("folders.list answers with the keys every earlier phone, Mac and linked machine reads, and an earlier daemon's answer still reads here", () => {
  const prior = priorAnswers["folders.list"]
  const now = currentAnswers["folders.list"]
  expect([Object.keys(now).sort(), decodeWith(PROCEDURES["folders.list"].answer as Decoder<unknown>, prior).kind]).toEqual([Object.keys(prior).sort(), "decoded"])
})
