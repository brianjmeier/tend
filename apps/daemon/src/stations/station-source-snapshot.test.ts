import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openStationSourceFilesystem, type StationSourceFilesystem } from "./station-source-filesystem"
import { captureCarriedSource, captureStationSource, collectCarriedSource, createStationSourceManifest, decodeCapturedCarriedSource, decodeCapturedStationSource, decodeCarriedSourceManifest } from "./station-source-snapshot"
import { carriedSubtreeDigest } from "./carried-tree"

const roots: string[] = []
const owners: StationSourceFilesystem[] = []
const world = () => {
  const path = mkdtempSync(join(realpathSync(tmpdir()), "tend-source-capture-")); roots.push(path)
  const fs = openStationSourceFilesystem(); owners.push(fs)
  return { fs, path, root: fs.openRoot(path) }
}
const everything = { visits: () => true, lists: () => true, names: () => true }
const intended = (files: Record<string, string>) => Object.entries(files).map(([path, text]) => ({ path, bytes: Buffer.from(text) }))
afterEach(() => {
  for (const owner of owners.splice(0)) owner.close()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true })
})

test("capture preserves only the declared generation after disk and input edits", () => {
  const { fs, path, root } = world()
  const files = intended({ "tend.station.ts": "export default { id: 'one' }", "guide.md": "original guide" })
  const manifest = createStationSourceManifest(files)
  for (const file of files) writeFileSync(join(path, file.path), file.bytes)
  writeFileSync(join(path, "unlisted.txt"), "not published")
  const captured = captureStationSource(fs, root, manifest)
  const before = JSON.stringify(captured)
  writeFileSync(join(path, "guide.md"), "later guide")
  files[1]!.bytes.fill(0)
  expect(JSON.stringify(captured)).toBe(before)
  expect(captured.files.map(file => file.path)).toEqual(["guide.md", "tend.station.ts"])
  expect(Buffer.from(captured.files[0]!.contents, "base64").toString()).toBe("original guide")
  expect(Object.isFrozen(captured)).toBe(true)
  expect(Object.isFrozen(captured.files)).toBe(true)
  expect(Object.isFrozen(captured.files[0])).toBe(true)
})

test("a mixed disk generation refuses the intended manifest instead of blessing current bytes", () => {
  const { fs, path, root } = world()
  const manifest = createStationSourceManifest(intended({ "tend.station.ts": "generation A", "lib.ts": "generation A" }))
  writeFileSync(join(path, "tend.station.ts"), "generation A")
  writeFileSync(join(path, "lib.ts"), "generation B")
  expect(() => captureStationSource(fs, root, manifest)).toThrow("does not match")
  writeFileSync(join(path, "lib.ts"), "generation A")
  expect(captureStationSource(fs, root, manifest).files).toHaveLength(2)
})

test("an edit between individual reads cannot become a newly inferred generation", () => {
  const { fs, path, root } = world()
  const files = intended({ "a.ts": "generation A", "tend.station.ts": "generation A" })
  const manifest = createStationSourceManifest(files)
  for (const file of files) writeFileSync(join(path, file.path), file.bytes)
  const editingFilesystem: StationSourceFilesystem = {
    ...fs,
    readFile(directory, name, length) {
      const bytes = fs.readFile(directory, name, length)
      if (name === "a.ts") writeFileSync(join(path, "tend.station.ts"), "generation B")
      return bytes
    },
  }
  expect(() => captureStationSource(editingFilesystem, root, manifest)).toThrow("does not match")
})

test("symlink dependencies cannot enter a snapshot even with matching expected bytes", () => {
  const { fs, path, root } = world()
  mkdirSync(join(path, "actual")); writeFileSync(join(path, "actual", "x.ts"), "matching")
  symlinkSync("actual", join(path, "lib"))
  const manifest = createStationSourceManifest(intended({ "tend.station.ts": "entry", "lib/x.ts": "matching" }))
  writeFileSync(join(path, "tend.station.ts"), "entry")
  expect(() => captureStationSource(fs, root, manifest)).toThrow()
})

test("unsafe, colliding and deployment paths are rejected before collection", () => {
  for (const path of ["../outside", "/absolute", "a//b", "a/./b", "a\\b", "a\0b", ".tend-host.json", ".tend-ui/x.ts", "node_modules/pkg/x.ts", ".git/config", "x.bak"]) {
    expect(() => createStationSourceManifest(intended({ "tend.station.ts": "entry", [path]: "x" }))).toThrow()
  }
  expect(() => createStationSourceManifest(intended({ "tend.station.ts": "entry", "a.ts": "x", "A.ts": "x" }))).toThrow("collid")
  expect(() => createStationSourceManifest(intended({ "tend.station.ts": "entry", "a": "x", "a/b": "x" }))).toThrow("collid")
  expect(() => createStationSourceManifest(intended({ "tend.station.ts": "entry", "a/x.ts": "x", "A/y.ts": "x" }))).toThrow("collid")
})

test("manifest validation bounds file counts, bytes and malformed entries", () => {
  const { fs, root } = world()
  const manifest = createStationSourceManifest(intended({ "tend.station.ts": "entry" }))
  for (const changed of [
    { ...manifest, version: 2 },
    { ...manifest, files: [{ ...manifest.files[0], byteLength: -1 }] },
    { ...manifest, files: [{ ...manifest.files[0], byteLength: 64 * 1024 * 1024 + 1 }] },
    { ...manifest, files: [{ ...manifest.files[0], sha256: "invalid" }] },
    { ...manifest, files: Array.from({ length: 4097 }, () => manifest.files[0]) },
  ]) expect(() => captureStationSource(fs, root, changed)).toThrow()
  expect(() => createStationSourceManifest(intended({ "readme.md": "no entry" }))).toThrow("tend.station.ts")
})

test("manifest path metadata cannot amplify a tiny content payload without bound", () => {
  expect(() => createStationSourceManifest(intended({ "tend.station.ts": "", [Array(33).fill("a").join("/")]: "" }))).toThrow("path metadata")
  const files = [
    ...intended({ "tend.station.ts": "" }),
    ...Array.from({ length: 4095 }, (_, index) => ({ path: `file${index}-${"x".repeat(80)}`, bytes: Buffer.alloc(0) })),
  ]
  expect(() => createStationSourceManifest(files)).toThrow("path metadata")
})

test("serialized captures reject malformed encoding, file sets and byte identities", () => {
  const { fs, path, root } = world()
  writeFileSync(join(path, "tend.station.ts"), "a")
  writeFileSync(join(path, "lib.ts"), "b")
  const captured = captureStationSource(fs, root, createStationSourceManifest(intended({ "tend.station.ts": "a", "lib.ts": "b" })))
  const change = (edit: (value: { manifest: { version: number; files: { path: string; byteLength: number; sha256: string }[] }; files: { path: string; contents: string }[]; sourceDigest: string }) => void) => {
    const raw = JSON.parse(JSON.stringify(captured))
    edit(raw)
    expect(() => decodeCapturedStationSource(raw)).toThrow()
  }
  change(value => { value.files[1]!.contents = "YR==" })
  change(value => { value.files[1]!.contents = "!!!!" })
  change(value => { value.files.pop() })
  change(value => { value.files.push({ path: "extra.ts", contents: "" }) })
  change(value => { value.files[1]!.path = value.files[0]!.path })
  change(value => { value.files[1]!.path = "missing.ts" })
  change(value => { value.manifest.files[1]!.byteLength = 2 })
  change(value => { value.manifest.files[1]!.sha256 = "0".repeat(64) })
  change(value => { value.sourceDigest = "0".repeat(64) })
  expect(decodeCapturedStationSource(JSON.parse(JSON.stringify(captured)))).toEqual(captured)
})

test("the carry filter collects a subtree with its executable bits and dot-names, skips and names its symlinks even when capturing an expected manifest, and its digest is the carry digest over relative paths", () => {
  const { fs, path, root } = world()
  mkdirSync(join(path, "skills"))
  writeFileSync(join(path, "lessons.md"), "learned on the devbox")
  writeFileSync(join(path, ".lessons-index"), "lessons.md")
  writeFileSync(join(path, "skills", "run.sh"), "#!/bin/sh\necho run", { mode: 0o755 })
  symlinkSync(join(path, "lessons.md"), join(path, "linked.md"))
  const collected = collectCarriedSource(fs, root, everything)
  expect(collected.manifest.files.map(file => [file.path, file.executable])).toEqual([[".lessons-index", false], ["lessons.md", false], ["skills/run.sh", true]])
  expect(collected.skipped).toEqual(["linked.md"])
  expect(collected.sourceDigest).toBe(carriedSubtreeDigest(collected.manifest.files.map(file => ({ ...file, link: null }))))
  expect(decodeCapturedCarriedSource(JSON.parse(JSON.stringify(collected)))).toEqual(collected)
  const captured = captureCarriedSource(fs, root, collected.manifest)
  expect(captured).toEqual(collected)
  const flipped = { ...collected.manifest, files: collected.manifest.files.map(file => file.path === "skills/run.sh" ? { ...file, executable: false } : file) }
  expect(() => captureCarriedSource(fs, root, flipped)).toThrow("executable bit")
  const lessons = collected.manifest.files.find(file => file.path === "lessons.md")!
  expect(() => captureCarriedSource(fs, root, { version: 1, files: [{ ...lessons, path: "linked.md" }] })).toThrow('"linked.md" is not a regular file in the carried tree')
  expect(() => decodeCarriedSourceManifest({ version: 1, files: [{ path: "../escape", byteLength: 0, sha256: "a".repeat(64), executable: false }] })).toThrow("not a path inside the subtree")
  expect(() => decodeCapturedCarriedSource({ ...collected, sourceDigest: "f".repeat(64) })).toThrow("carried bytes or digest")
})

test("the carry filter prunes what it does not list without opening it, and a capture reads only the files its expected manifest lists", () => {
  const { fs, path, root } = world()
  mkdirSync(join(path, "node_modules", ".bin"), { recursive: true })
  for (let index = 0; index < 4_200; index++) writeFileSync(join(path, "node_modules", `dependency-${index}.js`), `installed ${index}`)
  symlinkSync(join(path, "node_modules", "dependency-0.js"), join(path, "node_modules", ".bin", "tool"))
  Bun.spawnSync(["mkfifo", join(path, "node_modules", "pipe")])
  writeFileSync(join(path, "lessons.md"), "learned on the devbox")
  writeFileSync(join(path, "draft.md"), "not carried")
  symlinkSync(join(path, "lessons.md"), join(path, "linked.md"))
  expect(() => collectCarriedSource(fs, root, everything)).toThrow()
  const filter = { visits: (entry: string) => entry !== "node_modules", lists: (entry: string) => entry !== "draft.md", names: (entry: string) => entry === "linked.md" }
  const collected = collectCarriedSource(fs, root, filter)
  expect(collected.manifest.files.map(file => file.path)).toEqual(["lessons.md"])
  expect(collected.skipped).toEqual(["linked.md"])
  expect(captureCarriedSource(fs, root, collected.manifest)).toEqual(collected)
})
