import { afterEach, expect, test } from "bun:test"
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  firstBootSwitches,
  readStationSwitches,
  writeStationSwitches,
} from "./station-switches"

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

const openStateDirectory = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "tend-stations-"))
  roots.push(root)
  return root
}

const stationsPath = (stateDirectory: string): string =>
  join(stateDirectory, "stations.json")

test("a written record reads back with the switched-off natives sorted", async () => {
  const stateDirectory = await openStateDirectory()
  await writeStationSwitches(stateDirectory, {
    off: new Set(["shells", "pr-babysitters"]),
  })
  expect(JSON.parse(await readFile(stationsPath(stateDirectory), "utf8"))).toEqual({
    version: 1,
    off: ["pr-babysitters", "shells"],
  })
  const switches = await readStationSwitches(stateDirectory)
  expect([...switches!.off].sort()).toEqual(["pr-babysitters", "shells"])
})

test("an absent record is undefined", async () => {
  const stateDirectory = await openStateDirectory()
  expect(await readStationSwitches(stateDirectory)).toBeUndefined()
})

test("a record of another shape or version is refused", async () => {
  const stateDirectory = await openStateDirectory()
  await writeFile(stationsPath(stateDirectory), JSON.stringify({ version: 2, off: [] }))
  await expect(readStationSwitches(stateDirectory)).rejects.toThrow(
    "The stations record is invalid.",
  )
  await writeFile(stationsPath(stateDirectory), JSON.stringify({ version: 1, off: [7] }))
  await expect(readStationSwitches(stateDirectory)).rejects.toThrow(
    "The stations record is invalid.",
  )
})

test("first boot switches every native off when the default word is off and none when it is on", () => {
  const nativeNames = ["pr-babysitters", "shells"]
  expect([
    ...firstBootSwitches({ nativeNames, nativeStationsDefault: "off" }).off,
  ].sort()).toEqual(["pr-babysitters", "shells"])
  expect([
    ...firstBootSwitches({ nativeNames, nativeStationsDefault: "on" }).off,
  ]).toEqual([])
})

test("a write over an existing record replaces it and leaves no staging file", async () => {
  const stateDirectory = await openStateDirectory()
  await writeStationSwitches(stateDirectory, { off: new Set(["shells"]) })
  await writeStationSwitches(stateDirectory, { off: new Set(["pr-babysitters"]) })
  const switches = await readStationSwitches(stateDirectory)
  expect([...switches!.off]).toEqual(["pr-babysitters"])
  expect(await readdir(stateDirectory)).toEqual(["stations.json"])
})
