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

const releaseCommitOf = async (io: ReleaseIo, version: string): Promise<string> => {
  await runChecked(io, ["git", "fetch", "--quiet", "origin", "main"])
  const listed = await runChecked(io, ["git", "log", "origin/main", "--fixed-strings", "--grep", `-${version}`, "--format=%H %s"])
  const found = listed.split("\n").map((line) => line.trim().split(" ")).find(([, ...subject]) => {
    const words = subject.join(" ")
    return words.startsWith("chore(release): ") && words.endsWith(`-${version}`)
  })
  if (found?.[0] === undefined) throw new Error(`no commit on origin/main releases ${version}`)
  return found[0]
}

export const carryingRelease = async (
  io: ReleaseIo,
  status: () => Promise<{ line: string }>,
  known: Map<string, string>,
  waiting: readonly { id: string; commit: string }[],
): Promise<string[]> => {
  const version = await runningVersion(status, io)
  if (version === null) return []
  let release = known.get(version) ?? null
  if (release === null) {
    release = await releaseCommitOf(io, version).catch((error: unknown) => {
      io.log(`no install check: git found no release commit for ${version}: ${messageOf(error)}`)
      return null
    })
    if (release === null) return []
    known.set(version, release)
  }
  const carried: string[] = []
  for (const { id, commit } of waiting) {
    const asked = await io.run(["git", "merge-base", "--is-ancestor", commit, release])
    if (asked.exitCode === 0) carried.push(id)
    else if (asked.exitCode !== 1) io.log(`${id}: git could not tell whether ${version} carries ${commit}: ${asked.stderr.trim()}`)
  }
  return carried
}
