import { expect, test } from "bun:test"
import { join } from "node:path"
import { directoryExists, spawnInFolder } from "./spawn-folder"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

test("a spawn into a folder that does not exist names the folder, not the program", async () => {
  const missing = join(await temporary.create("tend-spawn-folder-"), "safety")
  let failure: unknown
  try {
    spawnInFolder({ cwd: missing, role: "station folder", folderExists: directoryExists,
      spawn: () => Bun.spawn(["/bin/sh", "-c", "true"], { cwd: missing }) })
  } catch (error) { failure = error }
  expect(String(failure)).toContain(`the station folder ${missing} does not exist`)
  expect(String(failure)).not.toContain("/bin/sh")
})

test("a missing program in a folder that exists keeps the spawn's own error", async () => {
  const folder = await temporary.create("tend-spawn-folder-")
  expect(() => spawnInFolder({ cwd: folder, role: "station folder", folderExists: directoryExists,
    spawn: () => Bun.spawn([join(folder, "no-such-program")], { cwd: folder }) })).toThrow(/no-such-program/)
})
