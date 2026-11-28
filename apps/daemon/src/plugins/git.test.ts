import { afterAll, describe, expect, test } from "bun:test"
import { mkdtemp, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"

import { command, succeeded, type World } from "../../../../packages/world/src/index"
import { realWorld } from "../../../../packages/world/src/real"
import { gitReach } from "../git-reach"
import { gitFetch } from "./git"

const world: World = realWorld()

const made: string[] = []

afterAll(async () => {
  for (const path of made) await rm(path, { recursive: true })
})

const reach = () => [...gitReach(world.env), ["GIT_CONFIG_GLOBAL", "/dev/null"], ["GIT_CONFIG_NOSYSTEM", "1"]] as const

const git = async (cwd: string, args: readonly string[]): Promise<string> => {
  const output = await world.processes.run({ ...command("git", ["-c", "user.name=Someone", "-c", "user.email=someone@example.com", "-c", "commit.gpgsign=false", ...args], cwd), env: reach() }, null)
  if (!succeeded(output)) throw new Error(new TextDecoder().decode(output.stderr))
  return new TextDecoder().decode(output.stdout).trim()
}

const repository = async () => {
  const root = await realpath(await mkdtemp(`${tmpdir()}/plugin-source-`))
  made.push(root)
  await git(root, ["init", "--quiet", "--initial-branch=main"])
  await world.files.writeAtomic(`${root}/plugin.json`, new TextEncoder().encode("first"))
  await git(root, ["add", "."])
  await git(root, ["commit", "--quiet", "-m", "first"])
  const first = await git(root, ["rev-parse", "HEAD"])
  await world.files.writeAtomic(`${root}/plugin.json`, new TextEncoder().encode("second"))
  await git(root, ["commit", "--quiet", "-am", "second"])
  const scratch = await realpath(await mkdtemp(`${tmpdir()}/plugin-fetches-`))
  made.push(scratch)
  return { root, first, second: await git(root, ["rev-parse", "HEAD"]), scratch }
}

describe("fetching a plugin's git address", () => {
  test("with no commit asked it checks out the newest and names it whole; asked for a commit it checks out that one; done leaves nothing behind", async () => {
    const { root, first, second, scratch } = await repository()
    const fetch = gitFetch(world, scratch, () => gitReach(world.env))
    const signal = new AbortController().signal
    const newest = await fetch(root, null, signal)
    const older = await fetch(root, first, signal)
    if (newest.kind !== "fetched" || older.kind !== "fetched") throw new Error(JSON.stringify([newest, older]))
    const texts = [new TextDecoder().decode(await world.files.read(`${newest.folder}/plugin.json`)), new TextDecoder().decode(await world.files.read(`${older.folder}/plugin.json`))]
    await newest.done()
    await older.done()
    expect([newest.revision, older.revision, texts, await world.files.list(scratch)]).toEqual([second, first, ["second", "first"], []])
  })

  test("an address that cannot be fetched, and a commit it does not hold, are refused in words and leave nothing behind", async () => {
    const { root, scratch } = await repository()
    const fetch = gitFetch(world, scratch, () => gitReach(world.env))
    const signal = new AbortController().signal
    const missing = await fetch(`${root}-gone`, null, signal)
    const absent = await fetch(root, "ab".repeat(20), signal)
    expect([missing.kind === "refused" ? missing.why.split(":")[0] : missing.kind, absent.kind === "refused" ? absent.why.split(":")[0] : absent.kind, await world.files.list(scratch)]).toEqual([`${root}-gone could not be fetched`, `${root} holds no commit ${"ab".repeat(20)}`, []])
  })
})
