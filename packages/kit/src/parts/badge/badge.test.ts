import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"
import { Board } from "../board/board"
import { Badge } from "./badge"

test("a Badge takes only the tones the kit draws", () => {
  expect(said(inStack('Badge("Late", "red")')).map((one) => one.startsWith("In root, Badge "))).toEqual([true])
})

test("a Badge takes a waits tone for what waits on the person, beside warn for a caution", () => {
  expect(said(inStack('Badge("Waiting on you", "waits")', 'Badge("Disk nearly full", "warn")'))).toEqual([])
})

test("the Badge and Board samples say Waiting on you with the waits tone", () => {
  const samples = [Badge.sample.text, Board.sample.text]
  expect(samples.map((text) => [text.includes('Badge("Waiting on you", "waits")'), text.includes('Badge("Waiting on you", "warn")')])).toEqual([
    [true, false],
    [true, false],
  ])
})
