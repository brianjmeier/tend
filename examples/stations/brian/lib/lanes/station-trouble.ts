import { STATION_TROUBLE_TAG } from "../lead-ref"
import { isStuck, type Memory, type Outcome, type Session, type Stamp, type Trouble, type TroubleKind } from "./memory"

export type StationOfTrouble = { name: string; verb: string; place: string }

export type StuckSubject = { key: string; whole: string; label: string; title: string; inspect: { verb: string; input: string }; stopped: string; extra: readonly string[] }

type LeadMailIo = { lead: { mail: (body: string, requestId: string) => Promise<void> } }

const wordsOf = (kind: TroubleKind, station: StationOfTrouble): string => ({
  start: "its worker would not start",
  settle: "the station could not settle its worker's report",
  ack: "the station settled its worker's report but could not mark it read",
  halt: "the station could not stop its stalled worker",
  stop: "the station could not stop its worker when asked to",
  effect: `the station cannot tell whether what it ${station.verb} reached ${station.place}`,
  ledger: "the station could not record what landed",
  worker: "its worker gave up",
  report: "the station could not take its worker's report",
  station: "a step the station runs itself kept failing",
  pass: "a pass of the station hung",
} satisfies Record<TroubleKind, string>)[kind]

export const stationFailed = <D, L extends string, C extends string>(session: Session, stamp: Stamp, why: string): Outcome<D, L, C> =>
  ({ kind: "failed", session: { ...session, running: false }, stamp, why, error: { category: "station", message: why, retryable: false } })

export const stationTroubleOf = <L extends string>(memory: Pick<Memory<unknown, L>, "troubles">): Trouble<L> | undefined =>
  memory.troubles.find((trouble) => trouble.kind !== "worker" && isStuck(trouble))

export const retryingWriteOf = <L extends string>(memory: Pick<Memory<unknown, L>, "troubles">): Trouble<L> | undefined =>
  memory.troubles.find((trouble) => trouble.kind === "settle" && !isStuck(trouble))

export const stationTroubleHeadline = (why: string, isRouted: boolean, leadName: string): string =>
  `station trouble · ${why} · ${isRouted ? "with" : "telling"} the ${leadName}`

const hungPassMailOf = (station: StationOfTrouble, trouble: Trouble<string>): string => [
  `Station trouble on the ${station.name} station: ${wordsOf(trouble.kind, station)}.`,
  `What failed: ${trouble.why}.`,
  `The hung pass began at ${new Date(trouble.since).toISOString()}; the station's log says which step it waited on.`,
].join("\n")

const stuckMailOf = <L extends string>(station: StationOfTrouble, stuck: StuckSubject, sessions: Partial<Record<L, Session>>, trouble: Trouble<L>): string => {
  const lane = trouble.lane === null ? "" : `, ${trouble.lane} lane`
  const session = trouble.lane === null ? undefined : sessions[trouble.lane]?.id
  const transcript = `${stuck.inspect.verb} {${stuck.inspect.input}${trouble.lane === null ? "" : `, lane: "${trouble.lane}"`}}`
  return [
    `Station trouble on ${stuck.label} (${stuck.title}${lane}): ${wordsOf(trouble.kind, station)}.`,
    `What failed: ${trouble.why}`,
    trouble.retryable ? `It failed ${trouble.attempts} times since ${new Date(trouble.since).toISOString()}; the station keeps trying.` : `Retrying cannot fix it; the station stopped trying ${stuck.stopped}.`,
    `Its transcript: ${transcript}${session === undefined ? "" : ` (session ${session})`}.`,
    ...stuck.extra,
  ].join("\n")
}

/** Tells the lead a lane waits out a wall it cannot get past, rather than giving up: once per assignment, so a retry that meets the same wall stays quiet.
 *  shortcut: a second, separate outage on the same assignment is not mailed again; key it on the outage if that bites. */
export const wallToLead = (stuck: StuckSubject, lane: string, wall: string, why: string, assignmentId: string, io: LeadMailIo): Promise<void> =>
  io.lead.mail([
    `Station trouble on ${stuck.label} (${stuck.title}, ${lane} lane): ${wall}.`,
    `What failed: ${why}`,
    "It does not count against the work; a press starts it sooner.",
  ].join("\n"), `${STATION_TROUBLE_TAG}-${stuck.key}-wall-${lane}-${assignmentId}`)

export const stuckToLead = <S extends { memory: { sessions: Partial<Record<L, Session>> } }, L extends string>(station: StationOfTrouble, stuckOf: (subject: S) => StuckSubject) =>
  async (subject: S | null, trouble: Trouble<L>, io: LeadMailIo): Promise<void> => {
    if (subject === null) return io.lead.mail(hungPassMailOf(station, trouble), `${STATION_TROUBLE_TAG}-pass-${trouble.since}`)
    const stuck = stuckOf(subject)
    return io.lead.mail(stuckMailOf(station, stuck, subject.memory.sessions, trouble), `${STATION_TROUBLE_TAG}-${stuck.key}-${trouble.kind}-${trouble.lane ?? stuck.whole}-${trouble.since}`)
  }
