import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { readFile, readdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { syncOwnerDirectory } from "../state/owner-file"
import { prepareLaunchFiles, prepareReviveFiles, verifyLaunchFiles } from "./launch-files"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

test("source preparation requires its parent directory durability barrier and cleans a refusal", async () => {
  const root = await temporary.create("tend-launch-barrier-")
  let parentReached = false
  const barrier = async (path: string) => {
    expect(path).toBe(root)
    parentReached = true
    throw new Error("parent barrier failed")
  }
  try {
    await expect(prepareLaunchFiles(root, "sess-barrier", { "guide.md": "source" }, barrier)).rejects.toThrow("parent barrier failed")
    expect(parentReached).toBe(true)
    expect(await readdir(root)).toEqual([])
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("revive rejects changed source bytes even when UTF-8 decoding produces the original text", async () => {
  const root = await temporary.create("tend-launch-byte-identity-")
  const source = "original \uFFFD source"
  try {
    const prepared = await prepareLaunchFiles(root, "sess-byte-identity", { "guide.md": source }, syncOwnerDirectory)
    const path = prepared.files["guide.md"]!
    expect(prepared.manifest["guide.md"]).toBe(createHash("sha256").update(source).digest("hex"))
    await expect(verifyLaunchFiles(root, "sess-byte-identity", prepared.manifest)).resolves.toBeUndefined()
    const changed = Buffer.concat([Buffer.from("original "), Buffer.from([0xff]), Buffer.from(" source")])
    await writeFile(path, changed)
    expect(await readFile(path, "utf8")).toBe(source)
    expect(await readFile(path)).not.toEqual(Buffer.from(source))
    await expect(verifyLaunchFiles(root, "sess-byte-identity", prepared.manifest)).rejects.toThrow("changed")
    await writeFile(path, source)
    await expect(verifyLaunchFiles(root, "sess-byte-identity", prepared.manifest)).resolves.toBeUndefined()
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("revive keeps recorded file hashes and writes only the declared names it lacks", async () => {
  const root = await temporary.create("tend-launch-revive-")
  try {
    const recorded = (await prepareLaunchFiles(root, "sess-revive", { "a.ts": "first" }, syncOwnerDirectory)).manifest
    const merged = await prepareReviveFiles(root, "sess-revive", recorded, { "a.ts": "edited", "b.ts": "second" }, syncOwnerDirectory)
    expect(merged?.["a.ts"]).toBe(recorded["a.ts"]!)
    expect(merged?.["b.ts"]).toBe(createHash("sha256").update("second").digest("hex"))
    expect((await readdir(join(root, "sess-revive.launch-files"))).sort()).toEqual([`${merged!["b.ts"]}-b.ts`, `${recorded["a.ts"]}-a.ts`].sort())
    await expect(verifyLaunchFiles(root, "sess-revive", merged)).resolves.toBeUndefined()
    expect(await prepareReviveFiles(root, "sess-revive", merged, { "a.ts": "x" }, syncOwnerDirectory)).toBe(merged)
    const fresh = await prepareReviveFiles(root, "sess-none", undefined, { "c.ts": "third" }, syncOwnerDirectory)
    expect(Object.keys(fresh ?? {})).toEqual(["c.ts"])
    expect(await prepareReviveFiles(root, "sess-empty", undefined, undefined, syncOwnerDirectory)).toBeUndefined()
  } finally { await rm(root, { recursive: true, force: true }) }
})
