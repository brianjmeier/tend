import { afterEach, describe, expect, test } from "bun:test"

import { fakePipe, type FakePipe } from "../../../../packages/pipe/src/fake"
import { CLOUD_SIGN_IN } from "../../../../packages/pipe/src/ssh"
import { FAKE_START, manualClock, seededRandom, seqIds, type ManualClock } from "../../../../packages/world/src/fake"
import { stampOf, type MachineId, type Output } from "../../../../packages/world/src/index"
import { LISTS_NOTHING, link, mintLinkCredential, PING_WAIT_MS, serveLink, type Link, type LinkCredential, type LinkState, type Served } from "../link/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import type { Entry } from "../diagnostics/index"
import { keepStarted, START_PATIENCE_MS, startFar, startScript, type FarCommand, type Started, type Takes } from "./start"
import { parking } from "./stop"

const devbox = "devbox" as MachineId
const home = "local" as MachineId
const decoder = new TextDecoder()
const reported: string[] = []
const report = (what: string, error: unknown): void => { reported.push(`${what}: ${error instanceof Error ? error.message : String(error)}`) }

afterEach(() => {
  expect(reported).toEqual([])
  reported.length = 0
})

const FAR: FarCommand = { helper: ["/opt/bun", "/tend/apps/helper/src/main.ts"], daemon: ["/opt/bun", "/tend/apps/daemon/src/main.ts", "--under", "/home/far/.tend"], log: "/home/far/.tend/daemon.log" }

const ran = (code: number, stderr: string): Output => ({ exit: { kind: "code", code }, stdout: new Uint8Array(), stderr: new TextEncoder().encode(stderr) })

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve()
}

const pass = async (clock: ManualClock, ms: number): Promise<void> => {
  let gone = 0
  while (gone < ms) {
    const step = Math.min(1_000, ms - gone)
    clock.advance(step)
    gone += step
    await settle()
  }
}

const answering: Served = {
  call: async (_id, _by, _procedure, input) => ({ kind: "answered", value: input }),
  frames: async function* () {},
  listedAt: () => LISTS_NOTHING,
}

describe("the script that starts a machine's daemon", () => {
  test("it runs the helper's start job with the daemon's command, telling the daemon its machine, and hands the credential only on the job's input", () => {
    const credential = mintLinkCredential({ random: seededRandom(1n) })
    const script = decoder.decode(startScript(devbox, FAR, credential, null))
    const lines = script.split("\n")
    expect(lines[0]).toBe("exec '/opt/bun' '/tend/apps/helper/src/main.ts' 'start' '--log' '/home/far/.tend/daemon.log' '--' '/opt/bun' '/tend/apps/daemon/src/main.ts' '--under' '/home/far/.tend' '--machine' 'devbox' '--link-credential-on-input' <<'TEND'")
    expect(lines.slice(1)).toEqual([credential.line(), "TEND", ""])
  })

  test("a start that takes the folder only if no daemon holds it tells the helper which state folder to look at", () => {
    const credential = mintLinkCredential({ random: seededRandom(1n) })
    const [first] = decoder.decode(startScript(devbox, FAR, credential, "/home/far/.tend/state")).split("\n")
    expect(first).toBe("exec '/opt/bun' '/tend/apps/helper/src/main.ts' 'start' '--log' '/home/far/.tend/daemon.log' '--if-free' '/home/far/.tend/state' '--' '/opt/bun' '/tend/apps/daemon/src/main.ts' '--under' '/home/far/.tend' '--machine' 'devbox' '--link-credential-on-input' <<'TEND'")
  })

  test("a start whose helper found the folder held answers that it was left", async () => {
    const pipe = fakePipe()
    pipe.shell(devbox, () => ({ exit: { kind: "code", code: 0 }, stdout: new TextEncoder().encode("left\n"), stderr: new Uint8Array() }))
    expect(await startFar(pipe, devbox, FAR, mintLinkCredential({ random: seededRandom(1n) }), "if-free", manualClock(FAKE_START), new AbortController().signal)).toEqual({ kind: "left" })
  })

  test("a start that ran is done; one the machine refused says what it said; a lost connection may have run", async () => {
    const clock = manualClock(FAKE_START)
    const credential = mintLinkCredential({ random: seededRandom(1n) })
    const pipe = fakePipe()
    const heard: string[] = []
    pipe.shell(devbox, (script) => {
      heard.push(decoder.decode(script))
      return ran(0, "")
    })
    expect(await startFar(pipe, devbox, FAR, credential, "over", clock, new AbortController().signal)).toEqual(done("started", "devbox"))
    expect(heard).toEqual([decoder.decode(startScript(devbox, FAR, credential, null))])

    pipe.shell(devbox, () => ran(1, "the daemon did not start: the far ends socket is taken\n"))
    expect(await startFar(pipe, devbox, FAR, credential, "over", clock, new AbortController().signal)).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "devbox refused the start: the daemon did not start: the far ends socket is taken" } })

    pipe.refuse(devbox, { kind: "unreachable" })
    const lost = await startFar(pipe, devbox, FAR, credential, "over", clock, new AbortController().signal)
    expect(lost).toEqual({ kind: "refused", refusal: { kind: { kind: "machine", fault: { id: "devbox", procedure: "the start", reason: { kind: "deadline" }, waited: 0 } }, why: "devbox did not answer within 0 s; it may have run" } })

    pipe.refuse(devbox, { kind: "signed-out", cure: CLOUD_SIGN_IN })
    const out = await startFar(pipe, devbox, FAR, credential, "over", clock, new AbortController().signal)
    expect(out.kind === "refused" ? out.refusal.kind : null).toEqual({ kind: "machine", fault: { id: "devbox", procedure: "the start", reason: { kind: "signedOut" }, waited: 0 } })
  })
})

type Machine = { readonly clock: ManualClock; readonly pipe: FakePipe; readonly near: Link; readonly starts: () => number; kill(): void; life: AbortController; keeping: AbortController }

const machine = (serves: () => boolean): Machine => {
  const clock = manualClock(FAKE_START)
  const pipe = fakePipe()
  const credential: LinkCredential = mintLinkCredential({ random: seededRandom(3n) })
  const life = new AbortController()
  let daemon = new AbortController()
  let starts = 0
  pipe.shell(devbox, () => {
    starts += 1
    if (serves()) {
      daemon.abort()
      daemon = new AbortController()
      void serveLink(pipe.serve(devbox), home, credential, answering, { clock }, report, daemon.signal)
    }
    return ran(0, "")
  })
  const near = link(devbox, pipe, credential, { clock }, report, life.signal)
  const keeping = new AbortController()
  void keepStarted(devbox, near, { start: (takes, signal) => startFar(pipe, devbox, FAR, credential, takes, clock, signal), starting: () => false }, parking(false), clock, () => {}, report, AbortSignal.any([life.signal, keeping.signal]))
  return {
    clock,
    pipe,
    near,
    starts: () => starts,
    kill: () => {
      daemon.abort()
      pipe.cut(devbox)
    },
    life,
    keeping,
  }
}

describe("a linked machine's daemon is kept started", () => {
  test("it is started once when linked, and not again while its link stays connected", async () => {
    const { clock, near, starts, life } = machine(() => true)
    await settle()
    await pass(clock, 2_000)
    expect(near.state().kind).toBe("connected")
    await pass(clock, 10 * 60_000)
    expect(starts()).toBe(1)
    life.abort()
  })

  test("a start that does not connect within a minute is started again", async () => {
    const { clock, starts, life } = machine(() => false)
    await settle()
    expect(starts()).toBe(1)
    await pass(clock, START_PATIENCE_MS - 1_000)
    expect(starts()).toBe(1)
    await pass(clock, 1_000)
    expect(starts()).toBe(2)
    life.abort()
  })

  test("a link that was up and stays down past its patience has its daemon started again, and reconnects", async () => {
    const { clock, near, starts, kill, life } = machine(() => true)
    await pass(clock, 2_000)
    expect(near.state().kind).toBe("connected")
    kill()
    await settle()
    await pass(clock, PING_WAIT_MS - 1_000)
    expect(starts()).toBe(1)
    expect(near.state().kind).not.toBe("connected")
    await pass(clock, 1_000)
    expect(starts()).toBe(2)
    await pass(clock, 30_000)
    expect(near.state().kind).toBe("connected")
    life.abort()
  })

  test("a link that drops and connects again within its patience is not started again", async () => {
    const { clock, pipe, near, starts, life } = machine(() => true)
    await pass(clock, 2_000)
    pipe.cut(devbox)
    await pass(clock, 3_000)
    expect(near.state().kind).toBe("connected")
    await pass(clock, 60_000)
    expect(starts()).toBe(1)
    life.abort()
  })

  test("once it is no longer kept, nothing is started for it again", async () => {
    const { clock, starts, kill, keeping, life } = machine(() => true)
    await pass(clock, 2_000)
    keeping.abort()
    kill()
    await pass(clock, 5 * 60_000)
    expect(starts()).toBe(1)
    life.abort()
  })
})

const shed = "shed" as MachineId

const standing = (clock: ManualClock) => {
  let now: LinkState = { kind: "connected", since: stampOf(clock.now()) }
  const watchers = new Set<(state: LinkState) => void>()
  const become = (next: LinkState): void => {
    now = next
    for (const heard of [...watchers]) heard(next)
  }
  return {
    state: () => now,
    watch: (heard: (state: LinkState) => void, signal: AbortSignal): void => {
      watchers.add(heard)
      signal.addEventListener("abort", () => watchers.delete(heard), { once: true })
    },
    dialing: () => become({ kind: "dialing", since: stampOf(clock.now()) }),
    down: (why: string) => become({ kind: "down", since: stampOf(clock.now()), why, cause: why, retryAt: stampOf(clock.now() + 1_000) }),
    connected: () => become({ kind: "connected", since: stampOf(clock.now()) }),
  }
}

const LEFT: Started = { kind: "left" }

const keptBy = (startingElsewhere: { now: boolean }, answer: (takes: Takes) => Started) => {
  const clock = manualClock(FAKE_START)
  const near = standing(clock)
  const logged: Entry[] = []
  const life = new AbortController()
  const takes: Takes[] = []
  const start = async (asked: Takes): Promise<Started> => {
    takes.push(asked)
    return answer(asked)
  }
  void keepStarted(shed, near, { start, starting: () => startingElsewhere.now }, parking(false), clock, (entry) => logged.push(entry), report, life.signal)
  return { clock, near, logged, takes, life }
}

const aliveThere = (takes: Takes): Started => (takes === "if-free" ? LEFT : done("started", shed))

const SILENT = "shed went silent: nothing came back within 15 s of a ping"

const FIRST: Entry = { kind: "link", reason: "first start", subject: "shed", words: "Home starts the daemon on shed, as the machine you sit at links it" }

const LEFT_RUNNING: Entry = { kind: "link", reason: "left running", subject: "shed", words: "the daemon on shed is alive and not answering, and was left running" }

const lookAfter = (ms: number): Entry => ({ kind: "link", reason: "look", subject: "shed", words: `Home starts the daemon on shed if none runs there, as its link has not been connected for ${ms / 1_000} s; ${SILENT}` })

const FIVE_MINUTES = 5 * 60_000

const LOOKED_ALIVE_AT = PING_WAIT_MS

const reachableAt = (reachable: { now: boolean }) => (takes: Takes): Started => (reachable.now ? aliveThere(takes) : refused("invalid", "shed could not be reached"))

const NOT_BACK = "Home's look at whether a daemon runs on shed did not come back, and no daemon that was running there was stopped"

const overs = (takes: readonly Takes[]): number => takes.filter((one) => one === "over").length

const replaceAfter = (ms: number): Entry => ({ kind: "link", reason: "replace", subject: "shed", words: `Home starts the daemon on shed in place of the one there, as its looks have found it alive and not answering for ${ms / 1_000} s and its link has stayed down since; ${SILENT}` })

describe("a far daemon that is only slow is not started over", () => {
  test("a link down for a dial's allowance has Home ask for a daemon only where none runs, and a live one is left running", async () => {
    const { clock, near, logged, takes, life } = keptBy({ now: false }, aliveThere)
    await settle()
    near.down(SILENT)
    await settle()
    await pass(clock, PING_WAIT_MS - 1_000)
    expect(takes).toEqual(["over"])
    await pass(clock, 1_000)
    expect(takes).toEqual(["over", "if-free"])
    expect(logged).toEqual([FIRST, lookAfter(PING_WAIT_MS), LEFT_RUNNING])
    life.abort()
  })

  test("a hung daemon whose looks keep finding it alive is replaced in the pass whose look has found it so for five minutes, not sooner, and the next start looks again", async () => {
    const { clock, near, logged, takes, life } = keptBy({ now: false }, aliveThere)
    await settle()
    near.down(SILENT)
    await settle()
    await pass(clock, LOOKED_ALIVE_AT + FIVE_MINUTES - 1_000)
    expect(overs(takes)).toBe(1)
    await pass(clock, 1_000)
    expect([takes.slice(-2), overs(takes)]).toEqual([["if-free", "over"], 2])
    expect(logged.slice(-3)).toEqual([lookAfter(LOOKED_ALIVE_AT + FIVE_MINUTES), LEFT_RUNNING, replaceAfter(FIVE_MINUTES)])
    await pass(clock, START_PATIENCE_MS)
    expect(takes.at(-1)).toBe("if-free")
    life.abort()
  })

  test("a look that found the daemon alive and then an hour Home was asleep is not silence: the first pass back looks and stops nothing, and five more minutes of looks that find it alive replace it", async () => {
    const { clock, near, takes, life } = keptBy({ now: false }, aliveThere)
    await settle()
    near.down(SILENT)
    await settle()
    await pass(clock, LOOKED_ALIVE_AT)
    expect(takes).toEqual(["over", "if-free"])
    clock.hold(60 * 60_000)
    await pass(clock, 1_000)
    expect([takes.at(-1), overs(takes)]).toEqual(["if-free", 1])
    await pass(clock, FIVE_MINUTES - START_PATIENCE_MS)
    expect(overs(takes)).toBe(1)
    await pass(clock, START_PATIENCE_MS)
    expect(overs(takes)).toBe(2)
    life.abort()
  })

  test("looks that did not come back between two that found the daemon alive start the five minutes over", async () => {
    const reachable = { now: true }
    const { clock, near, takes, life } = keptBy({ now: false }, reachableAt(reachable))
    await settle()
    near.down(SILENT)
    await settle()
    await pass(clock, LOOKED_ALIVE_AT)
    reachable.now = false
    await pass(clock, 2 * START_PATIENCE_MS)
    expect(reported.splice(0)).toEqual([`${NOT_BACK}: shed could not be reached`, `${NOT_BACK}: shed could not be reached`])
    reachable.now = true
    await pass(clock, FIVE_MINUTES)
    expect(overs(takes)).toBe(1)
    await pass(clock, START_PATIENCE_MS)
    expect(overs(takes)).toBe(2)
    life.abort()
  })

  test("looks that never come back never replace the daemon", async () => {
    const { clock, near, takes, life } = keptBy({ now: false }, (asked) => (asked === "if-free" ? refused("invalid", "shed could not be reached") : done("started", shed)))
    await settle()
    near.down(SILENT)
    await settle()
    await pass(clock, 60 * 60_000)
    expect([overs(takes), new Set(reported.splice(0))]).toEqual([1, new Set([`${NOT_BACK}: shed could not be reached`])])
    life.abort()
  })

  test("an hour in which Home could not reach the machine is not the daemon's silence: the first look that finds it alive leaves it running, and the five minutes start there", async () => {
    const reachable = { now: true }
    const { clock, near, takes, life } = keptBy({ now: false }, reachableAt(reachable))
    await settle()
    reachable.now = false
    near.down(SILENT)
    await settle()
    await pass(clock, 60 * 60_000)
    expect([takes.filter((one) => one === "over").length, new Set(reported.splice(0))]).toEqual([1, new Set([`${NOT_BACK}: shed could not be reached`])])
    reachable.now = true
    await pass(clock, START_PATIENCE_MS)
    await pass(clock, FIVE_MINUTES - START_PATIENCE_MS)
    expect(takes.filter((one) => one === "over").length).toBe(1)
    life.abort()
  })

  test("a link that connects again starts the five minutes over", async () => {
    const { clock, near, takes, life } = keptBy({ now: false }, aliveThere)
    await settle()
    near.down(SILENT)
    await settle()
    await pass(clock, LOOKED_ALIVE_AT + FIVE_MINUTES - START_PATIENCE_MS)
    near.connected()
    await settle()
    near.down(SILENT)
    await settle()
    await pass(clock, FIVE_MINUTES)
    expect(takes.filter((one) => one === "over").length).toBe(1)
    life.abort()
  })

  test("a look that does not come back within its allowance is reported as a look that did not come back, never as a daemon that did not start", async () => {
    const { clock, near, takes, life } = keptBy({ now: false }, (asked) => (asked === "if-free" ? refused("invalid", "shed refused the start: the daemon it started did not say it listens within 30 s, so that one was stopped") : done("started", shed)))
    await settle()
    near.down(SILENT)
    await settle()
    await pass(clock, PING_WAIT_MS)
    expect([takes, reported.splice(0)]).toEqual([["over", "if-free"], [`${NOT_BACK}: shed refused the start: the daemon it started did not say it listens within 30 s, so that one was stopped`]])
    life.abort()
  })

  test("a start that never started leaves nothing of this Home's there, so the next start takes the folder over", async () => {
    const { clock, near, takes, life } = keptBy({ now: false }, () => refused("invalid", "the ssh to shed was refused"))
    near.dialing()
    await settle()
    await pass(clock, START_PATIENCE_MS)
    expect(takes).toEqual(["over", "over"])
    life.abort()
    expect(reported.splice(0)).toEqual(["the daemon on shed did not start: the ssh to shed was refused", "the daemon on shed did not start: the ssh to shed was refused"])
  })

  test("while a start is in flight elsewhere, a link down past Home's patience starts nothing more", async () => {
    const elsewhere = { now: false }
    const { clock, near, logged, takes, life } = keptBy(elsewhere, aliveThere)
    await settle()
    elsewhere.now = true
    near.down(SILENT)
    await settle()
    await pass(clock, PING_WAIT_MS + 2 * START_PATIENCE_MS)
    expect([takes, logged]).toEqual([["over"], [FIRST]])
    elsewhere.now = false
    await pass(clock, START_PATIENCE_MS)
    expect([takes, logged.at(-1)]).toEqual([["over", "if-free"], LEFT_RUNNING])
    life.abort()
  })
})
