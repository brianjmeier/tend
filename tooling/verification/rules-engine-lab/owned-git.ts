import { lstat, realpath } from "node:fs/promises"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"

type Result = { exitCode: number; stdout: string; stderr: string }
type Options = { cwd?: string }

const branch = (value: string | undefined): value is string =>
  value !== undefined && /^[a-zA-Z0-9][a-zA-Z0-9/_-]{0,249}$/.test(value) && !value.includes("//")
const tracking = (value: string | undefined): boolean => value !== undefined && value.startsWith("refs/remotes/origin/") && branch(value.slice("refs/remotes/origin/".length))
const refspec = (value: string | undefined): boolean => {
  const match = /^\+refs\/heads\/([^:]+):refs\/remotes\/origin\/(.+)$/.exec(value ?? "")
  return match !== null && match[1] === match[2] && branch(match[1])
}
const same = (args: readonly string[], expected: readonly string[]): boolean => args.length === expected.length && args.every((part, index) => part === expected[index])
const localFile = (value: string | undefined): boolean => value === ".env" || value === "supabase/config.toml"
const revision = (value: string | undefined): boolean => value === "HEAD" || value === "origin/HEAD" || value === "@{upstream}" || (value !== undefined && /^[a-f0-9]{40}$/.test(value))
const denied = (): Result => ({ exitCode: 1, stdout: "", stderr: "Git command is outside this lab's owned local workspace operations." })
const inside = (root: string, path: string): boolean => {
  const part = relative(root, resolve(path))
  return part !== ".." && !part.startsWith("../") && !isAbsolute(part)
}

const admitted = (args: readonly string[], origin: string, root: string): { args: string[]; remote: boolean } | null => {
  const [command, ...rest] = args
  if (command === "clone") {
    const short = rest.length === 9 && same(rest.slice(0, 6), ["--depth", "1", "--single-branch", "--no-tags", "--filter=blob:none", "--branch"]) && branch(rest[6])
    const shared = rest.length === 7 && same(rest.slice(0, 4), ["--single-branch", "--no-tags", "--filter=blob:none", "--branch"]) && branch(rest[4])
    if (short && rest[7] === origin && rest[8] === "checkout") return { args: [...args], remote: false }
    if (shared && rest[5] === origin && rest[6] !== undefined && isAbsolute(rest[6]) && inside(root, rest[6])) return { args: [...args], remote: false }
    return null
  }
  if (command === "fetch") {
    if (same(rest.slice(0, 3), ["--depth", "1", "origin"]) && rest.length === 4 && refspec(rest[3])) return { args: [...args], remote: true }
    if (same(rest.slice(0, 2), ["--no-tags", "origin"]) && rest.length === 3 && (refspec(rest[2]) || branch(rest[2]))) return { args: [...args], remote: true }
    return null
  }
  if (command === "reset") return rest.length === 2 && rest[0] === "--hard" && (rest[1] === "FETCH_HEAD" || tracking(rest[1])) ? { args: [...args], remote: false } : null
  if (command === "remote") return same(rest, ["get-url", "origin"]) ? { args: [...args], remote: false } : null
  if (command === "status") return [
    ["--porcelain=v1", "--untracked-files=all"],
    ["--porcelain=v1", "-z", "--untracked-files=all", "--ignored=matching"],
    ["--porcelain=v2", "--branch", "-z", "--untracked-files=all"],
  ].some((format) => same(rest, format)) ? { args: [...args], remote: false } : null
  if (command === "rev-list") return same(rest, ["--max-count=1", "--all", "HEAD", "--not", "--remotes=origin"]) ? { args: [...args], remote: false } : null
  if (command === "branch") return same(rest, ["--show-current"]) ? { args: [...args], remote: false } : null
  if (command === "checkout") return rest.length === 2 && rest[0] === "-B" && branch(rest[1]) ? { args: [...args], remote: false } : null
  if (command === "rev-parse") return (same(rest, ["HEAD"]) || (rest.length === 1 && tracking(rest[0]))) ? { args: [...args], remote: false } : null
  if (command === "symbolic-ref") return same(rest, ["--quiet", "--short", "HEAD"]) ? { args: [...args], remote: false } : null
  if (command === "merge") return rest.length === 3 && rest[0] === "--ff-only" && rest[1] === "--quiet" && tracking(rest[2]) ? { args: [...args], remote: false } : null
  if (command === "merge-base") return rest.length === 2 && rest[0] === "HEAD" && (rest[1] === "origin/HEAD" || rest[1] === "@{upstream}") ? { args: [...args], remote: false } : null
  if (command === "ls-files") return rest.length === 3 && rest[0] === "--error-unmatch" && rest[1] === "--" && localFile(rest[2]) ? { args: [...args], remote: false } : null
  if (command === "diff") return rest.length === 4 && rest[0] === "--unified=0" && revision(rest[1]) && rest[2] === "--" && localFile(rest[3]) ? { args: ["diff", "--no-ext-diff", "--no-textconv", ...rest], remote: false } : null
  if (command === "grep") {
    const prefix = ["-z", "-n", "-I", "--column", "--untracked"]
    const flags = rest.slice(0, prefix.length)
    if (!same(flags, prefix)) return null
    const tail = rest.slice(prefix.length)
    if (tail[0] === "-i") tail.shift()
    return tail.length === 4 && tail[0] === "-F" && tail[1] === "-e" && tail[2] !== undefined && tail[2].length <= 200 && tail[3] === "--" ? { args: [...args], remote: false } : null
  }
  return null
}

export const runOwnedGit = async (root: string, args: readonly string[], options?: Options): Promise<Result> => {
  const origin = `file://${join(root, "origins/fixture-repo.git")}`
  const cwd = options?.cwd ?? root
  let directory = cwd, command = args
  if (args[0] === "-C" && args.length >= 3) { directory = args[1]!; command = args.slice(2) }
  else if (args[0] === "--no-optional-locks") command = args.slice(1)
  let canonicalCwd: string, canonicalDirectory: string
  try { [canonicalCwd, canonicalDirectory] = await Promise.all([realpath(cwd), realpath(directory)]) }
  catch { return denied() }
  if (!inside(root, cwd) || !inside(root, directory) || !inside(root, canonicalCwd) || !inside(root, canonicalDirectory)) return denied()
  const selected = admitted(command, origin, root)
  if (selected === null) return denied()
  if (selected.args[0] !== "clone") {
    const gitDirectory = join(directory, ".git")
    let info: Awaited<ReturnType<typeof lstat>>, canonical: string
    try { [info, canonical] = await Promise.all([lstat(gitDirectory), realpath(gitDirectory)]) }
    catch { return denied() }
    if (!info.isDirectory() || info.isSymbolicLink() || !inside(root, canonical)) return denied()
  }
  if (selected.args[0] === "clone") {
    const destination = resolve(directory, selected.args.at(-1)!)
    let parent: string
    try { parent = await realpath(dirname(destination)) } catch { return denied() }
    if (!inside(root, parent)) return denied()
    try { if ((await lstat(destination)).isSymbolicLink()) return denied() }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") return denied() }
  }
  let canonicalOrigin: string, originInfo: Awaited<ReturnType<typeof lstat>>
  try { [canonicalOrigin, originInfo] = await Promise.all([realpath(join(root, "origins/fixture-repo.git")), lstat(join(root, "origins/fixture-repo.git"))]) }
  catch { return denied() }
  if (!inside(root, canonicalOrigin) || !originInfo.isDirectory() || originInfo.isSymbolicLink()) return denied()
  const env = { HOME: join(root, "home"), PATH: "/usr/bin:/bin", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file", GIT_PROTOCOL_FROM_USER: "0", GIT_TERMINAL_PROMPT: "0", GIT_PAGER: "", GIT_OPTIONAL_LOCKS: "0", GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: "/dev/null", GIT_CONFIG_KEY_1: "core.fsmonitor", GIT_CONFIG_VALUE_1: "false" }
  const run = async (argv: string[]): Promise<Result> => {
    const child = Bun.spawn(["/usr/bin/git", ...argv], { cwd: directory, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    return { exitCode, stdout, stderr }
  }
  if (selected.remote) {
    const verified = await run(["remote", "get-url", "origin"])
    if (verified.exitCode !== 0 || verified.stdout.trim() !== origin) return denied()
  }
  return run(selected.args)
}
