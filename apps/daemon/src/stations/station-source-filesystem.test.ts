import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, lstatSync, renameSync, symlinkSync, rmSync, rmdirSync, realpathSync, readdirSync, fstatSync, writeSync, fsyncSync, closeSync } from "node:fs"
import { dlopen, toArrayBuffer } from "bun:ffi"
import { tmpdir, constants as systemConstants } from "node:os"
import { join } from "node:path"
import { CarriedTreeChangedError, openStationSourceFilesystem, SourceTreeCreationError, SourceTreeMoveError, SourceTreeReleaseError, type StationSourceFilesystem, type RecordedSourceTree, type SourceTreeExchangeIntent } from "./station-source-filesystem"
import { createStationSourceManifest } from "./station-source-snapshot"
import { digestEncodedStationTransferFiles } from "./station-transfer"

const owners: StationSourceFilesystem[] = []
const roots: string[] = []
const world = (io?: Parameters<typeof openStationSourceFilesystem>[0]) => {
  const path = mkdtempSync(join(realpathSync(tmpdir()), "tend-source-fs-"))
  roots.push(path)
  const fs = openStationSourceFilesystem(io)
  owners.push(fs)
  return { fs, path, root: fs.openRoot(path) }
}
afterEach(() => {
  for (const owner of owners.splice(0)) owner.close()
  for (const path of roots.splice(0)) rmSync(path, { recursive: true })
})

const captured = (input: Record<string, string> = { "tend.station.ts": "controller", "lib/value.ts": "value" }) => {
  const raw = Object.entries(input).map(([path, contents]) => ({ path, bytes: Buffer.from(contents) }))
  const files = raw.map(file => ({ path: file.path, contents: file.bytes.toString("base64") }))
  return { manifest: createStationSourceManifest(raw), files, sourceDigest: digestEncodedStationTransferFiles(files) }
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
  expect(lstatSync(join(path, "saved", "stage", "tend.station.ts")).mode & 0o777).toBe(0o600)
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
  expect(readdirSync(path).sort()).toEqual(["link", "occupied"])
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
  expect(readFileSync(join(path, "saved", "tend.station.ts"), "utf8")).toBe("controller")
  rmdirSync(join(path, "stage")); renameSync(join(path, "saved"), join(path, "stage"))
  fs.removeOwnedTree(tree)
})

test("partial write and fsync failure clean staged custody while preserving the primary error", () => {
  const { path } = world()
  const primary = new Error("injected write")
  const writer = openStationSourceFilesystem({ write: (fd, bytes) => { writeSync(fd, bytes, 0, 1, 0); throw primary } })
  owners.push(writer)
  expect(() => writer.createTree(writer.openRoot(path), "write-failure", captured())).toThrow(primary)
  let first = true
  const syncing = openStationSourceFilesystem({ sync: fd => { if (first) { first = false; throw new Error("injected fsync") } fsyncSync(fd) } })
  owners.push(syncing)
  expect(() => syncing.createTree(syncing.openRoot(path), "sync-failure", captured())).toThrow("injected fsync")
  expect(readdirSync(path)).toEqual([])
})

test("cleanup failure retains explicit custody and can finish its pending directory barrier", () => {
  const { path } = world()
  let broken = true
  const fs = openStationSourceFilesystem({ sync: fd => { if (broken) throw new Error("injected fsync"); fsyncSync(fd) } }); owners.push(fs)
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
  const files: Record<string, string> = { "tend.station.ts": "source" }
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
  fs.releaseOwnedTree(tree, record)
  fs.close()
  const next = openStationSourceFilesystem(); owners.push(next)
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
  expect(readdirSync(path).sort()).toEqual(["destination", "occupied"])
})

test("post-move directory sync failure retains the moved tree's cleanup location", () => {
  const { path } = world()
  let broken = false
  const fs = openStationSourceFilesystem({ sync: fd => { if (broken) throw new Error("move fsync"); fsyncSync(fd) } }); owners.push(fs)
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
  const fs = openStationSourceFilesystem({ beforeMove: () => {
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
  expect(readFileSync(join(path, "original", "tend.station.ts"), "utf8")).toBe("controller")
  expect(readFileSync(join(path, "current", "competitor"), "utf8")).toBe("keep")
})

test("journal acknowledgement followed by a release failure cannot restore automatic cleanup", () => {
  const { fs, path, root } = world()
  const tree = fs.createTree(root, "stage", captured()), record = fs.describeOwnedTree(tree)
  let failure: SourceTreeReleaseError | undefined
  try { fs.releaseOwnedTree(tree, { ...record, name: "wrong" }) } catch (error) { if (!(error instanceof SourceTreeReleaseError)) throw error; failure = error }
  expect(failure?.cleanupDisposition).toBe("disarmed")
  expect(failure?.record).toEqual(record)
  expect(() => fs.removeOwnedTree(tree)).toThrow("unavailable")
  fs.close()
  expect(readFileSync(join(path, "stage", "tend.station.ts"), "utf8")).toBe("controller")
})

test("release close failure reports disarmed custody, closes both descriptors and preserves source", () => {
  const { path } = world()
  const before = readdirSync("/dev/fd").length
  let closes = 0
  const primary = new Error("injected close")
  const fs = openStationSourceFilesystem({ closeReleased: fd => { closeSync(fd); if (++closes === 1) throw primary } }); owners.push(fs)
  const root = fs.openRoot(path), tree = fs.createTree(root, "stage", captured()), record = fs.describeOwnedTree(tree)
  let failure: SourceTreeReleaseError | undefined
  try { fs.releaseOwnedTree(tree, record) } catch (error) { if (!(error instanceof SourceTreeReleaseError)) throw error; failure = error }
  expect(failure?.cleanupDisposition).toBe("disarmed")
  expect(failure?.record).toEqual(record)
  expect(failure?.cause).toBe(primary)
  expect(closes).toBe(2)
  fs.close()
  expect(readdirSync("/dev/fd").length).toBe(before)
  expect(readFileSync(join(path, "stage", "tend.station.ts"), "utf8")).toBe("controller")
})

test("a reserved-name occupant without recorded identity cannot be adopted", () => {
  const { fs, path, root } = world()
  mkdirSync(join(path, "uncertain")); writeFileSync(join(path, "uncertain", "tend.station.ts"), "unknown")
  const incomplete = { name: "uncertain", parentIdentity: fs.identity(root), source: captured({ "tend.station.ts": "unknown" }), directories: [] }
  expect(() => fs.adoptTree(root, incomplete as unknown as RecordedSourceTree)).toThrow("invalid")
  fs.close()
  expect(readFileSync(join(path, "uncertain", "tend.station.ts"), "utf8")).toBe("unknown")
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
  const second = openStationSourceFilesystem(); owners.push(second)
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


const exchangePair = (io?: Parameters<typeof openStationSourceFilesystem>[0]) => {
  const setup = world(io)
  mkdirSync(join(setup.path, "private")); mkdirSync(join(setup.path, "canonical"))
  const privateRoot = setup.fs.openDirectory(setup.root, "private"), canonicalRoot = setup.fs.openDirectory(setup.root, "canonical")
  const left = setup.fs.createTree(privateRoot, "ready", captured({ "tend.station.ts": "new", "lib/value.ts": "new value" }))
  const right = setup.fs.createTree(canonicalRoot, "station", captured({ "tend.station.ts": "old", "lib/value.ts": "old value" }))
  const intent = { left: setup.fs.describeOwnedTree(left), right: setup.fs.describeOwnedTree(right) }
  const attempt = (): unknown => {
    try { setup.fs.exchangeOwnedTrees(left, right) } catch (error) { return error }
    throw new Error("The exchange unexpectedly succeeded.")
  }
  return { ...setup, left, right, privateRoot, canonicalRoot, intent, attempt }
}
const exchanged = (intent: SourceTreeExchangeIntent): SourceTreeExchangeIntent => ({
  left: { ...intent.left, parentIdentity: intent.right.parentIdentity, name: intent.right.name },
  right: { ...intent.right, parentIdentity: intent.left.parentIdentity, name: intent.left.name },
})

test("atomic exchange keeps both generations and transfers each tree's exact custody", () => {
  const { fs, path, left, right, intent } = exchangePair()
  expect(intent.left.parentIdentity.device).toBe(intent.right.parentIdentity.device)
  const result = fs.exchangeOwnedTrees(left, right)
  expect(result).toEqual(exchanged(intent))
  expect(fs.describeOwnedTree(left)).toEqual(result.left)
  expect(fs.describeOwnedTree(right)).toEqual(result.right)
  expect(readFileSync(join(path, "canonical/station/tend.station.ts"), "utf8")).toBe("new")
  expect(readFileSync(join(path, "private/ready/tend.station.ts"), "utf8")).toBe("old")
  fs.removeOwnedTree(right)
  expect(readFileSync(join(path, "canonical/station/tend.station.ts"), "utf8")).toBe("new")
})

test("atomic exchange also supports distinct entries in one anchored parent", () => {
  const { fs, path, root } = world()
  const left = fs.createTree(root, "left", captured({ "tend.station.ts": "left" })), right = fs.createTree(root, "right", captured({ "tend.station.ts": "right" }))
  expect(() => fs.exchangeOwnedTrees(left, left)).toThrow("distinct")
  const result = fs.exchangeOwnedTrees(left, right)
  expect(result.left.name).toBe("right")
  expect(readFileSync(join(path, "left/tend.station.ts"), "utf8")).toBe("right")
})

for (const side of ["left", "right"] as const) test(`exchange refuses changed ${side} contents before touching either name`, () => {
  const setup = exchangePair()
  const target = side === "left" ? "private/ready" : "canonical/station"
  writeFileSync(join(setup.path, target, "tend.station.ts"), "competitor")
  expect(setup.attempt()).toMatchObject({ intent: setup.intent, outcome: "unchanged", cleanupDisposition: "disarmed" })
  expect(() => setup.fs.close()).toThrow("cleanup failed")
  expect(readFileSync(join(setup.path, target, "tend.station.ts"), "utf8")).toBe("competitor")
  expect(readFileSync(join(setup.path, side === "left" ? "canonical/station" : "private/ready", "tend.station.ts"), "utf8")).toBe(side === "left" ? "old" : "new")
})

for (const phase of ["before", "after", "first-sync", "second-sync"] as const) test(`interrupted ${phase} exchange retains both trees for explicit recovery`, () => {
  let enabled = false, barriers = 0
  const primary = new Error(`exchange ${phase}`)
  const setup = exchangePair({
    beforeExchange() { if (enabled && phase === "before") throw primary },
    afterExchange() { if (enabled && phase === "after") throw primary },
    sync(fd) { if (enabled && (++barriers === (phase === "first-sync" ? 1 : phase === "second-sync" ? 2 : -1))) throw primary; fsyncSync(fd) },
  })
  enabled = true
  expect(setup.attempt()).toMatchObject({ cause: primary, intent: setup.intent, outcome: phase === "before" ? "unchanged" : phase === "after" ? "ambiguous" : "exchanged" })
  expect(() => setup.fs.removeOwnedTree(setup.left)).toThrow()
  expect(() => setup.fs.removeOwnedTree(setup.right)).toThrow()
  expect(() => setup.fs.close()).toThrow("cleanup failed")
  const recovery = openStationSourceFilesystem(); owners.push(recovery)
  const { left: leftRecord, right: rightRecord } = phase === "before" ? setup.intent : exchanged(setup.intent)
  const leftParent = recovery.openRoot(join(setup.path, phase === "before" ? "private" : "canonical"))
  const rightParent = recovery.openRoot(join(setup.path, phase === "before" ? "canonical" : "private"))
  recovery.sync(leftParent); recovery.sync(rightParent)
  expect(recovery.describeOwnedTree(recovery.adoptTree(leftParent, leftRecord))).toEqual(leftRecord)
  expect(recovery.describeOwnedTree(recovery.adoptTree(rightParent, rightRecord))).toEqual(rightRecord)
})


for (const phase of ["before", "after"] as const) for (const side of ["left", "right"] as const) test(`${phase}-exchange ${side} inode substitution preserves every tree and fences both handles`, () => {
  let inject = () => {}
  const setup = exchangePair({ beforeExchange: () => { if (phase === "before") inject() }, afterExchange: () => { if (phase === "after") inject() } })
  const selected = side === "left" ? "private/ready" : "canonical/station"
  inject = () => {
    renameSync(join(setup.path, selected), join(setup.path, "saved"))
    mkdirSync(join(setup.path, selected))
    writeFileSync(join(setup.path, selected, "tend.station.ts"), "competitor")
  }
  expect(setup.attempt()).toMatchObject({ intent: setup.intent, outcome: "ambiguous", cleanupDisposition: "disarmed" })
  expect(() => setup.fs.removeOwnedTree(setup.left)).toThrow()
  expect(() => setup.fs.removeOwnedTree(setup.right)).toThrow()
  expect(() => setup.fs.close()).toThrow("cleanup failed")
  const all = ["private/ready", "canonical/station", "saved"].map(location => readFileSync(join(setup.path, location, "tend.station.ts"), "utf8")).sort()
  expect(all).toEqual(["competitor", "new", "old"])
})

for (const phase of ["before", "after", "sync"] as const) test(`an in-place edit during ${phase} exchange cannot acquire cleanup rights`, () => {
  let inject = () => {}, barriers = 0
  const setup = exchangePair({
    beforeExchange: () => { if (phase === "before") inject() }, afterExchange: () => { if (phase === "after") inject() },
    sync(fd) { fsyncSync(fd); if (phase === "sync" && ++barriers === 1) inject() },
  })
  barriers = 0
  inject = () => writeFileSync(join(setup.path, phase === "before" ? "private/ready" : "canonical/station", "lib/value.ts"), "concurrent edit")
  expect(setup.attempt()).toMatchObject({ outcome: "ambiguous", cleanupDisposition: "disarmed" })
  expect(() => setup.fs.close()).toThrow("cleanup failed")
  expect(readFileSync(join(setup.path, "canonical/station/lib/value.ts"), "utf8")).toBe("concurrent edit")
  expect(readFileSync(join(setup.path, "private/ready/lib/value.ts"), "utf8")).toBe("old value")
})

test("exchange holds parent descriptors when an ancestor path is replaced", () => {
  let inject = () => {}
  const setup = exchangePair({ beforeExchange: () => inject() })
  inject = () => {
    renameSync(join(setup.path, "canonical"), join(setup.path, "saved-parent"))
    mkdirSync(join(setup.path, "canonical")); writeFileSync(join(setup.path, "canonical/competitor"), "keep")
  }
  const receipt = setup.fs.exchangeOwnedTrees(setup.left, setup.right)
  expect(receipt.left.parentIdentity).toEqual(setup.intent.right.parentIdentity)
  expect(readFileSync(join(setup.path, "saved-parent/station/tend.station.ts"), "utf8")).toBe("new")
  setup.fs.close()
  expect(readFileSync(join(setup.path, "canonical/competitor"), "utf8")).toBe("keep")
})

test("exchange attempts both parent barriers and retains their stable failure order", () => {
  let enabled = false
  const failures = [new Error("first parent sync"), new Error("second parent sync")], synced: string[] = []
  const setup = exchangePair({ sync(fd) { if (!enabled) return fsyncSync(fd); synced.push(fstatSync(fd).ino.toString()); throw failures[synced.length - 1] } })
  enabled = true
  const failure = setup.attempt()
  expect(synced).toEqual([setup.intent.left.parentIdentity.inode, setup.intent.right.parentIdentity.inode])
  expect(failure).toMatchObject({ outcome: "exchanged", cause: { errors: failures } })
  expect(() => setup.fs.close()).toThrow("cleanup failed")
})

test("a separate reader never observes a missing canonical entry during repeated exchanges", async () => {
  const setup = exchangePair()
  const paths = [join(setup.path, "private/ready"), join(setup.path, "canonical/station"), join(setup.path, "stop")]
  const observer = Bun.spawn({ cmd: [process.execPath, "-e", String.raw`
    const {lstatSync, existsSync} = require("node:fs");
    const [left,right,stop] = process.argv.slice(-3);
    process.stdout.write("ready\n");
    let observations = 0;
    while (!existsSync(stop)) {
      if (!lstatSync(left).isDirectory() || !lstatSync(right).isDirectory()) throw new Error("entry disappeared");
      observations++;
    }
    process.stdout.write(JSON.stringify({observations}));
  `, ...paths], stdout: "pipe", stderr: "pipe" })
  const reader = observer.stdout.getReader(), decode = new TextDecoder()
  try {
    expect(decode.decode((await reader.read()).value)).toBe("ready\n")
    for (let index = 0; index < 100; index++) setup.fs.exchangeOwnedTrees(setup.left, setup.right)
    writeFileSync(paths[2]!, "stop")
    let report = ""
    for (;;) { const next = await reader.read(); if (next.done) break; report += decode.decode(next.value) }
    expect(await observer.exited).toBe(0)
    expect(await new Response(observer.stderr).text()).toBe("")
    expect(JSON.parse(report).observations).toBeGreaterThan(0)
  } finally {
    observer.kill("SIGKILL"); await observer.exited; reader.releaseLock()
  }
}, 8000)


test("a native exchange refusal never falls back to moving into the missing destination", () => {
  let inject = () => {}
  const setup = exchangePair({ beforeExchange: () => inject() })
  inject = () => renameSync(join(setup.path, "canonical/station"), join(setup.path, "saved"))
  expect(setup.attempt()).toMatchObject({ outcome: "ambiguous", cleanupDisposition: "disarmed" })
  expect(() => setup.fs.close()).toThrow("cleanup failed")
  expect(readdirSync(join(setup.path, "canonical"))).toEqual([])
  expect(readFileSync(join(setup.path, "private/ready/tend.station.ts"), "utf8")).toBe("new")
  expect(readFileSync(join(setup.path, "saved/tend.station.ts"), "utf8")).toBe("old")
})

for (const phase of ["before", "after", "first-sync", "second-sync"] as const) test(`a process exit at ${phase} exchange leaves exact evidence for a fresh owner`, async () => {
  const { path } = world()
  const child = Bun.spawn({ cmd: [process.execPath, "-e", `
    import {openStationSourceFilesystem} from ${JSON.stringify(new URL("./station-source-filesystem.ts", import.meta.url).pathname)};
    import {createStationSourceManifest} from ${JSON.stringify(new URL("./station-source-snapshot.ts", import.meta.url).pathname)};
    import {digestEncodedStationTransferFiles} from ${JSON.stringify(new URL("./station-transfer.ts", import.meta.url).pathname)};
    import {writeFileSync,fsyncSync} from "node:fs";
    const [directory,phase] = process.argv.slice(-2);
    let armed = false, barriers = 0;
    const fs = openStationSourceFilesystem({
      beforeExchange() { if(armed && phase === "before") process.exit(0) },
      afterExchange() { if(armed && phase === "after") process.exit(0) },
      sync(fd) { fsyncSync(fd); if(armed && ++barriers === (phase === "first-sync" ? 1 : phase === "second-sync" ? 2 : -1)) process.exit(0) },
    });
    const source = text => {
      const bytes = Buffer.from(text), files = [{path:"tend.station.ts",contents:bytes.toString("base64")}];
      return {manifest:createStationSourceManifest([{path:"tend.station.ts",bytes}]),files,sourceDigest:digestEncodedStationTransferFiles(files)};
    };
    const root = fs.openRoot(directory), left = fs.createTree(root,"left",source("left")), right = fs.createTree(root,"right",source("right"));
    writeFileSync(directory+"/intent",JSON.stringify({left:fs.describeOwnedTree(left),right:fs.describeOwnedTree(right)}));
    armed = true; fs.exchangeOwnedTrees(left,right); process.exit(2);
  `, path, phase], stdout: "pipe", stderr: "pipe" })
  try {
    expect(await child.exited).toBe(0)
    expect(await new Response(child.stderr).text()).toBe("")
    const intent = JSON.parse(readFileSync(join(path, "intent"), "utf8")) as SourceTreeExchangeIntent
    const recovery = openStationSourceFilesystem(); owners.push(recovery)
    const root = recovery.openRoot(path)
    const { left: leftRecord, right: rightRecord } = phase === "before" ? intent : exchanged(intent)
    recovery.sync(root)
    const left = recovery.adoptTree(root, leftRecord), right = recovery.adoptTree(root, rightRecord)
    expect(recovery.describeOwnedTree(left)).toEqual(leftRecord)
    expect(recovery.describeOwnedTree(right)).toEqual(rightRecord)
  } finally { child.kill("SIGKILL"); await child.exited }
})


for (const side of ["left", "right"] as const) test(`a ${side} root substitution before exchange preserves its peer during owner shutdown`, () => {
  const setup = exchangePair()
  const target = side === "left" ? "private/ready" : "canonical/station"
  renameSync(join(setup.path, target), join(setup.path, "saved"))
  mkdirSync(join(setup.path, target)); writeFileSync(join(setup.path, target, "tend.station.ts"), "competitor")
  expect(setup.attempt()).toMatchObject({ outcome: "unchanged", intent: setup.intent })
  expect(() => setup.fs.close()).toThrow("cleanup failed")
  expect(["private/ready", "canonical/station", "saved"].map(location => readFileSync(join(setup.path, location, "tend.station.ts"), "utf8")).sort()).toEqual(["competitor", "new", "old"])
})


test("exchange refuses an ancestor pair without entering the native operation", () => {
  let entered = false
  const { fs, path, root } = world({ beforeExchange() { entered = true } })
  const outer = fs.createTree(root, "outer", captured({ "tend.station.ts": "outer", "inner/tend.station.ts": "inner" }))
  const parent = fs.openDirectory(root, "outer"), directory = fs.openDirectory(parent, "inner")
  const inspected = fs.inspectTree(directory)
  const inner = fs.adoptTree(parent, { parentIdentity: fs.identity(parent), name: "inner", treeIdentity: inspected.identity, source: inspected.source, directories: inspected.directories })
  let failure: unknown
  try { fs.exchangeOwnedTrees(outer, inner) } catch (error) { failure = error }
  expect(failure).toMatchObject({ outcome: "unchanged", cause: { message: "Source exchange cannot exchange an ancestor with its descendant." } })
  expect(entered).toBe(false)
  expect(() => fs.close()).toThrow("cleanup failed")
  expect(readFileSync(join(path, "outer/inner/tend.station.ts"), "utf8")).toBe("inner")
})

test("the longest supported component round-trips and a longer one is refused by both the adapter and the kernel", () => {
  const { fs, path, root } = world()
  const longest = "n".repeat(255), longestFile = `${"n".repeat(252)}.ts`
  const tree = fs.createTree(root, "stage", captured({ "tend.station.ts": "controller", [`${longest}/${longestFile}`]: "deep" }))
  const staged = fs.openDirectory(root, "stage")
  const inspected = fs.inspectTree(staged)
  expect(inspected.directories).toEqual([longest])
  expect(inspected.source.files.map(file => file.path).sort()).toEqual([`${longest}/${longestFile}`, "tend.station.ts"])
  expect(readdirSync(join(path, "stage", longest))).toEqual([longestFile])
  expect(readdirSync(join(path, "stage"))).toContain(longest)
  const tooLong = "n".repeat(256)
  expect(() => fs.openDirectory(staged, tooLong)).toThrow("component is invalid")
  expect(() => fs.readFile(staged, tooLong, 0)).toThrow("component is invalid")
  expect(() => fs.createTree(root, tooLong, captured())).toThrow("component is invalid")
  expect(() => mkdirSync(join(path, tooLong))).toThrow(/ENAMETOOLONG|EINVAL/)
  fs.removeOwnedTree(tree)
})

test("enumeration refuses unsupported entry kinds, unsupported spellings and followed symlinks", () => {
  const { fs, path, root } = world()
  const directory = join(path, "tree")
  mkdirSync(directory)
  const opened = fs.openDirectory(root, "tree")
  writeFileSync(join(directory, "tend.station.ts"), "keep")
  expect(fs.inspectTree(opened).source.files.map(file => file.path)).toEqual(["tend.station.ts"])
  mkdirSync(join(path, "elsewhere")); writeFileSync(join(path, "elsewhere", "secret.ts"), "secret")
  symlinkSync(join(path, "elsewhere"), join(directory, "linked"))
  expect(() => fs.inspectTree(opened)).toThrow()
  expect(readFileSync(join(path, "elsewhere", "secret.ts"), "utf8")).toBe("secret")
  rmSync(join(directory, "linked"))
  expect(Bun.spawnSync({ cmd: ["mkfifo", join(directory, "pipe")] }).exitCode).toBe(0)
  expect(() => fs.inspectTree(opened)).toThrow("special file")
  rmSync(join(directory, "pipe"))
  for (const name of ["a b.ts", "café.ts", ".hidden.ts", "value.ts.bak", "node_modules"]) {
    writeFileSync(join(directory, name), "x")
    expect(() => fs.inspectTree(opened)).toThrow("unsupported entry")
    rmSync(join(directory, name))
  }
  expect(fs.inspectTree(opened).source.files.map(file => file.path)).toEqual(["tend.station.ts"])
})

test("a directory flood is refused by the entry bound before any content is read", () => {
  const { fs, path, root } = world()
  const directory = join(path, "flood")
  mkdirSync(directory)
  const opened = fs.openDirectory(root, "flood")
  writeFileSync(join(directory, "tend.station.ts"), "")
  for (let index = 0; index < 8191; index++) writeFileSync(join(directory, `e${index}`), "")
  expect(() => fs.inspectTree(opened)).toThrow("file or byte limit")
  writeFileSync(join(directory, "e8191"), "")
  expect(() => fs.inspectTree(opened)).toThrow("exceeds its entry limit")
})

test("an unverified platform pair refuses enumeration and creation while ordinary reads keep working", () => {
  const architecture = Object.getOwnPropertyDescriptor(process, "arch")!
  Object.defineProperty(process, "arch", { ...architecture, value: process.platform === "darwin" ? "x64" : "arm64" })
  try {
    const { fs, path, root } = world()
    mkdirSync(join(path, "canonical")); writeFileSync(join(path, "canonical", "tend.station.ts"), "controller")
    const message = "Source tree enumeration is unverified on this platform; only macOS arm64 and Linux x64 are supported."
    const canonical = fs.openDirectory(root, "canonical")
    for (const attempt of [
      () => fs.inspectTree(canonical),
      () => fs.createTree(root, "stage", captured()),
      () => fs.adoptTree(root, { parentIdentity: fs.identity(root), name: "canonical", treeIdentity: fs.identity(canonical), source: captured(), directories: [] }),
      () => fs.removeOwnedTree({ name: "canonical" }),
    ]) expect(attempt).toThrow(message)
    expect(fs.readFile(canonical, "tend.station.ts", 10).toString()).toBe("controller")
    mkdirSync(join(path, "other"))
    fs.renameAbsent(canonical, "tend.station.ts", fs.openDirectory(root, "other"), "tend.station.ts")
    expect(readFileSync(join(path, "other", "tend.station.ts"), "utf8")).toBe("controller")
    expect(readdirSync(join(path, "canonical"))).toEqual([])
  } finally { Object.defineProperty(process, "arch", architecture) }
})


const darwinErrnoSlot = { __error: { args: [], returns: "ptr" } } as const
const linuxErrnoSlot = { __errno_location: { args: [], returns: "ptr" } } as const
const errnoSlot = () => {
  const darwin = process.platform === "darwin"
  const library = dlopen(darwin ? "/usr/lib/libSystem.B.dylib" : "libc.so.6", darwin ? darwinErrnoSlot : linuxErrnoSlot)
  const locate = "__error" in library.symbols ? library.symbols.__error : library.symbols.__errno_location
  return { view: new Int32Array(toArrayBuffer(locate()!, 0, 4)), close: () => library.close() }
}
const populated = (path: string) => {
  mkdirSync(join(path, "canonical")); mkdirSync(join(path, "canonical", "lib"))
  writeFileSync(join(path, "canonical", "tend.station.ts"), "controller")
  for (let index = 0; index < 64; index++) writeFileSync(join(path, "canonical", "lib", `value-${index}.ts`), `value ${index}`)
}

test("a foreign errno set before each native read does not fail enumeration", () => {
  const slot = errnoSlot()
  try {
    for (const foreign of [systemConstants.errno.EAGAIN, systemConstants.errno.EINTR, systemConstants.errno.EBADF, systemConstants.errno.EIO]) {
      const { fs, path, root } = world({ duringEnumeration: () => { slot.view[0] = foreign } })
      populated(path)
      const canonical = fs.openDirectory(root, "canonical")
      const inspected = fs.inspectTree(canonical)
      expect(inspected.directories).toEqual(["lib"])
      expect(inspected.source.files.map(file => file.path)).toContain("tend.station.ts")
      expect(inspected.source.files).toHaveLength(65)
      expect(fs.inspectTree(fs.openDirectory(root, "canonical")).source.sourceDigest).toBe(inspected.source.sourceDigest)
    }
  } finally { slot.close() }
})

for (const code of ["EIO", "EBADF", "ENAMETOOLONG", "EINTR", "EAGAIN"] as const) test(`native ${code} after a collected prefix rejects the entire source enumeration`, () => {
  let calls = 0
  const { fs, path, root } = world({ readDirectoryEntry(read) {
    if (++calls === 4) return systemConstants.errno[code]
    return read()
  } })
  populated(path)
  expect(() => fs.inspectTree(fs.openDirectory(root, "canonical"))).toThrow(`(${code}). readdir_r`)
  expect(calls).toBe(4)
})

const sha256 = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex")
const carriedOwner = (io?: Parameters<typeof openStationSourceFilesystem>[0]) => {
  const owner = world(io)
  mkdirSync(join(owner.path, "pi"))
  writeFileSync(join(owner.path, "pi", "a.md"), "a on the Mac")
  writeFileSync(join(owner.path, "pi", "old.md"), "retired on the machine")
  const plan = { subtree: "pi", incoming: ".tend-carry-incoming-test", remove: [{ path: "old.md", standing: sha256("retired on the machine") }],
    write: [{ path: "a.md", bytes: Buffer.from("a from the machine"), executable: false, standing: sha256("a on the Mac") }, { path: "new/b.md", bytes: Buffer.from("b"), executable: true, standing: null }] }
  const listing = () => readdirSync(join(owner.path, "pi"), { recursive: true }).map(String).sort()
  return { ...owner, plan, listing }
}

test("a carried write that fails on its second file lands none of the files and leaves no temp file behind", () => {
  let writes = 0
  const { fs, path, root, plan, listing } = carriedOwner({ write: (fd, bytes, offset, length, position) => {
    if (++writes === 2) throw Object.assign(new Error("no space left on the device"), { code: "ENOSPC" })
    return writeSync(fd, bytes, offset, length, position)
  } })
  expect(() => fs.writeCarriedFiles(root, plan)).toThrow("no space left on the device")
  expect(listing()).toEqual(["a.md", "new", "old.md"])
  expect(readFileSync(join(path, "pi", "a.md"), "utf8")).toBe("a on the Mac")
})

test("a carried write whose standing file changed after the plan renames and removes nothing and leaves no temp file behind", () => {
  const { fs, path, root, plan, listing } = carriedOwner()
  writeFileSync(join(path, "pi", "old.md"), "edited on the Mac meanwhile")
  expect(() => fs.writeCarriedFiles(root, plan)).toThrow(CarriedTreeChangedError)
  expect(listing()).toEqual(["a.md", "new", "old.md"])
  expect(readFileSync(join(path, "pi", "a.md"), "utf8")).toBe("a on the Mac")
  writeFileSync(join(path, "pi", "old.md"), "retired on the machine")
  writeFileSync(join(path, "pi", "new", "b.md"), "created on the Mac meanwhile")
  expect(() => fs.writeCarriedFiles(root, plan)).toThrow(CarriedTreeChangedError)
  expect(readFileSync(join(path, "pi", "new", "b.md"), "utf8")).toBe("created on the Mac meanwhile")
  rmSync(join(path, "pi", "new", "b.md"))
  fs.writeCarriedFiles(root, plan)
  expect(listing()).toEqual(["a.md", "new", "new/b.md"])
  expect(readFileSync(join(path, "pi", "a.md"), "utf8")).toBe("a from the machine")
  expect(lstatSync(join(path, "pi", "new", "b.md")).mode & 0o111).not.toBe(0)
})
