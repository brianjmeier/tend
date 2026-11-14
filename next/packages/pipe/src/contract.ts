import { describe, test } from "bun:test"

import { sleep, type MachineId, type Output, type Timers } from "../../world/src/index"
import { LANES, type Channel, type Lane, type Pipe } from "./index"

export const WAIT_MS = 30_000

export const QUIET_MS = 5 * 60_000

export const SCRIPT = "printf 'tend-contract out\\n'\nprintf 'tend-contract err\\n' >&2\nexit 3\n"

export type PipeSubject = {
  readonly pipe: Pipe
  readonly echo: MachineId
  readonly clock: Timers
  pass(ms: number): Promise<void>
}

export type ShellSubject = {
  readonly pipe: Pipe
  readonly sh: MachineId
  readonly clock: Timers
}

const encoded = (words: string): Uint8Array => new TextEncoder().encode(words)
const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)

const joined = (chunks: readonly Uint8Array[]): Uint8Array => {
  const whole = new Uint8Array(chunks.reduce((length, chunk) => length + chunk.length, 0))
  let at = 0
  for (const chunk of chunks) {
    whole.set(chunk, at)
    at += chunk.length
  }
  return whole
}

const fail = (why: string): never => {
  throw new Error(why)
}

const within = async <T>(clock: Timers, answer: Promise<T>, late: string): Promise<T> => {
  const answered = new AbortController()
  const timeout = sleep(clock, WAIT_MS, answered.signal).then(() => fail(`${late} within ${WAIT_MS / 1000} s`))
  try {
    return await Promise.race([answer, timeout])
  } finally {
    answered.abort()
  }
}

type Reader = ReadableStreamDefaultReader<Uint8Array>

const sendAll = async (channel: Channel, lane: Lane, chunks: readonly Uint8Array[]): Promise<void> => {
  for (const chunk of chunks) {
    const sent = await channel.outgoing.send(chunk)
    if (sent.kind !== "sent") fail(`the ${lane} channel would not send: ${JSON.stringify(sent)}`)
  }
}

const roundTrip = async (channel: Channel, reader: Reader, lane: Lane, clock: Timers): Promise<void> => {
  const sent = [1, 2, 3].map((n) => encoded(`tend-contract ${n}\n`))
  await sendAll(channel, lane, sent)
  const wanted = decoded(joined(sent))
  let back = ""
  while (back.length < wanted.length) {
    const read = await within(clock, reader.read(), `the ${lane} channel sent nothing back`)
    if (read.done) fail(`the ${lane} channel ended`)
    back += decoded(read.value ?? new Uint8Array())
  }
  if (back !== wanted) fail(`the ${lane} channel did not carry bytes whole and in order: ${JSON.stringify(back)}`)
}

const rest = async (reader: Reader): Promise<Uint8Array> => {
  const chunks: Uint8Array[] = []
  let read = await reader.read()
  while (!read.done) {
    chunks.push(read.value)
    read = await reader.read()
  }
  return joined(chunks)
}

const letGo = async (channel: Channel, reader: Reader, lane: Lane, clock: Timers): Promise<void> => {
  const last = encoded("tend-contract last\n")
  await sendAll(channel, lane, [last])
  await channel.outgoing.close()
  const back = await within(clock, rest(reader), `the ${lane} channel did not end`)
  if (decoded(back) !== decoded(last)) fail(`the ${lane} channel ended without sending back what was sent: ${JSON.stringify(decoded(back))}`)
}

const lane = (on: Lane) => async ({ pipe, echo, clock, pass }: PipeSubject): Promise<void> => {
  const opened = await pipe.open(echo, on, null)
  if (opened.kind !== "opened") return fail(`the ${on} channel to ${echo} would not open: ${JSON.stringify(opened)}`)
  const reader = opened.channel.incoming.getReader()
  await roundTrip(opened.channel, reader, on, clock)
  await pass(QUIET_MS)
  await roundTrip(opened.channel, reader, on, clock)
  await letGo(opened.channel, reader, on, clock)
}

export const pipeClauses: Readonly<Record<string, (subject: PipeSubject) => Promise<void>>> = Object.fromEntries(
  LANES.map((on) => [
    `the ${on} lane opens, carries bytes whole and in order, still does after a quiet spell longer than any request's deadline, and once the near end lets go it hears what it sent and then ends`,
    lane(on),
  ]),
)

const RAN: Output = { exit: { kind: "code", code: 3 }, stdout: encoded("tend-contract out\n"), stderr: encoded("tend-contract err\n") }

const shown = (output: Output): string => JSON.stringify({ exit: output.exit, stdout: decoded(output.stdout), stderr: decoded(output.stderr) })

export const shellClauses: Readonly<Record<string, (subject: ShellSubject) => Promise<void>>> = {
  "a script comes back as its shell ran it: what it printed on each stream, whole and apart, and how it ended, a script that fails answered and never a fault": async ({ pipe, sh, clock }) => {
    const ran = await within(clock, pipe.run(sh, encoded(SCRIPT), null), `the script run on ${sh} was not answered`)
    if (ran.kind !== "ran") return fail(`the script run on ${sh} failed as ${JSON.stringify(ran)}, where a script that fails is answered`)
    if (shown(ran.output) !== shown(RAN)) fail(`the script run on ${sh} did not come back as its shell ran it: ${shown(ran.output)}`)
  },
}

const register = <S>(title: string, clauses: Readonly<Record<string, (subject: S) => Promise<void>>>, make: () => Promise<S>): void => {
  describe(title, () => {
    for (const [clause, check] of Object.entries(clauses)) {
      test(clause, async () => { await check(await make()) }, WAIT_MS * 2)
    }
  })
}

export const pipeContract = (adapter: string, make: () => Promise<PipeSubject>): void => {
  register(`${adapter} pipe`, pipeClauses, make)
}

export const shellContract = (adapter: string, make: () => Promise<ShellSubject>): void => {
  register(`${adapter} shell`, shellClauses, make)
}
