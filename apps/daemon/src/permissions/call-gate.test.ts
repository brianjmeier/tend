import { describe, expect, test } from "bun:test"

import type { AgentPermissions, GatedCall } from "../../../../packages/tend/src/permissions"
import type { Clock } from "../runtime/timers"
import { CHECK_DEADLINE_MS, createCallGate } from "./call-gate"

const PERMISSIONS: AgentPermissions = { checker: "safety", gated: ["tend", "claude-code"], warnAfter: 2, stopAfter: 3 }

const manualClock = () => {
  let now = Date.parse("2026-10-09T12:00:00.000Z")
  const pending = new Map<number, { at: number; run: () => void }>()
  let next = 0
  const clock: Clock = {
    now: () => now,
    setTimeout: (run, delayMs) => { const id = next++; pending.set(id, { at: now + delayMs, run }); return id },
    clearTimeout: (handle) => { pending.delete(handle as number) },
  }
  const advance = (ms: number) => {
    now += ms
    for (const [id, timer] of [...pending]) if (timer.at <= now) { pending.delete(id); timer.run() }
  }
  return { clock, advance }
}

const callOf = (subject: string, over: Partial<GatedCall> = {}): GatedCall => ({
  sessionId: "worker-1",
  caller: { stationId: "workers", displayName: "amber-otter", refs: [] },
  door: "claude-code",
  kind: "shell",
  tool: "Bash",
  subject,
  input: { command: subject },
  cwd: "/work/tend",
  policy: null,
  ...over,
})

const world = (options: { permissions?: AgentPermissions; hosted?: readonly string[]; check?: (call: GatedCall) => Promise<unknown> } = {}) => {
  const { clock, advance } = manualClock()
  const asked: GatedCall[] = []
  const stopped: string[] = []
  let ids = 0
  const gate = createCallGate({
    permissions: () => options.permissions ?? PERMISSIONS,
    hosts: (stationId) => (options.hosted ?? ["workers", "safety"]).includes(stationId),
    check: async (checker, call) => {
      expect(checker).toBe("safety")
      asked.push(call)
      return options.check === undefined ? { allow: true, reason: "Ordinary local work." } : options.check(call)
    },
    stopTurn: async (sessionId) => { stopped.push(sessionId) },
    clock,
    newId: () => `check-${String(++ids)}`,
  })
  return { gate, asked, stopped, advance }
}

const refusing = async (call: GatedCall) => ({ allow: false, reason: `No: ${call.subject}` })

describe("which calls the gate asks the checker about", () => {
  test("a door the policy gates, on a daemon that hosts the checker", () => {
    const { gate } = world()
    expect(gate.covers("claude-code")).toBe(true)
    expect(gate.covers("tend")).toBe(true)
    expect(gate.covers("codex")).toBe(false)
  })

  test("nothing on a daemon that does not host the checker station", () => {
    const { gate } = world({ hosted: ["workers"] })
    expect(gate.covers("tend")).toBe(false)
  })

  test("nothing at all when the daemon names no checker", () => {
    const { gate } = createGateWithout()
    expect(gate.covers("tend")).toBe(false)
  })
})

const createGateWithout = () => {
  const { clock } = manualClock()
  return { gate: createCallGate({ permissions: () => undefined, hosts: () => true, check: async () => ({ allow: true, reason: "x" }), stopTurn: async () => {}, clock, newId: () => "x" }) }
}

describe("a checker's answer", () => {
  test("an allow lets the call run with the checker's reason", async () => {
    const { gate, asked } = world()
    expect(await gate.judge(callOf("bun test"))).toEqual({ verdict: "allowed", reason: "Ordinary local work." })
    expect(asked.map((call) => call.subject)).toEqual(["bun test"])
  })

  test("a refusal reaches the agent with the call, the reason and what to do next", async () => {
    const { gate } = world({ check: refusing })
    const answer = await gate.judge(callOf("git push origin main"))
    expect(answer.verdict).toBe("refused")
    expect(answer).toMatchObject({ reason: "No: git push origin main" })
    expect(answer.verdict === "refused" && answer.text).toBe(
      "PERMISSION_DENIED\nCall: Bash git push origin main\nReason: No: git push origin main\n\nNote: refusal 1 this turn. Do not retry this call or variants to route around the decision; other unrelated calls are still fine.",
    )
  })

  test("the same call refused again this turn is refused without asking", async () => {
    const { gate, asked } = world({ check: refusing })
    await gate.judge(callOf("git push origin main"))
    const again = await gate.judge(callOf("git push origin main"))
    expect(again).toMatchObject({ verdict: "refused", reason: "This exact call was already refused this turn." })
    expect(asked).toHaveLength(1)
  })

  test("refusals warn at the policy's count and stop the turn at its limit; a new turn starts over", async () => {
    const { gate, stopped } = world({ check: refusing })
    await gate.judge(callOf("one"))
    const warned = await gate.judge(callOf("two"))
    expect(warned.verdict === "refused" && warned.text).toContain("WARNING: 2 refusals this turn. Stop attempting refused calls and ask the person how to proceed. 1 more will stop this turn.")
    const blocked = await gate.judge(callOf("three"))
    expect(blocked.verdict === "refused" && blocked.text).toStartWith("PERMISSION_BLOCK\n3 refusals this turn (limit 3). This turn is stopped. Refused calls:\n- Bash one\n- Bash two\n- Bash three")
    expect(stopped).toEqual(["worker-1"])
    expect(blocked).toMatchObject({ stopsTurn: true })
    expect(warned).toMatchObject({ stopsTurn: false })
    gate.turnBegan("worker-1")
    const fresh = await gate.judge(callOf("four"))
    expect(fresh.verdict === "refused" && fresh.text).toContain("refusal 1 this turn")
  })

  test("refusals are counted per session", async () => {
    const { gate } = world({ check: refusing })
    await gate.judge(callOf("one"))
    const other = await gate.judge(callOf("one", { sessionId: "worker-2" }))
    expect(other.verdict === "refused" && other.text).toContain("refusal 1 this turn")
  })
})

describe("a checker that cannot answer", () => {
  test("refuses the call as unavailable, never counted as a refusal", async () => {
    const { gate } = world({ check: async () => { throw new Error("Claude Code sign-in expired") } })
    for (const subject of ["one", "two", "three"]) {
      const answer = await gate.judge(callOf(subject))
      expect(answer).toMatchObject({ verdict: "unavailable", reason: "Claude Code sign-in expired" })
    }
    const last = await gate.judge(callOf("four"))
    expect(last.verdict === "unavailable" && last.text).toBe(
      "PERMISSION_CHECKER_UNAVAILABLE\nCall: Bash four\nDiagnostics: Claude Code sign-in expired\n\nThis is not a decision about the call: the checker could not answer, so the call was refused. It does not count as a refusal. Tell the person the checker is down instead of retrying variants of this call.",
    )
  })

  test("an answer that is neither verdict shape is unavailable", async () => {
    const { gate } = world({ check: async () => ({ allow: "yes" }) })
    expect(await gate.judge(callOf("one"))).toMatchObject({ verdict: "unavailable", reason: "The checker answered neither { allow: true, reason } nor { allow: false, reason }." })
  })

  test("a checker that does not answer within the deadline is unavailable", async () => {
    const { gate, advance } = world({ check: () => new Promise(() => {}) })
    const pending = gate.judge(callOf("one"))
    await Promise.resolve()
    advance(CHECK_DEADLINE_MS)
    expect(await pending).toMatchObject({ verdict: "unavailable", reason: "The checker did not answer within 45 seconds." })
  })

  test("the agent hears an unavailable checker within 45 seconds, inside the 60 seconds its tool call waits", async () => {
    const { gate, advance } = world({ check: () => new Promise(() => {}) })
    let answer: unknown = null
    const pending = gate.judge(callOf("one")).then((settled) => { answer = settled })
    await Promise.resolve()
    advance(44_999)
    for (let turn = 0; turn < 20; turn++) await Promise.resolve()
    expect(answer).toBeNull()
    advance(1)
    await pending
    expect(answer).toMatchObject({ verdict: "unavailable" })
  })

  test("a call waiting behind a slow check of its session counts that wait toward its own deadline", async () => {
    const { gate, asked, advance } = world({ check: () => new Promise(() => {}) })
    const first = gate.judge(callOf("one"))
    const second = gate.judge(callOf("two"))
    await Promise.resolve()
    advance(45_000)
    expect(await first).toMatchObject({ verdict: "unavailable" })
    expect(await second).toMatchObject({ verdict: "unavailable", reason: "The checker did not answer within 45 seconds." })
    expect(asked.map((call) => call.subject)).toEqual(["one"])
  })
})

describe("the person's override", () => {
  test("Allow once lets that exact call run once more, without asking the checker", async () => {
    const { gate, asked } = world({ check: refusing })
    await gate.judge(callOf("git push origin main"))
    const [refusal] = gate.checks({ sessionId: "worker-1" })
    expect(gate.allowOnce(refusal!.id)).toMatchObject({ sessionId: "worker-1", tool: "Bash", subject: "git push origin main" })
    expect(await gate.judge(callOf("git push origin main"))).toEqual({ verdict: "allowed", reason: "The person allowed this call once." })
    expect(await gate.judge(callOf("git push origin main"))).toMatchObject({ verdict: "refused" })
    expect(asked).toHaveLength(2)
  })

  test("Allow once lets through only the call exactly as it was made: the same file with other words still asks", async () => {
    const { gate, asked } = world({ check: refusing })
    const edit = (content: string) => callOf("/work/tend/a.ts", { kind: "edit", tool: "Write", input: { file_path: "/work/tend/a.ts", content } })
    await gate.judge(edit("first"))
    gate.allowOnce(gate.checks({})[0]!.id)
    expect(await gate.judge(edit("other words"))).toMatchObject({ verdict: "refused", reason: "No: /work/tend/a.ts" })
    expect(asked).toHaveLength(2)
    expect(await gate.judge(edit("first"))).toEqual({ verdict: "allowed", reason: "The person allowed this call once." })
  })

  test("only a refusal can be allowed once", async () => {
    const { gate } = world()
    await gate.judge(callOf("bun test"))
    const [allowed] = gate.checks({ sessionId: "worker-1" })
    expect(() => gate.allowOnce(allowed!.id)).toThrow("Only a refused call can be allowed once.")
    expect(() => gate.allowOnce("check-404")).toThrow("No check check-404 is held on this daemon.")
  })
})

describe("the journal", () => {
  test("holds every check newest first, with the door, the call and who decided", async () => {
    const { gate } = world({ check: async (call) => call.subject === "rm -rf /" ? { allow: false, reason: "Destroys the disk." } : { allow: true, reason: "Fine." } })
    await gate.judge(callOf("ls"))
    await gate.judge(callOf("rm -rf /"))
    await gate.judge(callOf("rm -rf /"))
    expect(gate.checks({ sessionId: "worker-1" }).map(({ subject, verdict, by }) => ({ subject, verdict, by }))).toEqual([
      { subject: "rm -rf /", verdict: "refused", by: "repeat" },
      { subject: "rm -rf /", verdict: "refused", by: "checker" },
      { subject: "ls", verdict: "allowed", by: "checker" },
    ])
    expect(gate.checks({ sessionId: "worker-2" })).toEqual([])
    expect(gate.checks({})[0]).toMatchObject({ id: "check-3", at: "2026-10-09T12:00:00.000Z", sessionId: "worker-1", caller: { stationId: "workers", displayName: "amber-otter" }, door: "claude-code", kind: "shell", tool: "Bash" })
  })
})
