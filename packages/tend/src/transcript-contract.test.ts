import { expect, test } from "bun:test"
import { decodeTendToolInput, tendToolInputSchema } from "./index"

test("the one transcript read advertises and accepts recent, directional and content reads", () => {
  for (const input of [
    { id: "s" },
    { id: "s", read: "recent" },
    { id: "s", read: "older", cursor: "opaque" },
    { id: "s", read: "newer", cursor: "opaque" },
    { id: "s", read: "content", contentId: "entry/version", offset: 65_536 },
  ]) expect(decodeTendToolInput("sessions.transcript", input)).toEqual(input)
  const schema = tendToolInputSchema("sessions.transcript")
  expect(schema.properties?.read?.enum).toEqual(["recent", "older", "newer", "content"])
})

test("transcript reads reject ambiguous or unbounded cursor/content requests", () => {
  for (const input of [
    { id: "s", read: "older" },
    { id: "s", read: "newer", cursor: "" },
    { id: "s", cursor: "opaque" },
    { id: "s", read: "recent", contentId: "ref" },
    { id: "s", read: "older", cursor: "x", offset: 0 },
    { id: "s", read: "content" },
    { id: "s", read: "content", contentId: "ref", cursor: "x" },
    { id: "s", read: "content", contentId: "ref", offset: -1 },
    { id: "s", read: "content", contentId: "ref", offset: 1.5 },
    { id: "s", read: "content", contentId: "ref", offset: Number.MAX_SAFE_INTEGER + 1 },
    { id: "s", read: "all" },
  ]) expect(() => decodeTendToolInput("sessions.transcript", input)).toThrow()
})
