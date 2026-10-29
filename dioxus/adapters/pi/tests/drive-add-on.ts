// Loads Tend's Pi add-on the way Pi does, with a stand-in for Pi's extension API, sends one tool
// call through its `tool_call` handler, and prints what it registered and answered.
// Usage: bun drive-add-on.ts <add-on.ts> <tool name> <tool input as JSON>
const [addOn, toolName, input] = process.argv.slice(2)
const servers: Record<string, unknown> = {}
const handlers: Record<string, (event: unknown, ctx: unknown) => Promise<unknown>> = {}
const pi = {
  registerMcpServer: (name: string, config: unknown) => { servers[name] = config },
  on: (event: string, handler: (event: unknown, ctx: unknown) => Promise<unknown>) => { handlers[event] = handler },
}
const { default: load } = await import(addOn)
load(pi)
const verdict = await handlers.tool_call({ type: "tool_call", toolCallId: "call-1", toolName, input: JSON.parse(input) }, { cwd: process.cwd() })
console.log(JSON.stringify({ servers, handles: Object.keys(handlers), verdict: verdict ?? null }))
