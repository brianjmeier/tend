import type { HeldSessionRecord, SessionRecord, StateDocument } from "./state-document"

export type Held = Readonly<HeldSessionRecord>

type Board = Pick<StateDocument, "stations" | "tendies">

const hasRole = (document: Board, stationId: string): boolean =>
  document.stations.some((station) => station.id === stationId)

export const tendiesIn = (document: Board): readonly Held[] => {
  const byRole = new Map<string, Held[]>()
  for (const held of document.tendies) {
    const role = byRole.get(held.stationId)
    if (role === undefined) byRole.set(held.stationId, [held])
    else role.push(held)
  }
  return document.stations.flatMap((station) => byRole.get(station.id) ?? [])
}

export const tendyIn = (document: Board, id: string): Held | undefined =>
  document.tendies.find((held) => held.session.id === id)

export const tendyOfRole = (document: Board, stationId: string, id: string): SessionRecord | undefined => {
  const held = tendyIn(document, id)
  return held?.stationId === stationId ? held.session : undefined
}

export const tendiesOfRole = (document: Board, stationId: string): readonly SessionRecord[] =>
  document.tendies.filter((held) => held.stationId === stationId).map((held) => held.session)

export const everyTendy = (document: Pick<StateDocument, "stations" | "tendies" | "archived">): readonly SessionRecord[] => [
  ...tendiesIn(document).map((held) => held.session),
  ...document.archived.map((entry) => entry.session),
]

const withTendies = <Document extends Board>(document: Document, tendies: HeldSessionRecord[]): Document =>
  tendies.length === document.tendies.length && tendies.every((held, index) => held === document.tendies[index])
    ? document
    : { ...document, tendies }

const heldAs = (held: HeldSessionRecord, session: SessionRecord): HeldSessionRecord =>
  session === held.session ? held : { ...held, session }

export const withTendy = <Document extends Board>(
  document: Document,
  id: string,
  change: (session: SessionRecord) => SessionRecord,
): Document => {
  const changing = tendyIn(document, id)
  if (changing === undefined) return document
  return withTendies(document, document.tendies.map((held) => (held === changing ? heldAs(held, change(held.session)) : held)))
}

export const withEachTendy = <Document extends Board>(
  document: Document,
  change: (session: SessionRecord, stationId: string) => SessionRecord,
): Document => withTendies(document, document.tendies.map((held) => heldAs(held, change(held.session, held.stationId))))

export const withTendyAdded = <Document extends Board>(
  document: Document,
  stationId: string,
  session: SessionRecord,
): Document => {
  if (!hasRole(document, stationId) || tendyIn(document, session.id) !== undefined) return document
  return { ...document, tendies: [...document.tendies, { stationId, session }] }
}

export const withParent = (session: SessionRecord, parentId: string | undefined): SessionRecord => {
  const { parentId: _parentId, ...rest } = session
  return parentId === undefined ? rest : { ...rest, parentId }
}

export const withoutTendy = <Document extends Board & Pick<StateDocument, "homeGarden">>(
  document: Document,
  id: string,
): Document => {
  const removed = tendyIn(document, id)
  if (removed === undefined) return document
  const home = document.homeGarden
  const remaining = withTendies(
    document,
    document.tendies
      .filter((held) => held !== removed)
      .map((held) => (held.session.parentId === id ? heldAs(held, withParent(held.session, removed.session.parentId)) : held)),
  )
  if (home.tendy.kind === "none" || home.tendy.id !== id) return remaining
  return { ...remaining, homeGarden: { ...home, tendy: { kind: "none" } } }
}

const isLastOfRole = (document: Board, held: Held): boolean =>
  tendiesOfRole(document, held.stationId).at(-1) === held.session

export const withRole = <Document extends Board>(
  document: Document,
  id: string,
  stationId: string,
  arriving: (session: SessionRecord) => SessionRecord,
): Document => {
  const moving = tendyIn(document, id)
  if (moving === undefined || !hasRole(document, stationId)) return document
  const arrived = arriving(moving.session)
  if (moving.stationId === stationId && isLastOfRole(document, moving)) {
    return withTendies(document, document.tendies.map((held) => (held === moving ? heldAs(held, arrived) : held)))
  }
  return { ...document, tendies: [...document.tendies.filter((held) => held !== moving), { stationId, session: arrived }] }
}

export const withRoleOfAll = <Document extends Board>(
  document: Document,
  from: string,
  to: string,
  arriving: (session: SessionRecord) => SessionRecord,
): Document => {
  const moving = tendiesOfRole(document, from)
  if (moving.length === 0 || !hasRole(document, to)) return document
  return {
    ...document,
    tendies: [
      ...document.tendies.filter((held) => held.stationId !== from),
      ...moving.map((session) => ({ stationId: to, session: arriving(session) })),
    ],
  }
}
