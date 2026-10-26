import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { realpathSync } from "node:fs"

import {
  captureTranscriptAccess,
  expectTranscriptRootPaths,
  grantedExternalRootOf,
  intendedTranscriptRoots,
  verifyGrantedAnchor,
  verifyGrantedFile,
} from "./transcript-access"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const directories: string[] = []
const store = (): string => {
  const directory = temporary.createSync("tend-transcript-access-")
  directories.push(directory)
  return directory
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe("a declared root list is validated before anything is captured", () => {
  test("bounded normalized absolute paths, at most eight, no NUL and no duplicate", () => {
    expect(expectTranscriptRootPaths(["/tmp/a", "/tmp/b"], "The program")).toEqual(["/tmp/a", "/tmp/b"])
    expect(() => expectTranscriptRootPaths("nope", "The program")).toThrow(/array of directory paths/)
    expect(() => expectTranscriptRootPaths([""], "The program")).toThrow(/non-empty path strings/)
    expect(() => expectTranscriptRootPaths(["/tmp/a\u0000b"], "The program")).toThrow(/NUL byte/)
    expect(() => expectTranscriptRootPaths(["/tmp/a".padEnd(5000, "b")], "The program")).toThrow(/longer than 4096/)
    expect(() => expectTranscriptRootPaths(["relative/path"], "The program")).toThrow(/not absolute/)
    expect(() => expectTranscriptRootPaths(["/tmp//a"], "The program")).toThrow(/not normalized/)
    expect(() => expectTranscriptRootPaths(["/tmp/a/../b"], "The program")).toThrow(/not normalized/)
    expect(() => expectTranscriptRootPaths(["/"], "The program")).toThrow(/filesystem root itself/)
    expect(() => expectTranscriptRootPaths(["/tmp/a", "/tmp/a"], "The program")).toThrow(/repeats/)
    expect(() =>
      expectTranscriptRootPaths(Array.from({ length: 9 }, (_, index) => `/tmp/r${String(index)}`), "The program"),
    ).toThrow(/at most 8/)
  })
})

describe("capture resolves the declared alias once and stores the canonical target", () => {
  test("a root equal to the state directory is an owned empty descendant", async () => {
    const stateDir = join(store(), "conversations", "sess-1")
    mkdirSync(stateDir, { recursive: true })
    const access = await captureTranscriptAccess({ stateDir, roots: [stateDir], epoch: 1 })
    expect(access).toEqual({ epoch: 1, roots: [{ kind: "owned", relative: "" }] })
  })

  test("a nested owned root keeps its descendant relative to the state directory", async () => {
    const stateDir = join(store(), "conversations", "sess-1")
    mkdirSync(join(stateDir, "logs"), { recursive: true })
    const access = await captureTranscriptAccess({ stateDir, roots: [join(stateDir, "logs")], epoch: 2 })
    expect(access.roots).toEqual([{ kind: "owned", relative: "logs" }])
  })

  test("an existing external root pins its canonical anchor and device and inode", async () => {
    const stateDir = join(store(), "conversations", "sess-1")
    mkdirSync(stateDir, { recursive: true })
    const home = join(store(), "provider-home")
    mkdirSync(home, { recursive: true })
    const canonical = realpathSync(home)
    const access = await captureTranscriptAccess({ stateDir, roots: [home], epoch: 3 })
    const root = access.roots[0]!
    expect(root.kind).toBe("external")
    if (root.kind !== "external") throw new Error("unreachable")
    expect(root.anchor).toBe(canonical)
    expect(root.relative).toBe("")
    expect(/^[0-9]{1,20}$/.test(root.device)).toBe(true)
    expect(/^[0-9]{1,20}$/.test(root.inode)).toBe(true)
  })

  test("a missing narrow root climbs to the nearest existing directory and keeps the descendant", async () => {
    const stateDir = join(store(), "conversations", "sess-1")
    mkdirSync(stateDir, { recursive: true })
    const base = join(store(), "provider")
    mkdirSync(base, { recursive: true })
    const access = await captureTranscriptAccess({
      stateDir,
      roots: [join(base, "projects", "slug")],
      epoch: 4,
    })
    const root = access.roots[0]!
    if (root.kind !== "external") throw new Error("expected an external root")
    expect(root.anchor).toBe(realpathSync(base))
    expect(root.relative).toBe("projects/slug")
  })

  test("an existing alias resolves to its canonical target, preserving ordinary /var aliases", async () => {
    const stateDir = join(store(), "conversations", "sess-1")
    mkdirSync(stateDir, { recursive: true })
    const target = join(store(), "real-home")
    mkdirSync(target, { recursive: true })
    const alias = join(store(), "alias-home")
    symlinkSync(target, alias)
    const access = await captureTranscriptAccess({ stateDir, roots: [alias], epoch: 5 })
    const root = access.roots[0]!
    if (root.kind !== "external") throw new Error("expected an external root")
    expect(root.anchor).toBe(realpathSync(target))
    const ownedStateDir = await captureTranscriptAccess({ stateDir, roots: [stateDir], epoch: 5 })
    expect(ownedStateDir.roots).toEqual([{ kind: "owned", relative: "" }])
  })

  test("two declarations resolving to one canonical target refuse", async () => {
    const stateDir = join(store(), "conversations", "sess-1")
    mkdirSync(stateDir, { recursive: true })
    const target = join(store(), "real-home")
    mkdirSync(target, { recursive: true })
    const alias = join(store(), "alias-home")
    symlinkSync(target, alias)
    await expect(captureTranscriptAccess({ stateDir, roots: [target, alias], epoch: 6 }))
      .rejects.toThrow(/repeats another declared root/)
  })

  test("a root that is not a directory, or whose nearest existing ancestor is not one, refuses", async () => {
    const stateDir = join(store(), "conversations", "sess-1")
    mkdirSync(stateDir, { recursive: true })
    const file = join(store(), "a-file")
    writeFileSync(file, "x")
    await expect(captureTranscriptAccess({ stateDir, roots: [file], epoch: 7 }))
      .rejects.toThrow(/not a directory/)
    await expect(captureTranscriptAccess({ stateDir, roots: [join(file, "under")], epoch: 7 }))
      .rejects.toThrow(/could not be resolved/)
  })

  test("an alias resolving to the filesystem root refuses instead of pinning it", async () => {
    const stateDir = join(store(), "conversations", "sess-1")
    mkdirSync(stateDir, { recursive: true })
    const alias = join(store(), "root-alias")
    symlinkSync("/", alias)
    await expect(captureTranscriptAccess({ stateDir, roots: [alias], epoch: 8 }))
      .rejects.toThrow(/filesystem root/)
  })

  test("a missing narrow root may anchor at the filesystem root with a non-empty descendant", async () => {
    const stateDir = join(store(), "conversations", "sess-1")
    mkdirSync(stateDir, { recursive: true })
    const name = `tend-absent-${crypto.randomUUID()}`
    const access = await captureTranscriptAccess({ stateDir, roots: [join("/", name, "slug")], epoch: 9 })
    const root = access.roots[0]!
    if (root.kind !== "external") throw new Error("expected an external root")
    expect(root.anchor).toBe("/")
    expect(root.relative).toBe(`${name}/slug`)
  })
})

describe("the intended paths and the external grant a returned file belongs to", () => {
  const external = (anchor: string, relative: string) =>
    ({ kind: "external", anchor, device: "1", inode: "2", relative }) as const

  test("declared order is preserved and owned roots rebase against the current state directory", () => {
    const access = {
      epoch: 1,
      roots: [external("/home", "projects/x"), { kind: "owned", relative: "logs" } as const],
    }
    expect(intendedTranscriptRoots(access, "/state/sess-1")).toEqual(["/home/projects/x", "/state/sess-1/logs"])
  })

  test("a file under an external intended root grants that root; the root itself does not", () => {
    const access = { epoch: 1, roots: [external("/home", "projects/x")] }
    expect(grantedExternalRootOf("/home/projects/x/session.jsonl", access, "/state")).toEqual({
      anchor: "/home",
      device: "1",
      inode: "2",
      intended: "/home/projects/x",
    })
    expect(grantedExternalRootOf("/home/projects/x", access, "/state")).toBeUndefined()
    expect(grantedExternalRootOf("/home/elsewhere/session.jsonl", access, "/state")).toBeUndefined()
  })
})

describe("read-time verification refutes a replaced anchor and a symlink escape", () => {
  test("a replaced anchor refuses", async () => {
    const home = join(store(), "home")
    mkdirSync(home, { recursive: true })
    const granted = { anchor: realpathSync(home), device: "0", inode: "0", intended: realpathSync(home) }
    await expect(verifyGrantedAnchor(granted)).rejects.toThrow(/was replaced/)
  })

  test("the same anchor after a reboot renumbered its volume still verifies", async () => {
    const home = join(store(), "home")
    mkdirSync(home, { recursive: true })
    const granted = { anchor: realpathSync(home), device: "16777232", inode: String(statSync(home).ino), intended: realpathSync(home) }
    await expect(verifyGrantedAnchor(granted)).resolves.toBeUndefined()
  })

  test("a regular file under the anchor is present; a missing one is absent", async () => {
    const homeRoot = join(store(), "home")
    mkdirSync(homeRoot, { recursive: true })
    const home = realpathSync(homeRoot)
    const file = join(home, "session.jsonl")
    writeFileSync(file, "{}\n")
    const stateDir = join(store(), "conversations", "s")
    mkdirSync(stateDir, { recursive: true })
    const access = await captureTranscriptAccess({ stateDir, roots: [home], epoch: 1 })
    const root = access.roots[0]!
    if (root.kind !== "external") throw new Error("expected an external root")
    const granted = { anchor: root.anchor, device: root.device, inode: root.inode, intended: root.anchor }
    expect(await verifyGrantedFile(file, granted)).toBe("present")
    expect(await verifyGrantedFile(join(home, "missing.jsonl"), granted)).toBe("absent")
  })

  test("a symlinked descendant refuses and its target is never admitted", async () => {
    const stateDir = join(store(), "conversations", "s")
    mkdirSync(stateDir, { recursive: true })
    const homeRoot = join(store(), "home")
    mkdirSync(homeRoot, { recursive: true })
    const home = realpathSync(homeRoot)
    const elsewhere = join(store(), "elsewhere")
    mkdirSync(elsewhere, { recursive: true })
    const secret = join(elsewhere, "secret.jsonl")
    writeFileSync(secret, "{}\n")
    symlinkSync(elsewhere, join(home, "escape"))
    const access = await captureTranscriptAccess({ stateDir, roots: [home], epoch: 1 })
    const root = access.roots[0]!
    if (root.kind !== "external") throw new Error("expected an external root")
    const granted = { anchor: root.anchor, device: root.device, inode: root.inode, intended: root.anchor }
    await expect(verifyGrantedFile(join(home, "escape", "secret.jsonl"), granted))
      .rejects.toThrow(/symbolic link/)
  })

  test("a final component swapped for a symlink refuses", async () => {
    const homeRoot = join(store(), "home")
    mkdirSync(homeRoot, { recursive: true })
    const home = realpathSync(homeRoot)
    const elsewhere = join(store(), "elsewhere")
    mkdirSync(elsewhere, { recursive: true })
    const secret = join(elsewhere, "secret.jsonl")
    writeFileSync(secret, "{}\n")
    symlinkSync(secret, join(home, "session.jsonl"))
    const stateDir = join(store(), "conversations", "s")
    mkdirSync(stateDir, { recursive: true })
    const access = await captureTranscriptAccess({ stateDir, roots: [home], epoch: 1 })
    const root = access.roots[0]!
    if (root.kind !== "external") throw new Error("expected an external root")
    const granted = { anchor: root.anchor, device: root.device, inode: root.inode, intended: root.anchor }
    await expect(verifyGrantedFile(join(home, "session.jsonl"), granted)).rejects.toThrow(/symbolic link/)
  })

  test("an anchor whose canonical path is now a symlink to the renamed directory refuses", async () => {
    const stateDir = join(store(), "conversations", "s")
    mkdirSync(stateDir, { recursive: true })
    const external = join(store(), "external")
    mkdirSync(external, { recursive: true })
    const access = await captureTranscriptAccess({ stateDir, roots: [external], epoch: 10 })
    const root = access.roots[0]!
    if (root.kind !== "external") throw new Error("expected an external root")
    const granted = { anchor: root.anchor, device: root.device, inode: root.inode, intended: root.anchor }
    const moved = `${root.anchor}-moved`
    renameSync(root.anchor, moved)
    symlinkSync(moved, root.anchor)
    await expect(verifyGrantedAnchor(granted)).rejects.toThrow(/was replaced/)
    await expect(verifyGrantedFile(join(root.anchor, "session.jsonl"), granted)).rejects.toThrow(/was replaced/)
  })

  test("a dot-prefixed file name is a name, not a parent traversal", async () => {
    const stateDir = join(store(), "conversations", "s")
    mkdirSync(stateDir, { recursive: true })
    const homeRoot = join(store(), "home")
    mkdirSync(homeRoot, { recursive: true })
    const home = realpathSync(homeRoot)
    writeFileSync(join(home, "..history.jsonl"), "{}\n")
    const access = await captureTranscriptAccess({ stateDir, roots: [home], epoch: 11 })
    const root = access.roots[0]!
    if (root.kind !== "external") throw new Error("expected an external root")
    const granted = { anchor: root.anchor, device: root.device, inode: root.inode, intended: root.anchor }
    expect(await verifyGrantedFile(join(home, "..history.jsonl"), granted)).toBe("present")
  })

  test("a target in the anchor's parent directory still refuses", async () => {
    const stateDir = join(store(), "conversations", "s")
    mkdirSync(stateDir, { recursive: true })
    const homeRoot = join(store(), "home")
    mkdirSync(homeRoot, { recursive: true })
    const home = realpathSync(homeRoot)
    const access = await captureTranscriptAccess({ stateDir, roots: [home], epoch: 12 })
    const root = access.roots[0]!
    if (root.kind !== "external") throw new Error("expected an external root")
    const granted = { anchor: root.anchor, device: root.device, inode: root.inode, intended: root.anchor }
    await expect(verifyGrantedFile(join(dirname(home), "sibling.jsonl"), granted))
      .rejects.toThrow(/outside its granted root/)
  })

  test("a path through a regular file refuses rather than reading absent", async () => {
    const stateDir = join(store(), "conversations", "s")
    mkdirSync(stateDir, { recursive: true })
    const homeRoot = join(store(), "home")
    mkdirSync(homeRoot, { recursive: true })
    const home = realpathSync(homeRoot)
    writeFileSync(join(home, "not-a-directory"), "x")
    const access = await captureTranscriptAccess({ stateDir, roots: [home], epoch: 13 })
    const root = access.roots[0]!
    if (root.kind !== "external") throw new Error("expected an external root")
    const granted = { anchor: root.anchor, device: root.device, inode: root.inode, intended: root.anchor }
    await expect(verifyGrantedFile(join(home, "not-a-directory", "session.jsonl"), granted))
      .rejects.toThrow(/not inside its granted root/)
  })
})
