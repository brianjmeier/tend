
import type { ReactNode } from "react"

import type { TendBoardSession } from "../../../protocol/src/client"
import { ageOf, Chip, EmptyState, Link, Plate, Press, Refusal, RegionIntake, Row, STATE_WORD, useControls, useDispatch, useRuntime, type InsideRow, type RegionStage, type RowProps } from "../../../kit/src/index"
import { useNow } from "./clock"
import { insideChildrenOf, primaryActionOf, sessionState } from "./sidebar-model"
import { listedSessions } from "../../../protocol/src/listed-sessions"

export type DefaultRegionDraw = {
  note?: string
  sections?: Array<{
    label?: string
    items?: Array<DefaultRegionItem>
  }>
}

export type DefaultRegionItem = {
  key?: string
  title: string
  chips?: string[]
  tone?: "neutral" | "active" | "warning" | "critical"
  href?: string
  action?: { label: string; name: string; input?: object }
  sessionId?: string
}

type ItemReading = {
  readonly key?: string
  readonly title: string
  readonly chips: readonly string[]
  readonly tone?: DefaultRegionItem["tone"]
  readonly href?: string
  readonly action?: { readonly label: string; readonly name: string; readonly input: object }
  readonly sessionId?: string
}

type DrawReading = {
  readonly note?: string
  readonly sections: ReadonlyArray<{ readonly label?: string; readonly items: readonly ItemReading[] }>
}

const TONES: ReadonlyArray<NonNullable<DefaultRegionItem["tone"]>> = ["neutral", "active", "warning", "critical"]

const readItem = (candidate: unknown): ItemReading | undefined => {
  if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) return undefined
  const item = candidate as Record<string, unknown>
  if (typeof item.title !== "string") return undefined
  const chips = Array.isArray(item.chips) ? item.chips.filter((chip): chip is string => typeof chip === "string") : []
  const tone = TONES.find((tone) => tone === item.tone)
  const action = item.action as Record<string, unknown> | null | undefined
  const readAction =
    typeof action === "object" && action !== null && typeof action.label === "string" && typeof action.name === "string"
      ? { label: action.label, name: action.name, input: typeof action.input === "object" && action.input !== null ? (action.input as object) : {} }
      : undefined
  return {
    ...(typeof item.key === "string" ? { key: item.key } : {}),
    title: item.title,
    chips,
    ...(tone === undefined ? {} : { tone }),
    ...(typeof item.href === "string" ? { href: item.href } : {}),
    ...(readAction === undefined ? {} : { action: readAction }),
    ...(typeof item.sessionId === "string" ? { sessionId: item.sessionId } : {}),
  }
}

export const readRegionDraw = (draw: unknown): DrawReading | null => {
  if (typeof draw !== "object" || draw === null || Array.isArray(draw)) return null
  const region = draw as Record<string, unknown>
  const note = typeof region.note === "string" ? region.note : undefined
  const sections = Array.isArray(region.sections)
    ? region.sections.flatMap((candidate) => {
        if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) return []
        const section = candidate as Record<string, unknown>
        const label = typeof section.label === "string" ? section.label : undefined
        const items = Array.isArray(section.items) ? section.items.flatMap((item) => readItem(item) ?? []) : []
        return [{ ...(label === undefined ? {} : { label }), items }]
      })
    : undefined
  if (note === undefined && sections === undefined) return null
  return { ...(note === undefined ? {} : { note }), sections: sections ?? [] }
}

const TONE_TEXT: Readonly<Record<NonNullable<DefaultRegionItem["tone"]>, string>> = {
  neutral: "text-ink",
  active: "text-green",
  warning: "text-amber",
  critical: "text-red",
}

const readSlot = (slot: unknown): { readonly title?: string; readonly chips: readonly string[] } => {
  if (typeof slot !== "object" || slot === null || Array.isArray(slot)) return { chips: [] }
  const record = slot as Record<string, unknown>
  return {
    ...(typeof record.title === "string" ? { title: record.title } : {}),
    chips: Array.isArray(record.chips) ? record.chips.filter((chip): chip is string => typeof chip === "string") : [],
  }
}

const rowOf = (session: TendBoardSession, now: number, stage: RegionStage | undefined): RowProps => {
  const openSession = stage?.openSession
  const state = sessionState(session)
  const agent = readSlot(session.card.agent)
  const station = readSlot(session.card.station)
  const hand = session.conversation?.statusLine ?? agent.title
  const chips = [...agent.chips, ...station.chips, ...(session.conversation?.model === undefined ? [] : [session.conversation.model])]
  return {
    ...(openSession === undefined ? {} : { onOpen: () => openSession(session.id, "replace"), onOpenBeside: () => openSession(session.id, "beside") }),
    ...(stage?.sessionMenu === undefined ? {} : { onMore: (event) => stage.sessionMenu!(session.id, { x: event.clientX, y: event.clientY }) }),
    ...(stage?.focusRow === undefined ? {} : { onFocus: () => stage.focusRow!(session.id), onBlur: () => stage.focusRow!(null) }),
    menuOpen: stage?.menuFor === session.id,
    name: session.displayName.length > 0 ? session.displayName : session.id,
    ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
    state,
    word: STATE_WORD[state],
    age: session.createdAt === undefined ? "" : ageOf(session.createdAt, now),
    ...(hand === undefined ? {} : { hand }),
    ...(chips.length === 0 ? {} : { chips }),
  }
}

function ObjectRow({ item }: { readonly item: ItemReading }) {
  const dispatch = useDispatch()
  const controls = useControls(dispatch ?? (() => Promise.reject(new Error("This station takes no actions here."))))
  const control = controls.state(item.key ?? item.title)
  return (
    <div className="flex h-[38px] items-center gap-3 rounded-press pl-[10px] pr-2 hover:bg-hover" data-item={item.key ?? item.title}>
      <span className={`min-w-0 flex-1 truncate text-row-title ${TONE_TEXT[item.tone ?? "neutral"]}`}>{item.title}</span>
      {item.chips.map((chip) => (
        <Chip key={chip}>{chip}</Chip>
      ))}
      {item.action === undefined || dispatch === undefined ? null : (
        <Press kind="quiet" size="sm" busy={control.busy === true} disabled={control.busy === true} onClick={() => controls.run(item.key ?? item.title, item.action!.name, item.action!.input)}>
          {item.action.label}
        </Press>
      )}
      <Refusal text={control.failure} />
      {item.href === undefined ? null : (
        <Link href={item.href}>Open</Link>
      )}
    </div>
  )
}

function DefaultStart() {
  const { station, dispatch, start } = useRuntime()
  const primary = primaryActionOf(station)
  if (start === undefined || dispatch === undefined || primary === undefined || primary.takesInput) return null
  return (
    <RegionIntake label={primary.title} submitLabel={primary.title} onSubmit={() => dispatch(primary.name, {})}>
      {null}
    </RegionIntake>
  )
}

export function DefaultStationView({ now: given }: { readonly now?: number }) {
  const ticking = useNow()
  const now = given ?? ticking
  const { station, stage } = useRuntime()
  const reading = readRegionDraw(station.draw ?? null)
  const startIntake = <DefaultStart />
  const listed = listedSessions(station.sessions)
  const rows = (sessions: readonly TendBoardSession[]): ReactNode => {
    const present = new Set(sessions.map((session) => session.id))
    const inside = new Map<string, readonly TendBoardSession[]>()
    for (const session of sessions) {
      const children = insideChildrenOf(station, session.id).filter((child) => present.has(child.id))
      if (children.length > 0) inside.set(session.id, children)
    }
    const folded = new Set([...inside.values()].flatMap((children) => children.map((child) => child.id)))
    const rendered = new Set<string>()
    const nestedRowOf = (session: TendBoardSession): InsideRow => {
      rendered.add(session.id)
      const children = (inside.get(session.id) ?? []).flatMap((child) => rendered.has(child.id) ? [] : [nestedRowOf(child)])
      return { ...rowOf(session, now, stage), id: session.id, ...(children.length === 0 ? {} : { inside: children }) }
    }
    return [...sessions.filter((session) => !folded.has(session.id)), ...sessions]
      .flatMap((session) => rendered.has(session.id) ? [] : [<Row key={session.id} {...nestedRowOf(session)} />])
  }
  if (reading === null) {
    return (
      <>
        {startIntake}
        {listed.length === 0 ? (
          <EmptyState icon="leaf">No sessions</EmptyState>
        ) : (
          <div className="px-2 pb-2 pt-1" data-default-view="">
            {rows(listed)}
          </div>
        )}
      </>
    )
  }
  const placed = new Set<string>()
  for (const section of reading.sections) for (const item of section.items) if (item.sessionId !== undefined) placed.add(item.sessionId)
  const loose = listed.filter((session) => !placed.has(session.id))
  const drewNothing = reading.sections.every((section) => section.items.length === 0)
  const bySession = new Map(station.sessions.map((session) => [session.id, session] as const))
  return (
    <div className="px-2 pb-2 pt-1" data-default-view="">
      {startIntake}
      {reading.note === undefined ? null : <p className="m-0 px-[10px] py-2 text-meta text-muted">{reading.note}</p>}
      {reading.sections.map((section, index) => (
        <div key={index} data-plate={section.label ?? index}>
          {section.label === undefined ? null : <Plate label={section.label} count={section.items.length} />}
          {section.items.map((item, itemIndex) => {
            const session = item.sessionId === undefined ? undefined : bySession.get(item.sessionId)
            const key = item.key ?? item.sessionId ?? `${index}-${itemIndex}`
            return session === undefined ? <ObjectRow key={key} item={item} /> : <Row key={key} {...rowOf(session, now, stage)} />
          })}
        </div>
      ))}
      {loose.length > 0 ? rows(loose) : drewNothing && reading.note === undefined ? <EmptyState icon="leaf">No sessions</EmptyState> : null}
    </div>
  )
}
