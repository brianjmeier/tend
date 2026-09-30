import { afterEach, expect, test } from "bun:test"
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { readStationPin, writeStationPin } from "./station-pin"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true }) })
const fixture = async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-pin-outcome-")); roots.push(stateDirectory)
  const directoryName = "destination"
  const directory = join(stateDirectory, "station-pins", directoryName)
  return { stateDirectory, directoryName, directory }
}
const fingerprints = { fingerprint: "a".repeat(64), activationFingerprint: "b".repeat(64) }
const expectPin = async (input: { stateDirectory: string; directoryName: string }) => {
  const answer = await readStationPin(input)
  if (!("pin" in answer)) throw new Error("pin refused")
  return answer.pin
}
/** A hand-written record beside its files, as an older daemon left it. */
const writeRaw = async (input: { directory: string }, record: object, files: Record<string, string> = {}) => {
  await mkdir(input.directory, { recursive: true })
  const raw = JSON.stringify(record)
  await writeFile(join(input.directory, "pin.json"), raw)
  for (const [name, contents] of Object.entries(files)) await writeFile(join(input.directory, name), contents)
  return raw
}

test.each([
  { status: "built" as const, source: "exact compiled view" },
  { status: "absent" as const },
  { status: "failed" as const, detail: "The retained view could not compile." },
])("pins round-trip the $status view outcome", async view => {
  const input = await fixture()
  await writeStationPin({ ...input, ...fingerprints, stationSource: Buffer.from("controller"), view })
  const pin = await expectPin(input)
  expect(pin.view).toEqual(view)
  expect(Buffer.from(pin.stationSource).toString()).toBe("controller")
  expect(await readFile(pin.stationPath, "utf8")).toBe("controller")
  expect(JSON.parse(await readFile(join(input.directory, "pin.json"), "utf8")).version).toBe(2)
})

test.each([false, true])("legacy hasView=%s reads without rewriting or invented diagnostics", async hasView => {
  const input = await fixture()
  const raw = await writeRaw(input, { buildId: TEND_BUILD_ID, ...fingerprints, hasView },
    { "station.mjs": "legacy controller", ...(hasView ? { "view.js": "legacy view" } : {}) })
  const pin = await expectPin(input)
  expect(pin.view).toEqual(hasView ? { status: "built", source: "legacy view" } : { status: "absent" })
  expect(Buffer.from(pin.stationSource).toString()).toBe("legacy controller")
  expect(await readFile(join(input.directory, "pin.json"), "utf8")).toBe(raw)
})

test.each([
  { version: 3, view: { status: "absent" } },
  { version: 2, view: { status: "failed", detail: "x".repeat(4097) } },
  { version: 2, view: { status: "failed" } },
  { version: 2, view: { status: "absent", detail: "invented" } },
  { version: 2, view: { status: "other" } },
  { hasView: false, extra: true },
])("malformed or unsupported pin is refused", async invalid => {
  const input = await fixture()
  await writeRaw(input, { buildId: TEND_BUILD_ID, ...fingerprints, ...invalid })
  expect(await readStationPin(input)).toEqual({ refusal: "invalid" })
})

test("a record without its controller bundle is refused", async () => {
  const input = await fixture()
  await writeRaw(input, { version: 2, buildId: TEND_BUILD_ID, ...fingerprints, view: { status: "absent" } })
  expect(await readStationPin(input)).toEqual({ refusal: "invalid" })
})

test("different builds remain refused for the new record", async () => {
  const input = await fixture()
  await writeRaw(input, { version: 2, buildId: "another-build", ...fingerprints, view: { status: "absent" } })
  expect(await readStationPin(input)).toEqual({ refusal: "different-build" })
})

test("the diagnostic limit is accepted exactly and larger writes preserve the previous pin", async () => {
  const input = await fixture()
  const view = { status: "failed" as const, detail: "x".repeat(4096) }
  await writeStationPin({ ...input, ...fingerprints, stationSource: Buffer.from("controller"), view })
  await expect(writeStationPin({ ...input, ...fingerprints, stationSource: Buffer.from("replacement"),
    view: { status: "failed", detail: view.detail + "x" } })).rejects.toThrow("invalid")
  const pin = await expectPin(input)
  expect(pin.view).toEqual(view)
  expect(await readFile(pin.stationPath, "utf8")).toBe("controller")
})
