import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
/**
 * C3: Tend never writes into or changes the person's provider setup. Its
 * guidance reaches each program only through that one process's launch —
 * arguments and environment — never a file in the program's home.
 *
 * The proof drives every shipped program's real launch shape (`pi()`,
 * `claudeCode()`, `codex()`, `opencode()`, each on its deterministic
 * stand-in) through a conversation — spawn, prompt, a switch to the next
 * program in a ring, a prompt there, a rest, a boot sweep — against a scratch
 * HOME, CLAUDE_CONFIG_DIR, CODEX_HOME, XDG_CONFIG_HOME and XDG_DATA_HOME
 * seeded with the person's own files. Afterwards every one of those files is
 * byte for byte what it was, and the only new paths are the ones each
 * program keeps for itself (its transcript, its session store) — none of
 * them Tend's.
 */

import { afterEach, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"

import { claudeCode, codex, opencode, pi } from "../../../../packages/tend/src/agents"
import type { AgentProgram } from "../../../../packages/tend/src/index"
import { createMachineFileStore } from "../machines/machine-files"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { realClock, realTimers } from "../runtime/timers"
import type { StateDocument } from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { createConversationHost, type ConversationHost } from "./conversation-host"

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
  const directory = mkdtempSync(join(tmpdir(), "tend-provider-setup-"))
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: join(directory, "state") })
  await writer.write((document: StateDocument) => ({
    ...document,
    stations: [{ id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null, pendingVersion: null, conditions: [], sessions: [] }],
  }))
  const files = createMachineFileStore({ scope: runtime.scope("services"), machineId: "local", directory: join(directory, "state", "files") })
  const host = createConversationHost({ randomId: TEST_IDS, environment: () => ({ PATH: `${dirname(process.execPath)}:/usr/bin:/bin` }),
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

/** Every path under a tree: a directory as "dir", a file as its SHA-256. */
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

/** Send the words, and resolve once the turn that carries them has ended
 *  on the program's answer — heard on the host's own stream, never polled
 *  against a wall clock. */
const promptSettled = async (host: ConversationHost, id: string, words: string): Promise<void> => {
  const done = Promise.withResolvers<void>()
  const check = (): void => {
    const state = host.transcript(id)
    if (state === undefined || state.status !== "idle") return
    if (JSON.stringify(state.items).includes(words) && state.items.at(-1)?.item.role === "agent") done.resolve()
  }
  const unsubscribe = host.subscribe(id, check)
  try {
    await host.prompt(id, { recall: null, message: words })
    check()
    await done.promise
  } finally {
    unsubscribe()
  }
}

/** What each program keeps for itself inside the person's homes — its own
 *  transcript or session store, which the real programs keep there too. */
const PROGRAM_OWN = [
  /^claude\/projects(\/[^/]+(\/[^/]+\.jsonl)?)?$/,
  /^codex\/sessions(\/\d{4}(\/\d{2}(\/\d{2}(\/rollout-[^/]+\.jsonl)?)?)?)?$/,
  /^data\/tend-fake-opencode(\/[^/]+)?$/,
  /* The stand-ins are Bun scripts, and Bun keeps its transpile cache in the
     HOME it runs under — the stand-in's runtime, not Tend and not a program.
     macOS Bun stores that same cache under Library/Caches/bun. */
  /^home\/\.bun(\/.*)?$/,
  /^home\/Library(\/Caches(\/bun(\/.*)?)?)?$/,
]

/** The person's homes, seeded with their own setup: settings,
 *  instructions, credentials, plugins. */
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

/* Each program stands once as the launch and once as a switch's target, in
   a ring, so every launch shape runs through spawn, prompt, switch, rest and
   the boot sweep; one test per pair names its own failure. */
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

    const { id } = await host.spawnInto("workers", { displayName: "Everywhere", program: shipped[from](), env, cwd: directory })
    await promptSettled(host, id, `hello ${from}`)
    await host.switchProgram(id, shipped[to]())
    await promptSettled(host, id, `hello ${to}`)
    await host.rest(id)
    await host.bootReconcile()

    const after = treeOf(homes)
    /* Every file and directory the person had is exactly as it was. */
    for (const [path, digest] of Object.entries(before)) expect({ path, digest: after[path] }).toEqual({ path, digest })
    /* Everything new is a program's own keeping; nothing is Tend's. */
    const added = Object.keys(after).filter((path) => !(path in before)).sort()
    expect(added.filter((path) => !PROGRAM_OWN.some((own) => own.test(path)))).toEqual([])
    if (from === "claude-code" || to === "claude-code") expect(added.some((path) => path.startsWith("claude/projects/"))).toBe(true)
    if (from === "codex" || to === "codex") expect(added.some((path) => path.startsWith("codex/sessions/"))).toBe(true)
    /* None of Tend's own files — its handoff, its history, its guidance —
       is anywhere in the homes. */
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
    const launch = program.command({ stateDir, files: filesOf(program), environment, skills })
    /* Every absolute path the launch names is Tend's own: its prepared
       files or the conversation's state directory — never the home. */
    const paths = launch.args.filter((arg) => arg.startsWith("/"))
    expect({ program: program.id, outside: paths.filter((path) => !path.startsWith(prepared) && !path.startsWith(stateDir)) }).toEqual({ program: program.id, outside: [] })
    /* The only environment a launch adds is its own process's. */
    expect({ program: program.id, env: Object.keys(launch.env ?? {}).sort() }).toEqual({
      program: program.id,
      env: ({ pi: ["TEND_PI_GUIDANCE_SUPPLIED"], "claude-code": [], codex: [], opencode: ["OPENCODE_CONFIG_CONTENT"] } as Record<string, string[]>)[program.id]!,
    })
  }
  /* OpenCode's guidance is the one process's configuration, the person's
     own inherited configuration kept whole around it; no file is named. */
  const inherited = { ...environment, OPENCODE_CONFIG_CONTENT: '{"permission":{"edit":"ask"},"instructions":["mine.md"]}' }
  const layered = JSON.parse(opencode().command({ stateDir, files: filesOf(opencode()), environment: inherited }).env!.OPENCODE_CONFIG_CONTENT!) as Record<string, unknown>
  expect(layered).toEqual({ permission: { edit: "ask" }, instructions: ["mine.md", `${prepared}/tend-opencode.md`] })
})
