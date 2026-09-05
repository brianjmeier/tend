import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openContextSourceFilesystem, type ContextSourceFilesystem } from "./context-source-filesystem"
import { captureContextSource, createContextSourceManifest, decodeCapturedContextSource } from "./context-source-snapshot"

const roots: string[] = []
const owners: ContextSourceFilesystem[] = []
const world = () => {
  const path = mkdtempSync(join(realpathSync(tmpdir()), "tend-source-capture-")); roots.push(path)
  const fs = openContextSourceFilesystem(); owners.push(fs)
  return { fs, path, root: fs.openRoot(path) }
}
const intended = (files: Record<string, string>) => Object.entries(files).map(([path, text]) => ({ path, bytes: Buffer.from(text) }))
afterEach(() => {
  for (const owner of owners.splice(0)) owner.close()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true })
})

test("capture preserves only the declared generation after disk and input edits", () => {
  const { fs, path, root } = world()
  const files = intended({ "tend.context.ts": "export default { id: 'one' }", "guide.md": "original guide" })
  const manifest = createContextSourceManifest(files)
  for (const file of files) writeFileSync(join(path, file.path), file.bytes)
  writeFileSync(join(path, "unlisted.txt"), "not published")
  const captured = captureContextSource(fs, root, manifest)
  const before = JSON.stringify(captured)
  writeFileSync(join(path, "guide.md"), "later guide")
  files[1]!.bytes.fill(0)
  expect(JSON.stringify(captured)).toBe(before)
  expect(captured.files.map(file => file.path)).toEqual(["guide.md", "tend.context.ts"])
  expect(Buffer.from(captured.files[0]!.contents, "base64").toString()).toBe("original guide")
  expect(Object.isFrozen(captured)).toBe(true)
  expect(Object.isFrozen(captured.files)).toBe(true)
  expect(Object.isFrozen(captured.files[0])).toBe(true)
})

test("a mixed disk generation refuses the intended manifest instead of blessing current bytes", () => {
  const { fs, path, root } = world()
  const manifest = createContextSourceManifest(intended({ "tend.context.ts": "generation A", "lib.ts": "generation A" }))
  writeFileSync(join(path, "tend.context.ts"), "generation A")
  writeFileSync(join(path, "lib.ts"), "generation B")
  expect(() => captureContextSource(fs, root, manifest)).toThrow("does not match")
  writeFileSync(join(path, "lib.ts"), "generation A")
  expect(captureContextSource(fs, root, manifest).files).toHaveLength(2)
})

test("an edit between individual reads cannot become a newly inferred generation", () => {
  const { fs, path, root } = world()
  const files = intended({ "a.ts": "generation A", "tend.context.ts": "generation A" })
  const manifest = createContextSourceManifest(files)
  for (const file of files) writeFileSync(join(path, file.path), file.bytes)
  const editingFilesystem: ContextSourceFilesystem = {
    ...fs,
    readFile(directory, name, length) {
      const bytes = fs.readFile(directory, name, length)
      if (name === "a.ts") writeFileSync(join(path, "tend.context.ts"), "generation B")
      return bytes
    },
  }
  expect(() => captureContextSource(editingFilesystem, root, manifest)).toThrow("does not match")
})

test("symlink dependencies cannot enter a snapshot even with matching expected bytes", () => {
  const { fs, path, root } = world()
  mkdirSync(join(path, "actual")); writeFileSync(join(path, "actual", "x.ts"), "matching")
  symlinkSync("actual", join(path, "lib"))
  const manifest = createContextSourceManifest(intended({ "tend.context.ts": "entry", "lib/x.ts": "matching" }))
  writeFileSync(join(path, "tend.context.ts"), "entry")
  expect(() => captureContextSource(fs, root, manifest)).toThrow()
})

test("unsafe, colliding and deployment paths are rejected before collection", () => {
  for (const path of ["../outside", "/absolute", "a//b", "a/./b", "a\\b", "a\0b", ".tend-host.json", ".tend-ui/x.ts", "node_modules/pkg/x.ts", ".git/config", "x.bak"]) {
    expect(() => createContextSourceManifest(intended({ "tend.context.ts": "entry", [path]: "x" }))).toThrow()
  }
  expect(() => createContextSourceManifest(intended({ "tend.context.ts": "entry", "a.ts": "x", "A.ts": "x" }))).toThrow("collid")
  expect(() => createContextSourceManifest(intended({ "tend.context.ts": "entry", "a": "x", "a/b": "x" }))).toThrow("collid")
  expect(() => createContextSourceManifest(intended({ "tend.context.ts": "entry", "a/x.ts": "x", "A/y.ts": "x" }))).toThrow("collid")
})

test("manifest validation bounds file counts, bytes and malformed entries", () => {
  const { fs, root } = world()
  const manifest = createContextSourceManifest(intended({ "tend.context.ts": "entry" }))
  for (const changed of [
    { ...manifest, version: 2 },
    { ...manifest, files: [{ ...manifest.files[0], byteLength: -1 }] },
    { ...manifest, files: [{ ...manifest.files[0], byteLength: 64 * 1024 * 1024 + 1 }] },
    { ...manifest, files: [{ ...manifest.files[0], sha256: "invalid" }] },
    { ...manifest, files: Array.from({ length: 4097 }, () => manifest.files[0]) },
  ]) expect(() => captureContextSource(fs, root, changed)).toThrow()
  expect(() => createContextSourceManifest(intended({ "readme.md": "no entry" }))).toThrow("tend.context.ts")
})

test("manifest path metadata cannot amplify a tiny content payload without bound", () => {
  expect(() => createContextSourceManifest(intended({ "tend.context.ts": "", [Array(33).fill("a").join("/")]: "" }))).toThrow("path metadata")
  const files = [
    ...intended({ "tend.context.ts": "" }),
    ...Array.from({ length: 4095 }, (_, index) => ({ path: `file${index}-${"x".repeat(80)}`, bytes: Buffer.alloc(0) })),
  ]
  expect(() => createContextSourceManifest(files)).toThrow("path metadata")
})

test("serialized captures reject malformed encoding, file sets and byte identities", () => {
  const { fs, path, root } = world()
  writeFileSync(join(path, "tend.context.ts"), "a")
  writeFileSync(join(path, "lib.ts"), "b")
  const captured = captureContextSource(fs, root, createContextSourceManifest(intended({ "tend.context.ts": "a", "lib.ts": "b" })))
  const change = (edit: (value: { manifest: { version: number; files: { path: string; byteLength: number; sha256: string }[] }; files: { path: string; contents: string }[]; sourceDigest: string }) => void) => {
    const raw = JSON.parse(JSON.stringify(captured))
    edit(raw)
    expect(() => decodeCapturedContextSource(raw)).toThrow()
  }
  change(value => { value.files[1]!.contents = "YR==" }) // same decoded byte, noncanonical padding bits
  change(value => { value.files[1]!.contents = "!!!!" })
  change(value => { value.files.pop() })
  change(value => { value.files.push({ path: "extra.ts", contents: "" }) })
  change(value => { value.files[1]!.path = value.files[0]!.path })
  change(value => { value.files[1]!.path = "missing.ts" })
  change(value => { value.manifest.files[1]!.byteLength = 2 })
  change(value => { value.manifest.files[1]!.sha256 = "0".repeat(64) })
  change(value => { value.sourceDigest = "0".repeat(64) })
  expect(decodeCapturedContextSource(JSON.parse(JSON.stringify(captured)))).toEqual(captured)
})
