import { afterEach, describe, expect, test } from "bun:test"
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { migratePreRenameLayout, StationLayoutConflictError } from "./station-layout-migration"

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

const stateDirectory = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "tend-station-layout-"))
  roots.push(root)
  return root
}

/** The directory as a build before the rename left it. */
const preRenameState = async (root: string) => {
  await mkdir(join(root, "context-pins", "workers"), { recursive: true })
  await writeFile(join(root, "context-pins", "workers", "pin.json"), "{}")
  await writeFile(join(root, "context-pins", "workers", "context.mjs"), "export default 1\n")
  await mkdir(join(root, "context-changes"))
  await writeFile(join(root, "context-changes", "workers.json"), '{"version":1,"contextId":"workers"}')
  await mkdir(join(root, "context-loads", "abc"), { recursive: true })
  await mkdir(join(root, "contexts", "prs"), { recursive: true })
  await mkdir(join(root, "stations", "workers"), { recursive: true })
  await writeFile(
    join(root, "owned-contexts-v1.json"),
    JSON.stringify([{ contextId: "wf-1", directory: "/d", owner: { session: "s", contextId: "workers" }, fingerprint: "f" }], null, 2),
    { mode: 0o600 },
  )
  await writeFile(
    join(root, "remote-context-ownership-v1.json"),
    `${JSON.stringify({ version: 1, contexts: [{ contextId: "prs", machineId: "dev", host: "h" }] })}\n`,
    { mode: 0o600 },
  )
}

describe("the state a build before the station rename left", () => {
  test("moves to station names once, keeping inodes, the composed native tree and every record's content", async () => {
    const root = await stateDirectory()
    await preRenameState(root)
    const pinsInode = (await stat(join(root, "context-pins"))).ino

    const moved = await migratePreRenameLayout(root)

    expect(moved.length).toBe(7)
    expect((await readdir(root)).sort()).toEqual([
      "hosted-stations", "owned-stations-v1.json", "remote-station-ownership-v1.json",
      "station-changes", "station-loads", "station-pins", "stations",
    ])
    expect((await stat(join(root, "station-pins"))).ino).toBe(pinsInode)
    expect((await readdir(join(root, "station-pins", "workers"))).sort()).toEqual(["pin.json", "station.mjs"])
    expect(await readdir(join(root, "hosted-stations"))).toEqual(["prs"])
    expect(await readdir(join(root, "stations"))).toEqual(["workers"])
    expect(await readFile(join(root, "station-changes", "workers.json"), "utf8")).toBe('{"version":1,"contextId":"workers"}')
    expect(JSON.parse(await readFile(join(root, "owned-stations-v1.json"), "utf8"))).toEqual([
      { stationId: "wf-1", directory: "/d", owner: { session: "s", stationId: "workers" }, fingerprint: "f" },
    ])
    expect(await readFile(join(root, "remote-station-ownership-v1.json"), "utf8")).toBe(
      `${JSON.stringify({ version: 1, stations: [{ stationId: "prs", machineId: "dev", host: "h" }] })}\n`,
    )
    expect((await lstat(join(root, "owned-stations-v1.json"))).mode & 0o777).toBe(0o600)
  })

  test("a second opening moves nothing, and a fresh directory is left alone", async () => {
    const root = await stateDirectory()
    await preRenameState(root)
    await migratePreRenameLayout(root)
    expect(await migratePreRenameLayout(root)).toEqual([])
    expect(await migratePreRenameLayout(await stateDirectory())).toEqual([])
  })

  test("a ledger rewrite interrupted before the old file went finishes on the next opening; a different record refuses", async () => {
    const root = await stateDirectory()
    await preRenameState(root)
    await migratePreRenameLayout(root)
    const migrated = await readFile(join(root, "owned-stations-v1.json"), "utf8")
    await writeFile(
      join(root, "owned-contexts-v1.json"),
      JSON.stringify([{ contextId: "wf-1", directory: "/d", owner: { session: "s", contextId: "workers" }, fingerprint: "f" }], null, 2),
      { mode: 0o600 },
    )
    expect(await migratePreRenameLayout(root)).toEqual([join(root, "owned-contexts-v1.json")])
    expect(await readFile(join(root, "owned-stations-v1.json"), "utf8")).toBe(migrated)

    await writeFile(join(root, "owned-contexts-v1.json"), "[]", { mode: 0o600 })
    await expect(migratePreRenameLayout(root)).rejects.toBeInstanceOf(StationLayoutConflictError)
    expect(await readFile(join(root, "owned-stations-v1.json"), "utf8")).toBe(migrated)
  })

  test("a damaged ledger moves as it is, for its store to judge as before, and boot goes on", async () => {
    const root = await stateDirectory()
    await writeFile(join(root, "owned-contexts-v1.json"), "{not json", { mode: 0o600 })
    await writeFile(join(root, "remote-context-ownership-v1.json"), '{"version":1}', { mode: 0o600 })
    await migratePreRenameLayout(root)
    expect(await readFile(join(root, "owned-stations-v1.json"), "utf8")).toBe("{not json")
    expect(await readFile(join(root, "remote-station-ownership-v1.json"), "utf8")).toBe('{"version":1}')
  })

  test("an old and a new record of the same thing refuse by name and move nothing", async () => {
    const root = await stateDirectory()
    await mkdir(join(root, "context-pins"))
    await mkdir(join(root, "station-pins"))
    await mkdir(join(root, "context-loads"))
    const refused = migratePreRenameLayout(root)
    await expect(refused).rejects.toBeInstanceOf(StationLayoutConflictError)
    await expect(refused).rejects.toThrow(`${join(root, "context-pins")} (written before the station rename) and ${join(root, "station-pins")}`)
    expect((await readdir(root)).sort()).toEqual(["context-loads", "context-pins", "station-pins"])
  })
})
