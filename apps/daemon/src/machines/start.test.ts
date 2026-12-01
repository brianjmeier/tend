import { afterEach, describe, expect, test } from "bun:test"

import { fakePipe, type FakePipe } from "../../../../packages/pipe/src/fake"
import { CLOUD_SIGN_IN } from "../../../../packages/pipe/src/ssh"
import { FAKE_START, manualClock, seededRandom, seqIds, type ManualClock } from "../../../../packages/world/src/fake"
import type { MachineId, Output } from "../../../../packages/world/src/index"
import { LISTS_NOTHING, link, mintLinkCredential, serveLink, type Link, type LinkCredential, type Served } from "../link/index"
import { done } from "../../../../packages/tend/src/answers"
import { DOWN_PATIENCE_MS, keepStarted, START_PATIENCE_MS, startFar, startScript, type FarCommand } from "./start"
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
    const script = decoder.decode(startScript(devbox, FAR, credential))
    const lines = script.split("\n")
    expect(lines[0]).toBe("exec '/opt/bun' '/tend/apps/helper/src/main.ts' 'start' '--log' '/home/far/.tend/daemon.log' '--' '/opt/bun' '/tend/apps/daemon/src/main.ts' '--under' '/home/far/.tend' '--machine' 'devbox' '--link-credential-on-input' <<'TEND'")
    expect(lines.slice(1)).toEqual([credential.line(), "TEND", ""])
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
    expect(await startFar(pipe, devbox, FAR, credential, clock, new AbortController().signal)).toEqual(done("started", "devbox"))
    expect(heard).toEqual([decoder.decode(startScript(devbox, FAR, credential))])

    pipe.shell(devbox, () => ran(1, "the daemon did not start: the far ends socket is taken\n"))
    expect(await startFar(pipe, devbox, FAR, credential, clock, new AbortController().signal)).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "devbox refused the start: the daemon did not start: the far ends socket is taken" } })

    pipe.refuse(devbox, { kind: "unreachable" })
    const lost = await startFar(pipe, devbox, FAR, credential, clock, new AbortController().signal)
    expect(lost).toEqual({ kind: "refused", refusal: { kind: { kind: "machine", fault: { id: "devbox", procedure: "the start", reason: { kind: "deadline" }, waited: 0 } }, why: "devbox did not answer within 0 s; it may have run" } })

    pipe.refuse(devbox, { kind: "signed-out", cure: CLOUD_SIGN_IN })
    const out = await startFar(pipe, devbox, FAR, credential, clock, new AbortController().signal)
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
  void keepStarted(devbox, near, (signal) => startFar(pipe, devbox, FAR, credential, clock, signal), parking(false), clock, report, AbortSignal.any([life.signal, keeping.signal]))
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

  test("a link that was up and stays down past ten seconds has its daemon started again, and reconnects", async () => {
    const { clock, near, starts, kill, life } = machine(() => true)
    await pass(clock, 2_000)
    expect(near.state().kind).toBe("connected")
    kill()
    await settle()
    await pass(clock, DOWN_PATIENCE_MS - 1_000)
    expect(starts()).toBe(1)
    expect(near.state().kind).not.toBe("connected")
    await pass(clock, 1_000)
    expect(starts()).toBe(2)
    await pass(clock, 30_000)
    expect(near.state().kind).toBe("connected")
    life.abort()
  })

  test("a link that drops and connects again within ten seconds is not started again", async () => {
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
