import { expect, test } from "bun:test"

import { outstandingContextConfiguration } from "./context-configuration"

test("only active presented configuration keys satisfy targets", () => {
  const targets = new Map([["one", "key-a"], ["two", "key-b"]])
  expect(outstandingContextConfiguration(targets, [
    { id: "one", presentation: { configurationKey: "key-a" } },
    { id: "two", presentation: { configurationKey: "old-key" } },
  ])).toEqual([{ contextId: "two", key: "key-b" }])
})
