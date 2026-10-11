import { describe, expect, test } from "bun:test"
import { chmod, mkdir, open, realpath, symlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { carriedSubtreeDigest, carriedTreeDigest, carryFilterOf, collectCarriedTree, fingerprintCarriedTree, parseCarryManifest, planCarriedReplace, readCarryManifest, sha256Hex, standingSubtreeOf, type CarriedProposal, nodeCarriedFiles } from "./carried-tree"
import { openStationSourceFilesystem } from "./station-source-filesystem"
import { collectCarriedSource } from "./station-source-snapshot"
import { StationSourceFailure, type TransferFilesystem } from "./station-discovery"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()
const temporaryRoot = () => temporary.create("tend-carried-")

describe("carried trees", () => {
  const countingSha256 = () => {
    const counter = { calls: 0, hash: (bytes: Uint8Array): string => {
      counter.calls += 1
      return new Bun.CryptoHasher("sha256").update(bytes).digest("hex")
    } }
    return counter
  }
  const writeTree = async (root: string, files: Record<string, string>) => {
    for (const [path, contents] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true })
      await writeFile(join(root, path), contents)
    }
  }

  test("the manifest's listed subtrees are the carried set: a listed dot-directory travels, an excluded node_modules and anything unlisted stay, a symlink is skipped by name, and +x is kept", async () => {
    const from = await temporaryRoot()
    await writeTree(from, {
      ".tend-carry": "# the setup\npi/\nclaude-code/.claude/skills/\n!**/node_modules/\nrun: bun install --frozen-lockfile\n",
      "pi/agent/AGENTS.md": "agents",
      "pi/agent/node_modules/dep/index.js": "dep",
      "pi/bin/sync": "#!/bin/sh\n",
      "claude-code/.claude/skills/review/SKILL.md": "skill",
      "claude-code/.claude/projects/session.jsonl": "runtime state",
      "claude-code/.claude/CLAUDE.md": "unlisted",
      "notes.md": "unlisted",
    })
    await chmod(join(from, "pi/bin/sync"), 0o755)
    await symlink(join(from, "..", "notes.md"), join(from, "pi/agent/notes.md"))
    const tree = await collectCarriedTree({ from, manifest: parseCarryManifest(await Bun.file(join(from, ".tend-carry")).text()), previous: null, files: nodeCarriedFiles, hash: countingSha256().hash })
    expect(tree.files.map(file => [file.path, file.executable])).toEqual([
      ["claude-code/.claude/skills/review/SKILL.md", false],
      ["pi/agent/AGENTS.md", false],
      ["pi/bin/sync", true],
    ])
    expect(tree.skipped).toEqual(["pi/agent/notes.md"])
    expect(tree.run).toEqual(["bun install --frozen-lockfile"])
    expect(tree.digest).toMatch(/^[0-9a-f]{64}$/)
  })

  test("a tree listing more than 4,096 files is refused with its count", async () => {
    const from = await temporaryRoot()
    await writeTree(from, { ".tend-carry": "many/\n" })
    await mkdir(join(from, "many"))
    for (let index = 0; index < 4_097; index += 1) await writeFile(join(from, "many", `f${index}`), "")
    await expect(fingerprintCarriedTree({ from, previous: null, files: nodeCarriedFiles, hash: countingSha256().hash }))
      .rejects.toThrow("4,097 files")
  }, 30_000)

  test("a .tend-carry that is a symlink is refused rather than followed", async () => {
    const from = await temporaryRoot()
    const elsewhere = await temporaryRoot()
    await writeTree(elsewhere, { "manifest": "pi/\n" })
    await symlink(join(elsewhere, "manifest"), join(from, ".tend-carry"))
    await expect(fingerprintCarriedTree({ from, previous: null, files: nodeCarriedFiles, hash: countingSha256().hash }))
      .rejects.toThrow(`${from}/.tend-carry is a symlink; the manifest must be a file in the carried tree.`)
  })

  test("an unreadable file in a listed directory is refused as a station source failure", async () => {
    const from = await temporaryRoot()
    await writeTree(from, { ".tend-carry": "pi/\n", "pi/locked.md": "secret" })
    await chmod(join(from, "pi", "locked.md"), 0o000)
    try {
      await expect(fingerprintCarriedTree({ from, previous: null, files: nodeCarriedFiles, hash: countingSha256().hash }))
        .rejects.toThrow(new StationSourceFailure(`${join(from, "pi", "locked.md")} could not be read for the carry (EACCES)`))
    } finally {
      await chmod(join(from, "pi", "locked.md"), 0o644)
    }
  })

  test("a file that changes while it is read refuses its own tree, naming the file", async () => {
    const from = await temporaryRoot()
    await writeTree(from, { ".tend-carry": "pi/\n", "pi/steady.md": "steady", "pi/moving.md": "moving" })
    const growing: TransferFilesystem = {
      open: (async (path: string, flags: string) => {
        const handle = await open(path, flags)
        if (!path.endsWith("moving.md")) return handle
        const read = handle.read.bind(handle)
        return Object.assign(handle, { read: async (...args: Parameters<typeof handle.read>) => {
          const result = await read(...args)
          await writeFile(path, "moving, and longer now")
          return result
        } })
      }) as TransferFilesystem["open"],
    }
    const refusal = await fingerprintCarriedTree({ from, previous: null, files: growing, hash: sha256Hex }).catch((error: unknown) => error)
    expect(refusal).toBeInstanceOf(StationSourceFailure)
    expect((refusal as Error).message).toBe(`${join(from, "pi", "moving.md")} could not be read for the carry: The station changed during transfer collection.`)
  })

  test("a staged file a carried replace left behind is never carried", async () => {
    const from = await temporaryRoot()
    await writeTree(from, { ".tend-carry": "pi/\n", "pi/one.md": "one", "pi/.tend-carry-incoming-0123456789abcdef-0": "half a replace" })
    expect((await fingerprintCarriedTree({ from, previous: null, files: nodeCarriedFiles, hash: countingSha256().hash })).files.map(file => file.path)).toEqual(["pi/one.md"])
  })

  test("a tree without a .tend-carry is refused, naming the manifest", async () => {
    const from = await temporaryRoot()
    await expect(fingerprintCarriedTree({ from, previous: null, files: nodeCarriedFiles, hash: countingSha256().hash })).rejects.toThrow(".tend-carry")
  })

  test("the same bytes digest the same whatever order they were written in", async () => {
    const first = await temporaryRoot()
    const second = await temporaryRoot()
    await writeTree(first, { ".tend-carry": "a/\nb/\n", "a/one": "1", "b/two": "2", "a/z/three": "3" })
    await writeTree(second, { "a/z/three": "3", "b/two": "2", "a/one": "1", ".tend-carry": "a/\nb/\n" })
    const hash = countingSha256().hash
    expect((await fingerprintCarriedTree({ from: first, previous: null, files: nodeCarriedFiles, hash })).digest)
      .toBe((await fingerprintCarriedTree({ from: second, previous: null, files: nodeCarriedFiles, hash })).digest)
  })

  test("an unmoved tree is read by lstat alone across polls, and a change rehashes only the changed file and the digest", async () => {
    const from = await temporaryRoot()
    await writeTree(from, { ".tend-carry": "pi/\n", "pi/one.md": "one", "pi/two.md": "two", "pi/three.md": "three" })
    const sha = countingSha256()
    const first = await fingerprintCarriedTree({ from, previous: null, files: nodeCarriedFiles, hash: sha.hash })
    expect(sha.calls).toBe(4)
    sha.calls = 0
    const polled = await fingerprintCarriedTree({ from, previous: first, files: nodeCarriedFiles, hash: sha.hash })
    expect(await fingerprintCarriedTree({ from, previous: polled, files: nodeCarriedFiles, hash: sha.hash })).toBe(first)
    expect(sha.calls).toBe(0)
    await writeFile(join(from, "pi/two.md"), "two, changed")
    const changed = await fingerprintCarriedTree({ from, previous: first, files: nodeCarriedFiles, hash: sha.hash })
    expect(sha.calls).toBe(2)
    expect(changed.digest).not.toBe(first.digest)
    sha.calls = 0
    expect(await fingerprintCarriedTree({ from, previous: changed, files: nodeCarriedFiles, hash: sha.hash })).toBe(changed)
    expect(sha.calls).toBe(0)
  })

  test("the tree a carry sends and the subtree a carry-back collects are the same files and the same skipped symlinks, and neither holds a staged file", async () => {
    const from = await realpath(await temporaryRoot())
    const outside = await temporaryRoot()
    await writeTree(from, {
      ".tend-carry": "pi/\n!pi/**/node_modules/\npi/**/cache/\n!pi/**/*.log\n*.keep\nclaude/.claude/skills/\n!claude/.claude/skills/drafts\n",
      "pi/agent/AGENTS.md": "agents",
      "pi/agent/.tend-carry-incoming-0123456789abcdef-0": "half a replace",
      "pi/agent/.hidden/notes.md": "dot",
      "pi/agent/node_modules/dep/index.js": "dep",
      "pi/agent/run.log": "log",
      "pi/agent/cache/one": "cache",
      "pi/agent/deep/x.keep": "keep",
      "claude/.claude/skills/review/SKILL.md": "skill",
      "claude/.claude/skills/drafts/idea.md": "draft",
      "claude/.claude/projects/session.jsonl": "runtime",
      "loose.keep": "keep",
    })
    await symlink(join(from, "pi/agent/AGENTS.md"), join(from, "carried.keep"))
    await symlink(join(outside, "elsewhere.md"), join(from, "pi/agent/linked.md"))
    await symlink(join(outside, "linked-dir"), join(from, "pi/agent/linked-dir"))
    await symlink(join(from, "loose.keep"), join(from, "claude/.claude/skills/drafts/linked.md"))
    const tree = await fingerprintCarriedTree({ from, previous: null, files: nodeCarriedFiles, hash: sha256Hex })
    const manifest = await readCarryManifest(from)
    const filesystem = openStationSourceFilesystem()
    try {
      for (const subtree of ["pi", "pi/agent", "claude/.claude/skills"]) {
        const root = filesystem.openRoot(join(from, subtree))
        try {
          const collected = collectCarriedSource(filesystem, root, carryFilterOf(manifest, subtree))
          const prefix = `${subtree}/`
          expect([collected.manifest.files.map(file => `${prefix}${file.path}`), collected.skipped.map(path => `${prefix}${path}`)])
            .toEqual([tree.files.map(file => file.path).filter(path => path.startsWith(prefix)), tree.skipped.filter(path => path.startsWith(prefix))])
        } finally { root.close() }
      }
    } finally { filesystem.close() }
    expect(tree.files.map(file => [file.path, file.link])).toEqual([
      ["carried.keep", "pi/agent/AGENTS.md"],
      ["claude/.claude/skills/review/SKILL.md", null],
      ["loose.keep", null],
      ["pi/agent/.hidden/notes.md", null],
      ["pi/agent/AGENTS.md", null],
      ["pi/agent/cache/one", null],
      ["pi/agent/deep/x.keep", null],
    ])
    expect(tree.skipped).toEqual(["pi/agent/linked-dir", "pi/agent/linked.md"])
  })

  test("a tree without links digests exactly as its [path, sha256, executable] entries, and a link changes the digest", () => {
    const regular = [
      { path: "pi/a", sha256: "aa", executable: false, link: null },
      { path: "pi/b", sha256: "bb", executable: true, link: null },
    ]
    const pinned = sha256Hex(Buffer.from(JSON.stringify({ files: [["pi/a", "aa", false], ["pi/b", "bb", true]], run: ["bun install"] })))
    expect(carriedTreeDigest(regular, ["bun install"], sha256Hex)).toBe(pinned)
    const linked = regular.map(file => file.path === "pi/a" ? { ...file, link: "b" } : file)
    expect(carriedTreeDigest(linked, ["bun install"], sha256Hex)).not.toBe(carriedTreeDigest(regular, ["bun install"], sha256Hex))
  })

  test("a symlink that resolves inside the carried root is carried as a relative link with the hash of its target text, and one that resolves outside stays skipped", async () => {
    const from = await realpath(await temporaryRoot())
    const outside = await temporaryRoot()
    await writeTree(from, { ".tend-carry": "pi/\n", "pi/agent/AGENTS.md": "agents", "pi/agent/deep/x.keep": "keep" })
    await symlink("AGENTS.md", join(from, "pi/agent/relative.md"))
    await symlink(join(from, "pi/agent/AGENTS.md"), join(from, "pi/agent/absolute.md"))
    await symlink("../AGENTS.md", join(from, "pi/agent/deep/up.md"))
    await symlink(join(outside, "elsewhere.md"), join(from, "pi/agent/outside.md"))
    const tree = await fingerprintCarriedTree({ from, previous: null, files: nodeCarriedFiles, hash: sha256Hex })
    expect(tree.files.filter(file => file.link !== null).map(file => [file.path, file.link, file.size, file.sha256])).toEqual([
      ["pi/agent/absolute.md", "AGENTS.md", Buffer.byteLength("AGENTS.md"), sha256Hex(Buffer.from("AGENTS.md"))],
      ["pi/agent/deep/up.md", "../AGENTS.md", Buffer.byteLength("../AGENTS.md"), sha256Hex(Buffer.from("../AGENTS.md"))],
      ["pi/agent/relative.md", "AGENTS.md", Buffer.byteLength("AGENTS.md"), sha256Hex(Buffer.from("AGENTS.md"))],
    ])
    expect(tree.skipped).toEqual(["pi/agent/outside.md"])
  })

  test("a link written with the root's real path counts when the carry reads the root through a symlink", async () => {
    const from = await realpath(await temporaryRoot())
    const elsewhere = await temporaryRoot()
    await writeTree(from, { ".tend-carry": "pi/\n", "pi/agent/AGENTS.md": "agents" })
    await symlink(join(from, "pi/agent/AGENTS.md"), join(from, "pi/agent/absolute.md"))
    const viaLink = join(elsewhere, "root")
    await symlink(from, viaLink)
    const tree = await fingerprintCarriedTree({ from: viaLink, previous: null, files: nodeCarriedFiles, hash: sha256Hex })
    expect(tree.files.filter(file => file.link !== null).map(file => [file.path, file.link])).toEqual([["pi/agent/absolute.md", "AGENTS.md"]])
    expect(tree.skipped).toEqual([])
  })
})

describe("landing a carried subtree", () => {
  const file = (path: string, contents: string, executable = false) =>
    ({ path, byteLength: Buffer.byteLength(contents), sha256: sha256Hex(Buffer.from(contents)), executable, link: null })
  const proposalOf = (files: Record<string, string>, executable: readonly string[] = []): CarriedProposal => ({
    manifest: { files: Object.entries(files).map(([path, contents]) => file(path, contents, executable.includes(path))) },
    files: Object.entries(files).map(([path, contents]) => ({ path, contents: Buffer.from(contents).toString("base64") })),
  })
  const tree = (files: Record<string, string>, links: Record<string, string> = {}) => ({
    digest: "unused",
    files: [
      ...Object.entries(files).map(([path, contents], inode) => ({ path, size: Buffer.byteLength(contents), modifiedMs: 0, inode, executable: false, sha256: sha256Hex(Buffer.from(contents)), link: null })),
      ...Object.entries(links).map(([path, link], index) => ({ path, size: Buffer.byteLength(link), modifiedMs: 0, inode: Object.keys(files).length + index, executable: false, sha256: sha256Hex(Buffer.from(link)), link })),
    ],
    skipped: [],
    run: [],
  })

  test("the standing subtree is the tree's files under it, relative, digested like a proposal", () => {
    const standing = standingSubtreeOf(tree({ "pi/agent/a.md": "a", "pi/agent/b/c.md": "c", "pi/other.md": "o", "pi/agentic.md": "x" }), "pi/agent")
    expect(standing.files.map(entry => entry.path)).toEqual(["a.md", "b/c.md"])
    expect(standing.digest).toBe(carriedSubtreeDigest(proposalOf({ "b/c.md": "c", "a.md": "a" }).manifest.files.map(file => ({ ...file, link: null }))))
  })

  test("a standing subtree holding a carried link digests as the same subtree without the link, since a machine never reads one, while the link stays in its files", () => {
    const withLink = standingSubtreeOf(tree({ "s/kept.md": "kept" }, { "s/link.md": "../elsewhere" }), "s")
    const without = standingSubtreeOf(tree({ "s/kept.md": "kept" }), "s")
    expect(withLink.digest).toBe(without.digest)
    expect(withLink.files.map(entry => entry.path)).toEqual(["kept.md", "link.md"])
    expect(withLink.files.find(entry => entry.path === "link.md")!.link).toBe("../elsewhere")
  })

  test("a proposal writes what changed bytes or mode and removes what it no longer holds, naming what each replaces", () => {
    const standing = standingSubtreeOf(tree({ "s/same.md": "same", "s/edited.md": "before", "s/mode.sh": "run", "s/gone.md": "gone" }), "s")
    const plan = planCarriedReplace(standing, proposalOf({ "same.md": "same", "edited.md": "after", "mode.sh": "run", "new.md": "new" }, ["mode.sh"]), [])
    if (plan.kind !== "replace") throw new Error(plan.kind)
    expect(plan.write.map(entry => [entry.path, Buffer.from(entry.bytes).toString(), entry.executable, entry.standing])).toEqual([
      ["edited.md", "after", false, sha256Hex(Buffer.from("before"))],
      ["mode.sh", "run", true, sha256Hex(Buffer.from("run"))],
      ["new.md", "new", false, null],
    ])
    expect(plan.remove).toEqual([{ path: "gone.md", standing: sha256Hex(Buffer.from("gone")) }])
  })

  test("an owner file the machine holds as a symlink, or under one, is shadowed rather than removed", () => {
    const standing = standingSubtreeOf(tree({ "s/link.md": "file", "s/dir/inner.md": "inner", "s/kept.md": "kept" }), "s")
    expect(planCarriedReplace(standing, proposalOf({ "kept.md": "kept" }), ["link.md", "dir"])).toEqual({ kind: "shadowed", paths: ["link.md", "dir/inner.md"] })
  })

  test("an owner file in a directory where the proposal holds no file is unseen rather than removed, since the machine could hold that directory as a symlink", () => {
    const standing = standingSubtreeOf(tree({ "s/top.md": "top", "s/a/sub/x.md": "x", "s/b/y.md": "y", "s/b/z.md": "z" }), "s")
    expect(planCarriedReplace(standing, proposalOf({ "b/y.md": "y" }), [])).toEqual({ kind: "unseen", paths: ["a/sub/x.md"] })
    expect(planCarriedReplace(standing, proposalOf({ "b/y.md": "y", "a/other.md": "o" }), [])).toEqual({ kind: "unseen", paths: ["a/sub/x.md"] })
    const plan = planCarriedReplace(standing, proposalOf({ "b/y.md": "y", "a/sub/other.md": "o" }), [])
    expect(plan.kind === "replace" && plan.remove.map(entry => entry.path)).toEqual(["top.md", "a/sub/x.md", "b/z.md"])
  })

  test("a standing link is left where it is: the machine's skipped link neither shadows, writes nor removes it, and a proposal at its path is shadowed", () => {
    const standing = standingSubtreeOf(tree({ "s/kept.md": "kept" }, { "s/link.md": "../elsewhere" }), "s")
    expect(planCarriedReplace(standing, proposalOf({ "kept.md": "kept" }), ["link.md"])).toEqual({ kind: "replace", write: [], remove: [] })
    expect(planCarriedReplace(standing, proposalOf({ "link.md": "new" }), [])).toEqual({ kind: "shadowed", paths: ["link.md"] })
  })
})

