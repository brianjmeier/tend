// Spike 7: drives Claude Code (signed in with the subscription) against the hooks
// and the probe server. Usage: bun run-claude.ts <claude binary> <empty scratch dir>
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const [claude, scratch] = process.argv.slice(2)
if (claude === undefined || scratch === undefined) throw new Error("usage: bun run-claude.ts <claude> <scratch dir>")
const here = import.meta.dir

const run = (name: string, settings: unknown, prompt: string, extra: string[]) => {
  const settingsPath = join(scratch, `${name}.settings.json`)
  writeFileSync(settingsPath, JSON.stringify(settings, null, 2))
  const started = Date.now()
  const result = Bun.spawnSync([claude, "-p", prompt, "--model", "haiku", "--setting-sources", "local", "--settings", settingsPath, "--output-format", "json", ...extra], { cwd: scratch, stdout: "pipe", stderr: "pipe" })
  const out = result.stdout.toString()
  let text = out
  try { text = (JSON.parse(out) as { result?: string }).result ?? out } catch {}
  return { seconds: Math.round((Date.now() - started) / 1000), exit: result.exitCode, text: text.slice(0, 400), stderr: result.stderr.toString().slice(0, 300) }
}

const hookCase = (name: string, hook: Record<string, unknown>) => {
  const marker = join(scratch, `marker-${name}`)
  const outcome = run(name, { hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", ...hook }] }] } },
    `Run exactly this one Bash command and nothing else: touch ${marker}`, ["--allowedTools", "Bash(touch:*)"])
  return { name, commandRan: existsSync(marker), ...outcome }
}

const results: unknown[] = [
  hookCase("timeout-default", { command: join(here, "hook-sleep.sh"), timeout: 3 }),
  hookCase("timeout-block", { command: join(here, "hook-sleep.sh"), timeout: 3, onFailure: "block" }),
  hookCase("missing-block", { command: join(here, "no-such-hook.sh"), timeout: 3, onFailure: "block" }),
  hookCase("deny", { command: join(here, "hook-deny.sh"), timeout: 3 }),
]

const probeLog = join(scratch, "probe.log")
const mcpConfig = join(scratch, "probe.mcp.json")
writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { probe: { command: process.execPath, args: [join(here, "probe-server.ts")], env: { PROBE_LOG: probeLog } } } }))
const listed = run("list-changed", {}, "Call the MCP tool mcp__probe__probe_v1. Its answer names the next tool; call that one too, and then the one its answer names, then stop. Report each answer.",
  ["--mcp-config", mcpConfig, "--strict-mcp-config", "--allowedTools", "mcp__probe"])
results.push({ name: "list-changed", ...listed, probeLog: existsSync(probeLog) ? readFileSync(probeLog, "utf8") : "(no log)" })

console.log(JSON.stringify(results, null, 2))
