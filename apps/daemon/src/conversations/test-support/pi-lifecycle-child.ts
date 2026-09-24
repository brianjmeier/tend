/** A real private process for lifecycle proofs; it never loads Pi or a model. */
import { appendFileSync, existsSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const args = process.argv.slice(2)
const flag = (name: string) => args[args.indexOf(name) + 1]
const directory = flag("--control-directory")
if (!args.includes("--control-directory") || !directory) throw new Error("A private control directory is required.")
writeFileSync(join(directory, "pid"), String(process.pid))
if (args.includes("--ignore-term")) {
  process.on("SIGTERM", () => writeFileSync(join(directory, "term"), "received"))
  setInterval(() => {}, 10_000)
}
/* What a worker's shell leaves behind (CS-08): a busy loop backgrounded in
   this process's group, never waited on, that outlives this process unless
   the group is ended as a unit. */
if (args.includes("--background-loop")) {
  const loop = Bun.spawn([process.execPath, "-e", "while(true){}"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" })
  loop.unref()
  writeFileSync(join(directory, "loop-pid"), String(loop.pid))
}

const emit = (value: unknown) => process.stdout.write(JSON.stringify(value) + "\n")
/* The daemon reads the transcript through `get_entries`: once at the probe,
   once at adoption, and once per settle. The third read is the first
   settle's — the one the race fixtures hold. */
const HELD_ENTRIES_READ = 3
let entriesReads = 0
const answer = async (command: Record<string, unknown>) => {
  const type = String(command.type)
  const entriesRead = type === "get_entries" ? ++entriesReads : 0
  appendFileSync(join(directory, "requests"), type + "\n")
  if ((args.includes("--hold-probe") && type === "get_state") ||
      (args.includes("--hold-compact") && type === "compact") ||
      (args.includes("--hold-model") && type === "set_model") ||
      ((args.includes("--ordered-reconcile") || args.includes("--compaction-race")) && entriesRead === HELD_ENTRIES_READ)) {
    writeFileSync(join(directory, "held"), type)
    while (!existsSync(join(directory, "release"))) await Bun.sleep(5)
  }
  if (args.includes("--refuse-probe") && type === "get_state") {
    emit({ type: "response", id: command.id, command: type, success: false, error: "fixture refusal" })
    return
  }
  if (type === "abort" && args.includes("--hold-compact")) writeFileSync(join(directory, "release"), "abort")
  if (type === "prompt" && command.message === "double-settle") { emit({ type: "agent_settled" }); emit({ type: "agent_settled" }) }
  if (type === "prompt" && args.includes("--compaction-race")) {
    emit({ type: "compaction_end", reason: "manual", aborted: false })
    while (!existsSync(join(directory, "held"))) await Bun.sleep(5)
    emit({ type: "agent_start" })
    emit({ type: "message_end", message: { role: "user", content: "new turn after compaction" } })
  }
  if (type === "bash") {
    if (command.command === "exit") {
      process.stderr.write("fixture exit\n")
      process.exit(3)
    }
    if (command.command === "framing") {
      process.stdout.write("not JSON\n" + JSON.stringify({ type: "fixture_line", text: "first\u2028second\u2029third" }) + "\r\n")
      process.stdout.write(JSON.stringify({ type: "fixture_last", text: "unterminated" }))
      process.exit(0)
    }
    if (command.command === "settle") emit({ type: "agent_settled" })
    if (command.command === "overflow") process.stdout.write("x".repeat(32 * 1024 * 1024 + 1))
  }
  const data = type === "get_entries"
    ? (args.includes("--ordered-reconcile") && entriesRead >= HELD_ENTRIES_READ
      ? { entries: [{ id: "e", parentId: null, type: "message", message: { role: "assistant", content: [{ type: "text", text: `read-${entriesRead}` }] } }], leafId: "e" }
      : { entries: [], leafId: null })
    : type === "get_state" ? { isStreaming: false, thinkingLevel: "off" }
    : type === "get_commands" ? { commands: [] }
    : type === "get_available_models" ? { models: [] }
    : type === "get_available_thinking_levels" ? { levels: ["off"] } : {}
  emit({ type: "response", id: command.id, command: type, success: true, data })
  if ((args.includes("--ordered-reconcile") || args.includes("--compaction-race")) && entriesRead === HELD_ENTRIES_READ) writeFileSync(join(directory, "old-replied"), "sent")
}
let buffered = ""
process.stdin.on("data", (chunk: Buffer) => {
  buffered += chunk.toString("utf8")
  let newline: number
  while ((newline = buffered.indexOf("\n")) !== -1) {
    const line = buffered.slice(0, newline)
    buffered = buffered.slice(newline + 1)
    if (line) void answer(JSON.parse(line)).catch(error => { process.stderr.write(String(error)); process.exit(1) })
  }
})
process.stdin.on("end", () => { if (!args.includes("--ignore-term")) process.exit(0) })
