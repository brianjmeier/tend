import { afterAll, describe, expect, test } from "bun:test"
import { mkdtemp, readdir, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { realWorld } from "../../../../packages/world/src/real"
import { BuildId } from "../../../../packages/protocol/src/index"
import { beforeSlotOf, generations, openBuildWriter, openWriter, parsePartKey, restore, type PartKey } from "./index"

const folders: string[] = []

afterAll(async () => {
  await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })))
})

const temporary = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "tend-state-"))
  folders.push(folder)
  return join(folder, "state")
}

const key = (text: string): PartKey => parsePartKey(text) as PartKey

const HOLDS = `
import { openWriter } from ${JSON.stringify(join(import.meta.dir, "index.ts"))}
import { realWorld } from ${JSON.stringify(join(import.meta.dir, "../../../../packages/world/src/real.ts"))}
const answer = await openWriter(realWorld(), process.argv[1], "process " + process.pid)
console.log(answer.kind === "opened" ? "opened" : answer.kind + " " + JSON.stringify(answer))
if (answer.kind === "opened") setInterval(() => answer.writer.doc(), 60_000)
`

const holder = async (dir: string): Promise<{ readonly pid: number; readonly said: string; readonly child: Bun.Subprocess<"ignore", "pipe", "inherit"> }> => {
  const child = Bun.spawn([process.execPath, "-e", HOLDS, dir], { stdin: "ignore", stdout: "pipe", stderr: "inherit" })
  const reader = child.stdout.getReader()
  const { value } = await reader.read()
  reader.releaseLock()
  return { pid: child.pid, said: new TextDecoder().decode(value ?? new Uint8Array()).trim(), child }
}

const modes = async (path: string): Promise<Record<string, number>> => {
  const found = await stat(path)
  const own = { [path]: found.mode & 0o777 }
  if (!found.isDirectory()) return own
  const nested = await Promise.all((await readdir(path)).map((name) => modes(join(path, name))))
  return Object.assign(own, ...nested)
}

describe("the state writer on real files", () => {
  test("one process holds the folder, another is refused naming it, and after a SIGKILL the next open succeeds", async () => {
    const dir = await temporary()
    const first = await holder(dir)
    expect(first.said).toBe("opened")

    const refused = await openWriter(realWorld(), dir, "the test")
    expect(refused).toEqual({ kind: "held", holder: `process ${first.pid}` })
    const second = await holder(dir)
    expect(second.said).toBe(`held ${JSON.stringify({ kind: "held", holder: `process ${first.pid}` })}`)
    await second.child.exited

    first.child.kill("SIGKILL")
    await first.child.exited
    const after = await openWriter(realWorld(), dir, "the test")
    expect(after.kind).toBe("opened")
    if (after.kind === "opened") await after.writer.close()
  })

  test("the folder and everything the writer wrote are private to the owner", async () => {
    const dir = await temporary()
    const world = realWorld()
    await world.files.writePrivate(join(dir, "state.json"), new TextEncoder().encode("broken"))
    const answer = await openWriter(world, dir, "the test")
    if (answer.kind !== "opened") throw new Error("the state folder did not open")
    for (const value of [1, 2, 3, 4, 5]) await answer.writer.commit(() => new Map([[key("notes/a"), value]]))
    await answer.writer.close()
    const [first] = await generations(world.files, dir)
    if (first === undefined) throw new Error("nothing is kept")
    expect(await restore(world, dir, "the helper", first)).toEqual({ kind: "restored" })

    const found = await modes(dir)
    const written = Object.entries(found)
    expect(written.length).toBeGreaterThan(8)
    for (const [path, mode] of written) {
      const folder = (await stat(path)).isDirectory()
      expect({ path, mode }).toEqual({ path, mode: folder ? 0o700 : 0o600 })
    }
  })

  test("a newer build keeps an older build's document once as a private before-slot that opens on its own; an older build keeps nothing", async () => {
    const dir = await temporary()
    const world = realWorld()
    const older = BuildId.spelled("0.1.0+aaaaaaa")
    const newer = BuildId.spelled("0.1.1+bbbbbbb")
    const asBuild = async (build: BuildId, values: readonly number[]) => {
      const answer = await openBuildWriter(world, dir, `build ${build}`, build)
      if (answer.kind !== "opened") throw new Error("the state folder did not open")
      for (const value of values) await answer.writer.commit(() => new Map([[key("notes/a"), value]]))
      await answer.writer.close()
      return answer.kept
    }
    expect(await asBuild(older, [1])).toBeNull()
    expect(await asBuild(newer, [2, 3, 4, 5])).toEqual({ build: older, slot: beforeSlotOf(dir, older) })
    expect(await asBuild(newer, [])).toBeNull()
    expect(await asBuild(older, [])).toBeNull()
    expect((await readdir(dir)).filter((name) => name.startsWith("before-"))).toEqual([`before-${older}`])
    for (const [path, mode] of Object.entries(await modes(beforeSlotOf(dir, older)))) {
      expect({ path, mode }).toEqual({ path, mode: (await stat(path)).isDirectory() ? 0o700 : 0o600 })
    }
    const slot = await openWriter(world, beforeSlotOf(dir, older), "the reader")
    if (slot.kind !== "opened") throw new Error("the slot did not open")
    expect(slot.writer.doc().part(key("notes/a"))).toBe(1)
    await slot.writer.close()
  })
})
