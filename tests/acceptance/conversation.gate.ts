
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { createConnection } from "node:net"

import { PERSON, type AgentProgramSpawn, type ConversationHost } from "../../apps/daemon/src/conversations/conversation-host"
import { createUpdateHolds, NO_DEPLOYS, NO_REMOTE_OPERATIONS } from "../../apps/daemon/src/bootstrap/update-holds"
import { startDaemonServer, type UpdateHolds } from "../../apps/daemon/src/transport/daemon-server"
import { testClock } from "../../packages/protocol/src/test-clock"
import { HANDOFF_OPEN } from "../../apps/daemon/src/conversations/conversation-handoff"
import { intendedTranscriptRoots } from "../../apps/daemon/src/conversations/transcript-access"
import { claudeCode, codex, opencode, pi } from "../../packages/tend/src/agents"
import { codexRolloutFileOf, codexTranscriptRootsOf } from "../../packages/tend/src/codex-transport"
import { fakeAgent } from "../../packages/tend/src/testing"
import { MESSAGE_DELIVERIES, type MessageDelivery } from "../../packages/tend/src/index"
import { decodeConversationProgramsAnswer } from "../../packages/protocol/src/conversation-wire"
import {
  TEST_TIMEOUT_MS,
  archivedSessions,
  closeWorlds,
  expectOk,
  findSession,
  openWorld,
  installTerminal,
  region,
  rpc,
  sessionById,
  until,
  type World,
} from "./world"

const HERE = dirname(Bun.fileURLToPath(import.meta.url))
const FAKE_PI_BIN = join(HERE, "agents", "fake-pi")
const FAKE_CLAUDE_BIN = join(HERE, "agents", "fake-claude")
const FAKE_CODEX_BIN = join(HERE, "agents", "fake-codex")
const FAKE_OPENCODE_BIN = join(HERE, "agents", "fake-opencode")
const FAKE_AGENT_MODULE = join(HERE, "../../packages/tend/src/testing.ts")

const piProgram: AgentProgramSpawn = pi({ executable: FAKE_PI_BIN })

type Declared = {
  readonly name: string
  readonly install: (directory: string) => Promise<void>
  readonly imports: string
  readonly agent: string | ((world: World) => string)
}

const declaredPi: Declared = {
  name: "pi",
  install: async () => {},
  imports: `import { pi } from "tend/agents"\n`,
  agent: `pi({ executable: ${JSON.stringify(FAKE_PI_BIN)} })`,
}

const declaredClaude: Declared = {
  name: "claude code",
  install: async () => {},
  imports: `import { claudeCode } from "tend/agents"\n`,
  agent: `claudeCode({ executable: ${JSON.stringify(FAKE_CLAUDE_BIN)} })`,
}

const declaredCodex: Declared = {
  name: "codex",
  install: async () => {},
  imports: `import { codex } from "tend/agents"\n`,
  agent: `codex({ executable: ${JSON.stringify(FAKE_CODEX_BIN)} })`,
}

const declaredOpencode: Declared = {
  name: "opencode",
  install: async () => {},
  imports: `import { opencode } from "tend/agents"\n`,
  agent: (world) => `opencode({ executable: ${JSON.stringify(FAKE_OPENCODE_BIN)}, args: ["--home", ${JSON.stringify(join(world.stateDirectory, "fake-opencode"))}] })`,
}

const declaredFake: Declared = {
  name: "fake agent",
  install: async (directory) => {
    const built = await Bun.build({ entrypoints: [FAKE_AGENT_MODULE], target: "bun" })
    if (!built.success) throw new AggregateError(built.logs, "The fake agent fixture did not build.")
    if (built.outputs.length !== 1) throw new Error("The fake agent fixture must build as one module.")
    await writeFile(join(directory, "fake-agent.ts"), await built.outputs[0]!.text())
  },
  imports: `import { fakeAgent } from "./fake-agent"\n`,
  agent: `fakeAgent({ executable: ${JSON.stringify(process.execPath)} })`,
}

const installBareStation = async (world: World, id: string, sections = "", declared: Declared = declaredPi): Promise<void> => {
  const directory = join(world.stationsRoot, id)
  const { import: terminalImport, terminal } = await installTerminal(world, directory)
  await declared.install(directory)
  await writeFile(
    join(directory, "tend.station.ts"),
    `import { defineStation, local } from "tend"
${declared.imports}${terminalImport}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(id)},
  machine: local({ terminal: ${terminal}, agent: ${typeof declared.agent === "string" ? declared.agent : declared.agent(world)} }),${sections}
})
`,
  )
  await world.host.tick()
}

const conversationRecord = (world: World, id: string) => findSession(world, id)

const boardSnapshot = async (world: World): Promise<any> => {
  const response = await fetch("http://tend.local/v1/board/stream", { unix: world.socketPath })
  if (!response.ok || response.body === null) throw new Error(`the board stream refused with ${response.status}`)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffered = ""
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) throw new Error("The board stream ended before a snapshot.")
      buffered += decoder.decode(value, { stream: true })
      const lines = buffered.split("\n")
      buffered = lines.pop()!
      for (const line of lines) {
        const frame = JSON.parse(line)
        if (frame.type === "snapshot") return frame.snapshot
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

const transcriptOf = async (world: World, id: string, query: Record<string, unknown> = {}): Promise<any> =>
  expectOk(world, "sessions.transcript", { id, ...query })

const HELD_LEAD = "[tend held] Messages that waited for your turn to end, in the order they were sent."

const awaitSaid = (world: World, id: string, text: string): Promise<true> =>
  until(`the settle saying ${JSON.stringify(text)}`, async () =>
    JSON.stringify((await transcriptOf(world, id)).items).includes(text) ? true : undefined,
  )

const awaitUserSaid = (world: World, id: string, text: string): Promise<true> =>
  until(`the user row ${JSON.stringify(text)}`, async () =>
    ((await transcriptOf(world, id)).items as { item: { role: string; parts: { kind: string; text?: string }[] } }[])
      .some((row) => row.item.role === "user" && row.item.parts.flatMap((part) => (part.kind === "text" ? [part.text ?? ""] : [])).join("") === text)
      ? true : undefined,
  )

const awaitStatus = (world: World, id: string, status: string): Promise<true> =>
  until(`the ${status} status`, async () => (await transcriptOf(world, id)).status === status ? true : undefined)

type AskStep = {
  readonly kind: "select" | "permission" | "text" | "secret" | "questions"
  readonly freeform?: boolean
  readonly open?: string
  readonly refused?: { readonly answer: unknown; readonly words: string }
  readonly board?: true
  readonly answer: (ask: { options?: { value: string; label: string }[]; questions?: readonly { readonly id: string }[] }, printed: readonly { readonly value: string; readonly label: string }[]) => unknown
}
type AskScene = { readonly prompt: string; readonly steps: readonly AskStep[]; readonly said: string }

const choice = (value: string) => ({ kind: "choice", value })
const words = (text: string) => ({ kind: "text", text })

type Program = {
  readonly declared: Declared
  readonly deliveries: readonly MessageDelivery[]
  readonly answered: string
  readonly asks: readonly AskScene[]
  readonly unanswered?: { readonly prompt: string; readonly noted: string; readonly said: string }
  readonly accepted: Record<string, unknown>
  readonly refused: { readonly change: Record<string, unknown>; readonly words: string }
  readonly command: string | null
  readonly stopped: string
  readonly fork: boolean
  readonly transport: AgentProgramSpawn["transport"]
  readonly compacted: string
  readonly restingRead: boolean
  readonly abortedAsk?: string
}
const programs: Program[] = [
  {
    declared: declaredPi,
    deliveries: ["steer"],
    answered: "You said yes.",
    asks: [
      { prompt: "ask me now", steps: [{ kind: "permission", answer: (_ask, printed) => choice(printed[1]!.value) }], said: "You said no." },
      { prompt: "choose one", steps: [{ kind: "select", freeform: true, answer: () => choice("Bananas") }], said: "You chose: Bananas" },
      { prompt: "choose again", steps: [
        { kind: "select", freeform: true, answer: () => words("my own words") },
        { kind: "text", answer: () => words("my own words") },
      ], said: "You wrote: my own words" },
      { prompt: "write it down", steps: [{ kind: "text", answer: () => words("a reply") }], said: "You wrote: a reply" },
      { prompt: "whisper it", steps: [{ kind: "secret", open: "https://example.test/sign-in", answer: () => words("s3cret") }], said: "You wrote: s3cret" },
    ],
    accepted: { setting: "effort", value: "low" },
    refused: { change: { setting: "model", value: "fake/refused" }, words: "no such model: refused" },
    command: "session-name",
    stopped: "(aborted)",
    fork: true,
    transport: pi().transport,
    compacted: "compactionSummary",
    restingRead: true,
  },
  {
    declared: declaredFake,
    deliveries: ["queue"],
    answered: "You chose: refuse about ask me now",
    asks: [
      { prompt: "ask me now", steps: [{
        kind: "permission",
        refused: { answer: choice("yes"), words: "takes one of its options" },
        answer: (_ask, printed) => choice(printed[2]!.value),
      }], said: "You chose: permit-always about ask me now" },
      { prompt: "choose one", steps: [{ kind: "select", freeform: true, answer: () => choice("b") }], said: "You chose: b about choose one" },
      { prompt: "choose many", steps: [{ kind: "select", answer: (_ask, printed) => ({ kind: "choices", values: [printed[1]!.value, printed[0]!.value] }) }], said: "You chose: b, a about choose many" },
      { prompt: "ask both", steps: [{ kind: "questions", answer: () => ({ kind: "answers", answers: [
        { questionId: "scope", answer: { kind: "choice", value: "shared" } },
        { questionId: "why", answer: { kind: "text", text: "because" } },
      ] }) }], said: "You answered: scope=shared; why=because" },
      { prompt: "choose again", steps: [{ kind: "select", freeform: true, answer: () => words("my own words") }], said: "You wrote: my own words" },
      { prompt: "write it down", steps: [{ kind: "text", answer: () => words("a reply") }], said: "You wrote: a reply" },
      { prompt: "whisper it", steps: [{ kind: "secret", open: "https://example.test/sign-in", answer: () => words("s3cret") }], said: "You wrote: s3cret" },
    ],
    accepted: { setting: "model", value: "fake-2" },
    refused: { change: { setting: "model", value: "fake-9" }, words: 'no model "fake-9"' },
    command: "compact",
    stopped: "(stopped)",
    fork: true,
    transport: fakeAgent().transport,
    compacted: '"note":"compaction"',
    restingRead: true,
  },
  {
    declared: declaredClaude,
    deliveries: ["steer"],
    answered: "You allowed it.",
    asks: [
      { prompt: "ask me now", steps: [{
        kind: "permission",
        refused: { answer: choice("yes"), words: "takes one of its options" },
        answer: (_ask, printed) => choice(printed[3]!.value),
      }], said: "You denied it: The person declined this request." },
      { prompt: "choose one", steps: [{ kind: "select", freeform: true, answer: () => choice("Bananas") }], said: "You chose: Bananas" },
      { prompt: "choose again", steps: [{ kind: "select", freeform: true, answer: () => words("my own words") }], said: "You wrote: my own words" },
      { prompt: "write it down", steps: [{ kind: "questions", answer: (ask) => ({ kind: "answers", answers: (ask.questions ?? []).map((question, index) => ({ questionId: question.id, answer: index === 0 ? words("a reply") : words("its title") })) }) }], said: "You wrote: a reply" },
      { prompt: "delegate it", steps: [{ kind: "permission", answer: (_ask, printed) => choice(printed[0]!.value) }], said: "The subagent said: sub" },
      { prompt: "elicit", steps: [{ kind: "text", board: true, answer: () => words("Crash on save") }], said: "Elicitation accept: Crash on save" },
    ],
    unanswered: {
      prompt: "hook me",
      noted: "Claude Code raised a hook_callback control request Tend does not answer; it was refused.",
      said: "Hook refused: Tend does not serve hook_callback control requests.",
    },
    accepted: { setting: "permissionMode", value: "acceptEdits" },
    refused: { change: { setting: "model", value: "no-such-model" }, words: "Model 'no-such-model' not found" },
    command: "compact",
    stopped: "[Request interrupted by user]",
    fork: false,
    transport: claudeCode().transport,
    compacted: '"note":"compaction"',
    restingRead: true,
  },
  {
    declared: declaredOpencode,
    deliveries: ["steer"],
    answered: "Done: ask me now",
    asks: [
      { prompt: "ask me now", steps: [{
        kind: "permission",
        refused: { answer: choice("yes"), words: "takes one of its options" },
        answer: (_ask, printed) => choice(printed[2]!.value),
      }], said: "The user rejected permission to use this specific tool call." },
      { prompt: "ask me again", steps: [{ kind: "permission", answer: (_ask, printed) => choice(printed[1]!.value) }], said: "Done: ask me again (always)" },
    ],
    unanswered: {
      prompt: "write it",
      noted: "OpenCode raised a fs/write_text_file request Tend does not answer; it was refused.",
      said: "Done: Wrote file successfully.",
    },
    accepted: { setting: "permissionMode", value: "plan" },
    refused: { change: { setting: "model", value: "nope/nope" }, words: "model not found: nope/nope" },
    command: "review",
    stopped: "(cancelled)",
    fork: false,
    transport: opencode().transport,
    compacted: '"note":"compaction"',
    restingRead: false,
    abortedAsk: "ask me and stop",
  },
  {
    declared: declaredCodex,
    deliveries: ["steer"],
    answered: "You accepted it.",
    asks: [
      { prompt: "ask me now", steps: [{
        kind: "permission",
        refused: { answer: choice("yes"), words: "takes one of its options" },
        answer: (_ask, printed) => choice(printed[2]!.value),
      }], said: "You declined it." },
      { prompt: "change it", steps: [{ kind: "permission", answer: (_ask, printed) => choice(printed[0]!.value) }], said: "You accepted the change." },
      { prompt: "choose one", steps: [{ kind: "select", freeform: true, answer: () => choice("Bananas") }], said: "You chose: Bananas" },
      { prompt: "choose again", steps: [{ kind: "select", freeform: true, answer: () => words("my own words") }], said: "You wrote: my own words" },
      { prompt: "write it down", steps: [{ kind: "questions", answer: (ask) => ({ kind: "answers", answers: (ask.questions ?? []).map((question, index) => ({ questionId: question.id, answer: index === 0 ? words("a reply") : words("its title") })) }) }], said: "You wrote: a reply" },
      { prompt: "whisper it", steps: [{ kind: "secret", answer: () => words("s3cret") }], said: "You wrote: s3cret" },
      { prompt: "permit me", steps: [{ kind: "permission", board: true, answer: (_ask, printed) => choice(printed[1]!.value) }], said: "Permissions granted for this session: read /etc/hosts." },
      { prompt: "elicit", steps: [{ kind: "questions", board: true, answer: () => ({ kind: "answers", answers: [
        { questionId: "title", answer: words("Crash on save") },
        { questionId: "urgent", answer: choice("false") },
      ] }) }], said: "Elicitation accept: title=Crash on save, urgent=false" },
    ],
    unanswered: {
      prompt: "call a tool",
      noted: "Codex raised a item/tool/call request Tend does not answer; it was refused.",
      said: "Tool call refused: Tend does not serve item/tool/call requests.",
    },
    accepted: { setting: "effort", value: "high" },
    refused: { change: { setting: "model", value: "no-such-model" }, words: 'Codex lists no model "no-such-model"' },
    command: null,
    stopped: "Turn interrupted.",
    fork: false,
    transport: {
      ...codex().transport,
      transcript: {
        file: (stateDir, resume) => codexRolloutFileOf(stateDir, resume, codexTranscriptRootsOf(process.env as Record<string, string>)),
        select: codex().transport.transcript!.select,
      },
    },
    compacted: '"note":"compaction"',
    restingRead: true,
  },
]

const previousCodexHome = process.env.CODEX_HOME
const acceptanceCodexHome = mkdtempSync(join(tmpdir(), "tend-acceptance-codex-home-"))
process.env.CODEX_HOME = acceptanceCodexHome
afterAll(() => {
  rmSync(acceptanceCodexHome, { recursive: true, force: true })
  if (previousCodexHome === undefined) delete process.env.CODEX_HOME
  else process.env.CODEX_HOME = previousCodexHome
})
afterEach(closeWorlds)

const CLAUDE_CONFIG = mkdtempSync(join(tmpdir(), "tend-acceptance-claude-"))
const priorClaudeConfigDir = process.env.CLAUDE_CONFIG_DIR
beforeAll(() => { process.env.CLAUDE_CONFIG_DIR = CLAUDE_CONFIG })
afterAll(() => {
  if (priorClaudeConfigDir === undefined) delete process.env.CLAUDE_CONFIG_DIR
  else process.env.CLAUDE_CONFIG_DIR = priorClaudeConfigDir
  rmSync(CLAUDE_CONFIG, { recursive: true, force: true })
})

describe.each(programs)("the whole conversation surface on the wire, for $declared.name", (program) => {
  test(
    "spawn, prompt by every delivery, request and respond, configure accepted and refused, agentInfo, abort, await, history, revive, archive",
    async () => {
      const world = await openWorld()
      await installBareStation(world, "chats", "", program.declared)

      const { id } = await expectOk(world, "sessions.spawn", {
        stationId: "chats",
        displayName: "Wire conversation",
        conversation: { keepAlive: false, prompt: "hello wire" },
      })
      await awaitSaid(world, id, "You said: hello wire")
      const record = conversationRecord(world, id)
      if (record?.run?.kind !== "conversation") throw new Error("the record lost its run")
      expect(record.run.stateDir).toBe(join(world.stateDirectory, "conversations", id))
      if (program.transport.transcript !== undefined) {
        await until("the program's transcript file", async () => {
          const current = conversationRecord(world, id)
          if (current?.run?.kind !== "conversation") return undefined
          const run = current.run
          const roots = run.transcriptAccess === undefined ? undefined : intendedTranscriptRoots(run.transcriptAccess, run.stateDir!)
          return await Bun.file(program.transport.transcript!.file(run.stateDir!, run.resume, roots)).exists() ? true : undefined
        })
      } else {
        await until("the program's resume on the record", () => {
          const current = conversationRecord(world, id)
          return current?.run?.kind === "conversation" && current.run.resume !== undefined ? true : undefined
        })
      }

      await expectOk(world, "sessions.prompt", { id, message: "ask me now", delivery: "queue", recall: null })
      await awaitStatus(world, id, "waiting")
      const waiting = await transcriptOf(world, id)
      expect(waiting.pendingRequests.length).toBe(1)
      expect(program.transport.deliveries).toEqual(program.deliveries)
      for (const delivery of MESSAGE_DELIVERIES) {
        await expectOk(world, "sessions.prompt", { id, message: `queued via ${delivery}`, delivery, recall: null })
      }
      const queue = (await transcriptOf(world, id)).queue
      for (const delivery of MESSAGE_DELIVERIES.filter(each => !program.deliveries.includes(each))) {
        expect(queue).toContainEqual({ delivery: "queue", message: `queued via ${delivery}` })
      }
      const undeclared = await rpc(world, "sessions.prompt", { id, message: "how?", delivery: "followUp", recall: null })
      expect(undeclared.status).not.toBe(200)
      await expectOk(world, "sessions.respond", {
        id,
        requestId: waiting.pendingRequests[0].requestId,
        answer: { kind: "choice", value: waiting.pendingRequests[0].options[0].value },
      })
      await awaitSaid(world, id, program.answered)
      const steered = MESSAGE_DELIVERIES.filter(each => each === "steer" && program.deliveries.includes(each))
      for (const delivery of steered) await awaitSaid(world, id, `You said: queued via ${delivery}`)
      const held = MESSAGE_DELIVERIES.filter(each => !steered.includes(each)).map(each => `queued via ${each}`)
      const batch = held.length > 1
        ? [HELD_LEAD, ...held.map(words => `from the user \u00b7 ${String(words.length)} characters\n${words}`)].join("\n\n")
        : held.join("")
      await awaitSaid(world, id, `You said: ${JSON.stringify(batch).slice(1, -1)}`)
      const twoShapes = await rpc(world, "sessions.respond", {
        id,
        requestId: "whatever",
        answer: { kind: "choice", value: "yes", text: "and words" },
      })
      expect(twoShapes.status).not.toBe(200)
      expect(JSON.stringify(twoShapes.body)).toContain("exactly one")

      for (const scene of program.asks) {
        await expectOk(world, "sessions.prompt", { id, message: scene.prompt, delivery: "queue", recall: null })
        for (const step of scene.steps) {
          const ask = await until(`the ${step.kind} ask for ${JSON.stringify(scene.prompt)}`, async () => {
            const pending = (await transcriptOf(world, id)).pendingRequests[0]
            return pending !== undefined && pending.kind === step.kind ? pending : undefined
          })
          if (step.freeform !== undefined) expect(ask.allowFreeform).toBe(step.freeform)
          if (step.open !== undefined) expect(ask.open).toBe(step.open)
          const glance = await until("the glance's ask", () => {
            const record = conversationRecord(world, id)
            const printedAsk = record?.run?.kind === "conversation" ? record.run.summary.ask : undefined
            return printedAsk?.requestId === ask.requestId ? printedAsk : undefined
          })
          expect(glance.kind).toBe(step.kind)
          if (step.board === true) {
            const row = await until("the waiting session on the board stream", async () => {
              const snapshot = await boardSnapshot(world)
              const drawn = snapshot.stations.flatMap((station: { sessions: { id: string }[] }) => station.sessions)
                .find((session: { id: string }) => session.id === id)
              return drawn?.conversation?.ask?.requestId === ask.requestId ? drawn : undefined
            })
            expect(row.conversation).toMatchObject({ status: "waiting", ask: { requestId: ask.requestId, kind: step.kind } })
            expect(row.conversation.pendingRequests).toBeGreaterThan(0)
            expect(typeof row.conversation.question).toBe("string")
          }
          const printed: readonly { readonly value: string; readonly label: string }[] = glance.options ?? []
          if (step.kind === "select" || step.kind === "permission") {
            const asked: { value: string; label: string }[] = ask.options ?? []
            expect(printed).toEqual(asked.map((option) => ({
              value: option.value,
              label: option.label.length > 140 ? `${option.label.slice(0, 139)}…` : option.label,
            })))
            expect(printed.map((option) => option.value)).toEqual(asked.map((option) => option.value))
            for (const option of printed) {
              const sharing = printed.filter((other) => other.label === option.label)
              if (sharing.length > 1) expect(new Set(sharing.map((other) => other.value)).size).toBe(sharing.length)
            }
          }
          if (step.refused !== undefined) {
            const refusal = await rpc(world, "sessions.respond", { id, requestId: ask.requestId, answer: step.refused.answer })
            expect(refusal.status).not.toBe(200)
            expect(JSON.stringify(refusal.body)).toContain(step.refused.words)
            expect((await transcriptOf(world, id)).pendingRequests).toHaveLength(1)
          }
          await expectOk(world, "sessions.respond", { id, requestId: ask.requestId, answer: step.answer(ask, printed) })
        }
        await awaitSaid(world, id, scene.said)
        await awaitStatus(world, id, "idle")
      }

      if (program.unanswered !== undefined) {
        await expectOk(world, "sessions.prompt", { id, message: program.unanswered.prompt, delivery: "queue", recall: null })
        await awaitSaid(world, id, program.unanswered.noted)
        await awaitSaid(world, id, program.unanswered.said)
        await awaitStatus(world, id, "idle")
        expect((await transcriptOf(world, id)).pendingRequests).toHaveLength(0)
      }

      await expectOk(world, "sessions.configure", { id, ...program.accepted })
      const refused = await rpc(world, "sessions.configure", { id, ...program.refused.change })
      expect(refused.status).not.toBe(200)
      expect((refused.body as { error: { message: string } }).error.message).toContain(program.refused.words)
      const twoChanges = await rpc(world, "sessions.configure", { id, setting: "effort", value: "low", compact: true })
      expect(twoChanges.status).not.toBe(200)

      const info = await expectOk(world, "sessions.agentInfo", { id })
      if (program.command === null) expect(info.commands).toEqual({ commands: [] })
      else expect(JSON.stringify(info.commands)).toContain(program.command)

      await expectOk(world, "sessions.prompt", { id, message: "sleep", delivery: "queue", recall: null })
      await expectOk(world, "sessions.abort", { id })
      await awaitStatus(world, id, "idle")
      await awaitSaid(world, id, program.stopped)

      if (program.abortedAsk !== undefined) {
        await expectOk(world, "sessions.prompt", { id, message: program.abortedAsk, delivery: "queue", recall: null })
        await awaitStatus(world, id, "waiting")
        await expectOk(world, "sessions.abort", { id })
        await awaitStatus(world, id, "idle")
        const abandoned = await transcriptOf(world, id)
        expect(abandoned.pendingRequests).toHaveLength(0)
        expect(JSON.stringify(abandoned.items)).toContain("The user rejected permission to use this specific tool call.")
      }

      for (let turn = 0; turn < 12; turn += 1) {
        await expectOk(world, "sessions.prompt", { id, message: `turn ${turn}`, delivery: "queue", recall: null })
        await awaitSaid(world, id, `You said: turn ${turn}`)
      }
      const { recent, older } = await until("an older page of one timeline", async () => {
        const recent = await transcriptOf(world, id)
        const answer = await rpc(world, "sessions.transcript", { id, read: "older", cursor: recent.page.before })
        if (answer.status === 200) return { recent, older: answer.body as any }
        expect((answer.body as { error: { code: string } }).error.code).toBe("stale-cursor")
        return undefined
      })
      expect(recent.held).toBe(true)
      expect(recent.page.before).toBeString()
      expect(older.page.end).toBe(recent.page.start)
      expect(older.items.length).toBeGreaterThan(0)

      await expectOk(world, "sessions.configure", { id, setting: "compact", value: null })
      await until("the compaction note", async () =>
        JSON.stringify((await transcriptOf(world, id)).items).includes(program.compacted) ? true : undefined)

      const rows = (await transcriptOf(world, id)).items as { item: { role: string; parts: { kind: string; text?: string }[] }; cursor?: string }[]
      const points = rows.flatMap((row) => row.item.role === "user" && row.cursor !== undefined
        ? [{ entryId: row.cursor, text: row.item.parts.flatMap((part) => (part.kind === "text" ? [part.text ?? ""] : [])).join("") }] : [])
      const point = points.find((candidate) => candidate.text === "turn 11")
      if (point === undefined) throw new Error("the transcript has no fork point at turn 11")
      const forked = await expectOk(world, "sessions.fork", { id, entryId: point.entryId })
      expect(forked.cancelled).toBe(false)
      expect(forked.text).toBe("turn 11")
      expect(forked.id).toBeString()
      expect(forked.id).not.toBe(id)
      expect(JSON.stringify((await transcriptOf(world, id)).items)).toContain("You said: turn 11")
      const branchRecord = conversationRecord(world, forked.id)
      if (branchRecord?.run?.kind !== "conversation") throw new Error("the branch record lost its run")
      expect(branchRecord.run.draft).toBe("turn 11")
      const branched = await transcriptOf(world, forked.id)
      expect(JSON.stringify(branched.items)).toContain("You said: turn 10")
      expect(JSON.stringify(branched.items)).not.toContain("You said: turn 11")
      await expectOk(world, "sessions.prompt", { id: forked.id, message: "after fork", delivery: "queue", recall: null })
      await awaitUserSaid(world, forked.id, "after fork")
      await until("the branch's first answer", async () =>
        ((await transcriptOf(world, forked.id)).items as { item: { role: string; parts: { kind: string; text?: string }[] } }[])
          .some((row) => row.item.role !== "user" && row.item.parts.some((part) => part.kind === "text" && (part.text ?? "").includes(HANDOFF_OPEN) && (part.text ?? "").endsWith("after fork")))
          ? true : undefined)
      await awaitStatus(world, forked.id, "idle")
      await expectOk(world, "sessions.prompt", { id: forked.id, message: "and again", delivery: "queue", recall: null })
      await awaitSaid(world, forked.id, "You said: and again")
      const branchText = ((await transcriptOf(world, forked.id)).items as { item: { parts: { kind: string; text?: string }[] } }[])
        .flatMap((row) => row.item.parts.map((part) => part.text ?? "")).join("\n")
      expect(branchText.split(HANDOFF_OPEN).length - 1).toBe(1)
      await expectOk(world, "sessions.archive", { id: forked.id })

      const resting = expectOk(world, "sessions.await", { session: { id, until: "resting" }, timeoutMs: 10_000 })
      await expectOk(world, "sessions.archive", { id })
      expect(await resting).toEqual({ kind: "session", state: "resting" })
      await expectOk(world, "sessions.restore", { id })
      const alive = expectOk(world, "sessions.await", { session: { id, until: "alive" }, timeoutMs: 10_000 })
      await expectOk(world, "sessions.revive", { id, then: "continue" })
      expect(await alive).toEqual({ kind: "session", state: "alive" })
      await awaitSaid(world, id, "You said: turn 11")

      await world.restart()
      const rested = await transcriptOf(world, id)
      expect(rested.status).toBe("exited")
      expect(rested.held).toBe(false)
      if (program.restingRead) expect(JSON.stringify(rested.items)).toContain("You said: turn 11")
      else expect(rested.items).toEqual([])
      expect(conversationRecord(world, id)?.alive).toBe(false)
      await expectOk(world, "sessions.revive", { id, then: "continue" })
      const revived = await transcriptOf(world, id)
      expect(revived.held).toBe(true)
      expect(revived.epoch).toBe(3)
      expect(JSON.stringify(revived.items)).toContain("You said: turn 11")
      await expectOk(world, "sessions.revive", { id, then: "continue" })

      await expectOk(world, "sessions.archive", { id })
      expect(conversationRecord(world, id)).toBeUndefined()
    },
    TEST_TIMEOUT_MS * 2,
  )
})

describe("the conversation verbs on the wire", () => {
  test(
    "a station's own loop reads the conversation glance on its sessions",
    async () => {
      const world = await openWorld()
      await installBareStation(world, "glances", `
loop: {
  every: "1s",
  async run(tend, ctx) {
    /* The stall probe's whole diet: the glance, straight off the props. */
    await tend.draw({ glances: ctx.sessions.map((session) => ({
      id: session.id,
      conversation: session.conversation ?? null,
    })) })
  },
},`)
      const { id } = await world.conversations.spawnInto("glances", { keepAlive: false, by: "person",
        displayName: "Glanced",
        program: piProgram,
        prompt: { message: "hello glance", voice: PERSON },
      })
      await awaitSaid(world, id, "You said: hello glance")

      const glance = await until(
        "the settled glance",
        async () => {
        const drawn = region(world, "glances") as
          | {
              glances: {
                id: string
                conversation: Record<string, unknown> | null
              }[]
            }
          | null
        const found = drawn?.glances.find((entry) => entry.id === id)
        return found?.conversation?.status === "idle" &&
          (found.conversation.revision as number) > 0
          ? found.conversation
          : undefined
        },
        70_000,
      )
      expect(glance).toMatchObject({
        program: "pi",
        status: "idle",
        epoch: 1,
        pendingRequests: 0,
        model: "Fake Pi",
      })
    },
    TEST_TIMEOUT_MS,
  )

  test(
    "the stream route greets, snapshots, and paints over the real socket",
    async () => {
      const world = await openWorld()
      await installBareStation(world, "chats")
      const { id } = await world.conversations.spawnInto("chats", { keepAlive: false, by: "person",
        displayName: "Streamed",
        program: piProgram,
      })

      const missing = await fetch(
        `http://tend.local/v1/sessions/sess-nobody/conversation/stream`,
        { unix: world.socketPath },
      )
      expect(missing.status).toBe(404)

      const response = await fetch(
        `http://tend.local/v1/sessions/${id}/conversation/stream`,
        { unix: world.socketPath },
      )
      expect(response.status).toBe(200)
      expect(response.headers.get("content-type")).toBe(
        "application/x-ndjson",
      )
      const reader = response.body!.getReader()
      const decoder = new TextDecoder()
      let buffered = ""
      const lines: Record<string, unknown>[] = []
      const readUntil = async (
        predicate: (line: Record<string, unknown>) => boolean,
      ): Promise<Record<string, unknown>> => {
        const deadline = Date.now() + 8_000
        for (;;) {
          const already = lines.find(predicate)
          if (already !== undefined) return already
          if (Date.now() > deadline) {
            throw new Error(
              `stream timed out; saw ${JSON.stringify(lines.map((line) => line.type))}`,
            )
          }
          const { value, done } = await reader.read()
          if (done) throw new Error("the stream ended early")
          buffered += decoder.decode(value, { stream: true })
          let newline = buffered.indexOf("\n")
          while (newline !== -1) {
            lines.push(
              JSON.parse(buffered.slice(0, newline)) as Record<
                string,
                unknown
              >,
            )
            buffered = buffered.slice(newline + 1)
            newline = buffered.indexOf("\n")
          }
        }
      }

      const hello = await readUntil((line) => line.type === "hello")
      expect(hello.epoch).toBe(1)
      expect(typeof hello.buildId).toBe("string")
      await readUntil((line) => line.type === "snapshot")

      await expectOk(world, "sessions.prompt", { id, message: "paint me", delivery: "queue", recall: null })
      await readUntil((line) => line.type === "progress")
      await readUntil(
        (line) =>
          line.type === "snapshot" &&
          JSON.stringify(line).includes("You said: paint me"),
      )
      await reader.cancel()
    },
    TEST_TIMEOUT_MS,
  )

  test(
    "the spawn union: launch and conversation coexist in one station (S6)",
    async () => {
      const world = await openWorld()
      await installBareStation(world, "chats")

      const conversation = await expectOk(world, "sessions.spawn", {
        stationId: "chats",
        displayName: "Declared conversation",
        conversation: { keepAlive: false, prompt: "hello union" },
      })
      await awaitSaid(world, conversation.id, "You said: hello union")
      const record = conversationRecord(world, conversation.id)
      expect(record?.run?.kind).toBe("conversation")
      expect(record?.terminal).toBe("pi")

      const terminal = await expectOk(world, "sessions.spawn", {
        stationId: "chats",
        displayName: "Plain shell",
        launch: { executable: "sh", args: ["-c", "sleep 5"] },
      })
      const terminalRecord = conversationRecord(world, terminal.id)
      expect(terminalRecord?.run).toBeUndefined()
      expect(terminalRecord?.alive).toBe(true)

      const both = await rpc(world, "sessions.spawn", {
        stationId: "chats",
        displayName: "Confused",
        launch: { executable: "sh" },
        conversation: { keepAlive: false },
      })
      expect(both.status).toBe(400)
      expect(JSON.stringify(both.body)).toContain("exactly one")
      const neither = await rpc(world, "sessions.spawn", {
        stationId: "chats",
        displayName: "Empty-handed",
      })
      expect(neither.status).toBe(400)
    },
    TEST_TIMEOUT_MS,
  )

  test(
    "archive rests a running conversation; restore + revive resume it",
    async () => {
      const world = await openWorld()
      await installBareStation(world, "chats")
      const { id } = await world.conversations.spawnInto("chats", { keepAlive: false, by: "person",
        displayName: "Shelved",
        program: piProgram,
        prompt: { message: "remember the shelf", voice: PERSON },
      })
      await awaitSaid(world, id, "You said: remember the shelf")

      await expectOk(world, "sessions.archive", { id })
      expect(conversationRecord(world, id)).toBeUndefined()
      const archived = archivedSessions(world).find((session) => session.id === id)
      expect(archived?.alive).toBe(false)
      if (archived?.run?.kind !== "conversation") {
        throw new Error("the archived record lost its run")
      }

      await expectOk(world, "sessions.restore", { id })
      await expectOk(world, "sessions.revive", { id, then: "continue" })
      const revived = await transcriptOf(world, id)
      expect(revived.held).toBe(true)
      expect(JSON.stringify(revived.items)).toContain(
        "You said: remember the shelf",
      )
    },
    TEST_TIMEOUT_MS,
  )

  test(
    "an existing pi session imports by copying its JSONL into an archived conversation's state directory",
    async () => {
      const world = await openWorld()
      await installBareStation(world, "chats")
      const { id } = await world.conversations.spawnInto("chats", { keepAlive: false, by: "person",
        displayName: "Imported",
        program: piProgram,
      })
      await awaitStatus(world, id, "idle")
      await expectOk(world, "sessions.archive", { id })
      const archived = archivedSessions(world).find((session) => session.id === id)
      if (archived?.run?.kind !== "conversation") {
        throw new Error("the archived record lost its run")
      }
      expect(archived.alive).toBe(false)
      const stateDir = archived.run.stateDir!
      expect(stateDir).toBe(join(world.stateDirectory, "conversations", id))
      const sessionFile = join(stateDir, "session.jsonl")

      const importedLeaf = "b2c3d4e5"
      const imported = [
        { type: "session", version: 3, id: "0f0f0f0f-0000-4000-8000-000000000000", timestamp: "2026-08-19T16:56:28.250Z", cwd: world.root },
        { type: "model_change", id: "a1a1a1a1", parentId: null, timestamp: "2026-08-19T16:56:29.028Z", provider: "openai-codex", modelId: "gpt-5.6-terra" },
        { type: "message", id: "a1b2c3d4", parentId: "a1a1a1a1", timestamp: "2026-08-19T16:56:29.035Z", message: { role: "user", content: [{ type: "text", text: "imported question about the shelf" }], timestamp: 1787158589032 } },
        { type: "message", id: importedLeaf, parentId: "a1b2c3d4", timestamp: "2026-08-19T16:56:30.794Z", message: { role: "assistant", content: [{ type: "text", text: "imported answer: the shelf holds three books" }], api: "openai-codex-responses", provider: "openai-codex", model: "gpt-5.6-terra", stopReason: "stop", timestamp: 1787158590794 } },
      ]
      await writeFile(sessionFile, `${imported.map((line) => JSON.stringify(line)).join("\n")}\n`, { mode: 0o600 })

      await expectOk(world, "sessions.restore", { id })
      const resting = await transcriptOf(world, id)
      expect(resting.held).toBe(false)
      const restingText = JSON.stringify(resting.items)
      expect(restingText).toContain("imported question about the shelf")
      expect(restingText).toContain("imported answer: the shelf holds three books")

      await expectOk(world, "sessions.revive", { id, then: "continue" })
      const revived = await transcriptOf(world, id)
      expect(revived.held).toBe(true)
      expect(JSON.stringify(revived.items)).toContain("imported answer: the shelf holds three books")

      await expectOk(world, "sessions.prompt", { id, message: "continue after the import", delivery: "queue", recall: null })
      await awaitSaid(world, id, "You said: continue after the import")
      const entries = (await readFile(sessionFile, "utf8"))
        .split("\n")
        .filter((line) => line.trim() !== "")
        .map((line) => JSON.parse(line) as { id?: string; parentId?: string | null; type: string; message?: { role: string; content: unknown } })
      expect(entries.slice(0, imported.length)).toEqual(imported)
      const followUp = entries.find(
        (entry) => entry.type === "message" && entry.message?.role === "user" && JSON.stringify(entry.message.content).includes("continue after the import"),
      )
      const byId = new Map(entries.map((entry) => [entry.id, entry]))
      const ancestorsOf = (entry: (typeof entries)[number] | undefined): string[] =>
        entry?.parentId == null ? [] : [entry.parentId, ...ancestorsOf(byId.get(entry.parentId))]
      expect(ancestorsOf(followUp)).toContain(importedLeaf)
      const after = await transcriptOf(world, id)
      expect(JSON.stringify(after.items)).toContain("imported question about the shelf")
    },
    TEST_TIMEOUT_MS,
  )

  test(
    "the Provider menu's read and a switch, over the wire: every shipped row as the client decodes it, then the conversation moves (C1, C8)",
    async () => {
      const world = await openWorld()
      await installBareStation(world, "switchable", "", {
        name: "every program",
        install: async () => {},
        imports: `import { claudeCode, codex, opencode, pi } from "tend/agents"\n`,
        agent: (declaring) => `pi({ executable: ${JSON.stringify(FAKE_PI_BIN)} }), agents: [` +
          `claudeCode({ executable: ${JSON.stringify(FAKE_CLAUDE_BIN)} }), ` +
          `codex({ executable: ${JSON.stringify(FAKE_CODEX_BIN)} }), ` +
          `opencode({ executable: ${JSON.stringify(FAKE_OPENCODE_BIN)}, args: ["--home", ${JSON.stringify(join(declaring.stateDirectory, "fake-opencode"))}] })]`,
      })
      const { id } = await expectOk(world, "sessions.spawn", {
        stationId: "switchable",
        displayName: "Switchable",
        conversation: { keepAlive: false, prompt: "hello pi" },
      })
      await awaitSaid(world, id, "You said: hello pi")
      await awaitStatus(world, id, "idle")

      const refuse = (message: string): never => { throw new Error(message) }
      const answer = decodeConversationProgramsAnswer(await expectOk(world, "sessions.programs", { id }), "programs", refuse)
      expect(answer.currentProgram).toBe("pi")
      const byId = new Map(answer.programs.map((row) => [row.id, row]))
      expect([...byId.keys()].sort()).toEqual(["claude-code", "codex", "opencode", "pi"])
      expect(byId.get("pi")).toMatchObject({ state: "installed", available: true })
      expect(byId.get("claude-code")).toMatchObject({ state: "installed", available: true })
      expect(byId.get("opencode")).toMatchObject({ state: "installed", available: true })
      expect(byId.get("codex")).toMatchObject({ state: "installed", available: true })
      for (const row of answer.programs) expect(row.reason).toBeUndefined()

      await expectOk(world, "sessions.configure", { id, setting: "program", value: "claude-code" })
      const record = conversationRecord(world, id)
      if (record?.run?.kind !== "conversation") throw new Error("the record lost its run")
      expect(record.run.program).toBe("claude-code")
      const noted = (await transcriptOf(world, id)).items as { item: { role: string; parts: { kind: string; text?: string }[] } }[]
      expect(noted.some((row) => row.item.role === "note" && row.item.parts.some((part) => (part.text ?? "").startsWith("Switched from")))).toBe(true)
      expect(decodeConversationProgramsAnswer(await expectOk(world, "sessions.programs", { id }), "programs", refuse).currentProgram).toBe("claude-code")
      await expectOk(world, "sessions.prompt", { id, message: "after the switch", delivery: "queue", recall: null })
      await awaitUserSaid(world, id, "after the switch")
      await until("Claude Code's first answer", async () =>
        ((await transcriptOf(world, id)).items as { item: { role: string; parts: { kind: string; text?: string }[] } }[])
          .some((row) => row.item.role !== "user" && row.item.parts.some((part) => part.kind === "text" && (part.text ?? "").includes(HANDOFF_OPEN) && (part.text ?? "").includes("after the switch")))
          ? true : undefined)
      await expectOk(world, "sessions.archive", { id })
    },
    TEST_TIMEOUT_MS,
  )

  test(
    "the agent credential gets none of the conversation verbs",
    async () => {
      const world = await openWorld()
      await installBareStation(world, "chats")
      const { id } = await world.conversations.spawnInto("chats", { keepAlive: false, by: "person",
        displayName: "Walled",
        program: piProgram,
      })
      const token = conversationRecord(world, id)!.token

      for (const [name, input] of [
        ["sessions.prompt", { id, message: "hi", delivery: "queue", recall: null }],
        ["sessions.abort", { id }],
        [
          "sessions.respond",
          { id, requestId: "r", answer: { kind: "cancelled" } },
        ],
        ["sessions.configure", { id, setting: "compact", value: null }],
        ["sessions.transcript", { id }],
        ["sessions.agentInfo", { id }],
      ] as const) {
        const answer = await rpc(
          world,
          name,
          input as Record<string, unknown>,
          token,
        )
        expect(`${name}:${answer.status}`).toBe(`${name}:400`)
        expect(JSON.stringify(answer.body)).toContain(name === "sessions.transcript" ? "is not your peer" : "credential")
      }
    },
    TEST_TIMEOUT_MS,
  )
})

const updateHoldsOf = (conversations: () => ConversationHost): UpdateHolds => createUpdateHolds({
  conversations: {
    activeForUpdate: () => conversations().activeForUpdate(),
    holdIfIdle: () => conversations().holdIfIdle(),
    prepareUpdate: (signal, waitMs) => conversations().prepareUpdate(signal, waitMs),
    prepareForcedUpdate: signal => conversations().prepareForcedUpdate(signal),
  },
  remote: NO_REMOTE_OPERATIONS,
  deploys: NO_DEPLOYS,
  onCommittedClose: () => {},
})

const holdWhenIdle = (socketPath: string) => {
  const socket = createConnection(socketPath)
  let heard = ""
  socket.on("data", chunk => { heard += chunk.toString() })
  socket.on("connect", () => socket.write("GET /v1/update/hold-when-idle HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n"))
  return { heard: () => heard, close: () => socket.destroy() }
}

describe("the update hold over the real socket", () => {
  test(
    "waits out a running turn, admits sends meanwhile, and is ready the moment the turn ends",
    async () => {
      const clock = testClock({ startsAt: 0 })
      const booted: { world?: World } = {}
      const conversationsOf = (): ConversationHost => {
        if (booted.world === undefined) throw new Error("The update hold was asked for before the world booted.")
        return booted.world.conversations
      }
      const world = await openWorld({ startServer: options => startDaemonServer({ ...options, clock, updates: updateHoldsOf(conversationsOf) }) })
      booted.world = world
      await installBareStation(world, "chats")
      const { id } = await world.conversations.spawnInto("chats", { keepAlive: false, by: "person", displayName: "Held", program: piProgram, prompt: { message: "sleep", voice: PERSON } })
      await until("the running turn", () => world.conversations.activeForUpdate() === 1 ? true : undefined)

      const hold = holdWhenIdle(world.socketPath)
      await until("the first waiting line", () => hold.heard().includes("waiting 1 0 none\n") ? true : undefined)
      await expectOk(world, "sessions.prompt", { id, message: "sent while the update waits", delivery: "queue", recall: null })
      expect(world.conversations.leaseOpen()).toBe(false)

      await expectOk(world, "sessions.abort", { id })
      const lease = await until("ready", async () => {
        await clock.advance(250)
        return /ready ([0-9a-f-]{36})\n/.exec(hold.heard())?.[1]
      })
      expect(lease).toBeDefined()
      expect(world.conversations.activeForUpdate()).toBe(0)
      expect(world.conversations.leaseOpen()).toBe(true)
      await awaitSaid(world, id, "You said: sent while the update waits")
      const refused = await rpc(world, "sessions.prompt", { id, message: "after the lease", delivery: "queue", recall: null })
      expect(JSON.stringify(refused.body)).toContain("waiting to install an update")

      hold.close()
      await until("the released lease", () => world.conversations.leaseOpen() ? undefined : true)
      await expectOk(world, "sessions.prompt", { id, message: "after the hold", delivery: "queue", recall: null })
      await awaitSaid(world, id, "You said: after the hold")
    },
    TEST_TIMEOUT_MS,
  )
})
