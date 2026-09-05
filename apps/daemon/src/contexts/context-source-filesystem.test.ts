import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, lstatSync, renameSync, symlinkSync, rmSync, rmdirSync, realpathSync, readdirSync, fstatSync, writeSync, fsyncSync, closeSync } from "node:fs"
import { dlopen } from "bun:ffi"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openContextSourceFilesystem, SourceTreeCreationError, SourceTreeMoveError, SourceTreeReleaseError, type ContextSourceFilesystem, type RecordedSourceTree } from "./context-source-filesystem"
import { createContextSourceManifest } from "./context-source-snapshot"
import { digestEncodedContextTransferFiles } from "./context-transfer"

const owners: ContextSourceFilesystem[] = []
const roots: string[] = []
const world = () => {
  const path = mkdtempSync(join(realpathSync(tmpdir()), "tend-source-fs-"))
  roots.push(path)
  const fs = openContextSourceFilesystem()
  owners.push(fs)
  return { fs, path, root: fs.openRoot(path) }
}
afterEach(() => {
  for (const owner of owners.splice(0)) owner.close()
  for (const path of roots.splice(0)) rmSync(path, { recursive: true })
})

const captured = (input: Record<string, string> = { "tend.context.ts": "controller", "lib/value.ts": "value" }) => {
  const raw = Object.entries(input).map(([path, contents]) => ({ path, bytes: Buffer.from(contents) }))
  const files = raw.map(file => ({ path: file.path, contents: file.bytes.toString("base64") }))
  return { manifest: createContextSourceManifest(raw), files, sourceDigest: digestEncodedContextTransferFiles(files) }
}

test("exclusive staged creation, complete inspection and cleanup stay anchored after ancestor replacement", () => {
  const { fs, path, root } = world()
  mkdirSync(join(path, "parent"))
  const parent = fs.openDirectory(root, "parent"), before = fs.identity(parent)
  renameSync(join(path, "parent"), join(path, "saved"))
  mkdirSync(join(path, "parent"))
  writeFileSync(join(path, "parent", "competitor"), "keep")
  const source = captured(), tree = fs.createTree(parent, "stage", source)
  const staged = fs.openDirectory(parent, "stage")
  const inspected = fs.inspectTree(staged)
  expect(lstatSync(join(path, "saved", "stage", "tend.context.ts")).mode & 0o777).toBe(0o600)
  expect(lstatSync(join(path, "saved", "stage")).mode & 0o777).toBe(0o700)
  expect(inspected.source.sourceDigest).toBe(source.sourceDigest)
  expect(inspected.directories).toEqual(["lib"])
  expect(fs.identity(parent)).toEqual(before)
  fs.sync(staged)
  fs.removeOwnedTree(tree)
  expect(readdirSync(join(path, "saved"))).toEqual([])
  expect(readFileSync(join(path, "parent", "competitor"), "utf8")).toBe("keep")
})

test("occupied names and symlink creation targets never acquire tree custody", () => {
  const { fs, path, root } = world()
  mkdirSync(join(path, "occupied")); symlinkSync("missing", join(path, "link"))
  for (const name of ["occupied", "link"]) expect(() => fs.createTree(root, name, captured())).toThrow("already exists")
  expect(readdirSync(path)).toEqual(["link", "occupied"])
  expect(() => fs.removeOwnedTree({ name: "occupied" })).toThrow("not owned")
})

test("inspection includes extra files and refuses links, special files and bounds", () => {
  const { fs, path, root } = world()
  const source = captured(), tree = fs.createTree(root, "stage", source), staged = fs.openDirectory(root, "stage")
  writeFileSync(join(path, "stage", "extra"), "extra")
  expect(fs.inspectTree(staged).source.sourceDigest).not.toBe(source.sourceDigest)
  expect(() => fs.removeOwnedTree(tree)).toThrow("changed")
  rmSync(join(path, "stage", "extra"))
  symlinkSync("missing", join(path, "stage", "link"))
  expect(() => fs.inspectTree(staged)).toThrow()
  rmSync(join(path, "stage", "link"))
  const fifo = Bun.spawnSync({ cmd: ["mkfifo", join(path, "stage", "pipe")] })
  expect(fifo.exitCode).toBe(0)
  expect(() => fs.inspectTree(staged)).toThrow("special file")
  rmSync(join(path, "stage", "pipe"))
  for (let index = 0; index < 4096; index++) writeFileSync(join(path, "stage", `extra-${index}`), "")
  expect(() => fs.inspectTree(staged)).toThrow("file or byte limit")
  for (let index = 0; index < 4096; index++) rmSync(join(path, "stage", `extra-${index}`))
  fs.removeOwnedTree(tree)
})

test("cleanup refuses changed content and a competing canonical directory", () => {
  const { fs, path, root } = world()
  const tree = fs.createTree(root, "stage", captured())
  writeFileSync(join(path, "stage", "lib/value.ts"), "edited")
  expect(() => fs.removeOwnedTree(tree)).toThrow("changed")
  writeFileSync(join(path, "stage", "lib/value.ts"), "value")
  renameSync(join(path, "stage"), join(path, "saved")); mkdirSync(join(path, "stage"))
  expect(() => fs.removeOwnedTree(tree)).toThrow("replaced")
  expect(readFileSync(join(path, "saved", "tend.context.ts"), "utf8")).toBe("controller")
  rmdirSync(join(path, "stage")); renameSync(join(path, "saved"), join(path, "stage"))
  fs.removeOwnedTree(tree)
})

test("partial write and fsync failure clean staged custody while preserving the primary error", () => {
  const { path } = world()
  const primary = new Error("injected write")
  const writer = openContextSourceFilesystem({ write: (fd, bytes) => { writeSync(fd, bytes, 0, 1, 0); throw primary } })
  owners.push(writer)
  expect(() => writer.createTree(writer.openRoot(path), "write-failure", captured())).toThrow(primary)
  let first = true
  const syncing = openContextSourceFilesystem({ sync: fd => { if (first) { first = false; throw new Error("injected fsync") } fsyncSync(fd) } })
  owners.push(syncing)
  expect(() => syncing.createTree(syncing.openRoot(path), "sync-failure", captured())).toThrow("injected fsync")
  expect(readdirSync(path)).toEqual([])
})

test("cleanup failure retains explicit custody and can finish its pending directory barrier", () => {
  const { path } = world()
  let broken = true
  const fs = openContextSourceFilesystem({ sync: fd => { if (broken) throw new Error("injected fsync"); fsyncSync(fd) } }); owners.push(fs)
  let failure: SourceTreeCreationError | undefined
  try { fs.createTree(fs.openRoot(path), "stage", captured()) } catch (error) { if (!(error instanceof SourceTreeCreationError)) throw error; failure = error }
  expect(failure?.cause).toBeInstanceOf(Error)
  expect(failure?.cleanupFailure).toBeInstanceOf(Error)
  expect(readdirSync(path)).toEqual([])
  broken = false
  fs.removeOwnedTree(failure!.tree)
})

test("complete directory-prefix metadata refuses before creating an uninspectable tree", () => {
  const { fs, path, root } = world()
  const files: Record<string, string> = { "tend.context.ts": "source" }
  for (let index = 0; index < 5; index++) files[[`branch${index}`, ...Array.from({ length: 30 }, () => "a".repeat(125)), "leaf.ts"].join("/")] = "x"
  expect(() => fs.createTree(root, "stage", captured(files))).toThrow("path limit")
  expect(readdirSync(path)).toEqual([])
})

test("owner shutdown cleans its remaining staged tree and closes custody", () => {
  const { fs, path, root } = world()
  fs.createTree(root, "stage", captured())
  fs.close()
  expect(readdirSync(path)).toEqual([])
})

test("exact recorded custody is frozen, released, and adopted through an anchored parent", () => {
  const { fs, path, root } = world()
  mkdirSync(join(path, "parent"))
  const parent = fs.openDirectory(root, "parent"), tree = fs.createTree(parent, "stage", captured())
  const record = fs.describeOwnedTree(tree)
  expect(Object.isFrozen(record.source.files)).toBe(true)
  // This test's retained record stands in for a journal acknowledgement.
  fs.releaseOwnedTree(tree, record)
  fs.close()
  const next = openContextSourceFilesystem(); owners.push(next)
  const nextParent = next.openRoot(join(path, "parent"))
  renameSync(join(path, "parent"), join(path, "saved")); mkdirSync(join(path, "parent"))
  const adopted = next.adoptTree(nextParent, JSON.parse(JSON.stringify(record)))
  expect(next.describeOwnedTree(adopted)).toEqual(record)
  next.removeOwnedTree(adopted)
  expect(readdirSync(join(path, "saved"))).toEqual([])
  expect(readdirSync(join(path, "parent"))).toEqual([])
})

test("adoption refuses unknown identity, changed complete inventory and wrong parents without FD leaks", () => {
  const { fs, path, root } = world()
  const tree = fs.createTree(root, "stage", captured()), record = fs.describeOwnedTree(tree)
  fs.releaseOwnedTree(tree, record)
  const before = readdirSync("/dev/fd").length
  expect(() => fs.adoptTree(root, { ...record, treeIdentity: undefined } as unknown as RecordedSourceTree)).toThrow("invalid")
  expect(() => fs.adoptTree(root, { ...record, treeIdentity: { ...record.treeIdentity, inode: "0" } })).toThrow("replaced")
  expect(() => fs.adoptTree(root, { ...record, parentIdentity: { ...record.parentIdentity, inode: "0" } })).toThrow("parent")
  mkdirSync(join(path, "stage", "extra"))
  expect(() => fs.adoptTree(root, record)).toThrow("changed")
  rmdirSync(join(path, "stage", "extra"))
  writeFileSync(join(path, "stage", "lib/value.ts"), "edit")
  expect(() => fs.adoptTree(root, record)).toThrow("changed")
  writeFileSync(join(path, "stage", "lib/value.ts"), "value")
  symlinkSync("missing", join(path, "stage", "link"))
  expect(() => fs.adoptTree(root, record)).toThrow()
  rmSync(join(path, "stage", "link"))
  expect(readdirSync("/dev/fd").length).toBe(before)
  const adopted = fs.adoptTree(root, record)
  expect(() => fs.adoptTree(root, record)).toThrow("already has custody")
  fs.removeOwnedTree(adopted)
})

test("tracked movement preserves occupied destinations and updates cleanup to the actual location", () => {
  const { fs, path, root } = world()
  const tree = fs.createTree(root, "stage", captured()), before = fs.describeOwnedTree(tree)
  mkdirSync(join(path, "occupied"))
  expect(() => fs.moveOwnedTree(tree, root, "occupied")).toThrow("already exists")
  expect(fs.describeOwnedTree(tree)).toEqual(before)
  mkdirSync(join(path, "destination"))
  const destination = fs.openDirectory(root, "destination")
  const moved = fs.moveOwnedTree(tree, destination, "current")
  expect(tree.name).toBe("current")
  expect(moved.treeIdentity).toEqual(before.treeIdentity)
  expect(moved.parentIdentity).toEqual(fs.identity(destination))
  fs.removeOwnedTree(tree)
  expect(readdirSync(join(path, "destination"))).toEqual([])
  expect(readdirSync(path)).toEqual(["destination", "occupied"])
})

test("post-move directory sync failure retains the moved tree's cleanup location", () => {
  const { path } = world()
  let broken = false
  const fs = openContextSourceFilesystem({ sync: fd => { if (broken) throw new Error("move fsync"); fsyncSync(fd) } }); owners.push(fs)
  const root = fs.openRoot(path), tree = fs.createTree(root, "stage", captured())
  broken = true
  let error: SourceTreeMoveError | undefined
  try { fs.moveOwnedTree(tree, root, "current") } catch (cause) { if (!(cause instanceof SourceTreeMoveError)) throw cause; error = cause }
  expect(error?.outcome).toBe("moved")
  expect(tree.name).toBe("current")
  expect(fs.describeOwnedTree(tree).name).toBe("current")
  broken = false
  fs.removeOwnedTree(tree)
  expect(readdirSync(path)).toEqual([])
})

test("source substitution during rename leaves ambiguous custody and never cleans the competitor", () => {
  const { path } = world()
  const fs = openContextSourceFilesystem({ beforeMove: () => {
    renameSync(join(path, "stage"), join(path, "original"))
    mkdirSync(join(path, "stage")); writeFileSync(join(path, "stage", "competitor"), "keep")
  } }); owners.push(fs)
  const root = fs.openRoot(path), tree = fs.createTree(root, "stage", captured())
  let error: SourceTreeMoveError | undefined
  try { fs.moveOwnedTree(tree, root, "current") } catch (cause) { if (!(cause instanceof SourceTreeMoveError)) throw cause; error = cause }
  expect(error?.outcome).toBe("ambiguous")
  expect(error?.intent.source.name).toBe("stage")
  expect(error?.intent.destination.name).toBe("current")
  expect(() => fs.removeOwnedTree(tree)).toThrow("unavailable")
  expect(() => fs.close()).toThrow("cleanup failed")
  expect(readFileSync(join(path, "original", "tend.context.ts"), "utf8")).toBe("controller")
  expect(readFileSync(join(path, "current", "competitor"), "utf8")).toBe("keep")
})

test("journal acknowledgement followed by a release failure cannot restore automatic cleanup", () => {
  const { fs, path, root } = world()
  const tree = fs.createTree(root, "stage", captured()), record = fs.describeOwnedTree(tree)
  // An internal caller error after its acknowledgement must preserve source.
  let failure: SourceTreeReleaseError | undefined
  try { fs.releaseOwnedTree(tree, { ...record, name: "wrong" }) } catch (error) { if (!(error instanceof SourceTreeReleaseError)) throw error; failure = error }
  expect(failure?.cleanupDisposition).toBe("disarmed")
  expect(failure?.record).toEqual(record)
  expect(() => fs.removeOwnedTree(tree)).toThrow("unavailable")
  fs.close()
  expect(readFileSync(join(path, "stage", "tend.context.ts"), "utf8")).toBe("controller")
})

test("release close failure reports disarmed custody, closes both descriptors and preserves source", () => {
  const { path } = world()
  const before = readdirSync("/dev/fd").length
  let closes = 0
  const primary = new Error("injected close")
  const fs = openContextSourceFilesystem({ closeReleased: fd => { closeSync(fd); if (++closes === 1) throw primary } }); owners.push(fs)
  const root = fs.openRoot(path), tree = fs.createTree(root, "stage", captured()), record = fs.describeOwnedTree(tree)
  let failure: SourceTreeReleaseError | undefined
  try { fs.releaseOwnedTree(tree, record) } catch (error) { if (!(error instanceof SourceTreeReleaseError)) throw error; failure = error }
  expect(failure?.cleanupDisposition).toBe("disarmed")
  expect(failure?.record).toEqual(record)
  expect(failure?.cause).toBe(primary)
  expect(closes).toBe(2)
  fs.close()
  expect(readdirSync("/dev/fd").length).toBe(before)
  expect(readFileSync(join(path, "stage", "tend.context.ts"), "utf8")).toBe("controller")
})

test("a reserved-name occupant without recorded identity cannot be adopted", () => {
  const { fs, path, root } = world()
  mkdirSync(join(path, "uncertain")); writeFileSync(join(path, "uncertain", "tend.context.ts"), "unknown")
  const incomplete = { name: "uncertain", parentIdentity: fs.identity(root), source: captured({ "tend.context.ts": "unknown" }), directories: [] }
  expect(() => fs.adoptTree(root, incomplete as unknown as RecordedSourceTree)).toThrow("invalid")
  fs.close()
  expect(readFileSync(join(path, "uncertain", "tend.context.ts"), "utf8")).toBe("unknown")
})

test("no-replace preserves an existing empty directory and dangling symlink", () => {
  const { fs, path, root } = world()
  mkdirSync(join(path, "next"))
  writeFileSync(join(path, "next", "source.ts"), "next")
  mkdirSync(join(path, "occupied"))
  symlinkSync("missing", join(path, "link"))
  const inode = lstatSync(join(path, "occupied")).ino
  for (const name of ["occupied", "link"]) {
    expect(() => fs.renameAbsent(root, "next", root, name)).toThrow("already exists")
  }
  expect(lstatSync(join(path, "occupied")).ino).toBe(inode)
  expect(lstatSync(join(path, "link")).isSymbolicLink()).toBe(true)
  expect(readFileSync(join(path, "next", "source.ts"), "utf8")).toBe("next")
})

test("a competing destination blocks both promotion and rollback without losing any tree", () => {
  const { fs, path, root } = world()
  for (const name of ["current", "next"]) {
    mkdirSync(join(path, name)); writeFileSync(join(path, name, "source.ts"), name)
  }
  fs.renameAbsent(root, "current", root, "previous")
  mkdirSync(join(path, "current")); writeFileSync(join(path, "current", "source.ts"), "editor")
  expect(() => fs.renameAbsent(root, "next", root, "current")).toThrow("already exists")
  expect(() => fs.renameAbsent(root, "previous", root, "current")).toThrow("already exists")
  expect(readFileSync(join(path, "previous", "source.ts"), "utf8")).toBe("current")
  expect(readFileSync(join(path, "next", "source.ts"), "utf8")).toBe("next")
  expect(readFileSync(join(path, "current", "source.ts"), "utf8")).toBe("editor")
})

test("directory descriptors remain anchored when their original pathname is replaced", () => {
  const { fs, path, root } = world()
  mkdirSync(join(path, "source")); writeFileSync(join(path, "source", "x"), "original")
  const source = fs.openDirectory(root, "source")
  renameSync(join(path, "source"), join(path, "saved"))
  mkdirSync(join(path, "source")); writeFileSync(join(path, "source", "x"), "substitute")
  expect(Buffer.from(fs.readFile(source, "x", 8)).toString()).toBe("original")
  fs.renameAbsent(source, "x", root, "moved")
  expect(readFileSync(join(path, "moved"), "utf8")).toBe("original")
  expect(readFileSync(join(path, "source", "x"), "utf8")).toBe("substitute")
})

test("symlinks in roots, intermediate components and leaves are refused", () => {
  const { fs, path, root } = world()
  mkdirSync(join(path, "actual")); writeFileSync(join(path, "actual", "x"), "secret")
  symlinkSync("actual", join(path, "alias"))
  symlinkSync("actual/x", join(path, "leaf"))
  expect(() => fs.openRoot(join(path, "alias"))).toThrow()
  expect(() => fs.openRoot(join(path, "alias", "nested"))).toThrow()
  expect(() => fs.readFile(root, "alias/x", 6)).toThrow()
  expect(() => fs.readFile(root, "leaf", 6)).toThrow()
  expect(() => fs.readFile(root, "actual", 6)).toThrow()
})

test("closed and foreign directory handles cannot be reused", () => {
  const { fs, path, root } = world()
  writeFileSync(join(path, "x"), "x")
  const second = openContextSourceFilesystem(); owners.push(second)
  expect(() => second.readFile(root, "x", 1)).toThrow("not owned")
  root.close()
  expect(() => fs.readFile(root, "x", 1)).toThrow("closed")
  const another = fs.openRoot(path)
  fs.close(); fs.close()
  expect(() => fs.readFile(another, "x", 1)).toThrow("closed")
  expect(() => fs.openRoot(path)).toThrow("closed")
  another.close()
})

test("retained source directory capabilities are atomically close-on-exec", () => {
  const { fs, path, root } = world()
  mkdirSync(join(path, "child"))
  fs.openDirectory(root, "child")
  const identities = [lstatSync(path), lstatSync(join(path, "child"))]
  const library = dlopen(process.platform === "darwin" ? "/usr/lib/libSystem.B.dylib" : "libc.so.6", {
    fcntl: { args: ["i32", "i32"], returns: "i32" },
  })
  try {
    const descriptors = readdirSync("/dev/fd").map(Number).filter(fd => {
      try {
        const stat = fstatSync(fd)
        return identities.some(identity => identity.dev === stat.dev && identity.ino === stat.ino)
      } catch { return false }
    })
    expect(descriptors).toHaveLength(2)
    for (const fd of descriptors) expect(library.symbols.fcntl(fd, 1) & 1).toBe(1)
  } finally { library.close() }
})
