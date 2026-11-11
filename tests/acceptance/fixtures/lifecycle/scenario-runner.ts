import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { basename, dirname } from "node:path"
import { createInterface } from "node:readline"
import { recordEvent, registerProcess } from "../events"
import type { ScenarioConfiguration } from "./scenario-program"

type Json = Record<string, unknown>
type Mail = { messages: Array<{ revision: number; body: string }>; nextRevision: number }
const sessionFile = process.argv[process.argv.indexOf("--session") + 1]!
const delegated = process.env.TEND_LIFECYCLE_SCENARIO
const personStarted: ScenarioConfiguration = { scenario: { kind: "idle", tag: "person-started" }, goal: "", supervisor: null, home: process.argv[process.argv.indexOf("--home") + 1]! }
const { scenario, goal, supervisor, home } = delegated === undefined ? personStarted : JSON.parse(delegated) as ScenarioConfiguration
const sessionId = basename(dirname(sessionFile))
const event = (value: Json) => recordEvent(home, value)
const log = (step: string, detail: Json = {}) => event({ kind: "agent", tag: scenario.tag, step, ...detail })
mkdirSync(dirname(sessionFile), { recursive: true })
registerProcess(home, "conversations", sessionId, { pid: process.pid, sessionFile })
event({ kind: "spawn", pid: process.pid, sessionFile, args: process.argv.slice(2) })
const call = async (name: string, input: Json = {}, timeoutMs = 15_000) => {
  const response = await fetch(`http://tend.local/v1/rpc/${name}`, {
    method: "POST", unix: process.env.TEND_SOCKET,
    headers: { "content-type": "application/json", authorization: `Bearer ${process.env.TEND_SESSION_TOKEN}` },
    body: JSON.stringify(input), signal: AbortSignal.timeout(timeoutMs),
  })
  return { status: response.status, body: await response.json() }
}
const ok = async <T = Json>(name: string, input: Json = {}, timeoutMs?: number): Promise<T> => {
  const answer = await call(name, input, timeoutMs)
  if (answer.status !== 200) throw new Error(`${name}: ${JSON.stringify(answer.body)}`)
  return answer.body as T
}
const inbox = (afterRevision = 0) => ok<Mail>("sessions.messages", { afterRevision })
const park = (afterRevision: number) => ok<{ kind: string; revision?: number }>("sessions.await", { message: { afterRevision }, timeoutMs: 2_000 })
const collect = async (enough: (mail: Mail["messages"]) => boolean) => {
  const messages: Mail["messages"] = []
  let after = 0, parks = 0
  for (;;) {
    const mail = await inbox(after)
    messages.push(...mail.messages); after = mail.nextRevision
    if (enough(messages)) return { messages, after, parks }
    parks++; await park(after)
  }
}
const idle = async () => {
  const waiting = await inbox()
  if (waiting.messages.length > 0) log("mail", { bodies: waiting.messages.map((message) => message.body) })
  let after = waiting.nextRevision
  for (;;) {
    try {
      if ((await park(after)).kind !== "message") continue
      const mail = await inbox(after); after = mail.nextRevision
      log("mail", { bodies: mail.messages.map((message) => message.body) })
      if (mail.messages.some((message) => message.body === "stop")) return
    } catch { await Bun.sleep(200) }
  }
}
const until = async <T>(read: () => Promise<T | undefined>, message: string): Promise<T> => {
  const deadline = Date.now() + 20_000
  for (;;) {
    const value = await read()
    if (value !== undefined) return value
    if (Date.now() >= deadline) throw new Error(message)
    await Bun.sleep(25)
  }
}
const run = async (resumed: boolean) => {
  if (delegated !== undefined) await until(async () => {
    const inspection = await ok<{ workers: Array<{ sessionId: string }> }>("actions.workers.inspect")
    return inspection.workers.some((worker) => worker.sessionId === sessionId) || undefined
  }, "The admitted session never joined its roster slot.")
  log("start", { goal, supervisor })
  if (scenario.kind === "coordinator" && resumed) { await idle(); log("rest"); return }
  if (scenario.kind === "coordinator") {
    const lanes: Array<{ tag: string; slot: string; sessionId: string }> = []
    for (const lane of scenario.lanes) {
      const accepted = await ok<{ slot: string }>("actions.workers.delegate", { ...lane, scenario: JSON.stringify(lane.scenario), role: "background" })
      const launched = await until(async () => {
        const inspected = await ok<{ workers: Array<{ slot: string; sessionId: string | null; failure?: { message: string } }> }>("actions.workers.inspect")
        const worker = inspected.workers.find((worker) => worker.slot === accepted.slot)
        if (worker?.failure) throw new Error(worker.failure.message)
        return worker?.sessionId ?? undefined
      }, "A delegated lane never launched.")
      lanes.push({ tag: lane.scenario.tag, slot: accepted.slot, sessionId: launched })
      log("delegated", { lane: lane.scenario.tag, slot: accepted.slot, sessionId: launched })
    }
    if (scenario.brief) for (const lane of lanes) {
      await ok("sessions.send", { id: lane.sessionId, delivery: "queue", when: "now", requestId: `brief-${lane.tag}`, body: `brief(${lane.tag}): read the change and report one finding.` })
      log("briefed", { lane: lane.tag })
    }
    if (scenario.synthesize) {
      const mail = await collect((messages) => messages.filter((message) => message.body.startsWith("report(")).length >= lanes.length)
      const reports = mail.messages.map((message) => message.body).filter((body) => body.startsWith("report("))
      log("synthesized", { reports, parks: mail.parks, draft: `pr-tools review --dry-run :: ${reports.length} lane report(s) verified, nothing posted.` })
    }
    if (!scenario.rest) await idle()
  } else if (scenario.kind === "reporter") {
    log("parked")
    const mail = await collect((messages) => messages.length > 0)
    log("briefed", { parks: mail.parks, bodies: mail.messages.map((message) => message.body) })
    if (supervisor) {
      await ok("sessions.send", { id: supervisor, delivery: "queue", when: "now", requestId: `report-${supervisor}`, body: `report(${goal.slice(0, 60)}): one finding, verified.` })
      log("reported", { to: supervisor })
    }
  } else if (scenario.kind === "inspector") {
    log("inspected", { input: scenario.inspect ?? {}, answer: await ok("actions.workers.inspect", scenario.inspect ?? {}) })
    await idle()
  } else if (scenario.kind === "mailer") {
    const introductions = await collect((messages) => messages.some((message) => message.body.startsWith("peer:")))
    const peer = introductions.messages.find((message) => message.body.startsWith("peer:"))!.body.slice(5)
    log("trespass", await call("sessions.messages", { id: peer }))
    await ok("sessions.send", { id: peer, delivery: "queue", when: "now", requestId: `hello-${peer}`, body: `hello from ${goal}` }); log("sent", { to: peer })
    const synced = await collect((messages) => messages.some((message) => message.body.startsWith("hello from")))
    log("synced", { revision: synced.after, parks: synced.parks }); log("parked", { revision: synced.after })
    const started = Date.now()
    let parks = 0
    for (;;) {
      parks++; const answer = await park(synced.after)
      if (answer.kind === "message") { log("woken", { elapsedMs: Date.now() - started, parks, answer }); break }
    }
    log("tail", { messages: (await inbox(synced.after)).messages.map((message) => message.body) })
  } else if (scenario.kind === "asker") {
    emit({ type: "extension_ui_request", id: `ask-${scenario.tag}`, method: "select", title: scenario.question, options: scenario.options })
    log("asked", { question: scenario.question })
    await idle()
  } else if (scenario.kind === "idle") await idle()
  log("rest")
}

type Entry = { id: string; parentId: string | null; type: "message"; message: Json }
const entries: Entry[] = existsSync(sessionFile) ? readFileSync(sessionFile, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []
let started = false
let model = { provider: "fixture", id: "scenario", name: "Scenario" }
let thinkingLevel = "medium"
const emit = (message: Json) => process.stdout.write(`${JSON.stringify(message)}\n`)
const start = (resumed: boolean) => {
  if (started) return
  started = true; emit({ type: "agent_start" })
  void run(resumed).then(() => process.exit(0), (error) => { log("failed", { message: String(error) }); process.exit(3) })
}
const guard = setTimeout(() => { log("timed-out"); process.exit(3) }, 90_000)
guard.unref()
createInterface({ input: process.stdin }).on("line", (line) => {
  const command = JSON.parse(line) as Json
  const respond = (data?: unknown, error?: string) => emit({ type: "response", id: command.id, command: command.type, success: error === undefined, ...(error ? { error } : { data }) })
  switch (command.type) {
    case "prompt": {
      if (scenario.kind === "refuse") { respond(undefined, "The acceptance agent refused this prompt."); break }
      const entry: Entry = { id: crypto.randomUUID(), parentId: entries.at(-1)?.id ?? null, type: "message", message: { role: "user", content: String(command.message) } }
      entries.push(entry); appendFileSync(sessionFile, `${JSON.stringify(entry)}\n`)
      event({ kind: "prompted", tag: scenario.tag, message: String(command.message) })
      emit({ type: "message_end", message: entry.message }); respond(); start(false); break
    }
    case "get_state": respond({ model, thinkingLevel, isStreaming: started, sessionFile }); if (entries.length) start(true); break
    case "get_entries": respond({ entries: entries.slice(command.since ? entries.findIndex((entry) => entry.id === command.since) + 1 : 0), leafId: entries.at(-1)?.id ?? null }); break
    case "get_messages": respond({ messages: entries.map((entry) => entry.message) }); break
    case "set_model": model = { provider: String(command.provider), id: String(command.modelId), name: String(command.modelId) }; respond(model); break
    case "set_thinking_level": thinkingLevel = String(command.level); respond(); break
    case "get_available_models": respond({ models: [model] }); break
    case "get_available_thinking_levels": respond({ levels: ["low", "medium", "high"] }); break
    case "get_commands": respond({ commands: [] }); break
    case "get_session_stats": respond({}); break
    case "extension_ui_response": log("answered", { id: command.id, value: command.value }); break
    default: respond(undefined, `Unsupported scenario command: ${String(command.type)}`)
  }
})
