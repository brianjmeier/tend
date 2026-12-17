import { afterAll, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import type { Json } from "tend"
import { fetchedRepo } from "../../apps/daemon/src/worktrees/fetched"
import { worktrees } from "../../apps/daemon/src/worktrees/index"
import { BuildId, RoleId, TendyId } from "../../packages/protocol/src/index"
import { parseRemote } from "../../packages/repo/src/index"
import { gitRepo } from "../../packages/repo/src/real"
import { fetchedIn } from "../../packages/tend/src/fetched"
import { ToolkitId } from "../../packages/tend/src/ids"
import { toolkitCaller, type RosterEntry } from "../../packages/tend/src/ports"
import { openTend, type Host, type Store } from "../../packages/tend/src/tend"
import { manualClock } from "../../packages/world/src/fake"
import { GITHUB } from "../../packages/world/src/github"
import { FROM_UNKNOWN, localMachine, parseCommitId, TIP, type BuiltFrom, type Command } from "../../packages/world/src/index"
import { realWorld } from "../../packages/world/src/real"
import { backlogOf, mainRead } from "../own/toolkits/upkeep/backlog"
import type { Board } from "../own/toolkits/upkeep/fixtures"

const world = realWorld()
const decoder = new TextDecoder()
const ROOT = await realpath(await mkdtemp(join(tmpdir(), "tend-upkeep-")))
const FERN = TendyId.spelled("t-fern")
const PATH: readonly (readonly [string, string])[] = [["PATH", process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin"]]
const NOW = Date.parse("2026-01-10T09:00:00Z")

afterAll(async () => {
  await rm(ROOT, { recursive: true, force: true })
})

const git = async (args: readonly string[], cwd: string, at: string): Promise<string> => {
  const dated: readonly (readonly [string, string])[] = [["GIT_AUTHOR_DATE", at], ["GIT_COMMITTER_DATE", at]]
  const env = [...PATH, ["GIT_CONFIG_NOSYSTEM", "1"], ["GIT_CONFIG_GLOBAL", "/dev/null"], ["GIT_AUTHOR_NAME", "Moss"], ["GIT_AUTHOR_EMAIL", "moss@example.invalid"], ["GIT_COMMITTER_NAME", "Moss"], ["GIT_COMMITTER_EMAIL", "moss@example.invalid"], ...dated] as const
  const cmd: Command = { program: "git", args: ["-c", "core.hooksPath=/dev/null", ...args], cwd, env, stdin: new Uint8Array() }
  const output = await world.processes.run(cmd, null)
  if (output.exit.kind !== "code" || output.exit.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${decoder.decode(output.stderr)}`)
  return decoder.decode(output.stdout).trim()
}

const ticket = (id: string, status: string, created: string, title: string, landed: string | null): string =>
  `# ${id} — ${title}\n\nID: ${id}\nStatus: ${status}\nCreated: ${created}\n${landed === null ? "" : `Landed: ${landed}\n`}\n## What\n\nIt is wanted.\n`

const commit = async (work: string, files: Readonly<Record<string, string>>, message: string, at: string): Promise<string> => {
  await Promise.all(Object.entries(files).map(async ([path, text]) => {
    await mkdir(dirname(join(work, path)), { recursive: true })
    await writeFile(join(work, path), text)
  }))
  await git(["add", "-A"], work, at)
  await git(["commit", "--quiet", "-m", message], work, at)
  return git(["rev-parse", "HEAD"], work, at)
}

const memoryStore = (): Store => {
  const kept = new Map<string, Json>()
  const written = { kind: "written" } as const
  return {
    get: async (key) => {
      const value = kept.get(key)
      return value === undefined ? null : value
    },
    put: async (key, value) => {
      kept.set(key, value)
      return written
    },
    remove: async (key) => {
      kept.delete(key)
      return written
    },
    keys: async () => [...kept.keys()],
    update: async (key, change) => {
      const was = kept.get(key)
      const now = change(was === undefined ? null : was)
      if (now === null) kept.delete(key)
      if (now !== null) kept.set(key, now)
      return written
    },
    transact: async (change) => {
      for (const [key, now] of change({ get: (key) => kept.get(key) ?? null, keys: () => [...kept.keys()] })) {
        if (now === null) kept.delete(key)
        if (now !== null) kept.set(key, now)
      }
      return written
    },
  }
}

type Built = "before the wood" | "from main" | "unknown"

const builtFrom = (built: Built, frame: string, main: string): BuiltFrom => {
  if (built === "unknown") return FROM_UNKNOWN
  const commit = parseCommitId(built === "from main" ? main : frame)
  if (typeof commit !== "string") throw new Error("git named no commit")
  return { kind: "commit", commit }
}

type Landed = "whole" | "seven letters, and a branch of that name on another commit"

const served = async (built: Built, landed: Landed) => {
  const at = await mkdtemp(join(ROOT, "bench-"))
  const bare = join(at, "shed.git")
  const work = join(at, "work")
  await git(["init", "--quiet", "--bare", "--initial-branch=main", "--", bare], at, "2026-01-01T09:00:00Z")
  await git(["clone", "--quiet", "--", bare, work], at, "2026-01-01T09:00:00Z")
  const frame = await commit(work, { "src/frame.txt": "a frame\n" }, "feat(bench): the frame stands", "2026-01-01T12:00:00Z")
  const wood = await commit(work, { "src/bench.txt": "a bench\n" }, "feat(bench): the bench stands", "2026-01-02T09:00:00Z")
  await commit(
    work,
    {
      "backlog/README.md": "# Backlog\n\n- [The wood](moss-bench/issues/01-wood.md)\n- [The oil](moss-bench/issues/02-oil.md)\n",
      "backlog/moss-bench/issues/01-wood.md": ticket("MOS-01", "done", "2026-01-01", "The wood is cut", landed === "whole" ? wood : wood.slice(0, 7)),
      "backlog/moss-bench/issues/02-oil.md": ticket("MOS-02", "in-review", "2026-01-03", "The wood is oiled", null),
      "backlog/moss-bench/issues/03-legs.md": ticket("MOS-03", "in-review", "2026-01-03", "The legs are level", null),
      "backlog/moss-bench/issues/04-paint.md": ticket("MOS-04", "done", "2026-01-03", "The paint is dry", "0123456789abcdef0123456789abcdef01234567"),
      "backlog/moss-bench/issues/agent-rules.md": "# Rules for every agent on the bench\n\nRead the plan first.\n",
      "backlog/fern-pots/issues/01-saucers.md": ticket("POT-01", "ready-for-agent", "2026-01-04", "Each pot has a saucer", null),
    },
    "docs(backlog): file the bench",
    "2026-01-04T09:00:00Z",
  )
  await commit(work, { "src/oil.txt": "oiled\n" }, "feat(bench): oil the wood (MOS-02)", "2026-01-05T09:00:00Z")
  const main = await commit(work, { "backlog/moss-bench/issues/03-legs.md": ticket("MOS-03", "in-review", "2026-01-03", "The legs are level", null).replace("It is wanted.", "It is wanted, MOS-03.") }, "docs(backlog): MOS-03 says more", "2026-01-06T09:00:00Z")
  await git(["push", "--quiet", "origin", "HEAD:refs/heads/main"], work, "2026-01-06T09:00:00Z")
  const remote = parseRemote(`file://${bare}`)
  if (typeof remote !== "string") throw new Error(`${bare} is not a remote`)
  const clock = manualClock(NOW)
  const { repo, fetches } = fetchedRepo(gitRepo(world, join(at, "tend"), () => PATH, GITHUB, "the bench machine"), clock)
  const kept = worktrees(repo, world.files, join(at, "tendies"))
  if ("kind" in kept) throw new Error(kept.why)
  const reading = await kept.read(FERN, remote, TIP, null)
  if (landed !== "whole") await git(["branch", "--quiet", wood.slice(0, 7), frame], reading.at, "2026-01-06T09:00:00Z")
  const here = localMachine()
  const entry: RosterEntry = { id: FERN, name: "Wren", role: RoleId.spelled("keeper"), parent: null, machine: here, worktree: reading.at, state: { kind: "idle" }, helping: null, turns: 0, result: null, runsOn: null, snooze: { kind: "awake" }, owing: "nothing", generation: 0, stall: null }
  const answers: Partial<Host> = {
    roster: () => ({ entries: [entry] }),
    setting: () => ({ chosen: remote, default: "" }),
    fetched: () => fetchedIn({ kind: "own", repository: remote }, here, here, fetches),
    openAsks: () => [],
  }
  const host = new Proxy({} as Host, {
    get: (_target, name) => {
      const answer = answers[name as keyof Host]
      if (answer === undefined) throw new Error(`the backlog asked the host for ${String(name)}`)
      return answer
    },
  })
  const tend = openTend({ host, caller: toolkitCaller(FERN), madeBy: { kind: "caller" }, machine: here, build: BuildId.spelled("0.1.6+abcdef012345"), builtFrom: builtFrom(built, frame, main), world: { ...world, clock }, folders: join(at, "toolkits"), store: memoryStore(), toolkit: ToolkitId.spelled("upkeep") }).tend
  return { tend }
}

describe("upkeep.backlog over a real repository, read through the daemon's own clone and reading checkout", () => {
  test("it lists numbered tickets only, names one by a commit that changes more than the backlog, and with the build's commit unknown reads a done ticket as done whatever its Landed line names", async () => {
    const { tend } = await served("unknown", "whole")
    const board = (await backlogOf(tend)) as unknown as Board
    const row = (title: string) => board.items.find((one) => one.title === title)
    expect([
      board.from,
      board.items.map((one) => one.title).sort(),
      row("The wood is oiled")?.word,
      row("The legs are level")?.word,
      row("The paint is dry")?.group,
      row("The wood is cut")?.group,
    ]).toEqual([
      "main, fetched just now · 5 tickets · 2 done · 0 dropped",
      ["Each pot has a saucer", "The legs are level", "The paint is dry", "The wood is cut", "The wood is oiled"],
      "Landed 5 days ago, waits to be confirmed",
      "Built, not landed; the keeper settles it",
      "Latest done",
      "Latest done",
    ])
  })

  test("a build made before the wood was cut shows its ticket under Landed, not in your build, and one made from main shows it done; a Landed commit the clone lacks reads done either way", async () => {
    const groups = async (built: Built) => {
      const board = (await backlogOf((await served(built, "whole")).tend)) as unknown as Board
      const row = (title: string) => board.items.find((one) => one.title === title)
      return [board.groups.map((group) => group.name).filter((name) => name.startsWith("Landed")), row("The wood is cut")?.group, row("The wood is cut")?.word, row("The paint is dry")?.group]
    }
    expect([await groups("before the wood"), await groups("from main")]).toEqual([
      [["Landed, not in your build"], "Landed, not in your build", "Landed 8 days ago", "Latest done"],
      [[], "Latest done", null, "Latest done"],
    ])
  })

  test("a branch named as a ticket's seven-letter Landed commit, standing on a commit the build holds, does not make the ticket read as in the build", async () => {
    const { tend } = await served("before the wood", "seven letters, and a branch of that name on another commit")
    const wood = (await mainRead(tend)).seen.find((one) => one.ticket.header.title === "The wood is cut")
    expect(wood?.landing.kind).toBe("unchecked")
  })
})
