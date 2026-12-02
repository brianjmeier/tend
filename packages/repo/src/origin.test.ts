import { afterAll, describe, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { branchRef, parseBranch, type Branch, type Command, type Processes } from "../../world/src/index"
import { realWorld } from "../../world/src/real"
import { parseRemote, signedOutWords, type Remote, type Repo, type RepoDir } from "./index"
import { gitRepo, type Origins } from "./real"

const world = realWorld()
const decoder = new TextDecoder()
const encoder = new TextEncoder()
const ROOT = await realpath(await mkdtemp(join(tmpdir(), "tend-origin-")))
const SERVED = join(ROOT, "served")
const SIGNED = join(ROOT, "signed-bin")
const WRONG = join(ROOT, "wrong-bin")
const OUT = join(ROOT, "out-bin")
const WHERE = "Moss's bench"
const SECRET = "bench-secret-only"
const ON_PATH = "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin"
let made = 0

const BENCH_ENV: readonly (readonly [string, string])[] = [
  ["PATH", ON_PATH],
  ["GIT_CONFIG_NOSYSTEM", "1"],
  ["GIT_CONFIG_GLOBAL", "/dev/null"],
  ["GIT_AUTHOR_NAME", "Bench"],
  ["GIT_AUTHOR_EMAIL", "bench@example.invalid"],
  ["GIT_COMMITTER_NAME", "Bench"],
  ["GIT_COMMITTER_EMAIL", "bench@example.invalid"],
]

const sh = async (args: readonly string[], cwd: string, stdin: string): Promise<string> => {
  const cmd: Command = { program: "git", args: ["-c", "core.hooksPath=/dev/null", ...args], cwd, env: BENCH_ENV, stdin: encoder.encode(stdin) }
  const output = await world.processes.run(cmd, null)
  if (output.exit.kind !== "code" || output.exit.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${decoder.decode(output.stderr)}`)
  return decoder.decode(output.stdout).trim()
}

const benchGit = (args: readonly string[], cwd: string): Promise<string> => sh(args, cwd, "")

const BACKEND = join(await benchGit(["--exec-path"], "/"), "git-http-backend")

const authorized = (request: Request): boolean => request.headers.get("authorization") === `Basic ${btoa(`fern:${SECRET}`)}`

const cgi = async (request: Request): Promise<Response> => {
  const url = new URL(request.url)
  const body = new Uint8Array(await request.arrayBuffer())
  const env: Record<string, string> = {
    PATH: ON_PATH,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_PROJECT_ROOT: SERVED,
    GIT_HTTP_EXPORT_ALL: "1",
    PATH_INFO: url.pathname,
    QUERY_STRING: url.search.slice(1),
    REQUEST_METHOD: request.method,
    CONTENT_TYPE: request.headers.get("content-type") ?? "",
    CONTENT_LENGTH: `${body.length}`,
    HTTP_CONTENT_ENCODING: request.headers.get("content-encoding") ?? "",
    GIT_PROTOCOL: request.headers.get("git-protocol") ?? "",
    REMOTE_USER: "fern",
    REMOTE_ADDR: "127.0.0.1",
  }
  const ran = Bun.spawn({ cmd: [BACKEND], env, stdin: body, stdout: "pipe", stderr: "ignore" })
  const out = new Uint8Array(await new Response(ran.stdout).arrayBuffer())
  await ran.exited
  const text = decoder.decode(out)
  const split = text.indexOf("\r\n\r\n") >= 0 ? text.indexOf("\r\n\r\n") : text.indexOf("\n\n")
  const gap = text.startsWith("\r\n\r\n", split) ? 4 : 2
  const headerBytes = encoder.encode(text.slice(0, split)).length
  const headers = new Headers()
  let status = 200
  for (const line of text.slice(0, split).split(/\r?\n/)) {
    const at = line.indexOf(":")
    const [name, value] = [line.slice(0, at).trim(), line.slice(at + 1).trim()]
    if (name.toLowerCase() === "status") status = Number(value.split(" ")[0])
    else headers.set(name, value)
  }
  return new Response(out.slice(headerBytes + gap), { status, headers })
}

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (request) => (authorized(request) ? cgi(request) : new Response("signed in or not at all\n", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="bench"' } })),
})

const WEB = `http://127.0.0.1:${server.port}`

const ORIGINS: Origins = { web: WEB, ssh: "github.invalid", cli: "gh" }

afterAll(async () => {
  await server.stop(true)
  await rm(ROOT, { recursive: true, force: true })
})

const standIn = async (bin: string, password: string | null): Promise<void> => {
  await mkdir(bin, { recursive: true })
  const answer = password === null ? "" : `[ "$3" = get ] && printf 'username=fern\\npassword=%s\\n' '${password}'\n`
  const status = password === null ? 1 : 0
  await writeFile(join(bin, "gh"), `#!/bin/sh\nif [ "$1 $2" = "auth status" ]; then exit ${status}; fi\ncat >/dev/null\n${answer}exit 0\n`)
  await chmod(join(bin, "gh"), 0o755)
}

await standIn(SIGNED, SECRET)
await standIn(WRONG, "not-the-one")
await standIn(OUT, null)

const reachWith = (bin: string | null): readonly (readonly [string, string])[] => [["PATH", bin === null ? ON_PATH : `${bin}:${ON_PATH}`]]

const branch = (text: string): Branch => parseBranch(text) as Branch

type Shed = {
  readonly bare: string
  readonly address: Remote
  readonly folder: Remote
  readonly under: string
  readonly base: string
}

const tipOf = (bare: string, on: string): Promise<string> => benchGit(["--git-dir", bare, "rev-parse", `refs/heads/${on}`], "/")

const commitIn = async (at: string, name: string): Promise<string> => {
  await writeFile(join(at, name), `${name}\n`)
  await benchGit(["add", "-A"], at)
  await benchGit(["commit", "--quiet", "-m", name], at)
  return benchGit(["rev-parse", "HEAD"], at)
}

const shed = async (origin: (address: string) => string): Promise<Shed> => {
  made += 1
  const bare = join(SERVED, `${made}`, "o", "shed.git")
  const folder = join(ROOT, `${made}`, "work", "shed")
  await benchGit(["init", "--quiet", "--bare", "--initial-branch=main", "--", bare], "/")
  await benchGit(["--git-dir", bare, "config", "http.receivepack", "true"], "/")
  const seed = join(ROOT, `${made}`, "seed")
  await benchGit(["clone", "--quiet", "--", bare, seed], "/")
  await commitIn(seed, "README")
  await benchGit(["push", "--quiet", "origin", "HEAD:refs/heads/main"], seed)
  await benchGit(["switch", "--quiet", "-c", "fix-gate"], seed)
  await commitIn(seed, "GATE")
  await benchGit(["push", "--quiet", "origin", "fix-gate"], seed)
  await benchGit(["clone", "--quiet", "--branch", "main", "--", bare, folder], "/")
  await benchGit(["switch", "--quiet", "-c", "moss-wip"], folder)
  await commitIn(folder, "WIP")
  const address = `${WEB}/${made}/o/shed.git`
  await benchGit(["remote", "set-url", "origin", origin(address)], folder)
  return { bare, address: parseRemote(address) as Remote, folder: parseRemote(folder) as Remote, under: join(ROOT, `${made}`, "tend"), base: join(ROOT, `${made}`, "trees") }
}

const answered = <A extends { readonly kind: string }, K extends A["kind"]>(answer: A, kind: K): Extract<A, { readonly kind: K }> => {
  if (answer.kind !== kind) throw new Error(`answered ${JSON.stringify(answer)}, not ${kind}`)
  return answer as Extract<A, { readonly kind: K }>
}

const ensured = async (repo: Repo, remote: Remote): Promise<RepoDir> => answered(await repo.ensure(remote, null), "ensured").dir

const remotesOf = async (repo: Repo): Promise<readonly string[]> => answered(await repo.clones(), "clones").clones.map((one) => one.remote)

const watched = (commands: Command[]): Processes => ({ ...world.processes, run: (cmd, signal) => { commands.push(cmd); return world.processes.run(cmd, signal) } })

describe("a folder that is a checkout of a GitHub repository", () => {
  test("is worked against that repository: the worktree starts from its default branch, moves onto its branches and pushes to it", async () => {
    const made = await shed((address) => address)
    const repo = gitRepo(world, made.under, () => reachWith(SIGNED), ORIGINS, WHERE)
    const dir = await ensured(repo, made.folder)
    const at = join(made.base, "fern")
    answered(await repo.addWorktree(dir, branch("fern"), at), "added")
    const started = await benchGit(["rev-parse", "HEAD"], at)
    answered(await repo.move(at, branch("fix-gate"), "open", null), "moved")
    const mine = await commitIn(at, "FIXED")
    answered(await repo.push(at, { to: branchRef(branch("fix-gate")), lease: null }, null), "pushed")

    expect(await remotesOf(repo)).toEqual([made.address])
    expect(answered(await repo.checkout(at), "checkout").checkout.remote).toBe(made.address)
    expect(started).toBe(await tipOf(made.bare, "main"))
    expect(await tipOf(made.bare, "fix-gate")).toBe(mine)
    expect(await benchGit(["branch", "--list", "fix-gate", "fern"], made.folder)).toBe("")
  })

  test("a folder with no origin, a bare repository, and an origin that is not GitHub each stay as asked", async () => {
    const none = await shed((address) => address)
    await benchGit(["remote", "remove", "origin"], none.folder)
    const other = await shed(() => "https://example.invalid/o/shed.git")
    await benchGit(["--git-dir", none.bare, "remote", "add", "origin", none.address], "/")
    const repo = gitRepo(world, none.under, () => reachWith(SIGNED), ORIGINS, WHERE)
    await ensured(repo, none.folder)
    await ensured(repo, parseRemote(none.bare) as Remote)
    const fetching = await repo.ensure(other.folder, null)

    expect(fetching.kind).toBe("ensured")
    expect([...(await remotesOf(repo))].sort()).toEqual([none.folder, none.bare, other.folder].sort())
  })

  test("an origin that carries a sign-in is answered without it, and no credential reaches an argument, the environment or a fault", async () => {
    const made = await shed((address) => address.replace("http://", `http://fern:${SECRET}@`))
    const commands: Command[] = []
    const repo = gitRepo({ processes: watched(commands), files: world.files }, made.under, () => reachWith(SIGNED), ORIGINS, WHERE)
    const dir = await ensured(repo, made.folder)
    const at = join(made.base, "fern")
    answered(await repo.addWorktree(dir, branch("fern"), at), "added")
    await rm(made.bare, { recursive: true, force: true })
    const fault = await repo.unpushed(at, null)
    const config = decoder.decode(await world.files.read(join(dir.path, "config")))

    expect(await remotesOf(repo)).toEqual([made.address])
    expect(fault.kind).toBe("unreachable")
    expect(JSON.stringify(fault)).not.toContain(SECRET)
    expect(config).not.toContain(SECRET)
    expect(commands.some((cmd) => JSON.stringify([cmd.program, cmd.args, cmd.env]).includes(SECRET))).toBe(false)
  })

  test("with gh not signed in, the fault says so as a fact, names the machine and gives the command to run there, and nothing falls back to the folder", async () => {
    const made = await shed((address) => address)
    const repo = gitRepo(world, made.under, () => reachWith(OUT), ORIGINS, WHERE)
    const fault = await repo.ensure(made.folder, null)

    expect(fault).toEqual({ kind: "signed-out", remote: made.address, cli: "gh", state: "signed-out", where: WHERE })
    expect(fault.kind === "signed-out" ? signedOutWords(fault) : "").toBe(`${made.address} could not be reached: Tend signs in to GitHub through GitHub's CLI, gh, and gh is not signed in on Moss's bench. Run this on Moss's bench, then try again:\ngh auth login`)
  })

  test("with no gh on the PATH git runs with, the fault says gh is missing there", async () => {
    const made = await shed((address) => address)
    const repo = gitRepo(world, made.under, () => [["PATH", "/usr/bin:/bin"]], ORIGINS, WHERE)
    const fault = await repo.ensure(made.folder, null)

    expect(fault).toEqual({ kind: "signed-out", remote: made.address, cli: "gh", state: "missing", where: WHERE })
    expect(fault.kind === "signed-out" ? signedOutWords(fault) : "").toBe(`${made.address} could not be reached: Tend signs in to GitHub through GitHub's CLI, gh, and gh is not on the PATH Tend runs git with on Moss's bench. Install gh there, run this, then try again:\ngh auth login`)
  })

  test("with gh signed in and the origin refusing all the same, the fault is git's own and says nothing of signing in", async () => {
    const made = await shed((address) => address)
    const repo = gitRepo(world, made.under, () => reachWith(WRONG), ORIGINS, WHERE)
    const fault = await repo.ensure(made.folder, null)

    expect(fault.kind).toBe("unreachable")
    expect(fault.kind === "unreachable" ? fault.why : "").not.toContain("gh auth login")
  })

  test("Fern's worktree from the folder's own clone, pushed by hand to the pull request's branch, moves onto that branch with nothing lost", async () => {
    const made = await shed((address) => address)
    const before = gitRepo(world, made.under, () => reachWith(SIGNED), { ...ORIGINS, web: "https://nowhere.invalid" }, WHERE)
    const dir = await ensured(before, made.folder)
    const at = join(made.base, "fern")
    answered(await before.addWorktree(dir, branch("fern"), at), "added")
    await benchGit(["fetch", "--quiet", made.bare, "fix-gate"], at)
    await benchGit(["reset", "--quiet", "--hard", "FETCH_HEAD"], at)
    const byHand = await commitIn(at, "BY-HAND")
    await benchGit(["push", "--quiet", made.bare, "HEAD:refs/heads/fix-gate"], at)
    const wasFolder = await remotesOf(before)

    const after = gitRepo(world, made.under, () => reachWith(SIGNED), ORIGINS, WHERE)
    const moved = await after.move(at, branch("fix-gate"), "open", null)

    expect(wasFolder).toEqual([made.folder])
    expect(moved).toEqual({ kind: "moved", from: branch("fern") })
    expect(await benchGit(["rev-parse", "HEAD"], at)).toBe(byHand)
    expect(await benchGit(["symbolic-ref", "--short", "HEAD"], at)).toBe("fix-gate")
    expect(await benchGit(["rev-parse", "refs/heads/fern"], at)).toBe(byHand)
    expect(await remotesOf(after)).toEqual([made.address])
  })
})
