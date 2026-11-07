import { messageOf } from "./lib/errors"
import { runChecked, type ManagedCommandResult } from "./lib/managed-command"

export type ReleaseIo = {
  run(argv: readonly string[]): Promise<ManagedCommandResult>
  log(line: string): void
}

const RUNNING = /^(alpha\.\d+) is running$/

const runningVersion = async (status: () => Promise<{ line: string }>, io: ReleaseIo): Promise<string | null> => {
  const answer = await status().catch((error: unknown) => {
    io.log(`no install check: Tend did not say which build runs: ${messageOf(error)}`)
    return null
  })
  if (answer === null) return null
  const version = RUNNING.exec(answer.line.trim())?.[1] ?? null
  if (version === null) io.log(`no install check: "${answer.line}" names no running build`)
  return version
}

const builtCommitOf = async (io: ReleaseIo, version: string): Promise<string> => {
  await runChecked(io, ["git", "fetch", "--quiet", "--tags", "origin"])
  const tags = (await runChecked(io, ["git", "tag", "--list", `v*-${version}`])).split("\n").map((tag) => tag.trim()).filter((tag) => tag.length > 0)
  if (tags.length !== 1) throw new Error(tags.length === 0 ? `no tag names the build of ${version}` : `${tags.join(", ")} all name ${version}`)
  return (await runChecked(io, ["git", "rev-parse", `${tags[0]}^{commit}`])).trim()
}

export const carryingRelease = async (
  io: ReleaseIo,
  status: () => Promise<{ line: string }>,
  known: Map<string, string>,
  waiting: readonly { id: string; commit: string }[],
): Promise<string[]> => {
  const version = await runningVersion(status, io)
  if (version === null) return []
  let built = known.get(version) ?? null
  if (built === null) {
    built = await builtCommitOf(io, version).catch((error: unknown) => {
      io.log(`no install check: git found no commit ${version} was built from: ${messageOf(error)}`)
      return null
    })
    if (built === null) return []
    known.set(version, built)
  }
  const carried: string[] = []
  for (const { id, commit } of waiting) {
    const asked = await io.run(["git", "merge-base", "--is-ancestor", commit, built])
    if (asked.exitCode === 0) carried.push(id)
    else if (asked.exitCode !== 1) io.log(`${id}: git could not tell whether ${version} carries ${commit}: ${asked.stderr.trim()}`)
  }
  return carried
}
