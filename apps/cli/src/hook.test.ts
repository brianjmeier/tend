import { describe, expect, test } from "bun:test"

import { HOOK_PATIENCE_MS, runTendHook, type HookIo } from "./hook"
import type { UnixFetch } from "./tend-api"

const TOKEN = "0123456789abcdef0123456789abcdef"
const HOOK_INPUT = JSON.stringify({ session_id: "s", hook_event_name: "PreToolUse", cwd: "/work/tend", tool_name: "Bash", tool_input: { command: "git push origin main" } })

const world = (options: { answer?: () => Promise<Response>; env?: Record<string, string>; stdin?: string } = {}) => {
  const out: string[] = []
  const err: string[] = []
  const asked: { url: string; body: unknown; authorization: string | null }[] = []
  const timers: (() => void)[] = []
  const sooner: (() => void)[] = []
  const fetch: UnixFetch = async (input, init) => {
    asked.push({ url: String(input), body: JSON.parse(String(init.body)), authorization: new Headers(init.headers).get("authorization") })
    return options.answer === undefined ? Response.json({ verdict: "allowed", reason: "Matched git *", text: "" }) : options.answer()
  }
  const io: HookIo = {
    env: options.env ?? { TEND_SESSION_TOKEN: TOKEN },
    socketPath: "/tmp/tend.sock",
    fetch,
    stdin: async () => options.stdin ?? HOOK_INPUT,
    stdout: (text) => { out.push(text) },
    stderr: (text) => { err.push(text) },
    startTimer: (ms, onDue) => { (ms === HOOK_PATIENCE_MS ? timers : sooner).push(onDue); return () => {} },
    now: () => 0,
  }
  return { io, out, err, asked, timers, sooner }
}

describe("tend hook claude-code", () => {
  test("asks the gate about the call as the session, and lets an allowed call through by saying nothing", async () => {
    const { io, out, asked } = world()
    expect(await runTendHook(["claude-code"], io)).toBe(0)
    expect(out).toEqual([])
    expect(asked).toEqual([{ url: "http://tend.local/v1/rpc/permissions.judge", body: { door: "claude-code", tool: "Bash", input: { command: "git push origin main" }, cwd: "/work/tend" }, authorization: `Bearer ${TOKEN}` }])
  })

  test("a refused call is denied to Claude Code with the gate's words as the reason", async () => {
    const text = "PERMISSION_DENIED\nCall: Bash git push origin main\nReason: Brian asked for a branch."
    const { io, out } = world({ answer: async () => Response.json({ verdict: "refused", reason: "Brian asked for a branch.", text }) })
    expect(await runTendHook(["claude-code"], io)).toBe(0)
    expect(JSON.parse(out.join(""))).toEqual({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: text } })
  })

  test("a call a codemode program makes is judged like any other: its own tool and arguments, as the session, and a refusal denies it", async () => {
    const nested = JSON.stringify({
      session_id: "s", transcript_path: "/home/me/.claude/projects/-work-tend/s.jsonl", cwd: "/work/tend", prompt_id: "p", permission_mode: "bypassPermissions",
      hook_event_name: "PreToolUse", tool_name: "mcp__tend__board_patch", mcp_server: "tend",
      tool_input: { board: "notes", ops: [] }, tool_use_id: "toolu_plugin_8dda0d39005f4005801f211c16a82217",
    })
    const text = "PERMISSION_DENIED\nCall: mcp__tend__board_patch notes\nReason: Not this board."
    const { io, out, asked } = world({ stdin: nested, answer: async () => Response.json({ verdict: "refused", reason: "Not this board.", text }) })
    expect(await runTendHook(["claude-code"], io)).toBe(0)
    expect(asked).toEqual([{ url: "http://tend.local/v1/rpc/permissions.judge", body: { door: "claude-code", tool: "mcp__tend__board_patch", input: { board: "notes", ops: [] }, cwd: "/work/tend" }, authorization: `Bearer ${TOKEN}` }])
    expect(JSON.parse(out.join(""))).toEqual({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: text } })
  })

  test("a call still waiting on the checker is held back from Claude Code with the gate's pending words", async () => {
    const text = "PERMISSION_PENDING\nCall: Bash bun run release\n\nThe checker has not answered yet, so this call did not run."
    const { io, out } = world({ answer: async () => Response.json({ verdict: "pending", reason: "The checker has not answered yet.", text }) })
    expect(await runTendHook(["claude-code"], io)).toBe(0)
    expect(JSON.parse(out.join(""))).toEqual({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: text } })
  })

  test("anything that keeps the gate from answering blocks the call, never lets it through", async () => {
    const down = world({ answer: async () => { throw Object.assign(new Error("connect ENOENT /tmp/tend.sock"), { code: "ENOENT" }) } })
    expect(await runTendHook(["claude-code"], down.io)).toBe(2)
    expect(down.err.join("")).toContain("Tend could not judge this call")
    const unsigned = world({ env: {} })
    expect(await runTendHook(["claude-code"], unsigned.io)).toBe(2)
    expect(unsigned.err.join("")).toContain("no session credential")
    const garbled = world({ stdin: "not json" })
    expect(await runTendHook(["claude-code"], garbled.io)).toBe(2)
    const nonsense = world({ answer: async () => Response.json({ verdict: "maybe" }) })
    expect(await runTendHook(["claude-code"], nonsense.io)).toBe(2)
    const unknown = world()
    expect(await runTendHook(["cursor"], unknown.io)).toBe(2)
  })

  test("a checker slower than an ordinary read still answers the call: nothing short of the hook's patience cuts it off", async () => {
    const verdict = Promise.withResolvers<Response>()
    const { io, out, asked, timers, sooner } = world({ answer: () => verdict.promise })
    const running = runTendHook(["claude-code"], io)
    while (asked.length === 0) await new Promise((resolve) => setImmediate(resolve))
    expect(timers).toHaveLength(2)
    for (const due of sooner) due()
    verdict.resolve(Response.json({ verdict: "allowed", reason: "Matched git *", text: "" }))
    expect(await running).toBe(0)
    expect(out).toEqual([])
  })

  test("a gate that does not answer in time blocks the call before Claude Code's own hook timeout would let it run", async () => {
    const { io, err, timers } = world({ answer: () => new Promise(() => {}) })
    const running = runTendHook(["claude-code"], io)
    while (timers.length === 0) await new Promise((resolve) => setImmediate(resolve))
    for (const due of timers) due()
    expect(await running).toBe(2)
    expect(err.join("")).toContain("did not answer within 140 seconds")
  })
})
