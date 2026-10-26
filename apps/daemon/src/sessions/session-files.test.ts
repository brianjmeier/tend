import { afterEach, expect, test } from "bun:test"
import { mkdir, rm, symlink, utimes, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { createSessionFiles, nodeSessionFilesIo } from "./session-files"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const world = async () => {
  const outside = await temporary.create("tend-session-files-")
  directories.push(outside)
  const folder = join(outside, "work")
  await mkdir(join(folder, "src", "deep"), { recursive: true })
  await mkdir(join(folder, ".git"))
  await writeFile(join(folder, "README.md"), "# Work\n")
  await writeFile(join(folder, "src", "b.ts"), "export const b = 2\n")
  await writeFile(join(folder, "src", "a10.ts"), "")
  await writeFile(join(folder, "src", "a2.ts"), "")
  await writeFile(join(outside, "secret.txt"), "not yours")
  const files = createSessionFiles({ io: nodeSessionFilesIo, folderOf: (id) => (id === "s1" ? folder : null) })
  return { outside, folder, files }
}

test("a folder lists its folders first, then its files in the order people count, without .git", async () => {
  const { files } = await world()
  const root = await files.list("s1", "")
  expect(root.kind).toBe("folder")
  expect(root.kind === "folder" ? root.entries : []).toEqual([
    { name: "src", kind: "folder" },
    { name: "README.md", kind: "file" },
  ])
  const src = await files.list("s1", "src")
  expect(src.kind === "folder" ? src.entries.map((entry) => entry.name) : []).toEqual(["deep", "a2.ts", "a10.ts", "b.ts"])
})

test("a file reads as text with its stamp, and the same stamp answers unchanged until it changes", async () => {
  const { folder, files } = await world()
  const first = await files.read("s1", "src/b.ts", null)
  expect(first.kind).toBe("text")
  if (first.kind !== "text") return
  expect(first.text).toBe("export const b = 2\n")
  expect((await files.read("s1", "src/b.ts", first.stamp)).kind).toBe("unchanged")
  await writeFile(join(folder, "src", "b.ts"), "export const b = 3\n")
  await utimes(join(folder, "src", "b.ts"), new Date(1_000_000), new Date(2_000_000))
  const again = await files.read("s1", "src/b.ts", first.stamp)
  expect(again.kind === "text" ? again.text : again.kind).toBe("export const b = 3\n")
})

test("a removed file or folder answers missing rather than failing", async () => {
  const { folder, files } = await world()
  await rm(join(folder, "src"), { recursive: true })
  expect((await files.list("s1", "src")).kind).toBe("missing")
  expect((await files.read("s1", "src/b.ts", null)).kind).toBe("missing")
})

test("bytes that are not text say binary, and nothing is sent for them", async () => {
  const { folder, files } = await world()
  await writeFile(join(folder, "logo.png"), new Uint8Array([137, 80, 78, 71, 0, 1, 2]))
  const reading = await files.read("s1", "logo.png", null)
  expect(reading).toMatchObject({ kind: "binary", stamp: { size: 7 } })
})

test("nothing outside the working folder can be named, through .. or through a link", async () => {
  const { outside, folder, files } = await world()
  await symlink(join(outside, "secret.txt"), join(folder, "escape.txt"))
  await expect(files.read("s1", "../secret.txt", null)).rejects.toThrow("outside the session's working folder")
  await expect(files.read("s1", "/etc/hosts", null)).rejects.toThrow("outside the session's working folder")
  await expect(files.read("s1", "escape.txt", null)).rejects.toThrow("leads outside the session's working folder")
})

test("a link inside the working folder lists as what it points at", async () => {
  const { folder, files } = await world()
  await symlink(join(folder, "src"), join(folder, "source"))
  const root = await files.list("s1", "")
  expect(root.kind === "folder" ? root.entries : []).toContainEqual({ name: "source", kind: "folder" })
})

test("a session this machine does not hold is refused in words", async () => {
  const { files } = await world()
  await expect(files.list("elsewhere", "")).rejects.toThrow('The session "elsewhere" is not held on this machine.')
})
