#!/usr/bin/env bun
import { lines } from "../claude-code/lines"

type Fields = { readonly [key: string]: unknown }

const VALUED = new Set(["--mode", "--append-system-prompt", "--extension", "--skill", "--model", "--thinking", "--fork", "--session-id"])
const REQUIRED = ["--mode", "--append-system-prompt", "--extension", "--session-id"]

const refuse = (why: string): never => {
  process.stderr.write(`stand-in pi: ${why}\n`)
  process.exit(2)
}

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value)

const flagsOf = (args: readonly string[]): Map<string, string> => {
  const seen = new Map<string, string>()
  for (let at = 0; at < args.length; at += 2) {
    const flag = args[at] ?? ""
    const value = args[at + 1]
    if (!VALUED.has(flag) || value === undefined) refuse(`Pi takes no ${JSON.stringify(flag)} here`)
    if (flag !== "--skill") seen.set(flag, value!)
  }
  for (const flag of REQUIRED) if (!seen.has(flag)) refuse(`${flag} is missing`)
  if (seen.get("--mode") !== "rpc") refuse("the mode is rpc")
  return seen
}

const say = (frame: Fields): void => {
  process.stdout.write(`${JSON.stringify(frame)}\n`)
}

const loaded = async (path: string): Promise<void> => {
  const registered: string[] = []
  const api = new Proxy({}, {
    get: (_, name) => {
      if (name !== "registerMcpServer") return refuse(`Tend's add-on reached for pi.${String(name)}`)
      return (server: string, config: Fields) => {
        if (typeof config.command !== "string" || !Array.isArray(config.args)) refuse("Tend's add-on registered a server that is not stdio")
        registered.push(server)
      }
    },
  })
  const add = (await import(path)) as { readonly default: (pi: unknown) => void }
  add.default(api)
  if (registered.length !== 1) refuse(`Tend's add-on registered ${registered.length} servers, not one`)
}

const main = async (): Promise<void> => {
  const flags = flagsOf(process.argv.slice(2))
  await loaded(flags.get("--extension")!)
  let calls = 0
  let messages = 0
  const turn = (id: unknown): void => {
    calls += 1
    messages += 1
    const call = `call_stand_in_${calls}`
    say({ id, type: "response", command: "prompt", success: true, data: { disposition: "started" } })
    say({ type: "agent_start" })
    say({ type: "tool_execution_start", toolCallId: call, toolName: "bash", args: { command: "true" } })
    say({ type: "tool_execution_end", toolCallId: call, toolName: "bash", result: { content: [{ type: "text", text: "(no output)" }] }, isError: false })
    say({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "done" }], responseId: `stand-in-${messages}`, usage: { input: 0, output: 0 }, stopReason: "stop" } })
    say({ type: "agent_end", messages: [] })
    say({ type: "agent_settled", aborted: false })
  }
  for await (const line of lines(Bun.stdin.stream())) {
    const frame: unknown = line.trim() === "" ? {} : JSON.parse(line)
    const command = isFields(frame) ? frame : {}
    if (command.type === "prompt") turn(command.id)
    if (command.type === "steer" || command.type === "follow_up" || command.type === "abort") {
      say({ id: command.id, type: "response", command: command.type, success: true })
    }
  }
}

await main()
