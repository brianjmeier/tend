import { expect, test } from "bun:test"

import type { ManagedCommandRunner } from "../lib/managed-command"
import type { CalendarWrite } from "./outbox"
import { createGogCalendarWriter, googleEventIdForBlock } from "./gog-writer"

const write = (kind: CalendarWrite["kind"]): CalendarWrite => ({
  id: "calendar:block/one:7", blockId: "block/one", queuedAt: 1, kind,
  block: { id: "block/one", name: { kind: "text", line: "Planning", isResolving: false }, start: 1_790_000_000_000, end: 1_790_003_600_000, reason: "focus", repository: "tend" },
})

test("stable Google event IDs encode arbitrary block IDs in Google's base32hex alphabet", () => {
  const id = googleEventIdForBlock("block/one")
  expect(id).toBe(googleEventIdForBlock("block/one"))
  expect(id).toMatch(/^[a-v0-9]+$/)
  expect(googleEventIdForBlock("block/one")).not.toBe(googleEventIdForBlock("block/two"))
})

test("cut, move and drop use only their fixed API methods and explicit write scope", async () => {
  const calls: { argv: readonly string[]; timeoutMs?: number }[] = []
  const runner: ManagedCommandRunner = { run: async (argv, options) => {
    calls.push({ argv, timeoutMs: options?.timeoutMs })
    return { exitCode: 0, stdout: "{}", stderr: "" }
  } }
  const send = createGogCalendarWriter({ runner, account: "person@example.com", calendarId: "work", executable: "/opt/gog" })
  await send(write("blockCut"))
  await send(write("blockMoved"))
  await send(write("blockDropped"))
  expect(calls).toHaveLength(3)
  expect(calls.map(({ argv }) => argv[9])).toEqual(["calendar.events.insert", "calendar.events.update", "calendar.events.delete"])
  for (const { argv, timeoutMs } of calls) {
    expect(argv.slice(0, 6)).toEqual(["/opt/gog", "--account", "person@example.com", "--no-input", "--json", "api"])
    expect(argv).toContain("--allow-write")
    expect(argv).toContain("--force")
    expect(argv).toContain("https://www.googleapis.com/auth/calendar.events")
    expect(timeoutMs).toBe(20_000)
    expect(argv.join(" ")).not.toContain("$")
  }
  const bodyArg = calls[0]!.argv.indexOf("--body") + 1
  const body = JSON.parse(calls[0]!.argv[bodyArg]!)
  expect(body.id).toBe(googleEventIdForBlock("block/one"))
  expect(body.extendedProperties.private).toEqual({ tendBlockId: "block/one", tendWriteId: "calendar:block/one:7" })
  const params = calls.map(({ argv }) => JSON.parse(argv[argv.indexOf("--params") + 1]!))
  expect(params).toEqual([
    { calendarId: "work" },
    { calendarId: "work", eventId: googleEventIdForBlock("block/one") },
    { calendarId: "work", eventId: googleEventIdForBlock("block/one") },
  ])
})

test("a duplicate insert after an uncertain success updates the same event", async () => {
  const calls: string[] = []
  const runner: ManagedCommandRunner = { run: async (argv) => {
    calls.push(argv[9]!)
    return calls.length === 1
      ? { exitCode: 1, stdout: "", stderr: "HTTP 409 duplicate" }
      : { exitCode: 0, stdout: "{}", stderr: "" }
  } }
  await createGogCalendarWriter({ runner, account: "a", calendarId: "primary" })(write("blockCut"))
  expect(calls).toEqual(["calendar.events.insert", "calendar.events.update"])
})

test("an already deleted event succeeds and provider errors never escape", async () => {
  const runner: ManagedCommandRunner = { run: async () => ({ exitCode: 1, stdout: "private event body", stderr: "HTTP 410 access token leaked" }) }
  await expect(createGogCalendarWriter({ runner, account: "a", calendarId: "primary" })(write("blockDropped"))).resolves.toBeUndefined()
  await expect(createGogCalendarWriter({ runner, account: "a", calendarId: "primary" })(write("blockMoved"))).rejects.toThrow("gog could not write Google Calendar.")
})

test("a nonzero exit without a recognizable status fails for cut, move and drop", async () => {
  const runner: ManagedCommandRunner = { run: async () => ({ exitCode: 1, stdout: "unexpected private output", stderr: "provider failed" }) }
  const send = createGogCalendarWriter({ runner, account: "a", calendarId: "primary" })
  for (const kind of ["blockCut", "blockMoved", "blockDropped"] as const) {
    await expect(send(write(kind))).rejects.toThrow("gog could not write Google Calendar.")
  }
})

test("delete does not treat an event body mentioning 404 as an absent event", async () => {
  const runner: ManagedCommandRunner = { run: async () => ({ exitCode: 1, stderr: "Permission denied", stdout: "The event title mentions 404" }) }
  await expect(createGogCalendarWriter({ runner, account: "a", calendarId: "primary" })(write("blockDropped")))
    .rejects.toThrow("gog could not write Google Calendar.")
})
