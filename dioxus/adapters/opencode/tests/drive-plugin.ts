// Loads Tend's OpenCode plugin the way OpenCode does, sends one tool call through its
// `tool.execute.before` hook, and prints the hooks it set and whether it let the call run.
// Usage: bun drive-plugin.ts <plugin.ts> <tool name> <tool args as JSON>
const [plugin, tool, args] = process.argv.slice(2)
const module = await import(plugin)
const hooks = (await Promise.all(Object.values(module).map((make: any) => make({ directory: process.cwd(), worktree: process.cwd() })))).reduce((all, each) => ({ ...all, ...each }), {})
let verdict: unknown = null
try {
  await hooks["tool.execute.before"]({ tool, sessionID: "session-1", callID: "call-1" }, { args: JSON.parse(args) })
} catch (error) {
  verdict = { rejected: error instanceof Error ? error.message : String(error) }
}
console.log(JSON.stringify({ plugins: Object.keys(module), hooks: Object.keys(hooks), verdict }))
