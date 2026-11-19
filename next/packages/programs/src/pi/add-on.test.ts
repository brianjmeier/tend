import { afterAll, describe, expect, test } from "bun:test"

import { realWorld } from "../../../world/src/real"
import { itemRef, type Hook } from "../index"
import { hookAnswer, hookBlocked } from "./hook"
import { addOn } from "./launch"
import { translate } from "./translate"

const SERVER = "tend_00112233445566ff"
const MCP = { command: "/tend/bin/bun", args: ["mcp"], env: {} }
const PATIENCE_MS = 200
const NOWHERE = "/nonexistent/tend-pi-hook"

type Judged = { readonly block: true; readonly reason: string } | undefined
type ToolCall = (event: object, ctx: object) => Promise<Judged>

const world = realWorld()
const folder = `${(world.env.var("TMPDIR") ?? "/tmp").replace(/\/+$/, "")}/tend-pi-add-on-${world.ids.mint()}`

afterAll(() => world.files.remove(folder))

const script = (source: string): Hook => ({ command: process.execPath, args: ["-e", source], env: {} })

const printing = (stdout: string, code: number): Hook => script(`process.stdout.write(${JSON.stringify(stdout)}); process.exit(${code})`)

const held = async (hook: Hook): Promise<ToolCall> => {
  const path = `${folder}/${world.ids.mint()}/tend.ts`
  await world.files.writeAtomic(path, new TextEncoder().encode(addOn(SERVER, MCP, hook, PATIENCE_MS)))
  const handlers: ToolCall[] = []
  const pi = { registerMcpServer: () => {}, on: (_: string, handler: ToolCall) => { handlers.push(handler) } }
  const loaded = (await import(path)) as { readonly default: (pi: unknown) => void }
  loaded.default(pi)
  return handlers[0]!
}

const bash = (command: string) => ({ type: "tool_call", toolCallId: "call_1", toolName: "bash", input: { command } })

const asked = async (hook: Hook, event: object = bash("true")): Promise<Judged> => (await held(hook))(event, { cwd: "/work/tendy" })

const blockedRow = (reason: string) => translate(JSON.stringify({ type: "tool_execution_end", toolCallId: "call_1", toolName: "bash", result: { content: [{ type: "text", text: reason }] }, isError: true })).filter((event) => event.kind === "item-closed")

describe("Tend's add-on holds every one of Pi's tool calls on the plan's hook", () => {
  test("sends the hook the call's tool, input and folder, and lets it run when the hook allows it", async () => {
    const echoed = await asked(script("const q = await Bun.stdin.text(); process.stdout.write(JSON.stringify({ block: true, reason: q }))"))
    expect(JSON.parse(echoed?.reason ?? "")).toEqual({ tool: "bash", input: { command: "true" }, cwd: "/work/tendy" })
    expect(await asked(printing(hookAnswer({ kind: "allow" }).stdout, 0))).toBeUndefined()
  })

  test("blocks on the gate's refusal with its reason, which reads as a blocked tool row", async () => {
    const judged = await asked(printing(hookAnswer({ kind: "refuse", reason: "the gate refused this command" }).stdout, 0))
    expect(judged).toEqual({ block: true, reason: "Tend's gate: the gate refused this command" })
    expect(blockedRow(judged!.reason)).toEqual([{ kind: "item-closed", item: itemRef("call_1"), outcome: { kind: "blocked", why: "Tend's gate: the gate refused this command" } }])
  })

  test("blocks with the helper's words when the helper could not ask the gate", async () => {
    const said = hookBlocked("Tend could not be reached: no socket")
    const judged = await asked(printing(said.stdout, said.code))
    expect(judged?.reason).toBe("Tend's gate could not judge this call, so it was blocked: Tend could not be reached: no socket")
    expect(blockedRow(judged!.reason)[0]).toMatchObject({ outcome: { kind: "blocked" } })
  })

  test("blocks on a failing helper: one that cannot start, exits with nothing it reads, or answers words it cannot read", async () => {
    const failing: readonly (readonly [Hook, string])[] = [
      [{ command: NOWHERE, args: [], env: {} }, "ENOENT"],
      [script("process.stderr.write('boom'); process.exit(3)"), "boom"],
      [script("process.exit(1)"), "exited 1"],
      [printing("allow", 0), "exited 0"],
      [printing(JSON.stringify({ block: true }), 0), "exited 0"],
    ]
    for (const [hook, why] of failing) {
      const judged = await asked(hook)
      expect([hook.args, judged?.block]).toEqual([hook.args, true])
      expect(judged?.reason).toStartWith("Tend's gate could not be asked, so the call was blocked: ")
      expect(judged?.reason).toContain(why)
      expect(blockedRow(judged!.reason)[0]).toMatchObject({ outcome: { kind: "blocked" } })
    }
  })

  test("blocks on its own timer when the helper never answers, since Pi waits on a handler for ever", async () => {
    const judged = await asked(script("await Bun.sleep(60_000)"))
    expect(judged).toEqual({ block: true, reason: `Tend's gate could not be asked, so the call was blocked: the gate did not answer within ${PATIENCE_MS / 1000} s` })
  })

  test("skips exactly Tend's own server's tools, and holds every other tend-named tool", async () => {
    const nowhere = { command: NOWHERE, args: [], env: {} }
    const call = (toolName: string) => ({ type: "tool_call", toolCallId: "call_1", toolName, input: {} })
    expect(await asked(nowhere, call(`mcp__${SERVER}__shelf_put`))).toBeUndefined()
    for (const tool of ["mcp__tend_ffeeddccbbaa9988__shelf_put", `mcp__${SERVER}_shelf_put`, `${SERVER}__shelf_put`, "mcp__tend__shelf_put", "tend"]) {
      expect([tool, (await asked(nowhere, call(tool)))?.block]).toEqual([tool, true])
    }
  })
})
