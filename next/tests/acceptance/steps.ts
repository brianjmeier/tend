import { RoleId, type Answer, type GardenId, type Hand, type Json, type SessionId, type TranscriptRow } from "../../packages/protocol/src/index"
import type { Tendy } from "../../packages/view/src/index"
import type { Daemon, Daemons } from "./harness"

export const PERSON: Hand = { kind: "person" }

export const asTendy = (session: SessionId): Hand => ({ kind: "session", session })

export const role = (name: string): RoleId => RoleId.spelled(name)

const STEP_MS = 100
const STEPS = 600
const FLUSHES = 50

const flushed = async (): Promise<void> => {
  for (let flush = 0; flush < FLUSHES; flush += 1) await Promise.resolve()
}

export const eventually = async <T>(daemons: Daemons, read: () => Promise<T>, holds: (value: T) => boolean): Promise<T> => {
  let value = await read()
  for (let step = 0; step < STEPS && !holds(value); step += 1) {
    await flushed()
    daemons.clock().advance(STEP_MS)
    value = await read()
  }
  return value
}

export const gardenOn = async (daemon: Daemon, name: string, roles: readonly string[], machine: string | null): Promise<GardenId> => {
  const garden = { name, goal: `Keep ${name} working.`, endCondition: null, roles: roles.map(role), handOffs: {} }
  if (machine === null) await daemon.call("gardens.create", garden, PERSON)
  else await daemon.call("gardens.createOn", { machine, new: garden }, PERSON)
  const found = (await daemon.call("gardens.list", {}, PERSON)).find((each) => each.name === name)
  if (found === undefined) throw new Error(`gardens.list does not hold the garden ${name} just made`)
  return found.id
}

export const spawn = async (daemon: Daemon, garden: GardenId, roleName: string, brief: string, as: Hand): Promise<SessionId> => {
  const answer = await daemon.call("sessions.spawn", { role: role(roleName), garden, brief }, as)
  if (answer.kind === "refused") throw new Error(`sessions.spawn ${roleName}: ${answer.refusal.why}`)
  return answer.session
}

export const transcript = (daemon: Daemon, session: SessionId): Promise<readonly TranscriptRow[]> => daemon.call("sessions.transcript", { session }, PERSON)

export const agentSaid = (rows: readonly TranscriptRow[], words: string): boolean => rows.some((row) => row.kind === "agent" && row.words.includes(words))

export const mailFrom = (rows: readonly TranscriptRow[], from: SessionId, words: string): boolean =>
  rows.some((row) => row.kind === "mail" && row.from.kind === "session" && row.from.session === from && row.words.includes(words))

export const callAs = (daemon: Daemon, session: SessionId, tool: string, input: Json): Promise<Answer> => daemon.call("tools.call", { tool, input }, asTendy(session))

export const doneWith = (answer: Answer, field: string): Json | undefined => (answer.kind === "done" ? answer.done[field] : undefined)

export const tendyOf = async (daemon: Daemon, session: SessionId): Promise<Tendy | null> =>
  (await daemon.data()).tendies.find((tendy) => tendy.session === session) ?? null
