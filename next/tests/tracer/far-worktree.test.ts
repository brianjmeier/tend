import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve } from "node:path"

import { lines } from "../../packages/programs/src/lines"
import { RUNS_HERE, standInSsh } from "../../packages/pipe/src/stand-in-ssh"
import { startedBy, type Answer, type MachineLink, type TendyLine } from "../../packages/protocol/src/index"
import { MAIN, PROGRAM, programmed, sender, standingIn, type Sent } from "./daemon"
import { installUnder } from "../../packages/world/src/install"

const NEXT = resolve(import.meta.dir, "../..")
const HELPER = resolve(import.meta.dir, "../../apps/helper/src/main.ts")
const ALIAS = "devbox-host"
const READS = 1_600
const STAND_IN_FILES = ["token", "token.writing", "pid", "args", "conversations", "*-seen"]

const GIT_ENV = {
  PATH: "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Bench",
  GIT_AUTHOR_EMAIL: "bench@example.invalid",
  GIT_COMMITTER_NAME: "Bench",
  GIT_COMMITTER_EMAIL: "bench@example.invalid",
}

const git = async (args: readonly string[], cwd: string): Promise<string> => {
  const child = Bun.spawn(["git", "-c", "core.hooksPath=/dev/null", ...args], { cwd, env: GIT_ENV, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err}`)
  return out.trim()
}

const seededRemote = async (root: string): Promise<string> => {
  const bare = `${root}/remote.git`
  const seed = `${root}/seed`
  await git(["init", "--quiet", "--bare", "--initial-branch=main", "--", bare], root)
  await git(["init", "--quiet", "--initial-branch=main", "--", seed], root)
  await writeFile(`${seed}/README`, "the shelf\n")
  await writeFile(`${seed}/.gitignore`, `${STAND_IN_FILES.join("\n")}\n`)
  await git(["add", "README", ".gitignore"], seed)
  await git(["commit", "--quiet", "-m", "first"], seed)
  await git(["push", "--quiet", bare, "main"], seed)
  return bare
}

const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false)

const until = async <T>(look: () => Promise<T>, holds: (seen: T) => boolean): Promise<T> => {
  let seen = await look()
  for (let reads = 0; reads < READS && !holds(seen); reads += 1) {
    await Bun.sleep(25)
    seen = await look()
  }
  return seen
}

const clonesIn = async (under: string): Promise<readonly string[]> => (await readdir(`${under}/repos`).catch(() => [])).filter((name) => name.endsWith(".git"))

type Seen = {
  readonly unchosen: unknown
  readonly builder: string
  readonly line: TendyLine | null
  readonly worktree: boolean
  readonly head: string
  readonly pushed: Sent
  readonly committed: string
  readonly onRemote: string
  readonly other: Sent
  readonly clones: readonly (readonly string[])[]
  readonly ended: unknown
  readonly removed: boolean
}

const ran = async (root: string): Promise<Seen> => {
  const homeUnder = `${root}/home`
  const farUnder = `${root}/far`
  await mkdir(`${root}/bin`)
  await writeFile(`${root}/bin/ssh`, standInSsh({ [ALIAS]: RUNS_HERE }))
  await chmod(`${root}/bin/ssh`, 0o755)
  await writeFile(`${root}/program`, PROGRAM)
  await chmod(`${root}/program`, 0o755)
  await writeFile(`${root}/far.json`, JSON.stringify({
    helper: [process.execPath, HELPER],
    daemon: [process.execPath, MAIN, "--under", farUnder, "--code", NEXT, "--build", "tracer"],
    log: `${root}/far.log`,
    socket: installUnder(farUnder).linkSocket,
  }))
  const bare = await seededRemote(root)
  const daemon = Bun.spawn([process.execPath, MAIN, "--under", homeUnder, "--code", NEXT, "--build", "tracer", "--far", `${root}/far.json`], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
    env: { ...process.env, PATH: `${root}/bin:${process.env.PATH ?? "/usr/bin:/bin"}` },
  })
  try {
    const first = await lines(daemon.stdout).next()
    if (first.done || !first.value.includes(installUnder(homeUnder).socket)) throw new Error(`Home did not say it listens: ${first.value ?? "it ended"}`)
    const app = await readFile(`${homeUnder}/credentials/app`, "utf8")
    await programmed(installUnder(homeUnder).socket, app, standingIn(`${root}/program`, ["local", "devbox"]))
    const send = sender(installUnder(homeUnder).socket)
    const rpc = async (procedure: string, input: unknown): Promise<unknown> => (await send("POST", `/v1/rpc/${procedure}`, app, input)).body
    const listed = async (): Promise<readonly TendyLine[]> => (await rpc("tendies.list", {})) as readonly TendyLine[]
    const home = (await listed()).find((tendy) => tendy.parent === null)!
    await rpc("settings.write", { tendy: home.id, id: "machines.linked", path: [], value: { devbox: ALIAS } })
    await until(async () => (await rpc("machines.links", {})) as readonly MachineLink[], (links) => links.find((one) => one.machine === "devbox")?.link.kind === "connected")
    const start = (): Promise<unknown> => rpc("tendies.start", { name: null, role: "builder", parent: home.id, brief: "", machine: "devbox", route: null })
    const unchosen = await until(start, (seen) => JSON.stringify(seen).includes("is not chosen"))
    await rpc("settings.write", { tendy: home.id, id: "builder.repository", path: [], value: `file://${bare}` })
    await rpc("settings.write", { tendy: home.id, id: "gate.safety", path: [], value: "yolo" })
    const answer = (await until(start, (seen) => (seen as Answer).kind === "done")) as Answer
    const builder = startedBy(answer)
    if (builder === null) throw new Error(`the Builder did not start on devbox: ${JSON.stringify(answer)}`)
    const worktree = `${farUnder}/worktrees/${builder}`
    const there = await until(() => exists(`${worktree}/token`), (seen) => seen)
    const line = (await until(listed, (seen) => seen.some((tendy) => tendy.id === builder))).find((tendy) => tendy.id === builder) ?? null
    const head = await git(["rev-parse", "--abbrev-ref", "HEAD"], worktree)
    await writeFile(`${worktree}/shelf.txt`, "jam\n")
    await git(["add", "shelf.txt"], worktree)
    await git(["commit", "--quiet", "-m", "jam on the shelf"], worktree)
    const committed = await git(["rev-parse", "HEAD"], worktree)
    const asBuilder = (input: unknown): Promise<Sent> => readFile(`${worktree}/token`, "utf8").then((token) => sender(installUnder(farUnder).socket)("POST", "/v1/rpc/tools.call", token, input))
    const pushed = await asBuilder({ call: "push.push", input: { branch: builder } })
    const onRemote = await git(["--git-dir", bare, "rev-parse", `refs/heads/${builder}`], root).catch((error: unknown) => String(error))
    const other = await asBuilder({ call: "push.push", input: { branch: "main" } })
    const clones = [await clonesIn(homeUnder), await clonesIn(farUnder)]
    const ended = await rpc("tendies.end", { tendy: builder, why: "done" })
    const removed = await until(() => exists(worktree), (seen) => !seen)
    return { unchosen, builder, line, worktree: there, head, pushed, committed, onRemote, other, clones, ended, removed: !removed }
  } finally {
    daemon.kill("SIGTERM")
    await daemon.exited
    const left = Bun.spawnSync(["/bin/ps", "-ax", "-o", "pgid=,command="]).stdout.toString().split("\n").flatMap((one) => {
      const found = /^\s*(\d+)\s+(.*)$/.exec(one)
      return found !== null && found[2]!.includes(root) ? [Number(found[1])] : []
    })
    for (const group of new Set(left)) {
      try {
        process.kill(-group, "SIGKILL")
      } catch {
        expect(group).toBeGreaterThan(0)
      }
    }
  }
}

describe("the tracer: a Builder on devbox works in a worktree of the repository chosen at Home, on two real daemons", () => {
  let root = ""
  let seen: Seen

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-far-worktree-`)
    seen = await ran(root)
  }, 120_000)

  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  test("before builder.repository is chosen at Home the start is refused in Home's words", () => {
    expect(seen.unchosen).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "builder.repository is not chosen, and a builder works in a worktree of the repository it names: choose it in Settings, under Home" } })
  })

  test("chosen at Home only, a Builder started on devbox runs in a worktree under devbox's folder, on the branch named for it, and Home lists it on devbox", () => {
    expect([seen.worktree, seen.head]).toEqual([true, seen.builder])
    expect(seen.line).toMatchObject({ id: seen.builder, role: "builder", machine: "devbox" })
  })

  test("its push, called at devbox with its own token, is run by devbox and done by its git: its branch lands on the remote, and another branch is refused", () => {
    expect([seen.pushed.body, seen.onRemote]).toEqual([{ kind: "done", done: { pushed: `refs/heads/${seen.builder}` } }, seen.committed])
    expect(seen.other.body).toEqual({ kind: "refused", refusal: { kind: { kind: "denied" }, why: `this worktree may push only refs/heads/${seen.builder}, the branch it holds, not refs/heads/main` } })
  })

  test("only devbox cloned the repository, and ended through Home its worktree is gone", () => {
    expect(seen.clones.map((one) => one.length)).toEqual([0, 1])
    expect([seen.ended, seen.removed]).toEqual([{ kind: "done", done: { ended: seen.builder } }, true])
  })
})
