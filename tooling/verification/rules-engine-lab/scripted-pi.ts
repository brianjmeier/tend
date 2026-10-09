import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"

type Json = Record<string, unknown>
type Entry = { id: string; parentId: string | null; type: "message"; message: Json }

const argv = process.argv.slice(2)
const sessionFile = argv[argv.indexOf("--session") + 1]
if (typeof sessionFile !== "string" || !sessionFile.startsWith("/")) throw new Error("The scripted Pi child needs its owned session file.")
const responseFile = join(dirname(import.meta.path), "scripted-pi-response.json")
const entries: Entry[] = existsSync(sessionFile)
  ? readFileSync(sessionFile, "utf8").split("\n").filter((line) => line !== "").map((line) => JSON.parse(line) as Entry)
  : []
const emit = (frame: Json): void => { process.stdout.write(`${JSON.stringify(frame)}\n`) }
const respond = (command: Json, data: unknown): void => emit({ type: "response", id: command.id, command: command.type, success: true, data })
const append = (message: Json): void => {
  const entry: Entry = { id: `entry-${entries.length + 1}`, parentId: entries.at(-1)?.id ?? null, type: "message", message }
  entries.push(entry)
  appendFileSync(sessionFile, `${JSON.stringify(entry)}\n`)
}
let answered = false
const handle = (command: Json): void => {
  if (command.type === "get_state") return respond(command, {
    model: { id: "fake/scripted-pi", name: "Scripted Pi", provider: "fake" }, thinkingLevel: "high", isStreaming: false, sessionFile,
  })
  if (command.type === "get_entries") {
    const index = typeof command.since === "string" ? entries.findIndex((entry) => entry.id === command.since) + 1 : 0
    return respond(command, { entries: entries.slice(index), leafId: entries.at(-1)?.id ?? null })
  }
  if (command.type === "get_messages") return respond(command, { messages: entries.map((entry) => entry.message) })
  if (command.type === "get_session_stats") return respond(command, { tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0, contextUsage: { tokens: 0, contextWindow: 100000, percent: 0 } })
  if (command.type === "get_commands") return respond(command, { commands: [] })
  if (command.type === "get_available_models") return respond(command, { models: [{ id: "fake/scripted-pi", name: "Scripted Pi", provider: "fake" }] })
  if (command.type === "get_available_thinking_levels") return respond(command, { levels: ["low", "medium", "high"] })
  if (command.type !== "prompt" || answered) return emit({ type: "response", id: command.id, command: command.type, success: false, error: "The scripted Pi child answers one prompt per launch." })
  answered = true
  const text = readFileSync(responseFile, "utf8").trim()
  JSON.parse(text)
  append({ role: "user", content: String(command.message ?? "") })
  respond(command, { disposition: "started" })
  emit({ type: "agent_start" })
  emit({ type: "turn_start" })
  emit({ type: "message_start", message: { role: "assistant" } })
  emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: text } })
  const assistant = { role: "assistant", content: [{ type: "text", text }], stopReason: "stop", model: "fake/scripted-pi" }
  append(assistant)
  emit({ type: "message_end", message: assistant })
  emit({ type: "agent_end" })
  emit({ type: "agent_settled" })
  setImmediate(() => process.exit(0))
}

const decoder = new TextDecoder()
let buffered = ""
process.stdin.on("data", (chunk: Buffer) => {
  buffered += decoder.decode(chunk, { stream: true })
  let newline = buffered.indexOf("\n")
  while (newline !== -1) {
    const line = buffered.slice(0, newline).trim()
    buffered = buffered.slice(newline + 1)
    if (line !== "") {
      try { handle(JSON.parse(line) as Json) }
      catch (error) { process.stderr.write(`scripted-pi: ${String(error)}\n`); process.exitCode = 1 }
    }
    newline = buffered.indexOf("\n")
  }
})
process.stdin.on("end", () => process.exit(process.exitCode ?? 0))
