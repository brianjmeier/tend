import { expect, test } from "bun:test"

import { BuildId } from "./health"
import { PHONE_CALLS, PHONE_NOT_PAIRED, PHONE_REVOKED, PHONE_UNPAIRED } from "./phone"
import { THIS_WIRE, WIRE_MARK, WIRE_SHAPES, wireMarkOf, wireMet, type WireParts } from "./wire"

const changed = (parts: WireParts, change: (copy: { -readonly [K in keyof WireParts]: WireParts[K] }) => void): string => {
  const copy = structuredClone(parts) as { -readonly [K in keyof WireParts]: WireParts[K] }
  change(copy)
  return wireMarkOf(copy)
}

test("the wire's mark is worked out from the wire itself, so the same wire gives the same mark and nothing is kept by hand", () => {
  expect([WIRE_MARK, wireMarkOf(structuredClone(THIS_WIRE))]).toEqual([wireMarkOf(THIS_WIRE), WIRE_MARK])
  expect(WIRE_MARK).toMatch(/^[a-z2-7]{13}$/)
})

test("a change to a call a phone makes, to any shape's fixture, or to what a phone signs moves the mark; a call a phone never makes does not", () => {
  const phoneCall = [...PHONE_CALLS][0]!
  const marks = [
    changed(THIS_WIRE, (copy) => {
      copy.calls = { ...copy.calls, [phoneCall]: { input: { stranger: 1 }, answer: copy.calls[phoneCall]!.answer } }
    }),
    changed(THIS_WIRE, (copy) => {
      copy.shapes = { ...copy.shapes, health: [] }
    }),
    changed(THIS_WIRE, (copy) => {
      copy.line = { ...copy.line, signed: ["tend-phone-line/3"] }
    }),
  ]
  expect(marks.filter((mark) => mark === WIRE_MARK)).toEqual([])
  expect(Object.keys(THIS_WIRE.calls).sort()).toEqual([...PHONE_CALLS].sort())
})

test("the sentences both ends compare as text are part of the mark, and rewording one moves it", () => {
  expect(THIS_WIRE.line.said).toEqual([PHONE_UNPAIRED, PHONE_REVOKED, PHONE_NOT_PAIRED])
  const reworded = changed(THIS_WIRE, (copy) => {
    copy.line = { ...copy.line, said: [`${PHONE_UNPAIRED}!`, PHONE_REVOKED, PHONE_NOT_PAIRED] }
  })
  expect(reworded).not.toBe(WIRE_MARK)
})

test("the order keys are written in does not move the mark", () => {
  const turned = { line: THIS_WIRE.line, shapes: THIS_WIRE.shapes, calls: Object.fromEntries(Object.entries(THIS_WIRE.calls).reverse()), streams: THIS_WIRE.streams } as WireParts
  expect(wireMarkOf(turned)).toBe(WIRE_MARK)
})

test("a daemon on the same wire is met; on another, the side on the older version is behind, and when the versions cannot be ordered neither is named", () => {
  const ours = { wire: WIRE_MARK, version: "0.1.4" }
  const told = (wire: string | null, build: string) => wireMet(ours, { wire, build: BuildId.spelled(build) })
  expect([told(WIRE_MARK, "0.1.9+abc"), told("aaaaaaaaaaaaa", "0.1.9+abc"), told("aaaaaaaaaaaaa", "0.1.2+abc"), told(null, "0.1.2+abc"), told("aaaaaaaaaaaaa", "demo"), told("aaaaaaaaaaaaa", "0.1.4+abc")]).toEqual([
    { kind: "met" },
    { kind: "differs", behind: "phone", ours: "0.1.4", theirs: "0.1.9" },
    { kind: "differs", behind: "daemon", ours: "0.1.4", theirs: "0.1.2" },
    { kind: "differs", behind: "daemon", ours: "0.1.4", theirs: "0.1.2" },
    { kind: "differs", behind: "unknown", ours: "0.1.4", theirs: "demo" },
    { kind: "differs", behind: "unknown", ours: "0.1.4", theirs: "0.1.4" },
  ])
})

test("every fixture of a shape is part of the mark, and the procedures' fixtures only through the calls a phone makes", () => {
  const names = [...new Bun.Glob("*.json").scanSync(new URL("../fixtures", import.meta.url).pathname)].map((name) => name.replace(/\.json$/, ""))
  expect(Object.keys(WIRE_SHAPES).sort()).toEqual(names.filter((name) => !name.startsWith("procedure-")).sort())
})

test("the rows a toolkit's list sends, with the press each may carry, and a source's reading, kept or failed, are shapes of the wire, so changing one moves the mark", () => {
  expect(["listed", "reading"].filter((name) => !Object.hasOwn(WIRE_SHAPES, name))).toEqual([])
})
