import { expect, test } from "bun:test"

import { decodedOr } from "./decode"
import { gardenPress } from "./described"

test("a press in a garden names the Tendy, the word of the control pressed and the whole sentence, and one without the word is not a press", () => {
  const sentence = `${"Read every migration first, ".repeat(40)}then run the one that drops the legacy columns.`
  expect(decodedOr(gardenPress, { tendy: "t-ash", word: "Let it go ahead", what: sentence }, null)).toEqual({ tendy: "t-ash" as never, word: "Let it go ahead", what: sentence })
  expect(decodedOr(gardenPress, { tendy: "t-ash", what: sentence }, null)).toBeNull()
})
