import { stationIoFixture } from "../testing/station-io";
/**
 * The shared pairing backend over an owner's `rootFor` (docs/pairing-on-
 * workers.md): each session reads its own root; a session with no root
 * here, one on another machine, one off the board and a root that is not
 * the session's are refused with their own words; a save at a stale
 * revision is a conflict that overwrites nothing; a reveal is the caller's
 * own session's cue and nobody else's; completion is on or off per root as
 * the proofs stack. The disk is real (a temp root per session) where the
 * helper's file ABI is verified — Darwin arm64 and Linux x64 — and skipped
 * elsewhere, the way the shipped backend test does.
 */

import { afterEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ActionProps, StationProps, Tend } from "tend"

import { createDeskBackend, NO_WORKSPACE, type DeskRoot } from "./desk-backend"
import { isVerifiedPlatform } from "./file-authoring/rooted-read"
import { retireProcessGroup, isProvenProcessGroupPlatform, UNPROVEN_PROCESS_GROUP } from "./file-authoring/typescript-completion"
import type { DeskReveal, FileCueReceipt } from "./desk-types"

const nativeTest = isVerifiedPlatform() ? test : test.skip
const garbage: string[] = []
afterEach(() => {
  for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true })
})

const tend = { manage: () => ({ retire: async () => {} }) } as unknown as Pick<Tend, "manage">
const tempRoot = (prefix: string): string => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  garbage.push(root)
  return root
}

/** Two Workers on the board, each with a clone of its own; one dragged in
 *  from elsewhere (foreign); one still provisioning (no root yet). */
const fixture = () => {
  const roots: Record<string, DeskRoot> = {
    one: { name: "worker:one", label: "monorepo · main", absolutePath: tempRoot("pair-one-") },
    two: { name: "worker:two", label: "monorepo · brian/x", absolutePath: tempRoot("pair-two-") },
  }
  writeFileSync(join(roots.one!.absolutePath, "a.ts"), "one\n")
  writeFileSync(join(roots.two!.absolutePath, "a.ts"), "two\n")
  const cued: string[][] = []
  const backend = createDeskBackend(tend, { runtime: stationIoFixture().io, commands: stationIoFixture().io.commands(tend),
    rootFor: (sessionId) => {
      if (sessionId === "foreign") throw new Error("This Worker works in a foreign workspace Tend never provisioned.")
      return roots[sessionId] ?? null
    },
    cued: async (ctx) => {
      cued.push(ctx.sessions.map((session) => session.id))
    },
  })
  const sessions: ActionProps["sessions"] = ["one", "two", "foreign", "pending"].map((id) => ({ id, machine: "local", displayName: id, alive: true }))
  const ctx: ActionProps = { id: "workers", title: "Workers", machine: "local", sessions, requests: [], asked: [], fallback: null, caller: { kind: "user" } }
  const agent = (sessionId: string): ActionProps => ({ ...ctx, caller: { kind: "agent", sessionId } })
  const file = (sessionId: string, root = `worker:${sessionId}`) => ({ sessionId, machine: "local", root, path: "a.ts" })
  return { roots, backend, ctx, agent, file, cued }
}

nativeTest("each session reads its own root — one slot's clone is one root, another's another — and a root that is not the session's is refused", async () => {
  const { backend, ctx, file, roots } = fixture()
  expect((await backend.read(file("one"), ctx)).text).toBe("one\n")
  expect((await backend.read(file("two"), ctx)).text).toBe("two\n")
  const listed = await backend.list({ sessionId: "one", root: "worker:one", path: "" }, ctx)
  expect(listed.entries.map((entry) => entry.name)).toEqual(["a.ts"])
  await expect(backend.read(file("one", "worker:two"), ctx)).rejects.toThrow("not this session’s")
  await expect(backend.read(file("one", "project"), ctx)).rejects.toThrow("not this session’s")
  expect(backend.filesEntry(roots.one!)).toEqual({ root: "worker:one", label: "monorepo · main", lsp: { kind: "off", reason: "No TypeScript language server is configured." } })
})

nativeTest("a session with no root here, a foreign one, one off the board and one on another machine are refused with their own words", async () => {
  const { backend, ctx, file } = fixture()
  await expect(backend.read(file("pending"), ctx)).rejects.toThrow(NO_WORKSPACE)
  await expect(backend.list({ sessionId: "pending", root: "worker:pending", path: "" }, ctx)).rejects.toThrow(NO_WORKSPACE)
  await expect(backend.read(file("foreign"), ctx)).rejects.toThrow("foreign workspace")
  await expect(backend.read(file("missing"), ctx)).rejects.toThrow("not on this station’s board")
  /* The wire's machine must be the session's, and the session's must be the station's. */
  await expect(backend.read({ ...file("one"), machine: "elsewhere" }, ctx)).rejects.toThrow("machine")
  await expect(backend.read(file("one"), { ...ctx, sessions: ctx.sessions.map((session) => ({ ...session, machine: "brian@dev.internal" })) })).rejects.toThrow("does not match this station’s machine (local)")
  /* A station declared on the devbox reads the devbox's sessions, not a local one's. */
  const remote = fixture()
  remote.ctx.machine = "brian@dev.internal"
  await expect(remote.backend.read(remote.file("one"), remote.ctx)).rejects.toThrow("does not match this station’s machine (brian@dev.internal)")
  const onDevbox = { ...remote.ctx, sessions: remote.ctx.sessions.map((session) => ({ ...session, machine: "brian@dev.internal" })) }
  const remoteFile = { ...remote.file("one"), machine: "brian@dev.internal" }
  const source = await remote.backend.read(remoteFile, onDevbox)
  expect(source.text).toBe("one\n")
  expect((await remote.backend.list({ ...remoteFile, path: "" }, onDevbox)).entries.map(entry => entry.name)).toEqual(["a.ts"])
  expect(await remote.backend.save({ ...remoteFile, text: "remote edit\n", expectedRevision: source.revision }, onDevbox)).toMatchObject({ kind: "saved" })
  expect(await remote.backend.reveal({ path: "a.ts" }, { ...onDevbox, caller: { kind: "agent", sessionId: "one" } })).toMatchObject({ sessionId: "one" })
  await expect(remote.backend.complete({ ...remoteFile, editorId: "e", version: 1, text: "", line: 1, column: 0 }, onDevbox)).rejects.toThrow("No TypeScript language server is configured")
  await expect(remote.backend.read({ ...remoteFile, machine: "dev-example" }, onDevbox)).rejects.toThrow("machine")
})

nativeTest("a save at the expected revision lands; at a stale one it is a conflict that overwrites nothing and answers the saved copy", async () => {
  const { backend, ctx, file, roots } = fixture()
  const source = await backend.read(file("one"), ctx)
  expect(await backend.save({ ...file("one"), text: "edited\n", expectedRevision: source.revision }, ctx)).toMatchObject({ kind: "saved" })
  expect(readFileSync(join(roots.one!.absolutePath, "a.ts"), "utf8")).toBe("edited\n")
  const edited = await backend.read(file("one"), ctx)
  writeFileSync(join(roots.one!.absolutePath, "a.ts"), "external\n")
  const conflict = await backend.save({ ...file("one"), text: "overwrite\n", expectedRevision: edited.revision }, ctx)
  expect(conflict).toEqual({ kind: "conflict", saved: await backend.read(file("one"), ctx) })
  expect(readFileSync(join(roots.one!.absolutePath, "a.ts"), "utf8")).toBe("external\n")
  await expect(backend.save({ ...file("one"), text: "x", expectedRevision: "not-a-revision" }, ctx)).rejects.toThrow("Invalid source revision")
  await expect(backend.save({ ...file("one"), text: "x".repeat(48 * 1024 + 1), expectedRevision: edited.revision }, ctx)).rejects.toThrow("48 KiB")
})

nativeTest("a reveal is the caller's own session's cue: the user is refused, an agent cues itself whatever it names, its own root is the default, and the cue leaves with the session", async () => {
  const { backend, ctx, agent, cued, roots, file } = fixture()
  await expect(backend.reveal({ path: "a.ts" }, ctx)).rejects.toThrow("agent")
  /* The cue lands on the caller, never on a session the input might name. */
  const one = await backend.reveal({ path: "a.ts", note: "look here", startLine: 1, startColumn: 0, endLine: 1, endColumn: 3 }, agent("one"))
  expect(one).toEqual({
    kind: "file-cue",
    version: 1,
    sessionId: "one",
    at: expect.any(String),
    target: {
      machine: "local",
      root: "worker:one",
      rootPath: roots.one!.absolutePath,
      path: "a.ts",
      range: { start: { line: 1, column: 0 }, end: { line: 1, column: 3 } },
    },
    observedRevision: (await backend.read(file("one"), ctx)).revision,
    note: "look here",
  } satisfies FileCueReceipt)
  expect(cued).toEqual([["one", "two", "foreign", "pending"]])
  const standing = backend.reveals(ctx.sessions)
  expect(standing.one).toMatchObject({ root: "worker:one", path: "a.ts", by: "agent", note: "look here", range: { start: { line: 1, column: 0 }, end: { line: 1, column: 3 } } } satisfies Partial<DeskReveal>)
  expect(standing.two).toBeUndefined()
  /* Another session's root is not the caller's. */
  await expect(backend.reveal({ root: "worker:two", path: "a.ts" }, agent("one"))).rejects.toThrow("not this session’s")
  /* A session with no root cannot cue; a foreign one is refused in its own words. */
  await expect(backend.reveal({ path: "a.ts" }, agent("pending"))).rejects.toThrow(NO_WORKSPACE)
  await expect(backend.reveal({ path: "a.ts" }, agent("foreign"))).rejects.toThrow("foreign workspace")
  /* A new cue is new even for the same path; a range the file lacks is refused. */
  const two = await backend.reveal({ path: "a.ts" }, agent("one"))
  expect(two.at > one.at).toBe(true)
  await expect(backend.reveal({ path: "a.ts", startLine: 9, startColumn: 0, endLine: 9, endColumn: 1 }, agent("one"))).rejects.toThrow()
  /* The cue is pruned once its session has left the board. */
  expect(Object.keys(backend.reveals(ctx.sessions.filter((session) => session.id !== "one")))).toEqual([])
})

nativeTest("a reveal resolves its default root once and reports the admitted canonical mapping and distinct supplied revision", async () => {
  const rootPath = tempRoot("pair-cue-")
  const alternatePath = tempRoot("pair-cue-explicit-")
  writeFileSync(join(rootPath, "a.ts"), "actual\n")
  writeFileSync(join(alternatePath, "a.ts"), "alternate\n")
  let rootCalls = 0
  const backend = createDeskBackend(tend, { runtime: stationIoFixture().io, commands: stationIoFixture().io.commands(tend),
    rootFor: () => {
      rootCalls++
      return [
        { name: "project", label: "Project", absolutePath: `${rootPath}/` },
        { name: "alternate", label: "Alternate", absolutePath: alternatePath },
      ]
    },
  })
  const ctx: ActionProps = {
    id: "workers",
    title: "Workers",
    machine: "brian@dev.internal",
    sessions: [{ id: "one", machine: "brian@dev.internal", displayName: "one", alive: true }], requests: [], asked: [], fallback: null,
    caller: { kind: "agent", sessionId: "one" },
  }
  const claimed = "a".repeat(64)
  const receipt = await backend.reveal({ path: "a.ts", revision: claimed }, ctx)
  expect(rootCalls).toBe(1)
  expect(receipt.target).toEqual({ machine: "brian@dev.internal", root: "project", rootPath, path: "a.ts" })
  expect(receipt.observedRevision).toBe((await backend.read({ sessionId: "one", machine: "brian@dev.internal", root: "project", path: "a.ts" }, { ...ctx, caller: { kind: "user" } })).revision)
  expect(receipt.revision).toBe(claimed)
  expect(receipt.observedRevision).not.toBe(receipt.revision)

  const explicit = await backend.reveal({ root: "alternate", path: "a.ts" }, ctx)
  expect(rootCalls).toBe(3) // one default reveal, the ordinary verification read, one explicit reveal
  expect(explicit.target).toEqual({ machine: "brian@dev.internal", root: "alternate", rootPath: alternatePath, path: "a.ts" })
})

nativeTest("guarded reads refuse a rebound root, changed or missing bytes, while ordinary reads retain parity", async () => {
  const { backend, ctx, file, roots } = fixture()
  const initial = await backend.read(file("one"), ctx)
  const guarded = { ...file("one"), expectedRootPath: roots.one!.absolutePath, expectedRevision: initial.revision }
  expect(await backend.read(guarded, ctx)).toEqual(initial)

  const replacement = tempRoot("pair-rebound-")
  writeFileSync(join(replacement, "a.ts"), "one\n")
  roots.one = { ...roots.one!, absolutePath: replacement }
  await expect(backend.read(guarded, ctx)).rejects.toThrow("root mapping changed")
  expect((await backend.read(file("one"), ctx)).text).toBe("one\n")

  roots.one = { ...roots.one!, absolutePath: guarded.expectedRootPath }
  writeFileSync(join(roots.one.absolutePath, "a.ts"), "changed\n")
  await expect(backend.read(guarded, ctx)).rejects.toThrow("source revision changed")
  expect((await backend.read(file("one"), ctx)).text).toBe("changed\n")

  unlinkSync(join(roots.one.absolutePath, "a.ts"))
  await expect(backend.read(guarded, ctx)).rejects.toThrow()
})

nativeTest("invalid reveal inputs and a failed cue callback produce no successful receipt", async () => {
  const { backend, agent } = fixture()
  await expect(backend.reveal({ path: "a.ts", startLine: 1 }, agent("one"))).rejects.toThrow("complete range")
  await expect(backend.reveal({ path: "../a.ts" }, agent("one"))).rejects.toThrow()

  const rootPath = tempRoot("pair-cue-failure-")
  writeFileSync(join(rootPath, "a.ts"), "one\n")
  const failed = createDeskBackend(tend, { runtime: stationIoFixture().io, commands: stationIoFixture().io.commands(tend),
    rootFor: () => ({ name: "project", label: "Project", absolutePath: rootPath }),
    cued: async () => { throw new Error("redraw failed") },
  })
  await expect(failed.reveal({ path: "a.ts" }, agent("one"))).rejects.toThrow("redraw failed")
})

/* DK-12: Tend watches no filesystem — the desk polls git only while its
   file region is looking — so an agent saying it moved its own tree is the
   sure way the desk hears. It reads nothing and changes nothing — the value
   moving IS the message. */
nativeTest("only an agent says its own tree moved, and the value always moves so two in one millisecond still differ", async () => {
  const { backend, ctx, agent, cued } = fixture()
  await expect(backend.moved(ctx)).rejects.toThrow("agent")
  const one = await backend.moved(agent("one"))
  expect(one.sessionId).toBe("one")
  /* The owner is told to redraw, exactly as a cue tells it. */
  expect(cued).toEqual([["one", "two", "foreign", "pending"]])
  expect(backend.treesMoved(ctx.sessions).one).toBe(one.at)
  expect(backend.treesMoved(ctx.sessions).two).toBeUndefined()

  /* A second move is a different value even inside the same millisecond —
     the desk compares with the last it saw, so an equal one would be
     silent and the folders would never be asked for again. */
  const two = await backend.moved(agent("one"))
  expect(two.at > one.at).toBe(true)

  /* A workspace is not needed to say a tree moved: a Worker still being
     provisioned may check something out before its root is drawn. */
  await expect(backend.moved(agent("pending"))).resolves.toMatchObject({ sessionId: "pending" })

  /* It leaves with its session, like a cue. */
  expect(Object.keys(backend.treesMoved(ctx.sessions.filter((session) => session.id !== "one")))).not.toContain("one")
})

nativeTest("completion is decided per root: off with the owner's reason, off where process-group retirement is unproven, on only where every proof stands", async () => {
  const one = tempRoot("pair-lsp-")
  writeFileSync(join(one, "a.ts"), "const a = 1\n")
  const root: DeskRoot = { name: "worker:one", label: "monorepo · main", absolutePath: one }
  const configuration = { roots: { "worker:one": one }, root: "worker:one", executable: process.execPath, args: [], tsserverPath: join(one, "tsserver.js") }
  const sessions: StationProps["sessions"] = [{ id: "one", machine: "local", displayName: "one", alive: true }]
  const ctx: ActionProps = { id: "workers", title: "Workers", machine: "local", sessions, requests: [], asked: [], fallback: null, caller: { kind: "user" } }
  const input = { sessionId: "one", machine: "local", root: "worker:one", path: "a.ts", editorId: "e", version: 1, text: "const a = 1\n", line: 1, column: 0 }

  const reasoned = createDeskBackend(tend, { runtime: stationIoFixture().io, commands: stationIoFixture().io.commands(tend), rootFor: () => root, typescriptFor: () => ({ reason: "monorepo · main carries no tsserver; completion is off." }) })
  expect(reasoned.filesEntry(root).lsp).toEqual({ kind: "off", reason: "monorepo · main carries no tsserver; completion is off." })
  await expect(reasoned.complete(input, ctx)).rejects.toThrow("carries no tsserver")

  const configured = createDeskBackend(tend, { runtime: stationIoFixture().io, commands: stationIoFixture().io.commands(tend), rootFor: () => root, typescriptFor: () => ({ configuration }) })
  if (isProvenProcessGroupPlatform()) {
    expect(configured.filesEntry(root).lsp).toEqual({ kind: "on" })
  } else {
    /* Linux x64 today: the files are served, completion refuses with the helper's own reason. */
    expect(configured.filesEntry(root).lsp).toEqual({ kind: "off", reason: UNPROVEN_PROCESS_GROUP })
    await expect(configured.complete(input, ctx)).rejects.toThrow(UNPROVEN_PROCESS_GROUP)
    expect((await configured.read(input, ctx)).text).toBe("const a = 1\n")
  }
  /* A configuration that does not name the root is not served for it. */
  const misnamed = createDeskBackend(tend, { runtime: stationIoFixture().io, commands: stationIoFixture().io.commands(tend), rootFor: () => root, typescriptFor: () => ({ configuration: { ...configuration, roots: { other: "/elsewhere" } } }) })
  expect(misnamed.filesEntry(root).lsp.kind).toBe("off")
})


test("all file actions refuse a historical foreign session before resolving its root", async () => {
  let rootCalls = 0
  const backend = createDeskBackend(tend, { runtime: stationIoFixture().io, commands: stationIoFixture().io.commands(tend), rootFor: () => { rootCalls++; return null } })
  const ctx: ActionProps = { id: "workers", title: "Workers", machine: "local", sessions: [{ id: "old", machine: "brian@dev.internal", displayName: "Old", alive: false }], requests: [], asked: [], fallback: null, caller: { kind: "agent", sessionId: "old" } }
  const file = { sessionId: "old", machine: "brian@dev.internal", root: "worker:old", path: "a.ts" }
  for (const call of [
    () => backend.list(file, ctx),
    () => backend.read(file, ctx),
    () => backend.save({ ...file, text: "edit", expectedRevision: "a".repeat(64) }, ctx),
    () => backend.complete({ ...file, editorId: "e", version: 1, text: "", line: 1, column: 0 }, ctx),
    () => backend.reveal(file, ctx),
  ]) await expect(call()).rejects.toThrow("does not match this station’s machine (local)")
  expect(rootCalls).toBe(0)
  await expect(backend.list(file, { ...ctx, machine: undefined } as unknown as ActionProps)).rejects.toThrow("execution machine is unavailable")
})

/** A runner that spawns for real — git in a temp repository — under the
 *  same authority the backend's other actions stand on. */
const spawning = {
  run: async (argv: readonly string[], options?: { cwd?: string }) => {
    const child = Bun.spawn([...argv], { cwd: options?.cwd, stdout: "pipe", stderr: "pipe" })
    const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    return { exitCode, stdout, stderr }
  },
}
const git = (cwd: string, ...args: string[]) => {
  const ran = Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], { cwd })
  if (ran.exitCode !== 0) throw new Error(ran.stderr.toString())
}

nativeTest("status answers git's branch, head and changes for the session's own root; a root that is no repository answers none; another session's root is refused", async () => {
  const { roots, ctx } = fixture()
  const backend = createDeskBackend(tend, { runtime: stationIoFixture().io, rootFor: (sessionId) => roots[sessionId] ?? null, commands: spawning })
  const one = roots.one!.absolutePath
  git(one, "init", "-q", "-b", "main")
  git(one, "add", "a.ts")
  git(one, "commit", "-q", "-m", "first")
  const clean = await backend.status({ sessionId: "one", root: "worker:one" }, ctx)
  expect(clean).toMatchObject({ kind: "git", branch: "main", changes: [], truncated: false })
  expect((clean as { head: string }).head).toMatch(/^[0-9a-f]{40}$/)
  writeFileSync(join(one, "a.ts"), "edited\n")
  writeFileSync(join(one, "b.ts"), "new\n")
  const dirty = await backend.status({ sessionId: "one", root: "worker:one" }, ctx)
  expect(dirty).toMatchObject({
    kind: "git",
    branch: "main",
    changes: [
      { path: "a.ts", kind: "modified", staged: false },
      { path: "b.ts", kind: "untracked", staged: false },
    ],
  })
  expect((dirty as { fingerprint: string }).fingerprint).not.toBe((clean as { fingerprint: string }).fingerprint)
  /* A file already changed, written again, leaves git's list as it was:
     the fingerprint still moves, or an open editor never reads the agent's
     next edit. */
  writeFileSync(join(one, "a.ts"), "edited again\n")
  const again = await backend.status({ sessionId: "one", root: "worker:one" }, ctx)
  expect((again as { fingerprint: string }).fingerprint).not.toBe((dirty as { fingerprint: string }).fingerprint)
  expect((await backend.status({ sessionId: "one", root: "worker:one" }, ctx) as { fingerprint: string }).fingerprint).toBe((again as { fingerprint: string }).fingerprint)
  git(one, "checkout", "-q", "-b", "feat/x")
  expect(await backend.status({ sessionId: "one", root: "worker:one" }, ctx)).toMatchObject({ kind: "git", branch: "feat/x" })
  /* Two's root was never `git init`ed. */
  expect(await backend.status({ sessionId: "two", root: "worker:two" }, ctx)).toEqual({ kind: "none", reason: "Not a git repository." })
  await expect(backend.status({ sessionId: "one", root: "worker:two" }, ctx)).rejects.toThrow("not this session’s")
  await expect(backend.status({ sessionId: "pending", root: "worker:pending" }, ctx)).rejects.toThrow(NO_WORKSPACE)
})

nativeTest("index lists typed files and folders from the held root, including ignored entries and excluding git metadata", async () => {
  const { roots, ctx } = fixture()
  const backend = createDeskBackend(tend, { runtime: stationIoFixture().io, rootFor: (sessionId) => roots[sessionId] ?? null, commands: spawning })
  const one = roots.one!.absolutePath
  mkdirSync(join(one, "lib", "deep"), { recursive: true })
  mkdirSync(join(one, "node_modules", "dep"), { recursive: true })
  writeFileSync(join(one, "lib", "deep", "b.ts"), "b\n")
  writeFileSync(join(one, "node_modules", "dep", "index.js"), "x\n")
  writeFileSync(join(one, ".gitignore"), "node_modules/\nignored.log\n")
  writeFileSync(join(one, "ignored.log"), "noise\n")
  git(one, "init", "-q", "-b", "main")
  git(one, "add", "a.ts", ".gitignore")
  git(one, "commit", "-q", "-m", "first")
  writeFileSync(join(one, "untracked.md"), "new\n")
  unlinkSync(join(one, "a.ts"))
  const oneIndex = await backend.index({ sessionId: "one", root: "worker:one" }, ctx)
  expect(oneIndex.paths).toEqual([".gitignore", "ignored.log", "lib/deep/b.ts", "node_modules/dep/index.js", "untracked.md"])
  expect(oneIndex.rows).toContainEqual({ path: "lib", kind: "directory" })
  expect(oneIndex.rows).toContainEqual({ path: "lib/deep", kind: "directory" })
  expect(oneIndex.rows.some((row) => row.path === ".git" || row.path.startsWith(".git/"))).toBe(false)
  expect(oneIndex.partialReasons).toEqual([])
  /* Two's root is no repository; the same root-bound lister finds ignored
     and empty directories as well as files. */
  const two = roots.two!.absolutePath
  mkdirSync(join(two, "src", "x"), { recursive: true })
  mkdirSync(join(two, "node_modules"), { recursive: true })
  writeFileSync(join(two, "src", "x", "c.ts"), "c\n")
  writeFileSync(join(two, "node_modules", "d.js"), "d\n")
  const twoIndex = await backend.index({ sessionId: "two", root: "worker:two" }, ctx)
  expect(twoIndex.paths).toEqual(["a.ts", "node_modules/d.js", "src/x/c.ts"])
  expect(twoIndex.rows).toContainEqual({ path: "src", kind: "directory" })
  expect(twoIndex.rows).toContainEqual({ path: "src/x", kind: "directory" })
  expect(twoIndex.rows).toContainEqual({ path: "node_modules", kind: "directory" })
  expect(twoIndex.partialReasons).toEqual([])
  await expect(backend.index({ sessionId: "pending", root: "worker:pending" }, ctx)).rejects.toThrow(NO_WORKSPACE)
})

const darwinTest = isProvenProcessGroupPlatform() ? nativeTest : test.skip

darwinTest("symbols asks the language server across the workspace — opening the anchor file first when it holds none — and keeps only what is under the root and outside node_modules; where completion is off, symbols are off in the same words", async () => {
  const { roots, ctx } = fixture()
  const one = roots.one!.absolutePath
  mkdirSync(join(one, "lib"), { recursive: true })
  writeFileSync(join(one, "lib", "scope.ts"), "export const scopeOf = 1\n")
  writeFileSync(join(one, "tsserver.js"), "")
  const events = join(one, "events")
  writeFileSync(events, "")
  const configuration = { roots: { "worker:one": one }, root: "worker:one", executable: process.execPath, args: [new URL("./lsp-symbols-fixture.ts", import.meta.url).pathname, one, events], tsserverPath: join(one, "tsserver.js"), requestTimeoutMs: 3000 }
  const retiring: Array<() => Promise<void>> = []
  const owner = { manage: (start: () => { result: Promise<unknown>; teardown(): void | Promise<void> }) => { const owned = start(); retiring.push(async () => { await owned.teardown() }); return owned.result } } as unknown as Pick<Tend, "manage">
  let childExited: Promise<number> | undefined
  const completionIo = stationIoFixture({ spawn: ((argv: string[], options: { cwd: string; env: Record<string, string | undefined>; detached: true; stdin: "pipe"; stdout: "pipe"; stderr: "pipe" }) => {
    const child = Bun.spawn(argv, options)
    childExited = child.exited
    return child
  }) as typeof Bun.spawn })
  try {
    const backend = createDeskBackend(owner, { runtime: completionIo.io, commands: stationIoFixture().io.commands(owner), rootFor: (sessionId) => roots[sessionId] ?? null, typescriptFor: () => ({ configuration }) })
    const found = await backend.symbols({ sessionId: "one", root: "worker:one", query: "scope", anchorPath: "lib/scope.ts" }, ctx)
    expect(found).toEqual({
      symbols: [
        { name: "scopeOf", kind: "function", path: "lib/scope.ts", line: 5, column: 16, container: "lib" },
        { name: "Scope", kind: "class", path: "lib/scope.ts", line: 11, column: 13 },
      ],
      truncated: false,
    })
    expect(readFileSync(events, "utf8").split("\n").filter(Boolean)).toEqual([`open file://${one}/lib/scope.ts v0`, "symbol scope"])
    /* A second ask opens nothing more: the server already holds a file. */
    await backend.symbols({ sessionId: "one", root: "worker:one", query: "Scope", anchorPath: "lib/scope.ts" }, ctx)
    expect(readFileSync(events, "utf8").split("\n").filter(Boolean)).toEqual([`open file://${one}/lib/scope.ts v0`, "symbol scope", "symbol Scope"])
    await expect(backend.symbols({ sessionId: "one", root: "worker:one", query: "" }, ctx)).rejects.toThrow("Invalid symbol query")
  } finally {
    for (const retire of retiring) {
      const retired = retire()
      await completionIo.clock.advance(500)
      await childExited
      await completionIo.clock.advance(1_500)
      await retired
    }
  }
  const off = createDeskBackend(tend, { runtime: stationIoFixture().io, commands: stationIoFixture().io.commands(tend), rootFor: (sessionId) => roots[sessionId] ?? null, typescriptFor: () => ({ reason: "monorepo · main carries no tsserver; completion is off." }) })
  await expect(off.symbols({ sessionId: "one", root: "worker:one", query: "scope" }, ctx)).rejects.toThrow("carries no tsserver")
})

nativeTest("grep finds the lines holding the words — git's grep over tracked and untracked files in a repository, grep -r outside one — case mattering only with a capital", async () => {
  const { roots, ctx } = fixture()
  const backend = createDeskBackend(tend, { runtime: stationIoFixture().io, rootFor: (sessionId) => roots[sessionId] ?? null, commands: spawning })
  const one = roots.one!.absolutePath
  git(one, "init", "-q", "-b", "main")
  writeFileSync(join(one, "a.ts"), "const scope = 1\nexport { scope }\n")
  git(one, "add", "a.ts")
  git(one, "commit", "-q", "-m", "first")
  mkdirSync(join(one, "lib"), { recursive: true })
  writeFileSync(join(one, "lib", "new.ts"), "// Scope, untracked\n")
  writeFileSync(join(one, ".gitignore"), "ignored.ts\n")
  writeFileSync(join(one, "ignored.ts"), "scope in an ignored file\n")
  expect(await backend.grep({ sessionId: "one", root: "worker:one", query: "scope" }, ctx)).toEqual({
    hits: [
      { path: "a.ts", line: 1, column: 6, text: "const scope = 1" },
      { path: "a.ts", line: 2, column: 9, text: "export { scope }" },
      { path: "lib/new.ts", line: 1, column: 3, text: "// Scope, untracked" },
    ],
    truncated: false,
  })
  expect((await backend.grep({ sessionId: "one", root: "worker:one", query: "Scope" }, ctx)).hits.map((hit) => hit.path)).toEqual(["lib/new.ts"])
  expect(await backend.grep({ sessionId: "one", root: "worker:one", query: "nowhere-at-all" }, ctx)).toEqual({ hits: [], truncated: false })
  /* Two's root is no repository. */
  const two = roots.two!.absolutePath
  mkdirSync(join(two, "src"), { recursive: true })
  writeFileSync(join(two, "src", "b.ts"), "let Two = 2\n")
  expect(await backend.grep({ sessionId: "two", root: "worker:two", query: "two" }, ctx)).toEqual({ hits: [{ path: "a.ts", line: 1, column: 0, text: "two" }, { path: "src/b.ts", line: 1, column: 4, text: "let Two = 2" }], truncated: false })
})


test("a completion process that ignores termination is killed when the injected grace ends", async () => {
  const exited = Promise.withResolvers<void>()
  let alive = true
  const { io, clock } = stationIoFixture({ signal: (_pid, signal) => {
    if (!alive) throw Object.assign(new Error("The process group exited."), { code: "ESRCH" })
    if (signal === "SIGKILL") { alive = false; exited.resolve() }
    return true
  } })
  const retired = retireProcessGroup(42, exited.promise, io)
  await clock.advance(499)
  expect(alive).toBe(true)
  await clock.advance(1)
  expect(alive).toBe(false)
  await clock.advance(10)
  await retired
  expect(clock.armed()).toBe(0)
})
