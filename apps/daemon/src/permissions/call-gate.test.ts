import { describe, expect, test } from "bun:test"

import type { AgentPermissions, GatedCall } from "../../../../packages/tend/src/permissions"
import type { Clock } from "../runtime/timers"
import { CHECK_PATIENCE_MS } from "../../../../packages/tend/src/permissions"
import { CHECK_DEADLINE_MS, createCallGate, LATE_ANSWER_MAX_CHARS, LATE_MAIL_WINDOW_MS, LATE_PASS_MS, LATE_READ_MAX_MS, STANDING_PER_SESSION } from "./call-gate"
import { TEND_TOOL_DEFINITIONS } from "../../../../packages/tend/src/catalogue"
import { tendSkillFor, DIRECT_CALLS } from "../../../../packages/tend/src/agent-guidance"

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
  via: null,
  ...over,
})

const forSession = (subject: string): GatedCall => callOf(subject, { via: { kind: "on-behalf", stationId: "workers" } })

const world = (options: { permissions?: AgentPermissions; hosted?: readonly string[]; check?: (call: GatedCall) => Promise<unknown>; checkerGeneration?: () => object | undefined; lateRead?: (call: GatedCall) => (() => Promise<unknown>) | null; checksOff?: () => string | null } = {}) => {
  const { clock, advance } = manualClock()
  const asked: GatedCall[] = []
  const stopped: string[] = []
  const told: { sessionId: string; text: string }[] = []
  let ids = 0
  const gate = createCallGate({
    permissions: () => options.permissions ?? PERMISSIONS,
    hosts: (stationId) => (options.hosted ?? ["workers", "safety"]).includes(stationId),
    checkerGeneration: (checker) => {
      expect(checker).toBe("safety")
      return options.checkerGeneration?.()
    },
    check: async (checker, call) => {
      expect(checker).toBe("safety")
      asked.push(call)
      return options.check === undefined ? { allow: true, reason: "Ordinary local work." } : options.check(call)
    },
    stopTurn: async (sessionId) => { stopped.push(sessionId) },
    tell: async (checker, sessionId, text) => { expect(checker).toBe("safety"); told.push({ sessionId, text }) },
    report: (message, error) => { throw new Error(`${message} ${String(error)}`) },
    lateRead: (call) => options.lateRead?.(call) ?? null,
    checksOff: () => options.checksOff?.() ?? null,
    clock,
    newId: () => `check-${String(++ids)}`,
  })
  const settle = async () => { for (let turn = 0; turn < 60; turn++) await Promise.resolve() }
  return { gate, asked, stopped, told, advance, settle }
}

const refusing = async (call: GatedCall) => ({ allow: false, reason: `No: ${call.subject}` })

describe("while the person has turned checks off on this machine", () => {
  const OFF = "Safety is off on this machine."

  test("a call the checker would judge runs without asking it, and is still journaled", async () => {
    const { gate, asked } = world({ check: refusing, checksOff: () => OFF })
    expect(await gate.judge(callOf("git push origin main"), null)).toEqual({ verdict: "allowed", reason: OFF, standing: false })
    expect(await gate.judge(forSession("bun run deploy"), null)).toEqual({ verdict: "allowed", reason: OFF, standing: false })
    expect(asked).toEqual([])
    expect(gate.checks({}).map(({ subject, verdict, reason, by }) => ({ subject, verdict, reason, by }))).toEqual([
      { subject: "bun run deploy", verdict: "allowed", reason: OFF, by: "off" },
      { subject: "git push origin main", verdict: "allowed", reason: OFF, by: "off" },
    ])
  })

  test("turning them back on asks the checker again at once", async () => {
    let off: string | null = OFF
    const { gate, asked } = world({ check: refusing, checksOff: () => off })
    expect((await gate.judge(callOf("git push origin main"), null)).verdict).toBe("allowed")
    off = null
    expect((await gate.judge(callOf("git push origin main"), null)).verdict).toBe("refused")
    expect(asked.map((call) => call.subject)).toEqual(["git push origin main"])
  })

  test("a checker that cannot answer refuses as unavailable; it never turns checks off", async () => {
    const { gate } = world({ check: async () => { throw new Error("DeepSeek Flash timed out") } })
    expect((await gate.judge(callOf("bun test"), null)).verdict).toBe("unavailable")
    expect((await gate.judge(callOf("bun test"), null)).verdict).toBe("unavailable")
  })
})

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
  return { gate: createCallGate({ permissions: () => undefined, hosts: () => true, checkerGeneration: () => undefined, check: async () => ({ allow: true, reason: "x" }), stopTurn: async () => {}, tell: async () => {}, report: () => {}, lateRead: () => null, checksOff: () => null, clock, newId: () => "x" }) }
}

describe("a checker's answer", () => {
  test("an allow lets the call run with the checker's reason", async () => {
    const { gate, asked } = world()
    expect(await gate.judge(callOf("bun test"), null)).toEqual({ verdict: "allowed", reason: "Ordinary local work.", standing: true })
    expect(asked.map((call) => call.subject)).toEqual(["bun test"])
  })

  test("a refusal reaches the agent with the call, the reason and what to do next", async () => {
    const { gate } = world({ check: refusing })
    const answer = await gate.judge(callOf("git push origin main"), null)
    expect(answer.verdict).toBe("refused")
    expect(answer).toMatchObject({ reason: "No: git push origin main" })
    expect(answer.verdict === "refused" && answer.text).toBe(
      "PERMISSION_DENIED\nCall: Bash git push origin main\nReason: No: git push origin main\n\nNote: refusal 1 this turn. Do not retry this call or variants to route around the decision; other unrelated calls are still fine.",
    )
  })

  test("the same call after a new turn begins goes to the checker again and its refusal count restarts", async () => {
    const { gate, asked } = world({ check: refusing })
    await gate.judge(callOf("git push origin main"), null)
    gate.turnBegan("worker-1")
    const again = await gate.judge(callOf("git push origin main"), null)
    expect(again.verdict === "refused" && again.text).toContain("refusal 1 this turn")
    expect(asked).toHaveLength(2)
  })

  test("the same call refused again this turn is refused without asking", async () => {
    const { gate, asked } = world({ check: refusing })
    await gate.judge(callOf("git push origin main"), null)
    const again = await gate.judge(callOf("git push origin main"), null)
    expect(again).toMatchObject({ verdict: "refused", reason: "This exact call was already refused this turn." })
    expect(asked).toHaveLength(1)
  })

  test("refusals warn at the policy's count and stop the turn at its limit; a new turn starts over", async () => {
    const { gate, stopped } = world({ check: refusing })
    await gate.judge(callOf("one"), null)
    const warned = await gate.judge(callOf("two"), null)
    expect(warned.verdict === "refused" && warned.text).toContain("WARNING: 2 refusals this turn. Stop attempting refused calls and ask the person how to proceed. 1 more will stop this turn.")
    const blocked = await gate.judge(callOf("three"), null)
    expect(blocked.verdict === "refused" && blocked.text).toStartWith("PERMISSION_BLOCK\n3 refusals this turn (limit 3). This turn is stopped. Refused calls:\n- Bash one\n- Bash two\n- Bash three")
    expect(stopped).toEqual(["worker-1"])
    expect(blocked).toMatchObject({ stopsTurn: true })
    expect(warned).toMatchObject({ stopsTurn: false })
    gate.turnBegan("worker-1")
    const fresh = await gate.judge(callOf("four"), null)
    expect(fresh.verdict === "refused" && fresh.text).toContain("refusal 1 this turn")
  })

  test("refusals are counted per session", async () => {
    const { gate } = world({ check: refusing })
    await gate.judge(callOf("one"), null)
    const other = await gate.judge(callOf("one", { sessionId: "worker-2" }), null)
    expect(other.verdict === "refused" && other.text).toContain("refusal 1 this turn")
  })
})

describe("a checker that cannot answer", () => {
  test("refuses the call as unavailable, never counted as a refusal", async () => {
    const { gate } = world({ check: async () => { throw new Error("Claude Code sign-in expired") } })
    for (const subject of ["one", "two", "three"]) {
      const answer = await gate.judge(callOf(subject), null)
      expect(answer).toMatchObject({ verdict: "unavailable", reason: "Claude Code sign-in expired" })
    }
    const last = await gate.judge(callOf("four"), null)
    expect(last.verdict === "unavailable" && last.text).toBe(
      "PERMISSION_CHECKER_UNAVAILABLE\nCall: Bash four\nDiagnostics: Claude Code sign-in expired\n\nThis is not a decision about the call: the checker could not answer, so the call was refused. It does not count as a refusal. Tell the person the checker is down instead of retrying variants of this call.",
    )
  })

  test("an answer that is neither verdict shape is unavailable", async () => {
    const { gate } = world({ check: async () => ({ allow: "yes" }) })
    expect(await gate.judge(callOf("one"), null)).toMatchObject({ verdict: "unavailable", reason: "The checker answered neither { allow: true, reason }, { allow: false, reason } nor { unjudged: true, reason }." })
  })

  test("a checker that fails after its patience ran out is told as unavailable", async () => {
    let fail: (error: Error) => void = () => {}
    const { gate, told, advance, settle } = world({ check: () => new Promise((_resolve, reject) => { fail = reject }) })
    const pending = gate.judge(callOf("one"), null)
    await settle()
    advance(CHECK_PATIENCE_MS)
    expect(await pending).toMatchObject({ verdict: "pending" })
    told.length = 0
    fail(new Error("The Safety reviewer could not be asked: spawn refused"))
    await settle()
    expect(told).toEqual([{ sessionId: "worker-1", text: expect.stringMatching(/^PERMISSION_CHECKER_UNAVAILABLE\nCall: Bash one\nDiagnostics: The Safety reviewer could not be asked: spawn refused/) }])
    expect(gate.checks({})).toMatchObject([{ verdict: "unavailable" }])
  })
})

describe("a checker that could not judge the call", () => {
  const unjudged = async () => ({ unjudged: true, reason: "Safety was stopped before it judged this call." })

  test("is answered unavailable and retryable: no denial, no do-not-retry, and no refusal counted", async () => {
    const generation = {}
    const { gate, stopped } = world({ checkerGeneration: () => generation, check: unjudged })
    for (const subject of ["one", "two", "three", "four"]) {
      const answer = await gate.judge(callOf(subject), null)
      expect(answer).toMatchObject({ verdict: "unavailable", reason: "Safety was stopped before it judged this call." })
      expect(answer.verdict === "unavailable" && answer.text).toBe(
        `PERMISSION_CHECKER_UNAVAILABLE\nCall: Bash ${subject}\nDiagnostics: Safety was stopped before it judged this call.\n\nThe checker did not judge this call, so it did not run. This is not a refusal and does not count as one. Make the same call again.`,
      )
    }
    expect(stopped).toEqual([])
    expect(gate.checks({}).map((entry) => entry.verdict)).toEqual(["unavailable", "unavailable", "unavailable", "unavailable"])
    const { gate: after } = world({ check: refusing })
    const denied = await after.judge(callOf("five"), null)
    expect(denied.verdict === "refused" && denied.text).toContain("Note: refusal 1 this turn. Do not retry this call")
  })

  test("is asked once more when the checker comes back while the call still waits, and its real verdict is used", async () => {
    let generation: object | undefined = {}
    const answers: unknown[] = [{ unjudged: true, reason: "Safety was stopped before it judged this call." }, { allow: false, reason: "No pushes to main." }]
    const { gate, asked, advance, settle } = world({ checkerGeneration: () => generation, check: async () => {
      const answer = answers.shift()
      if (asked.length === 1) generation = undefined
      return answer
    } })
    const pending = gate.judge(callOf("git push origin main"), null)
    await settle()
    advance(2_000)
    await settle()
    expect(asked).toHaveLength(1)
    generation = {}
    advance(1_000)
    await settle()
    const answer = await pending
    expect(asked).toHaveLength(2)
    expect(answer.verdict === "refused" && answer.text).toStartWith("PERMISSION_DENIED\nCall: Bash git push origin main\nReason: No pushes to main.")
  })

  test("is asked at most once more: a second unjudged answer is unavailable and retryable", async () => {
    let generation = {}
    const { gate, asked, advance, settle } = world({ checkerGeneration: () => generation, check: async () => {
      generation = {}
      return { unjudged: true, reason: "Safety was stopped before it judged this call." }
    } })
    const pending = gate.judge(callOf("one"), null)
    await settle()
    advance(1_000)
    await settle()
    advance(1_000)
    await settle()
    expect(await pending).toMatchObject({ verdict: "unavailable", reason: "Safety was stopped before it judged this call." })
    expect(asked).toHaveLength(2)
  })

  test("a checker that does not come back within the wait leaves the call unjudged, never refused", async () => {
    let generation: object | undefined = {}
    const { gate, asked, told, advance, settle } = world({ checkerGeneration: () => generation, check: async () => {
      generation = undefined
      return unjudged()
    } })
    const pending = gate.judge(callOf("one"), null)
    await settle()
    for (let second = 0; second < 50; second++) {
      advance(1_000)
      await settle()
    }
    expect(asked).toHaveLength(1)
    expect(await pending).toMatchObject({ verdict: "pending" })
    const unjudgedTold = told.filter((message) => message.text.startsWith("PERMISSION_CHECKER_UNAVAILABLE"))
    expect(unjudgedTold).toHaveLength(1)
    expect(unjudgedTold[0]!.text).toEndWith("Make the same call again.")
    expect(gate.checks({}).map((entry) => entry.verdict)).toEqual(["unavailable"])
  })
})

describe("a checker whose review is backed up past its patience", () => {
  const slow = () => {
    let answer: (verdict: unknown) => void = () => {}
    return { answer: (verdict: unknown) => { answer(verdict) }, check: () => new Promise<unknown>((resolve) => { answer = resolve }) }
  }
  const backedUp = async () => {
    const checker = slow()
    const world_ = world({ check: checker.check })
    const pending = world_.gate.judge(callOf("grep -n x f"), null)
    await world_.settle()
    world_.advance(CHECK_DEADLINE_MS)
    await pending
    world_.advance(CHECK_PATIENCE_MS - CHECK_DEADLINE_MS)
    await world_.settle()
    return { ...world_, checker }
  }

  test("the agent hears its call is still being reviewed, never that the checker is down", async () => {
    const { told, gate } = await backedUp()
    expect(told).toEqual([{ sessionId: "worker-1", text: "The checker's review is backed up: `Bash grep -n x f` is still being reviewed and you will be told its verdict. It is not refused and the checker is not down. Carry on with other work meanwhile." }])
    expect(gate.checks({})).toEqual([])
  })

  test("an allow that comes after the patience is told as a late pass, and the call made again runs at once", async () => {
    const { told, gate, checker, settle, asked } = await backedUp()
    told.length = 0
    checker.answer({ allow: true, reason: "Read-only." })
    await settle()
    expect(told).toEqual([{ sessionId: "worker-1", text: "The checker allowed `Bash grep -n x f` after your call stopped waiting: Read-only. Make the same call again within 3 minutes if you still need it; it runs once, at once." }])
    expect(await gate.judge(callOf("grep -n x f"), null)).toEqual({ verdict: "allowed", reason: "Read-only.", standing: false })
    expect(asked).toHaveLength(1)
  })

  test("a deny that comes after the patience is told as a deny", async () => {
    const { told, checker, settle } = await backedUp()
    told.length = 0
    checker.answer({ allow: false, reason: "Not this task's files." })
    await settle()
    expect(told).toEqual([{ sessionId: "worker-1", text: expect.stringMatching(/^PERMISSION_DENIED\nCall: Bash grep -n x f\nReason: Not this task's files\./) }])
  })

  test("the same call made again while backed up waits for that same review", async () => {
    const { gate, checker, settle, asked } = await backedUp()
    const again = gate.judge(callOf("grep -n x f"), null)
    await settle()
    checker.answer({ allow: true, reason: "Read-only." })
    expect(await again).toEqual({ verdict: "allowed", reason: "Read-only.", standing: true })
    expect(asked).toHaveLength(1)
  })
})

describe("a verdict that comes after the agent stopped waiting", () => {
  const slow = () => {
    const answers: ((verdict: unknown) => void)[] = []
    return { answers, check: () => new Promise<unknown>((resolve) => { answers.push(resolve) }) }
  }

  test("a verdict at 41 seconds still answers the waiting call", async () => {
    const checker = slow()
    const { gate, advance, settle } = world({ check: checker.check })
    const pending = gate.judge(callOf("bun run release"), null)
    await settle()
    advance(41_000)
    checker.answers[0]!({ allow: true, reason: "Brian asked for the release." })
    expect(await pending).toEqual({ verdict: "allowed", reason: "Brian asked for the release.", standing: true })
  })

  test("past 45 seconds the agent hears the call is pending, never that the checker is down, and the call has not run", async () => {
    const checker = slow()
    const { gate, advance, settle, told } = world({ check: checker.check })
    const pending = gate.judge(callOf("bun run release"), null)
    await settle()
    advance(CHECK_DEADLINE_MS)
    const answer = await pending
    expect(answer.verdict).toBe("pending")
    expect(answer.verdict === "pending" && answer.text).toBe(
      "PERMISSION_PENDING\nCall: Bash bun run release\n\nThe checker has not answered yet, so this call did not run. It is not refused and the checker is not down: Tend will message you the verdict. Carry on with other work meanwhile. If it is allowed, make this exact call again and it runs at once.",
    )
    expect(told).toEqual([])
    expect(gate.checks({})).toEqual([])
  })

  test("a late allow is told to the agent, and the same call made again runs at once without asking twice", async () => {
    const checker = slow()
    const { gate, asked, advance, settle, told } = world({ check: checker.check })
    const pending = gate.judge(callOf("bun run release"), null)
    await settle()
    advance(CHECK_DEADLINE_MS)
    await pending
    advance(60_000)
    checker.answers[0]!({ allow: true, reason: "Brian asked for the release." })
    await settle()
    expect(told).toEqual([{ sessionId: "worker-1", text: "The checker allowed `Bash bun run release` after your call stopped waiting: Brian asked for the release. Make the same call again within 3 minutes if you still need it; it runs once, at once." }])
    expect(await gate.judge(callOf("bun run release"), null)).toEqual({ verdict: "allowed", reason: "Brian asked for the release.", standing: false })
    expect(asked).toHaveLength(1)
    expect(gate.checks({})).toMatchObject([{ verdict: "allowed", by: "checker", reason: "Brian asked for the release." }])
  })

  const lateAllow = async () => {
    const checker = slow()
    const world_ = world({ check: checker.check })
    const pending = world_.gate.judge(callOf("bun run release"), null)
    await world_.settle()
    world_.advance(CHECK_DEADLINE_MS)
    await pending
    checker.answers[0]!({ allow: true, reason: "Brian asked for the release." })
    await world_.settle()
    return { ...world_, checker }
  }

  test("a late allow covers one run of that call: made a second time, it is asked about again", async () => {
    const { gate, asked, checker, settle } = await lateAllow()
    expect(await gate.judge(callOf("bun run release"), null)).toMatchObject({ verdict: "allowed" })
    const second = gate.judge(callOf("bun run release"), null)
    await settle()
    expect(asked).toHaveLength(2)
    checker.answers[1]!({ allow: false, reason: "Once was enough." })
    expect(await second).toMatchObject({ verdict: "refused", reason: "Once was enough." })
  })

  test("a late allow covers only the call the checker judged: the same words from another folder or under another policy are asked about", async () => {
    const { gate, asked, checker, settle } = await lateAllow()
    const elsewhere = gate.judge(callOf("bun run release", { cwd: "/work/other" }), null)
    await settle()
    expect(asked).toHaveLength(2)
    checker.answers[1]!({ allow: false, reason: "Not from that folder." })
    expect(await elsewhere).toMatchObject({ verdict: "refused", reason: "Not from that folder." })
    const underPolicy = gate.judge(callOf("bun run release", { policy: "Releases need Brian's word." }), null)
    await settle()
    expect(asked).toHaveLength(3)
    checker.answers[2]!({ allow: false, reason: "No word from Brian." })
    expect(await underPolicy).toMatchObject({ verdict: "refused", reason: "No word from Brian." })
    expect(await gate.judge(callOf("bun run release"), null)).toEqual({ verdict: "allowed", reason: "Brian asked for the release.", standing: false })
  })

  test("a late allow lapses when its window passes unused, and the call is asked about again", async () => {
    const { gate, asked, checker, advance, settle } = await lateAllow()
    advance(LATE_PASS_MS)
    const late = gate.judge(callOf("bun run release"), null)
    await settle()
    expect(asked).toHaveLength(2)
    checker.answers[1]!({ allow: true, reason: "Still fine." })
    expect(await late).toEqual({ verdict: "allowed", reason: "Still fine.", standing: true })
  })

  test("a late allow made again just inside its window still runs at once", async () => {
    const { gate, asked, advance } = await lateAllow()
    advance(LATE_PASS_MS - 1)
    expect(await gate.judge(callOf("bun run release"), null)).toEqual({ verdict: "allowed", reason: "Brian asked for the release.", standing: false })
    expect(asked).toHaveLength(1)
  })

  test("a late deny is a refusal like any other: told to the agent, journalled, counted this turn, and the same call again is refused without asking", async () => {
    const checker = slow()
    const { gate, asked, advance, settle, told } = world({ check: checker.check })
    const pending = gate.judge(callOf("bun run wipe-staging"), null)
    await settle()
    advance(CHECK_DEADLINE_MS)
    await pending
    advance(60_000)
    checker.answers[0]!({ allow: false, reason: "Nobody asked to wipe staging." })
    await settle()
    expect(told).toEqual([{ sessionId: "worker-1", text: "PERMISSION_DENIED\nCall: Bash bun run wipe-staging\nReason: Nobody asked to wipe staging.\n\nThe checker answered after your call stopped waiting; the call did not run. Note: refusal 1 this turn. Do not retry this call or variants to route around the decision; other unrelated calls are still fine." }])
    expect(gate.checks({})).toMatchObject([{ verdict: "refused", by: "checker", reason: "Nobody asked to wipe staging." }])
    expect(await gate.judge(callOf("bun run wipe-staging"), null)).toMatchObject({ verdict: "refused", reason: "This exact call was already refused this turn." })
    expect(asked).toHaveLength(1)
  })

  test("late denies count toward the turn's limit: the one that reaches it stops the turn and says so", async () => {
    const checker = slow()
    const { gate, advance, settle, told, stopped } = world({ check: checker.check })
    for (const subject of ["one", "two", "three"]) {
      const pending = gate.judge(callOf(subject), null)
      await settle()
      advance(CHECK_DEADLINE_MS)
      expect(await pending).toMatchObject({ verdict: "pending" })
    }
    for (const answer of checker.answers) answer({ allow: false, reason: "No." })
    await settle()
    expect(stopped).toEqual(["worker-1"])
    expect(told.at(-1)?.text).toStartWith("PERMISSION_BLOCK\n3 refusals this turn (limit 3). This turn is stopped.")
  })

  test("a late deny counts only toward the turn its call was made in: a newer turn neither counts it, remembers it, nor stops on it", async () => {
    const checker = slow()
    const { gate, asked, advance, settle, told, stopped } = world({ check: checker.check })
    const earlier = gate.judge(callOf("one"), null)
    await settle()
    advance(CHECK_DEADLINE_MS)
    expect(await earlier).toMatchObject({ verdict: "pending" })
    gate.turnBegan("worker-1")
    for (const [index, subject] of ["two", "three"].entries()) {
      const refused = gate.judge(callOf(subject), null)
      await settle()
      checker.answers[index + 1]!({ allow: false, reason: "No." })
      expect(await refused).toMatchObject({ verdict: "refused", stopsTurn: false })
    }
    checker.answers[0]!({ allow: false, reason: "Not that either." })
    await settle()
    expect(stopped).toEqual([])
    expect(told).toEqual([{ sessionId: "worker-1", text: "PERMISSION_DENIED\nCall: Bash one\nReason: Not that either.\n\nThe checker answered after your call stopped waiting; the call did not run. It was made in an earlier turn, so it does not count toward this turn's refusals. Do not retry this call or variants to route around the decision." }])
    const again = gate.judge(callOf("one"), null)
    await settle()
    expect(asked).toHaveLength(4)
    checker.answers[3]!({ allow: false, reason: "Still no." })
    expect(await again).toMatchObject({ verdict: "refused", stopsTurn: true })
    expect(stopped).toEqual(["worker-1"])
  })

  test("the same call made again while its check is still deciding waits for that same verdict", async () => {
    const checker = slow()
    const { gate, asked, advance, settle, told } = world({ check: checker.check })
    const first = gate.judge(callOf("bun run deploy"), null)
    await settle()
    advance(CHECK_DEADLINE_MS)
    expect(await first).toMatchObject({ verdict: "pending" })
    const again = gate.judge(callOf("bun run deploy"), null)
    await settle()
    advance(10_000)
    checker.answers[0]!({ allow: true, reason: "Deploys to staging are fine." })
    expect(await again).toEqual({ verdict: "allowed", reason: "Deploys to staging are fine.", standing: true })
    expect(asked).toHaveLength(1)
    expect(told).toEqual([])
  })

  test("a call that spent its 45 seconds behind a slow check of its session is asked about and heard as pending at once, and its late verdict waits at most a minute for the other", async () => {
    const checker = slow()
    const { gate, asked, advance, settle, told } = world({ check: checker.check })
    const first = gate.judge(callOf("one"), null)
    const second = gate.judge(callOf("two"), null)
    await settle()
    advance(CHECK_DEADLINE_MS)
    expect(await first).toMatchObject({ verdict: "pending" })
    expect(await second).toMatchObject({ verdict: "pending" })
    await settle()
    expect(asked.map((call) => call.subject)).toEqual(["one", "two"])
    checker.answers[1]!({ allow: true, reason: "Fine." })
    await settle()
    expect(told).toEqual([])
    advance(LATE_MAIL_WINDOW_MS)
    await settle()
    expect(told.map((each) => each.text)).toEqual(["The checker allowed `Bash two` after your call stopped waiting: Fine. Make the same call again within 3 minutes if you still need it; it runs once, at once."])
  })
})

describe("a session that leaves the board", () => {
  test("is forgotten: its refusals this turn and the calls the person allowed once no longer stand", async () => {
    const { gate, asked } = world({ check: refusing })
    await gate.judge(callOf("git push origin main"), null)
    await gate.judge(callOf("rm -rf build"), null)
    gate.allowOnce(gate.checks({}).find((check) => check.subject === "git push origin main")!.id)
    gate.sessionLeft("worker-1")
    expect(await gate.judge(callOf("git push origin main"), null)).toMatchObject({ verdict: "refused", reason: "No: git push origin main" })
    const again = await gate.judge(callOf("rm -rf build"), null)
    expect(again).toMatchObject({ verdict: "refused", reason: "No: rm -rf build" })
    expect(again.verdict === "refused" && again.text).toContain("WARNING: 2 refusals this turn.")
    expect(asked).toHaveLength(4)
  })

  test("a call still waiting when its session leaves hears its verdict", async () => {
    const answers: ((verdict: unknown) => void)[] = []
    const { gate, settle } = world({ check: () => new Promise((resolve) => { answers.push(resolve) }) })
    const waiting = gate.judge(callOf("bun run release"), null)
    await settle()
    gate.sessionLeft("worker-1")
    answers[0]!({ allow: true, reason: "Fine." })
    expect(await waiting).toEqual({ verdict: "allowed", reason: "Fine.", standing: true })
  })

  test("hears no verdict that comes after it left, and keeps no pass from it", async () => {
    const answers: ((verdict: unknown) => void)[] = []
    const { gate, asked, advance, settle, told } = world({ check: () => new Promise((resolve) => { answers.push(resolve) }) })
    const pending = gate.judge(callOf("bun run release"), null)
    await settle()
    advance(CHECK_DEADLINE_MS)
    await pending
    gate.sessionLeft("worker-1")
    answers[0]!({ allow: true, reason: "Fine." })
    await settle()
    expect(told).toEqual([])
    const later = gate.judge(callOf("bun run release"), null)
    await settle()
    expect(asked).toHaveLength(2)
    answers[1]!({ allow: true, reason: "Fine again." })
    expect(await later).toEqual({ verdict: "allowed", reason: "Fine again.", standing: true })
  })
})

describe("the person's override", () => {
  test("Allow once lets that exact call run once more, without asking the checker", async () => {
    const { gate, asked } = world({ check: refusing })
    await gate.judge(callOf("git push origin main"), null)
    const [refusal] = gate.checks({ sessionId: "worker-1" })
    expect(gate.allowOnce(refusal!.id)).toMatchObject({ sessionId: "worker-1", tool: "Bash", subject: "git push origin main" })
    expect(await gate.judge(callOf("git push origin main"), null)).toEqual({ verdict: "allowed", reason: "The person allowed this call once.", standing: false })
    expect(await gate.judge(callOf("git push origin main"), null)).toMatchObject({ verdict: "refused" })
    expect(asked).toHaveLength(2)
  })

  test("Allow once lets through only the call exactly as it was made: the same file with other words still asks", async () => {
    const { gate, asked } = world({ check: refusing })
    const edit = (content: string) => callOf("/work/tend/a.ts", { kind: "edit", tool: "Write", input: { file_path: "/work/tend/a.ts", content } })
    await gate.judge(edit("first"), null)
    gate.allowOnce(gate.checks({})[0]!.id)
    expect(await gate.judge(edit("other words"), null)).toMatchObject({ verdict: "refused", reason: "No: /work/tend/a.ts" })
    expect(asked).toHaveLength(2)
    expect(await gate.judge(edit("first"), null)).toEqual({ verdict: "allowed", reason: "The person allowed this call once.", standing: false })
  })

  test("only a refusal can be allowed once", async () => {
    const { gate } = world()
    await gate.judge(callOf("bun test"), null)
    const [allowed] = gate.checks({ sessionId: "worker-1" })
    expect(() => gate.allowOnce(allowed!.id)).toThrow("Only a refused call can be allowed once.")
    expect(() => gate.allowOnce("check-404")).toThrow("No check check-404 is held on this daemon.")
  })
})

describe("a call a station runs for its session", () => {
  test("is judged and journalled with the station's hand, but never counts toward the agent's turn or stops it", async () => {
    const { gate, stopped } = world({ check: refusing })
    for (const subject of ["one", "two", "three", "three"]) {
      expect(await gate.judge(forSession(subject), null)).toEqual({ verdict: "refused", reason: `No: ${subject}`, stopsTurn: false, text: `PERMISSION_DENIED\nCall: Bash ${subject}\nReason: No: ${subject}` })
    }
    expect(stopped).toEqual([])
    expect(gate.checks({}).map(({ subject, by, via }) => ({ subject, by, via }))).toEqual([
      { subject: "three", by: "checker", via: { kind: "on-behalf", stationId: "workers" } },
      { subject: "three", by: "checker", via: { kind: "on-behalf", stationId: "workers" } },
      { subject: "two", by: "checker", via: { kind: "on-behalf", stationId: "workers" } },
      { subject: "one", by: "checker", via: { kind: "on-behalf", stationId: "workers" } },
    ])
    const own = await gate.judge(callOf("one"), null)
    expect(own.verdict === "refused" && own.text).toContain("refusal 1 this turn")
  })

  test("never tells the agent about it: not backed up, not a late verdict", async () => {
    const answers: ((verdict: unknown) => void)[] = []
    const { gate, advance, settle, told } = world({ check: () => new Promise<unknown>((resolve) => { answers.push(resolve) }) })
    const pending = gate.judge(forSession("gh pr list"), null)
    await settle()
    advance(CHECK_DEADLINE_MS)
    expect(await pending).toMatchObject({ verdict: "pending" })
    advance(CHECK_PATIENCE_MS)
    await settle()
    answers[0]!({ allow: false, reason: "No reads." })
    await settle()
    expect(told).toEqual([])
    expect(gate.checks({})).toMatchObject([{ subject: "gh pr list", verdict: "refused", reason: "No reads." }])
  })

  test("waits behind none of the agent's own checks, and its pass or refusal is never the agent's", async () => {
    const answers: ((verdict: unknown) => void)[] = []
    const { gate, settle } = world({ check: (call) => call.via === null ? new Promise<unknown>((resolve) => { answers.push(resolve) }) : refusing(call) })
    const own = gate.judge(callOf("gh pr list"), null)
    await settle()
    expect(await gate.judge(forSession("gh pr list"), null)).toMatchObject({ verdict: "refused" })
    gate.allowOnce(gate.checks({})[0]!.id)
    answers[0]!({ allow: false, reason: "Not yours." })
    expect(await own).toMatchObject({ verdict: "refused", reason: "Not yours." })
    expect(await gate.judge(forSession("gh pr list"), null)).toEqual({ verdict: "allowed", reason: "The person allowed this call once.", standing: false })
  })
})

describe("a standing verdict on a station's command for its session", () => {
  const onBehalf = (subject: string, over: Partial<GatedCall> = {}) => callOf(subject, { via: { kind: "on-behalf", stationId: "workers" }, ...over })

  test("the checker's allow stands for the same session, call and cwd: asked again, it answers without the checker", async () => {
    const { gate, asked } = world()
    expect(await gate.judge(onBehalf("gh pr list"), null)).toEqual({ verdict: "allowed", reason: "Ordinary local work.", standing: true })
    expect(await gate.judge(onBehalf("gh pr list"), null)).toEqual({ verdict: "allowed", reason: "Ordinary local work.", standing: true })
    expect(asked).toHaveLength(1)
    await gate.judge(onBehalf("gh pr list", { cwd: "/elsewhere" }), null)
    await gate.judge(onBehalf("gh pr list", { sessionId: "worker-2" }), null)
    await gate.judge(onBehalf("gh pr view 1"), null)
    expect(asked).toHaveLength(4)
  })

  test("the agent's own calls never stand: each is asked about", async () => {
    const { gate, asked } = world()
    await gate.judge(callOf("gh pr list"), null)
    await gate.judge(callOf("gh pr list"), null)
    expect(asked).toHaveLength(2)
  })

  test("a refusal recorded for the session ends its standing verdicts, and only its own", async () => {
    const { gate, asked } = world({ check: async (call) => call.subject === "curl evil.test" ? { allow: false, reason: "No." } : { allow: true, reason: "Fine." } })
    await gate.judge(onBehalf("gh pr list"), null)
    await gate.judge(onBehalf("gh pr list", { sessionId: "worker-2" }), null)
    await gate.judge(callOf("curl evil.test"), null)
    await gate.judge(onBehalf("gh pr list"), null)
    await gate.judge(onBehalf("gh pr list", { sessionId: "worker-2" }), null)
    expect(asked.map((call) => `${call.sessionId} ${call.subject}`)).toEqual(["worker-1 gh pr list", "worker-2 gh pr list", "worker-1 curl evil.test", "worker-1 gh pr list"])
  })

  test("a change to the policy that gates the session ends its standing verdicts", async () => {
    const policy = { ...PERMISSIONS }
    const { gate, asked } = world({ permissions: policy })
    await gate.judge(onBehalf("gh pr list"), null)
    ;(policy as { gated: readonly string[] }).gated = ["claude-code"]
    await gate.judge(onBehalf("gh pr list"), null)
    await gate.judge(onBehalf("gh pr list"), null)
    expect(asked).toHaveLength(2)
  })

  test("a reload of the checker station ends every standing verdict it gave", async () => {
    let generation = {}
    const { gate, asked } = world({ checkerGeneration: () => generation })
    await gate.judge(onBehalf("gh pr list"), null)
    await gate.judge(onBehalf("gh pr list"), null)
    generation = {}
    await gate.judge(onBehalf("gh pr list"), null)
    await gate.judge(onBehalf("gh pr list"), null)
    expect(asked).toHaveLength(2)
  })

  test("an allow that arrives after the session's refusal does not stand", async () => {
    let release: (answer: unknown) => void = () => {}
    const { gate, asked, settle } = world({
      check: (call) => call.subject === "curl evil.test"
        ? Promise.resolve({ allow: false, reason: "No." })
        : asked.length === 1 ? new Promise((resolve) => { release = resolve }) : Promise.resolve({ allow: true, reason: "Fine." }),
    })
    const held = gate.judge(onBehalf("gh pr list"), null)
    await settle()
    await gate.judge(callOf("curl evil.test"), null)
    release({ allow: true, reason: "Fine." })
    expect(await held).toEqual({ verdict: "allowed", reason: "Fine.", standing: true })
    await gate.judge(onBehalf("gh pr list"), null)
    expect(asked.map((call) => call.subject)).toEqual(["gh pr list", "curl evil.test", "gh pr list"])
  })

  test("an allow that arrives after the session left does not stand", async () => {
    let release: (answer: unknown) => void = () => {}
    const { gate, asked, settle } = world({
      check: () => asked.length === 1 ? new Promise((resolve) => { release = resolve }) : Promise.resolve({ allow: true, reason: "Fine." }),
    })
    const held = gate.judge(onBehalf("gh pr list"), null)
    await settle()
    gate.sessionLeft("worker-1")
    release({ allow: true, reason: "Fine." })
    await held
    await gate.judge(onBehalf("gh pr list"), null)
    expect(asked).toHaveLength(2)
  })

  test("a session that leaves the board takes its standing verdicts with it", async () => {
    const { gate, asked } = world()
    await gate.judge(onBehalf("gh pr list"), null)
    gate.sessionLeft("worker-1")
    await gate.judge(onBehalf("gh pr list"), null)
    expect(asked).toHaveLength(2)
  })

  test("a session keeps at most 256 standing verdicts: past that its oldest is dropped and asked about again", async () => {
    const { gate, asked } = world()
    for (let index = 0; index <= STANDING_PER_SESSION; index++) await gate.judge(onBehalf(`gh pr view ${index}`), null)
    expect(STANDING_PER_SESSION).toBe(256)
    expect(asked).toHaveLength(257)
    await gate.judge(onBehalf(`gh pr view ${STANDING_PER_SESSION}`), null)
    await gate.judge(onBehalf("gh pr view 1"), null)
    expect(asked).toHaveLength(257)
    await gate.judge(onBehalf("gh pr view 0"), null)
    expect(asked.at(-1)?.subject).toBe("gh pr view 0")
    expect(asked).toHaveLength(258)
  })

  test("a pass the person gave once never stands", async () => {
    let refuse = true
    const { gate, asked } = world({ check: async () => refuse ? { allow: false, reason: "No." } : { allow: true, reason: "Fine." } })
    await gate.judge(onBehalf("gh pr list"), null)
    gate.allowOnce(gate.checks({})[0]!.id)
    refuse = false
    expect(await gate.judge(onBehalf("gh pr list"), null)).toEqual({ verdict: "allowed", reason: "The person allowed this call once.", standing: false })
    await gate.judge(onBehalf("gh pr list"), null)
    expect(asked).toHaveLength(2)
  })
})

describe("the journal", () => {
  test("holds every check newest first, with the door, the call and who decided", async () => {
    const { gate } = world({ check: async (call) => call.subject === "rm -rf /" ? { allow: false, reason: "Destroys the disk." } : { allow: true, reason: "Fine." } })
    await gate.judge(callOf("ls"), null)
    await gate.judge(callOf("rm -rf /"), null)
    await gate.judge(callOf("rm -rf /"), null)
    expect(gate.checks({ sessionId: "worker-1" }).map(({ subject, verdict, by }) => ({ subject, verdict, by }))).toEqual([
      { subject: "rm -rf /", verdict: "refused", by: "repeat" },
      { subject: "rm -rf /", verdict: "refused", by: "checker" },
      { subject: "ls", verdict: "allowed", by: "checker" },
    ])
    expect(gate.checks({ sessionId: "worker-2" })).toEqual([])
    gate.noteUngated(callOf("mcp__tend__board_read {}", { door: "codex", kind: "tend", tool: "mcp__tend__board_read" }), "No checker gates this session's program; Tend's grants still apply.")
    expect(gate.checks({})[0]).toMatchObject({ door: "codex", tool: "mcp__tend__board_read", verdict: "allowed", reason: "No checker gates this session's program; Tend's grants still apply.", by: "ungated" })
    expect(gate.checks({})[1]).toMatchObject({ id: "check-3", at: "2026-10-09T12:00:00.000Z", sessionId: "worker-1", caller: { stationId: "workers", displayName: "amber-otter" }, door: "claude-code", kind: "shell", tool: "Bash" })
  })
})

test("code.run's description and Tend's skill name the checker deadline a saved run's minute includes", () => {
  const run = TEND_TOOL_DEFINITIONS.find((candidate) => candidate.name === "code.run")!.description
  const seconds = `up to ${CHECK_DEADLINE_MS / 1_000} s`
  expect(run).toContain(seconds)
  expect(tendSkillFor(DIRECT_CALLS).replace(/\s+/g, " ")).toContain(seconds)
})

describe("a call whose caller stops waiting", () => {
  const never = () => new Promise<unknown>(() => {})

  test("answers pending at once when its stop fires while the checker has not answered", async () => {
    const { gate, settle } = world({ check: never })
    const stop = new AbortController()
    let answer: unknown = null
    void gate.judge(callOf("bun run release"), stop.signal).then((heard) => { answer = heard })
    await settle()
    stop.abort()
    await settle()
    expect(answer).toMatchObject({ verdict: "pending", reason: "The checker has not answered yet." })
  })

  test("answers pending at once when its stop has already fired", async () => {
    const { gate } = world({ check: never })
    const stop = new AbortController()
    stop.abort()
    expect(await gate.judge(callOf("bun run release"), stop.signal)).toMatchObject({ verdict: "pending" })
  })

  test("a call queued behind it for the same session is asked right after, without waiting out the deadline", async () => {
    const answers: ((verdict: unknown) => void)[] = []
    const { gate, settle, asked } = world({ check: (call) => call.subject === "first" ? never() : new Promise((resolve) => { answers.push(resolve) }) })
    const stop = new AbortController()
    void gate.judge(callOf("first"), stop.signal)
    const second = gate.judge(callOf("second"), null)
    await settle()
    expect(asked.map((call) => call.subject)).toEqual(["first"])
    stop.abort()
    await settle()
    expect(asked.map((call) => call.subject)).toEqual(["first", "second"])
    answers[0]!({ allow: true, reason: "Fine." })
    expect(await second).toEqual({ verdict: "allowed", reason: "Fine.", standing: true })
  })

  test("a queued call whose own stop fires stops waiting on the call ahead of it", async () => {
    const { gate, settle } = world({ check: never })
    void gate.judge(callOf("first"), null)
    const stop = new AbortController()
    let answer: unknown = null
    void gate.judge(callOf("second"), stop.signal).then((heard) => { answer = heard })
    await settle()
    stop.abort()
    await settle()
    expect(answer).toMatchObject({ verdict: "pending" })
  })

  test("a verdict that comes after the stop is told late, as for a call past its deadline", async () => {
    let answer: (verdict: unknown) => void = () => {}
    const { gate, settle, told } = world({ check: () => new Promise((resolve) => { answer = resolve }) })
    const stop = new AbortController()
    const pending = gate.judge(callOf("grep -n x f"), stop.signal)
    await settle()
    stop.abort()
    expect(await pending).toMatchObject({ verdict: "pending" })
    answer({ allow: true, reason: "Read-only." })
    await settle()
    expect(told).toEqual([{ sessionId: "worker-1", text: expect.stringContaining("The checker allowed `Bash grep -n x f` after your call stopped waiting") }])
  })

  test("a stop that never fires leaves the call waiting for the checker's verdict", async () => {
    let answer: (verdict: unknown) => void = () => {}
    const { gate, settle, advance } = world({ check: () => new Promise((resolve) => { answer = resolve }) })
    const stop = new AbortController()
    const pending = gate.judge(callOf("bun test"), stop.signal)
    await settle()
    advance(41_000)
    answer({ allow: true, reason: "Fine." })
    expect(await pending).toEqual({ verdict: "allowed", reason: "Fine.", standing: true })
  })
})

describe("a read the checker allows after its call stopped waiting", () => {
  const inspectOf = (workerId: string): GatedCall => callOf(`actions.workers.inspect {"workerId":"${workerId}"}`, { door: "tend", kind: "tend", tool: "actions.workers.inspect", input: { workerId }, cwd: null })
  const slowWorld = (answerOf: (call: GatedCall) => Promise<unknown> = async (call) => ({ worker: (call.input as { workerId: string }).workerId, state: "resting" })) => {
    const answers: ((verdict: unknown) => void)[] = []
    const ran: GatedCall[] = []
    const world_ = world({
      check: () => new Promise((resolve) => { answers.push(resolve) }),
      lateRead: (call) => call.tool === "actions.workers.inspect" ? () => {
        ran.push(call)
        return world_.gate.judge(call, null).then((answer) => answer.verdict === "allowed" ? answerOf(call) : Promise.reject(new Error(answer.reason)))
      } : null,
    })
    return { ...world_, answers, ran }
  }
  const stoppedWaiting = async (world_: ReturnType<typeof slowWorld>, calls: readonly GatedCall[]) => {
    const pendings = calls.map((call) => world_.gate.judge(call, null))
    await world_.settle()
    world_.advance(CHECK_DEADLINE_MS)
    return Promise.all(pendings)
  }

  test("the agent hears it gets the answer by mail and need not make the call again", async () => {
    const world_ = slowWorld()
    const [answer] = await stoppedWaiting(world_, [inspectOf("w-1")])
    expect(answer!.verdict === "pending" && answer!.text).toBe(
      "PERMISSION_PENDING\nCall: actions.workers.inspect actions.workers.inspect {\"workerId\":\"w-1\"}\n\nThe checker is still deciding; if it allows this read you'll get the answer by mail. It is not refused and the checker is not down. Do not make this call again; carry on with other work meanwhile.",
    )
  })

  test("three reads late-allowed within a minute run and reach the agent as one mail with three answers, and no re-call", async () => {
    const world_ = slowWorld()
    await stoppedWaiting(world_, [inspectOf("w-1"), inspectOf("w-2"), inspectOf("w-3")])
    for (const [index, answer] of world_.answers.entries()) {
      world_.advance(10_000)
      answer({ allow: true, reason: `Reading worker ${String(index + 1)}.` })
      await world_.settle()
    }
    expect(world_.ran.map((call) => call.input)).toEqual([{ workerId: "w-1" }, { workerId: "w-2" }, { workerId: "w-3" }])
    expect(world_.told).toHaveLength(1)
    const [mail] = world_.told
    expect(mail!.sessionId).toBe("worker-1")
    for (const workerId of ["w-1", "w-2", "w-3"]) {
      expect(mail!.text).toContain(`The checker allowed \`actions.workers.inspect actions.workers.inspect {"workerId":"${workerId}"}\` after your call stopped waiting; here is its answer:`)
      expect(mail!.text).toContain(`"worker": "${workerId}"`)
    }
    expect(mail!.text).not.toContain("Make the same call again")
    expect(world_.asked).toHaveLength(3)
  })

  test("a late read whose run fails is mailed with why, never as a re-call", async () => {
    const world_ = slowWorld(async () => { throw new Error("That Worker is gone.") })
    await stoppedWaiting(world_, [inspectOf("w-1")])
    world_.answers[0]!({ allow: true, reason: "Reading." })
    await world_.settle()
    expect(world_.told).toEqual([{ sessionId: "worker-1", text: "The checker allowed `actions.workers.inspect actions.workers.inspect {\"workerId\":\"w-1\"}` after your call stopped waiting, but running it failed: That Worker is gone." }])
  })

  test("a late read leaves no pass behind: made again, it is asked about", async () => {
    const world_ = slowWorld()
    await stoppedWaiting(world_, [inspectOf("w-1")])
    world_.answers[0]!({ allow: true, reason: "Reading." })
    await world_.settle()
    const again = world_.gate.judge(inspectOf("w-1"), null)
    await world_.settle()
    expect(world_.asked).toHaveLength(2)
    world_.answers[1]!({ allow: true, reason: "Again." })
    expect(await again).toMatchObject({ verdict: "allowed", reason: "Again." })
  })

  test("a late-allowed write beside them still asks for the re-call and keeps its pass", async () => {
    const world_ = slowWorld()
    const write = callOf("bun run release")
    await stoppedWaiting(world_, [inspectOf("w-1"), write])
    world_.answers[1]!({ allow: true, reason: "Brian asked for the release." })
    await world_.settle()
    world_.answers[0]!({ allow: true, reason: "Reading." })
    await world_.settle()
    expect(world_.told).toHaveLength(1)
    expect(world_.told[0]!.text).toContain("The checker allowed `Bash bun run release` after your call stopped waiting: Brian asked for the release. Make the same call again within 3 minutes if you still need it; it runs once, at once.")
    expect(world_.told[0]!.text).toContain("here is its answer:")
    expect(await world_.gate.judge(write, null)).toEqual({ verdict: "allowed", reason: "Brian asked for the release.", standing: false })
  })

  test("a late-denied read is still refused, and never runs", async () => {
    const world_ = slowWorld()
    await stoppedWaiting(world_, [inspectOf("w-1")])
    world_.answers[0]!({ allow: false, reason: "Not your Worker." })
    await world_.settle()
    expect(world_.ran).toEqual([])
    expect(world_.told).toEqual([{ sessionId: "worker-1", text: expect.stringMatching(/^PERMISSION_DENIED\nCall: actions\.workers\.inspect .*\nReason: Not your Worker\.\n\nThe checker answered after your call stopped waiting; the call did not run\./) }])
  })

  test("a read answer over the mail limit is cut, and the cut is named", async () => {
    const world_ = slowWorld(async () => ({ log: "x".repeat(LATE_ANSWER_MAX_CHARS * 2) }))
    await stoppedWaiting(world_, [inspectOf("w-1")])
    world_.answers[0]!({ allow: true, reason: "Reading." })
    await world_.settle()
    const text = world_.told[0]!.text
    expect(text.length).toBeLessThan(LATE_ANSWER_MAX_CHARS + 1_000)
    expect(text).toMatch(/\n… cut: \d+ more characters of this answer were left out; make the call again to read it whole\.$/)
  })

  test("reads made one after another, each pending before the next is made, reach the agent as one mail", async () => {
    const world_ = slowWorld()
    await stoppedWaiting(world_, [inspectOf("w-1")])
    const second = world_.gate.judge(inspectOf("w-2"), null)
    await world_.settle()
    world_.answers[0]!({ allow: true, reason: "Reading." })
    await world_.settle()
    expect(world_.told).toEqual([])
    world_.advance(LATE_MAIL_WINDOW_MS - 1)
    await second
    world_.answers[1]!({ allow: true, reason: "Reading." })
    await world_.settle()
    expect(world_.told).toHaveLength(1)
    expect(world_.told[0]!.text).toContain("\"worker\": \"w-1\"")
    expect(world_.told[0]!.text).toContain("\"worker\": \"w-2\"")
  })

  test("a verdict heard in time ends the wait of a late outcome held for it", async () => {
    const world_ = slowWorld()
    await stoppedWaiting(world_, [inspectOf("w-1")])
    const second = world_.gate.judge(inspectOf("w-2"), null)
    await world_.settle()
    world_.answers[0]!({ allow: true, reason: "Reading." })
    await world_.settle()
    expect(world_.told).toEqual([])
    world_.answers[1]!({ allow: true, reason: "In time." })
    expect(await second).toMatchObject({ verdict: "allowed", reason: "In time." })
    await world_.settle()
    expect(world_.told).toHaveLength(1)
    expect(world_.told[0]!.text).not.toContain("w-2")
  })

  test("a late read that never answers is given up on, and the agent hears so", async () => {
    const world_ = slowWorld(() => new Promise(() => {}))
    await stoppedWaiting(world_, [inspectOf("w-1")])
    world_.answers[0]!({ allow: true, reason: "Reading." })
    await world_.settle()
    expect(world_.told).toEqual([])
    world_.advance(LATE_READ_MAX_MS)
    await world_.settle()
    expect(world_.told).toEqual([{ sessionId: "worker-1", text: "The checker allowed `actions.workers.inspect actions.workers.inspect {\"workerId\":\"w-1\"}` after your call stopped waiting, but it gave no answer within 2 minutes. Make the call again if you still need it." }])
  })

  test("a late outcome waits at most a minute for the session's other late checks", async () => {
    const world_ = slowWorld()
    await stoppedWaiting(world_, [inspectOf("w-1"), inspectOf("w-2")])
    world_.answers[0]!({ allow: true, reason: "Reading." })
    await world_.settle()
    expect(world_.told).toEqual([])
    world_.advance(LATE_MAIL_WINDOW_MS)
    await world_.settle()
    expect(world_.told).toHaveLength(1)
    expect(world_.told[0]!.text).toContain("\"worker\": \"w-1\"")
    expect(world_.told[0]!.text).not.toContain("w-2\"\n")
  })
})
