// Spike 7: a stdio MCP server whose tool list changes after every call.
// Offers one tool, probe_v<N>. Calling it answers, bumps N and sends
// notifications/tools/list_changed. Every request is appended to $PROBE_LOG.
import { appendFileSync } from "node:fs"

const log = process.env.PROBE_LOG ?? "/dev/stderr"
let version = 1

const note = (line: string): void => appendFileSync(log, `${new Date().toISOString()} ${line}\n`)
const send = (message: unknown): void => { process.stdout.write(`${JSON.stringify(message)}\n`) }
const tool = () => ({
  name: `probe_v${version}`,
  description: `Probe tool, version ${version}. Call it with no arguments.`,
  inputSchema: { type: "object", properties: {} },
})

const handle = (message: { id?: number | string; method?: string; params?: { name?: string; protocolVersion?: string } }): void => {
  note(`<- ${message.method ?? "response"}${message.params?.name ? ` ${message.params.name}` : ""}`)
  if (message.id === undefined) return
  if (message.method === "initialize") {
    send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: message.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: { listChanged: true } }, serverInfo: { name: "probe", version: "0" } } })
    return
  }
  if (message.method === "tools/list") {
    note(`   listed probe_v${version}`)
    send({ jsonrpc: "2.0", id: message.id, result: { tools: [tool()] } })
    return
  }
  if (message.method === "tools/call") {
    const called = message.params?.name
    send({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: `called ${called}; the next tool is probe_v${version + 1}` }] } })
    version += 1
    note(`-> notifications/tools/list_changed (now probe_v${version})`)
    send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" })
    return
  }
  send({ jsonrpc: "2.0", id: message.id, result: {} })
}

let buffer = ""
process.stdin.on("data", (chunk) => {
  buffer += chunk.toString()
  let newline = buffer.indexOf("\n")
  while (newline >= 0) {
    const line = buffer.slice(0, newline).trim()
    buffer = buffer.slice(newline + 1)
    if (line !== "") handle(JSON.parse(line))
    newline = buffer.indexOf("\n")
  }
})
