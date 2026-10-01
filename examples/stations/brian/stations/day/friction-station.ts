// friction-station.ts — DAY-06 as Day's station runs it: the rows drawn each draw, an agent's noted friction, the assistant's proposed retrospective, Brian's Take and Drop, his undo of a Take asking the Retrospective to stop the run, the Retrospective's answers heard and forgotten, an ask the daemon lost opened again, and the sessions of the friction runs whose staged changes wait on Brian's Allow. context.ts wires these in; the decisions are friction.ts's. Imports friction, friction-store, lib/*.

import { RETROSPECT, STOP_RETROSPECT, type FrictionEvidence, type FrictionRecord, type Retrospects } from "./lib/friction"
import type { RequestPass } from "./lib/request-pass"
import { dropRetrospective, frictionProseOf, frictionRowsOf, heardRetrospects, heardStops, noteFriction, proposeRetrospective, reopeningsOf, stopOpeningsOf, stopRetrospective, takeRetrospective, type FrictionBook, type NoteInput } from "./friction"
import { frictionStore } from "./friction-store"
import type { Raw } from "./needs-you"
import type { DrawnNeedStation, Hop } from "./presentation"
import type { Instant } from "./time"

export type FrictionWorld = {
  path: string
  ids: { day: string; retrospective: string }
  now: () => Instant
  newId: () => string
  /** What the Retrospective last published of its friction runs. */
  retrospects: () => Promise<Retrospects>
  stationOf: (id: string) => DrawnNeedStation
  /** A line in Day's Log. */
  log: (words: string) => Promise<void>
}

const inSeries = () => {
  let turn: Promise<unknown> = Promise.resolve()
  return <T>(run: () => Promise<T>): Promise<T> => {
    const next = turn.then(run, run)
    turn = next.catch(() => undefined)
    return next
  }
}

type Opener = { open: (input: { to: string; id: string; kind: string; input: unknown }) => Promise<unknown> }

export const dayFriction = (world: FrictionWorld) => {
  const store = frictionStore(world.path)
  const inTurn = inSeries()
  const changing = <T>(change: (book: FrictionBook) => { book: FrictionBook; result: T }): Promise<T> => inTurn(async () => {
    const changed = change(await store.read())
    await store.save(changed.book)
    return changed.result
  })
  const titleOf = (station: string): string => world.stationOf(station).title

  const rows = async (talkToDay: (compose: string) => Hop): Promise<Raw[]> =>
    frictionRowsOf({ book: await store.read(), retrospects: await world.retrospects(), stationOf: world.stationOf, talkToDay, retrospectiveId: world.ids.retrospective })

  /** An agent's noticed friction, kept and logged. */
  const note = async (input: NoteInput, by: string, facts: readonly FrictionEvidence[]): Promise<FrictionRecord> => {
    const record = await changing((book) => {
      const noted = noteFriction(book, input, { now: world.now(), by, facts, newId: world.newId, home: world.ids.day })
      return { book: noted.book, result: noted.record }
    })
    await world.log(`Friction noted · ${titleOf(record.station)} · ${record.flow} · ${record.what}`)
    return record
  }

  /** The assistant's judgment that a station's friction warrants a retrospective: a proposal Brian takes or drops. */
  const propose = async (input: { station: string; records: readonly string[]; why: string }, by: string): Promise<string> => {
    const id = await changing((book) => {
      const proposed = proposeRetrospective(book, input, { now: world.now(), by, newId: world.newId })
      return { book: proposed.book, result: proposed.id }
    })
    await world.log(`Day proposed a retrospective on ${titleOf(input.station)}`)
    return id
  }

  /** Brian's Take: saved as asked first, so a request that fails to open is opened again on the next tick. Answers the station's title, for the act his undo walks back. */
  const take = async (requests: Opener, id: string): Promise<{ asked: string; title: string }> => {
    const opening = await changing((book) => {
      const taken = takeRetrospective(book, id, world.now(), titleOf)
      return { book: taken.book, result: taken.opening }
    })
    await requests.open({ to: world.ids.retrospective, ...opening })
    await world.log(`Asked the Retrospective about ${opening.input.title}'s friction`)
    return { asked: opening.id, title: opening.input.title }
  }

  /** Brian's confirmed undo of a Take (2026-10-01): saved as stopping first; the run asked to stop once it is known — now, or on the tick that hears it. */
  const stop = async (requests: Opener, id: string): Promise<void> => {
    const stopping = await changing((book) => {
      const stopped = stopRetrospective(book, id)
      const stations = stopped.book === book ? [] : book.proposals.filter((proposal) => proposal.id === id).map((proposal) => proposal.station)
      return { book: stopped.book, result: { opening: stopped.opening, stations } }
    })
    if (stopping.opening !== null) await requests.open({ to: world.ids.retrospective, ...stopping.opening })
    for (const station of stopping.stations) await world.log(`Asked the Retrospective to stop its run on ${titleOf(station)}`)
  }

  const drop = async (id: string): Promise<{ dropped: string }> => {
    const station = await changing((book) => ({ book: dropRetrospective(book, id), result: book.proposals.find((proposal) => proposal.id === id)!.station }))
    await world.log(`Retrospective on ${titleOf(station)} dropped`)
    return { dropped: id }
  }

  /** One tick: the Retrospective's answers to the Takes and their stops read in, logged and forgotten; an ask the daemon no longer holds, or a stop due, opened. */
  const tick = async (pass: RequestPass): Promise<void> => {
    const toRetrospective = pass.ctx.asked.filter((request) => request.to === world.ids.retrospective)
    const asked = toRetrospective.filter((request) => request.kind === RETROSPECT)
    const stops = toRetrospective.filter((request) => request.kind === STOP_RETROSPECT)
    const heard = await changing((book) => {
      const read = heardRetrospects(book, new Map(asked.map((request) => [request.id, request.outcome])), titleOf)
      const stopped = heardStops(read.book, new Map(stops.map((request) => [request.id, request.outcome])), titleOf)
      return { book: stopped.book, result: { book: stopped.book, heard: [...read.heard, ...stopped.heard], lines: [...read.lines, ...stopped.lines] } }
    })
    for (const words of heard.lines) await world.log(words)
    for (const id of heard.heard) await pass.tend.requests.forget({ id })
    const held = new Set(toRetrospective.map((request) => request.id))
    for (const opening of reopeningsOf(heard.book, held, titleOf)) await pass.tend.requests.open({ to: world.ids.retrospective, ...opening })
    for (const opening of stopOpeningsOf(heard.book, held)) await pass.tend.requests.open({ to: world.ids.retrospective, ...opening })
  }

  const prose = async (): Promise<string[]> => frictionProseOf(await store.read())

  /** The worker sessions of the friction runs the Retrospective holds: a change one of them stages waits on Brian's Allow under the station it changes. */
  const runSessions = async (): Promise<ReadonlySet<string>> => new Set((await world.retrospects()).runs.map((run) => run.session))

  return { rows, note, propose, take, stop, drop, tick, prose, runSessions }
}
