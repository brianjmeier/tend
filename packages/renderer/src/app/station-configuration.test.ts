import { expect, test } from "bun:test"

import { outstandingStationConfiguration } from "./station-configuration"

test("only active presented configuration keys satisfy targets", () => {
  const targets = new Map([["one", "key-a"], ["two", "key-b"]])
  expect(outstandingStationConfiguration(targets, [
    { id: "one", presentation: { configurationKey: "key-a" } },
    { id: "two", presentation: { configurationKey: "old-key" } },
  ])).toEqual([{ stationId: "two", key: "key-b" }])
})
