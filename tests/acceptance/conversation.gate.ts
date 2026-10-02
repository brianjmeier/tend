/**
 * The gate's (REL-02: `bun run test:gate`, on every pull request) proof of
 * the conversation verbs over the real wire (chat-surface S3+S4, SDK-03): an
 * agent program under daemon custody, spoken to through `/v1/rpc/sessions.*`
 * as the user, walled off from the agent credential, resting across a daemon
 * restart and resuming whole on revive — and the whole surface once for
 * each shipped program: `pi()` running the deterministic pi, `fakeAgent()`,
 * whose wire shares no word with pi's, `claudeCode()` on the deterministic
 * Claude Code, `codex()` on the deterministic Codex, and `opencode()` on
 * the deterministic OpenCode, which keeps no transcript Tend can read and
 * replays its own history on revive.
 */

import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import type { AgentProgramSpawn } from "../../apps/daemon/src/conversations/conversation-host"
import { HANDOFF_OPEN } from "../../apps/daemon/src/conversations/conversation-handoff"
import { intendedTranscriptRoots } from "../../apps/daemon/src/conversations/transcript-access"
import { claudeCode, codex, opencode, pi } from "../../packages/tend/src/agents"
import { codexRolloutFileOf, codexTranscriptRootsOf } from "../../packages/tend/src/codex-transport"
import { fakeAgent } from "../../packages/tend/src/testing"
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
/** The deterministic pi as an executable: `pi()` runs it as it would the real one. */
const FAKE_PI_BIN = join(HERE, "agents", "fake-pi")
/** The deterministic Claude Code as an executable: `claudeCode()` runs it as it would the real one. */
const FAKE_CLAUDE_BIN = join(HERE, "agents", "fake-claude")
/** The deterministic Codex as an executable: `codex()` runs it as it would the real one. */
const FAKE_CODEX_BIN = join(HERE, "agents", "fake-codex")
/** The deterministic OpenCode as an executable: `opencode()` runs it as it would the real one. */
const FAKE_OPENCODE_BIN = join(HERE, "agents", "fake-opencode")
const FAKE_AGENT_MODULE = join(HERE, "../../packages/tend/src/testing.ts")

/** `pi()` itself, on the deterministic pi. */
const piProgram: AgentProgramSpawn = pi({ executable: FAKE_PI_BIN })

/** What a station declares as its agent, and how to install it beside the
 *  station. The fake agent's program lives in `tend/testing`, which a
 *  running station may not import — so the suite copies that module (its
 *  only imports are types) in beside the station under another name. */
type Declared = {
  readonly name: string
  readonly install: (directory: string) => Promise<void>
  readonly imports: string
  /** The `agent:` expression, given the world when the program keeps a
   *  store of its own that must live inside it. */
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
  /* The program's own store — the real one's database — lives inside the
     world, never in the daily driver's home. */
  agent: (world) => `opencode({ executable: ${JSON.stringify(FAKE_OPENCODE_BIN)}, args: ["--home", ${JSON.stringify(join(world.stateDirectory, "fake-opencode"))}] })`,
}

const declaredFake: Declared = {
  name: "fake agent",
  install: async (directory) => {
    const source = await readFile(FAKE_AGENT_MODULE, "utf8")
    /* The authored fixture needs the fake agent, not the request test kit in
       the same source file. The latter imports private SDK modules that a
       running station deliberately cannot resolve. */
    const marker = "// The fake agent — the second program (SDK-03)."
    const start = source.indexOf(marker)
    if (start < 0) throw new Error("The fake agent source marker is missing.")
    await writeFile(join(directory, "fake-agent.ts"), `import type { AgentProgram, ChildTransport, ConversationAnswer, ConversationEvent, ConversationItem, ConversationPart } from "tend"
const speakably: (message: string) => never = (message) => { throw new Error(message) }
${source.slice(start)}`)
  },
  imports: `import { fakeAgent } from "./fake-agent"\n`,
  agent: `fakeAgent({ executable: ${JSON.stringify(process.execPath)} })`,
}

/** A station with no source tree behind it — a place to spawn into, its
 *  machine declaring both halves: the acceptance terminal and an agent
 *  program (chat-surface S6). `sections` adds optional station sections,
 *  e.g. a loop, beside the machine. */
const installBareStation = async (world: World, id: string, sections = "", declared: Declared = declaredPi): Promise<void> => {
  const directory = join(world.stationsRoot, id)
  const { import: terminalImport, terminal } = await installTerminal(world, directory)
  await declared.install(directory)
  await writeFile(
    join(directory, "tend.station.ts"),
    `import { defineStation, local } from "tend"
${declared.imports}${terminalImport}
export default defineStation({
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(id)},
  machine: local({ terminal: ${terminal}, agent: ${typeof declared.agent === "string" ? declared.agent : declared.agent(world)} }),${sections}
})
`,
  )
  await world.host.tick()
}

const conversationRecord = (world: World, id: string) => findSession(world, id)

/** The first snapshot the board stream serves over the real socket: what a
 *  desktop or a phone draws every session's row from. */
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

/** The transcript's pull-read shows the settle whose text this is. */
const awaitSaid = (world: World, id: string, text: string): Promise<true> =>
  until(`the settle saying ${JSON.stringify(text)}`, async () =>
    JSON.stringify((await transcriptOf(world, id)).items).includes(text) ? true : undefined,
  )

/** A user row whose words are exactly these — what the person typed, with
 *  no envelope of Tend's in front of it. */
const awaitUserSaid = (world: World, id: string, text: string): Promise<true> =>
  until(`the user row ${JSON.stringify(text)}`, async () =>
    ((await transcriptOf(world, id)).items as { item: { role: string; parts: { kind: string; text?: string }[] } }[])
      .some((row) => row.item.role === "user" && row.item.parts.flatMap((part) => (part.kind === "text" ? [part.text ?? ""] : [])).join("") === text)
      ? true : undefined,
  )

const awaitStatus = (world: World, id: string, status: string): Promise<true> =>
  until(`the ${status} status`, async () => (await transcriptOf(world, id)).status === status ? true : undefined)

/** One scripted ask, as each program plays it: the prompt that raises it,
 *  the asks it raises in turn (each answered from the pending ask and the
 *  glance's printed options), and what the program says once answered.
 *  `refused` is an answer the daemon must refuse before the real one. */
type AskStep = {
  readonly kind: "select" | "permission" | "text" | "secret" | "questions"
  readonly freeform?: boolean
  readonly open?: string
  readonly refused?: { readonly answer: unknown; readonly words: string }
  /** The ask is the person's: the board stream carries it on the session
   *  as a waiting ask until it is answered (C7). */
  readonly board?: true
  readonly answer: (ask: { options?: { value: string; label: string }[]; questions?: readonly { readonly id: string }[] }, printed: readonly { readonly value: string; readonly label: string }[]) => unknown
}
type AskScene = { readonly prompt: string; readonly steps: readonly AskStep[]; readonly said: string }

const choice = (value: string) => ({ kind: "choice", value })
const words = (text: string) => ({ kind: "text", text })

/** What each program says and takes — the two adapters, side by side. */
type Program = {
  readonly declared: Declared
  readonly modes: readonly string[]
  readonly answered: string
  readonly asks: readonly AskScene[]
  /** A request the program raises that Tend does not serve: refused at
   *  once in the program's own shape, said on the transcript, the turn
   *  going on — never a lane parked in silence. */
  readonly unanswered?: { readonly prompt: string; readonly noted: string; readonly said: string }
  readonly accepted: Record<string, unknown>
  readonly refused: { readonly change: Record<string, unknown>; readonly words: string }
  /** A palette command the program declares, or null for a program that
   *  declares none — asserted as an empty list, never an empty needle. */
  readonly command: string | null
  readonly stopped: string
  /** Whether the program branches through the reserved `fork` action. */
  readonly fork: boolean
  /** The transport that names the program's transcript file inside the
   *  record's state directory, from the program's own `resume` — or keeps
   *  none, for a program read from its events alone. */
  readonly transport: AgentProgramSpawn["transport"]
  /** How the program's compaction reads on the wire's program-shaped items. */
  readonly compacted: string
  /** Whether a resting conversation reads its transcript from the
   *  program's own file. A program with no file Tend can read (OpenCode
   *  keeps a database) reads EMPTY at rest and whole again once revived,
   *  when the program replays its own history — asserted, not skipped. */
  readonly restingRead: boolean
  /** A prompt that raises a permission the program then waits on: aborting
   *  while it stands must answer the program's request (never leave it
   *  waiting) and clear the ask on the card. Only for a program whose
   *  protocol makes the client answer a request it abandons. */
  readonly abortedAsk?: string
}
const programs: Program[] = [
  {
    declared: declaredPi,
    modes: ["steer", "followUp"],
    answered: "You said yes.",
    asks: [
      /* A verdict named by the exact value the glance carried. */
      { prompt: "ask me now", steps: [{ kind: "permission", answer: (_ask, printed) => choice(printed[1]!.value) }], said: "You said no." },
      { prompt: "choose one", steps: [{ kind: "select", freeform: true, answer: () => choice("Bananas") }], said: "You chose: Bananas" },
      /* pi-ask-user's freeform: words on the select choose its sentinel, and
         an input follows for the words themselves. */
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
    modes: ["later"],
    answered: "You chose: refuse about ask me now",
    asks: [
      /* Three verdicts, the refusal first, the last two longer than a glance
         row and clipping alike: a bare yes names none of them and is refused;
         each clipped label still answers by its own exact value. */
      { prompt: "ask me now", steps: [{
        kind: "permission",
        refused: { answer: choice("yes"), words: "takes one of its options" },
        answer: (_ask, printed) => choice(printed[2]!.value),
      }], said: "You chose: permit-always about ask me now" },
      { prompt: "choose one", steps: [{ kind: "select", freeform: true, answer: () => choice("b") }], said: "You chose: b about choose one" },
      /* A select that takes several: each exact value, in the order chosen. */
      { prompt: "choose many", steps: [{ kind: "select", answer: (_ask, printed) => ({ kind: "choices", values: [printed[1]!.value, printed[0]!.value] }) }], said: "You chose: b, a about choose many" },
      /* One request, two questions: each answered on its own, submitted as
         one group, and the program hears both associations. */
      { prompt: "ask both", steps: [{ kind: "questions", answer: () => ({ kind: "answers", answers: [
        { questionId: "scope", answer: { kind: "choice", value: "shared" } },
        { questionId: "why", answer: { kind: "text", text: "because" } },
      ] }) }], said: "You answered: scope=shared; why=because" },
      /* A freeform select takes the person's own words as a text answer. */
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
    /* No delivery modes: a message sent mid-turn is queued by the program itself. */
    modes: [],
    answered: "You allowed it.",
    asks: [
      /* The verdicts are the program's: allow, allow this session and
         allow and save (a rule it suggested), deny — a bare yes names none
         of them. */
      { prompt: "ask me now", steps: [{
        kind: "permission",
        refused: { answer: choice("yes"), words: "takes one of its options" },
        answer: (_ask, printed) => choice(printed[3]!.value),
      }], said: "You denied it: The person declined this request." },
      /* AskUserQuestion, one question: a select that takes the person's words. */
      { prompt: "choose one", steps: [{ kind: "select", freeform: true, answer: () => choice("Bananas") }], said: "You chose: Bananas" },
      /* The person's own words are text, never a choice naming no option. */
      { prompt: "choose again", steps: [{ kind: "select", freeform: true, answer: () => words("my own words") }], said: "You wrote: my own words" },
      /* AskUserQuestion, two questions: one group answered on its own. */
      { prompt: "write it down", steps: [{ kind: "questions", answer: (ask) => ({ kind: "answers", answers: (ask.questions ?? []).map((question, index) => ({ questionId: question.id, answer: index === 0 ? words("a reply") : words("its title") })) }) }], said: "You wrote: a reply" },
      /* A Task subagent's approval: an ask like any other, its verdicts the program's. */
      { prompt: "delegate it", steps: [{ kind: "permission", answer: (_ask, printed) => choice(printed[0]!.value) }], said: "The subagent said: sub" },
      /* An MCP server's elicitation is the person's (C7): a one-field form
         asked as that field, waiting on the board until answered. */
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
    /* No delivery modes: a message sent mid-turn is queued by the program itself. */
    modes: [],
    answered: "Done: ask me now",
    asks: [
      /* The verdicts are the program's own permission options: allow once,
         always allow, reject — a bare yes names none of them. A rejection
         fails the tool with the program's own sentence and ends the turn. */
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
    /* The deterministic OpenCode ends the turn before it reads the cancel's
       proof, the reverse of the recording's order: the ask is answered on
       the turn's own end. */
    abortedAsk: "ask me and stop",
  },
  {
    declared: declaredCodex,
    /* `steer` speaks into the running turn; a plain prompt mid-turn is the program's to refuse. */
    modes: ["steer"],
    answered: "You accepted it.",
    asks: [
      /* The decisions are the program's: accept, accept for the session,
         decline — a bare yes names none of them. */
      { prompt: "ask me now", steps: [{
        kind: "permission",
        refused: { answer: choice("yes"), words: "takes one of its options" },
        answer: (_ask, printed) => choice(printed[2]!.value),
      }], said: "You declined it." },
      /* A file change behind its own approval. */
      { prompt: "change it", steps: [{ kind: "permission", answer: (_ask, printed) => choice(printed[0]!.value) }], said: "You accepted the change." },
      /* A tool's one question with options: a select that takes the person's words. */
      { prompt: "choose one", steps: [{ kind: "select", freeform: true, answer: () => choice("Bananas") }], said: "You chose: Bananas" },
      /* The person's own words are text, never a choice naming no option. */
      { prompt: "choose again", steps: [{ kind: "select", freeform: true, answer: () => words("my own words") }], said: "You wrote: my own words" },
      /* Two questions without options: one group, each answered under its
         own provider id. */
      { prompt: "write it down", steps: [{ kind: "questions", answer: (ask) => ({ kind: "answers", answers: (ask.questions ?? []).map((question, index) => ({ questionId: question.id, answer: index === 0 ? words("a reply") : words("its title") })) }) }], said: "You wrote: a reply" },
      /* A secret question. */
      { prompt: "whisper it", steps: [{ kind: "secret", answer: () => words("s3cret") }], said: "You wrote: s3cret" },
      /* A request for more permissions is the person's (C7), waiting on
         the board until answered, and the grant is exactly what was asked. */
      { prompt: "permit me", steps: [{ kind: "permission", board: true, answer: (_ask, printed) => choice(printed[1]!.value) }], said: "Permissions granted for this session: read /etc/hosts." },
      /* An MCP server's form: one questions ask, each field on its own key. */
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
    /* Codex declares no palette commands; the reserved actions are its settings. */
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
    "spawn, prompt in every declared mode, request and respond, configure accepted and refused, agentInfo, abort, await, history, revive, archive",
    async () => {
      const world = await openWorld()
      await installBareStation(world, "chats", "", program.declared)

      /* spawn, by declaration: the agent program comes from the station's
         machine, the prompt is the first word, and the record has a state
         directory of its own. */
      const { id } = await expectOk(world, "sessions.spawn", {
        stationId: "chats",
        displayName: "Wire conversation",
        conversation: { prompt: "hello wire" },
      })
      await awaitSaid(world, id, "You said: hello wire")
      const record = conversationRecord(world, id)
      if (record?.run?.kind !== "conversation") throw new Error("the record lost its run")
      expect(record.run.stateDir).toBe(join(world.stateDirectory, "conversations", id))
      /* The transcript is the file the transport names inside that
         directory, from the resume the program spoke (persisted behind
         the settle, so it is waited for) — or no file at all, for a
         program read from its events, whose resume is still persisted. */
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

      /* a dialog blocks; every declared mode lands while it does; respond
         releases it and the queue runs. */
      await expectOk(world, "sessions.prompt", { id, message: "ask me now", recall: null })
      await awaitStatus(world, id, "waiting")
      const waiting = await transcriptOf(world, id)
      expect(waiting.pendingRequests.length).toBe(1)
      for (const mode of program.modes) {
        await expectOk(world, "sessions.prompt", { id, message: `queued via ${mode}`, mode, recall: null })
      }
      const undeclared = await rpc(world, "sessions.prompt", { id, message: "how?", mode: "sideways", recall: null })
      expect(undeclared.status).not.toBe(200)
      expect(JSON.stringify(undeclared.body)).toContain("sideways")
      await expectOk(world, "sessions.respond", {
        id,
        requestId: waiting.pendingRequests[0].requestId,
        answer: { kind: "choice", value: waiting.pendingRequests[0].options[0].value },
      })
      await awaitSaid(world, id, program.answered)
      for (const mode of program.modes) await awaitSaid(world, id, `You said: queued via ${mode}`)
      /* a malformed answer is refused with the exact sentence. */
      const twoShapes = await rpc(world, "sessions.respond", {
        id,
        requestId: "whatever",
        answer: { kind: "choice", value: "yes", text: "and words" },
      })
      expect(twoShapes.status).not.toBe(200)
      expect(JSON.stringify(twoShapes.body)).toContain("exactly one")

      /* request and respond, every kind: select, permission, text, secret,
         freeform — each ask read whole off the transcript, each answered
         the way a desk or a glance row answers it, each verdict the
         program's own. The glance's printed options are what a phone's
         row sends back: each exact value beside its clipped label. */
      for (const scene of program.asks) {
        await expectOk(world, "sessions.prompt", { id, message: scene.prompt, recall: null })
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
            /* The person's request (C7): the board stream every desktop
               and phone draws from carries it on the session itself —
               waiting, in the program's words, answerable where it stands. */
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
            /* Every option is the program's exact value beside its label,
               and the label alone is clipped like the question. */
            expect(printed).toEqual(asked.map((option) => ({
              value: option.value,
              label: option.label.length > 140 ? `${option.label.slice(0, 139)}…` : option.label,
            })))
            expect(printed.map((option) => option.value)).toEqual(asked.map((option) => option.value))
            /* Labels that clip to the same row keep their distinct exact
               values — the fake agent's two long verdicts share a head. */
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
        await expectOk(world, "sessions.prompt", { id, message: program.unanswered.prompt, recall: null })
        await awaitSaid(world, id, program.unanswered.noted)
        await awaitSaid(world, id, program.unanswered.said)
        await awaitStatus(world, id, "idle")
        expect((await transcriptOf(world, id)).pendingRequests).toHaveLength(0)
      }

      /* configure: exactly one change (D2), accepted in the program's
         terms and refused in the program's own words. */
      await expectOk(world, "sessions.configure", { id, ...program.accepted })
      const refused = await rpc(world, "sessions.configure", { id, ...program.refused.change })
      expect(refused.status).not.toBe(200)
      expect((refused.body as { error: { message: string } }).error.message).toContain(program.refused.words)
      const twoChanges = await rpc(world, "sessions.configure", { id, setting: "effort", value: "low", compact: true })
      expect(twoChanges.status).not.toBe(200)

      /* agentInfo: the palette answers, from the program's description. */
      const info = await expectOk(world, "sessions.agentInfo", { id })
      if (program.command === null) expect(info.commands).toEqual({ commands: [] })
      else expect(JSON.stringify(info.commands)).toContain(program.command)

      /* abort ends a turn that would never settle. */
      await expectOk(world, "sessions.prompt", { id, message: "sleep", recall: null })
      await expectOk(world, "sessions.abort", { id })
      await awaitStatus(world, id, "idle")
      await awaitSaid(world, id, program.stopped)

      /* abort while a permission stands: the program's request is
         answered cancelled, the ask leaves the card, the turn ends. */
      if (program.abortedAsk !== undefined) {
        await expectOk(world, "sessions.prompt", { id, message: program.abortedAsk, recall: null })
        await awaitStatus(world, id, "waiting")
        await expectOk(world, "sessions.abort", { id })
        await awaitStatus(world, id, "idle")
        const abandoned = await transcriptOf(world, id)
        expect(abandoned.pendingRequests).toHaveLength(0)
        expect(JSON.stringify(abandoned.items)).toContain("The user rejected permission to use this specific tool call.")
      }

      /* history: enough turns to page, then the older page. */
      for (let turn = 0; turn < 12; turn += 1) {
        await expectOk(world, "sessions.prompt", { id, message: `turn ${turn}`, recall: null })
        await awaitSaid(world, id, `You said: turn ${turn}`)
      }
      /* A page's cursor belongs to one timeline. The last turn's settle
         re-reads the program's transcript and may replace the timeline
         between the two reads; the wire answers that as stale-cursor, and
         the view refreshes and reads again, as a client does. */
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

      /* compact: the reserved action, done the program's own way; the
         compaction lands on the transcript as a note. */
      await expectOk(world, "sessions.configure", { id, setting: "compact", value: null })
      await until("the compaction note", async () =>
        JSON.stringify((await transcriptOf(world, id)).items).includes(program.compacted) ? true : undefined)

      /* fork: the reserved action, its value a user message's cursor. The
         branch is a new conversation holding what came before that message,
         the chosen words come back for the composer, and it waits for an
         explicit turn; the source keeps its own history untouched. */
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
      /* The source still holds its own turn 11; the branch carries turn 10
         and earlier, not the turn it was cut before. */
      expect(JSON.stringify((await transcriptOf(world, id)).items)).toContain("You said: turn 11")
      const branchRecord = conversationRecord(world, forked.id)
      if (branchRecord?.run?.kind !== "conversation") throw new Error("the branch record lost its run")
      expect(branchRecord.run.draft).toBe("turn 11")
      const branched = await transcriptOf(world, forked.id)
      expect(JSON.stringify(branched.items)).toContain("You said: turn 10")
      expect(JSON.stringify(branched.items)).not.toContain("You said: turn 11")
      /* No automatic turn: the branch stands until it is prompted. Its
         first prompt carries the retained history once, inside Tend's
         envelope — the program hears it (the fakes echo what they hear),
         the branch's own user row shows only the person's words — and the
         next prompt carries none. */
      await expectOk(world, "sessions.prompt", { id: forked.id, message: "after fork", recall: null })
      await awaitUserSaid(world, forked.id, "after fork")
      await until("the branch's first answer", async () =>
        ((await transcriptOf(world, forked.id)).items as { item: { role: string; parts: { kind: string; text?: string }[] } }[])
          .some((row) => row.item.role !== "user" && row.item.parts.some((part) => part.kind === "text" && (part.text ?? "").includes(HANDOFF_OPEN) && (part.text ?? "").endsWith("after fork")))
          ? true : undefined)
      await awaitStatus(world, forked.id, "idle")
      await expectOk(world, "sessions.prompt", { id: forked.id, message: "and again", recall: null })
      await awaitSaid(world, forked.id, "You said: and again")
      /* Counted over what the rows say — the program's own opaque `detail`
         keeps whatever it was sent. */
      const branchText = ((await transcriptOf(world, forked.id)).items as { item: { parts: { kind: string; text?: string }[] } }[])
        .flatMap((row) => row.item.parts.map((part) => part.text ?? "")).join("\n")
      expect(branchText.split(HANDOFF_OPEN).length - 1).toBe(1)
      await expectOk(world, "sessions.archive", { id: forked.id })

      /* await (SDK-01): parked on the lifecycle, woken by the verb. */
      const resting = expectOk(world, "sessions.await", { session: { id, until: "resting" }, timeoutMs: 10_000 })
      await expectOk(world, "sessions.archive", { id })
      expect(await resting).toEqual({ kind: "session", state: "resting" })
      await expectOk(world, "sessions.restore", { id })
      const alive = expectOk(world, "sessions.await", { session: { id, until: "alive" }, timeoutMs: 10_000 })
      await expectOk(world, "sessions.revive", { id })
      expect(await alive).toEqual({ kind: "session", state: "alive" })
      await awaitSaid(world, id, "You said: turn 11")

      /* a daemon restart rests the conversation; the transcript is read
         from the program's own file, shaped by its transport; revive
         resumes it whole. */
      await world.restart()
      const rested = await transcriptOf(world, id)
      expect(rested.status).toBe("exited")
      expect(rested.held).toBe(false)
      /* A program read from its events alone keeps no file: at rest it
         reads empty, and the revive's replay brings the whole history back. */
      if (program.restingRead) expect(JSON.stringify(rested.items)).toContain("You said: turn 11")
      else expect(rested.items).toEqual([])
      expect(conversationRecord(world, id)?.alive).toBe(false)
      await expectOk(world, "sessions.revive", { id })
      const revived = await transcriptOf(world, id)
      expect(revived.held).toBe(true)
      /* Three incarnations: the spawn, the revive after the archive, and
         this one. The fork is its own conversation now. */
      expect(revived.epoch).toBe(3)
      expect(JSON.stringify(revived.items)).toContain("You said: turn 11")
      /* Reviving the alive session again is a successful no-op. */
      await expectOk(world, "sessions.revive", { id })

      /* archive: the record leaves the board through conversation custody. */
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
  every: "30s",
  async run(tend, ctx) {
    /* The stall probe's whole diet: the glance, straight off the props. */
    await tend.draw({ glances: ctx.sessions.map((session) => ({
      id: session.id,
      conversation: session.conversation ?? null,
    })) })
  },
},`)
      const { id } = await world.conversations.spawnInto("glances", {
        displayName: "Glanced",
        program: piProgram,
        prompt: "hello glance",
      })
      await awaitSaid(world, id, "You said: hello glance")

      /* The record's summary lands on the coarse write behind the
         in-memory transcript, and the loop redraws on its own 30s
         cadence — so the settled glance is at most one turn away. */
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
      const { id } = await world.conversations.spawnInto("chats", {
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

      await expectOk(world, "sessions.prompt", { id, message: "paint me", recall: null })
      /* SOME paint arrives live; which lines exactly is the coalescing
         law's call — a lagging consumer legitimately sees progress
         replaced by whole snapshots. What must always land is the settle
         reconcile's authoritative snapshot. */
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

      /* A conversation, spawned by declaration: the agent program comes
         from the station's machine, the prompt is the first word. */
      const conversation = await expectOk(world, "sessions.spawn", {
        stationId: "chats",
        displayName: "Declared conversation",
        conversation: { prompt: "hello union" },
      })
      await awaitSaid(world, conversation.id, "You said: hello union")
      const record = conversationRecord(world, conversation.id)
      expect(record?.run?.kind).toBe("conversation")
      expect(record?.terminal).toBe("pi")

      /* A terminal launch in the same station, coexisting. */
      const terminal = await expectOk(world, "sessions.spawn", {
        stationId: "chats",
        displayName: "Plain shell",
        launch: { executable: "sh", args: ["-c", "sleep 5"] },
      })
      const terminalRecord = conversationRecord(world, terminal.id)
      expect(terminalRecord?.run).toBeUndefined()
      expect(terminalRecord?.alive).toBe(true)

      /* Exactly one of launch/conversation — both and neither refuse. */
      const both = await rpc(world, "sessions.spawn", {
        stationId: "chats",
        displayName: "Confused",
        launch: { executable: "sh" },
        conversation: {},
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
      const { id } = await world.conversations.spawnInto("chats", {
        displayName: "Shelved",
        program: piProgram,
        prompt: "remember the shelf",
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
      await expectOk(world, "sessions.revive", { id })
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
      /* docs/import-pi-session.md, end to end: spawn promptless, archive
         (rest, keep the record), copy a pi v3 session over the file in the
         daemon's state directory, restore + revive, and the child continues
         the imported tree. The synthetic file wears pi's real line shapes —
         an id-less header, a model_change, then id/parentId messages. */
      const world = await openWorld()
      await installBareStation(world, "chats")
      const { id } = await world.conversations.spawnInto("chats", {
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

      /* Restored but still resting: the transcript is read from the file (D5). */
      await expectOk(world, "sessions.restore", { id })
      const resting = await transcriptOf(world, id)
      expect(resting.held).toBe(false)
      const restingText = JSON.stringify(resting.items)
      expect(restingText).toContain("imported question about the shelf")
      expect(restingText).toContain("imported answer: the shelf holds three books")

      /* Revived: the child opened the imported file and reports it live. */
      await expectOk(world, "sessions.revive", { id })
      const revived = await transcriptOf(world, id)
      expect(revived.held).toBe(true)
      expect(JSON.stringify(revived.items)).toContain("imported answer: the shelf holds three books")

      /* A follow-up prompt chains off the imported leaf. */
      await expectOk(world, "sessions.prompt", { id, message: "continue after the import", recall: null })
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
      /* A machine that offers every shipped program, each on its
         deterministic stand-in, pi its default. */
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
        conversation: { prompt: "hello pi" },
      })
      await awaitSaid(world, id, "You said: hello pi")
      await awaitStatus(world, id, "idle")

      /* The read the menu makes, decoded exactly as the renderer's client
         decodes it: a drift between what the daemon writes and what the
         client accepts fails here, not in the menu. */
      const refuse = (message: string): never => { throw new Error(message) }
      const answer = decodeConversationProgramsAnswer(await expectOk(world, "sessions.programs", { id }), "programs", refuse)
      expect(answer.currentProgram).toBe("pi")
      const byId = new Map(answer.programs.map((row) => [row.id, row]))
      expect([...byId.keys()].sort()).toEqual(["claude-code", "codex", "opencode", "pi"])
      /* No shipped program has a status command Tend may run (each one's
         writes into its home): installed. */
      expect(byId.get("pi")).toMatchObject({ state: "installed", available: true })
      expect(byId.get("claude-code")).toMatchObject({ state: "installed", available: true })
      expect(byId.get("opencode")).toMatchObject({ state: "installed", available: true })
      expect(byId.get("codex")).toMatchObject({ state: "installed", available: true })
      for (const row of answer.programs) expect(row.reason).toBeUndefined()

      /* The switch the menu sends: the record moves, the transcript says
         so in Tend's voice, and the next prompt is the new program's. */
      await expectOk(world, "sessions.configure", { id, setting: "program", value: "claude-code" })
      const record = conversationRecord(world, id)
      if (record?.run?.kind !== "conversation") throw new Error("the record lost its run")
      expect(record.run.program).toBe("claude-code")
      const noted = (await transcriptOf(world, id)).items as { item: { role: string; parts: { kind: string; text?: string }[] } }[]
      expect(noted.some((row) => row.item.role === "note" && row.item.parts.some((part) => (part.text ?? "").startsWith("Switched from")))).toBe(true)
      expect(decodeConversationProgramsAnswer(await expectOk(world, "sessions.programs", { id }), "programs", refuse).currentProgram).toBe("claude-code")
      await expectOk(world, "sessions.prompt", { id, message: "after the switch", recall: null })
      await awaitUserSaid(world, id, "after the switch")
      /* The program heard the carried history and the words together,
         once: its answer echoes both. */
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
      const { id } = await world.conversations.spawnInto("chats", {
        displayName: "Walled",
        program: piProgram,
      })
      const token = conversationRecord(world, id)!.token

      for (const [name, input] of [
        ["sessions.prompt", { id, message: "hi", recall: null }],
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
        expect(JSON.stringify(answer.body)).toContain("credential")
      }
    },
    TEST_TIMEOUT_MS,
  )
})
