import { testClock } from "../../../../packages/protocol/src/test-clock"
import { plentyOfMemory } from "../test-support/memory"
import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)

import { afterEach, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"

import { claudeCode, codex, opencode, pi } from "../../../../packages/tend/src/agents"
import type { AgentProgram } from "../../../../packages/tend/src/index"
import { createMachineFileStore } from "../machines/machine-files"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { realClock, realTimers } from "../runtime/timers"
import type { StateDocument } from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { PERSON, createConversationHost, type ConversationHost } from "./conversation-host"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const agent = (name: string): string => new URL(`../../../../tests/acceptance/agents/${name}`, import.meta.url).pathname

const opened: { runtime: DaemonRuntime; writer: StateWriter; directory: string }[] = []
afterEach(async () => {
  for (const { runtime, writer, directory } of opened.splice(0)) {
    await runtime.dispose()
    await writer.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

const world = async (): Promise<{ host: ConversationHost; directory: string }> => {
  const directory = temporary.createSync("tend-provider-setup-")
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: join(directory, "state") })
  await writer.write((document: StateDocument) => ({
    ...document,
    stations: [{ id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [] }],
  }))
  const files = createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, randomId: testIds(0), availableBytes: async () => 1024 ** 4, scope: runtime.scope("services"), machineId: "local", directory: join(directory, "state", "files") })
  const host = createConversationHost({ gardenRoleOf: () => ({ starterBoard: "blank", childRoles: [] }), memory: plentyOfMemory, turnBegan: () => {}, personPrompted: () => {}, toolsListed: async () => {}, reprovisionLaunch: async () => {}, startFailed: async () => {}, gated: () => false, judgeCall: async () => ({ verdict: "allowed", reason: "ungated", text: "", stopsTurn: false }), randomId: TEST_IDS, launchEnvironment: TEST_LAUNCH_ENVIRONMENT,
    scope: runtime.scope("services"),
    writer,
    timers: realTimers,
    clock: realClock,
    boot: 1_000_000,
    socketPath: join(directory, "state", "daemon.sock"),
    conversationsDirectory: join(directory, "state", "conversations"),
    files,
  })
  opened.push({ runtime, writer, directory })
  return { host, directory }
}

const treeOf = (root: string): Record<string, string> => {
  const found: Record<string, string> = {}
  const walk = (directory: string): void => {
    for (const name of readdirSync(directory)) {
      const path = join(directory, name)
      const key = relative(root, path)
      if (lstatSync(path).isDirectory()) {
        found[key] = "dir"
        walk(path)
      } else {
        found[key] = createHash("sha256").update(readFileSync(path)).digest("hex")
      }
    }
  }
  walk(root)
  return found
}

const promptSettled = async (host: ConversationHost, id: string, words: string): Promise<void> => {
  const done = Promise.withResolvers<void>()
  const check = (): void => {
    const state = host.transcript(id)
    if (state === undefined || state.status !== "idle") return
    if (JSON.stringify(state.items).includes(words) && state.items.at(-1)?.item.role === "agent") done.resolve()
  }
  const unsubscribe = host.subscribe(id, check)
  try {
    await host.prompt(id, { recall: null, message: words, delivery: "queue" }, PERSON)
    check()
    await done.promise
  } finally {
    unsubscribe()
  }
}

const PROGRAM_OWN = [
  /^claude\/projects(\/[^/]+(\/[^/]+\.jsonl)?)?$/,
  /^codex\/sessions(\/\d{4}(\/\d{2}(\/\d{2}(\/rollout-[^/]+\.jsonl)?)?)?)?$/,
  /^data\/tend-fake-opencode(\/[^/]+)?$/,
  /^home\/\.bun(\/.*)?$/,
  /^home\/Library(\/Caches(\/bun(\/.*)?)?)?$/,
]

const seededHomes = (directory: string) => {
  const homes = join(directory, "homes")
  const env = {
    HOME: join(homes, "home"),
    CLAUDE_CONFIG_DIR: join(homes, "claude"),
    CODEX_HOME: join(homes, "codex"),
    XDG_CONFIG_HOME: join(homes, "config"),
    XDG_DATA_HOME: join(homes, "data"),
  }
  const seed = (path: string, text: string): void => {
    mkdirSync(join(path, ".."), { recursive: true })
    writeFileSync(path, text)
  }
  seed(join(env.HOME, ".pi", "agent", "settings.json"), '{"defaultModel":"mine"}\n')
  seed(join(env.HOME, ".pi", "agent", "extensions", "subagents.ts"), "export default () => {}\n")
  seed(join(env.CLAUDE_CONFIG_DIR, "settings.json"), '{"permissions":{"defaultMode":"acceptEdits"}}\n')
  seed(join(env.CLAUDE_CONFIG_DIR, "CLAUDE.md"), "Be brief.\n")
  seed(join(env.CLAUDE_CONFIG_DIR, "plugins", "installed.json"), "{}\n")
  seed(join(env.CODEX_HOME, "config.toml"), 'approval_policy = "on-request"\n')
  seed(join(env.CODEX_HOME, "auth.json"), '{"OPENAI_API_KEY":null}\n')
  seed(join(env.CODEX_HOME, "AGENTS.md"), "House rules.\n")
  seed(join(env.XDG_CONFIG_HOME, "opencode", "opencode.json"), '{"permission":{"edit":"ask"}}\n')
  seed(join(env.XDG_DATA_HOME, "opencode", "auth.json"), "{}\n")
  return { homes, env }
}

const shipped = {
  "claude-code": () => claudeCode({ executable: agent("fake-claude") }),
  codex: () => codex({ executable: agent("fake-codex") }),
  opencode: () => opencode({ executable: agent("fake-opencode") }),
  pi: () => pi({ executable: agent("fake-pi") }),
} satisfies Record<string, () => AgentProgram>

const RING: readonly (readonly [keyof typeof shipped, keyof typeof shipped])[] = [
  ["claude-code", "codex"],
  ["codex", "opencode"],
  ["opencode", "pi"],
  ["pi", "claude-code"],
]

for (const [from, to] of RING) {
  test(`${from} spawned, prompted and switched to ${to}, then rested and swept at boot, leaves the person's provider homes as they were, but for what each program keeps itself (C3)`, async () => {
    const { host, directory } = await world()
    const { homes, env } = seededHomes(directory)
    const before = treeOf(homes)

    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Everywhere", program: shipped[from](), env, cwd: directory })
    await promptSettled(host, id, `hello ${from}`)
    await host.switchProgram(id, shipped[to]())
    await promptSettled(host, id, `hello ${to}`)
    await host.rest(id, "person")
    await host.bootReconcile()

    const after = treeOf(homes)
    for (const [path, digest] of Object.entries(before)) expect({ path, digest: after[path] }).toEqual({ path, digest })
    const added = Object.keys(after).filter((path) => !(path in before)).sort()
    expect(added.filter((path) => !PROGRAM_OWN.some((own) => own.test(path)))).toEqual([])
    if (from === "claude-code" || to === "claude-code") expect(added.some((path) => path.startsWith("claude/projects/"))).toBe(true)
    if (from === "codex" || to === "codex") expect(added.some((path) => path.startsWith("codex/sessions/"))).toBe(true)
    expect(Object.keys(after).filter((path) => /^tend-/.test(path.split("/").at(-1)!) && !path.startsWith("data/tend-fake-opencode"))).toEqual([])
  })
}

test("every shipped program's guidance reaches it through its own launch alone: prepared files Tend owns, and the process's environment", () => {
  const stateDir = "/state/conversations/sess-guidance-0000"
  const prepared = "/state/conversations/sess-guidance-0000.launch-files"
  const environment = { HOME: "/home/person", CODEX_HOME: "/home/person/.codex", CLAUDE_CONFIG_DIR: "/home/person/.claude" }
  const filesOf = (program: AgentProgram) =>
    Object.fromEntries(Object.keys(program.files ?? {}).map((name) => [name, `${prepared}/${name}`]))
  for (const program of [pi(), claudeCode(), codex(), opencode()]) {
    const skills = { root: join(stateDir, "tend-skills"), names: Object.keys(program.skills ?? {}) }
    const launch = program.command({ newId: testIds(0), stateDir, files: filesOf(program), environment, skills })
    const paths = launch.args.filter((arg) => arg.startsWith("/"))
    expect({ program: program.id, outside: paths.filter((path) => !path.startsWith(prepared) && !path.startsWith(stateDir)) }).toEqual({ program: program.id, outside: [] })
    expect({ program: program.id, env: Object.keys(launch.env ?? {}).sort() }).toEqual({
      program: program.id,
      env: ({ pi: ["TEND_PI_GUIDANCE_SUPPLIED"], "claude-code": [], codex: [], opencode: ["OPENCODE_CONFIG_CONTENT"] } as Record<string, string[]>)[program.id]!,
    })
  }
  const inherited = { ...environment, OPENCODE_CONFIG_CONTENT: '{"permission":{"edit":"ask"},"instructions":["mine.md"]}' }
  const layered = JSON.parse(opencode().command({ newId: testIds(0), stateDir, files: filesOf(opencode()), environment: inherited }).env!.OPENCODE_CONFIG_CONTENT!) as Record<string, unknown>
  expect(layered).toEqual({ permission: { edit: "ask" }, instructions: ["mine.md", `${prepared}/tend-opencode.md`] })
})
