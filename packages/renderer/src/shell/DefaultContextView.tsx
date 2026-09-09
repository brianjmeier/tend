/**
 * The interior a context gets when it ships no view of its own — and
 * exactly what a custom view replaces (§8). On the kit (slice 6; the old
 * `tend-ui.tsx` default view left with `styles.css`): a draw in the pinned
 * `DefaultRegionDraw` shape renders as plates of rows — a session's row
 * where an item stands for one, an object row otherwise; any other draw
 * renders the sessions as rows. Sessions the draw did not place render
 * below the plates regardless, so nothing on the board is ever hidden by a
 * stale or partial draw. Ledger 258: not a drawn screen — the Workers
 * page's vocabulary, until a designer draws the view-less context.
 */

import type { ReactNode } from "react"

import type { TendBoardSession } from "../../../protocol/src/client"
import { ageOf, Chip, EmptyState, ExternalLink, Plate, Press, Refusal, Row, STATE_WORD, useControls, useDispatch, useRuntime } from "../../../kit/src/index"
import { useNow } from "./clock"
import { sessionState } from "./sidebar-model"

/** The pinned shape a view-less context may draw (§9). */
export type DefaultRegionDraw = {
  /** one quiet line above everything */
  note?: string
  sections?: Array<{
    /** printed as the plate's label */
    label?: string
    items?: Array<DefaultRegionItem>
  }>
}

export type DefaultRegionItem = {
  /** the author's own id for this object — a stable React key, and the
   *  join to a session row */
  key?: string
  /** one line */
  title: string
  /** quiet facts */
  chips?: string[]
  tone?: "neutral" | "active" | "warning" | "critical"
  /** a link out of Tend */
  href?: string
  /** a CTA dispatching one of this context's actions */
  action?: { label: string; name: string; input?: object }
  /** a session standing for this item: its live row renders here instead
   *  of an object row */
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

/** The draw read in the pinned shape, or null when it is some other shape. */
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

/** A card slot as the wire carries it (§9): the context's or the agent's
 *  own title and chips; anything else is a shape this row does not read. */
const readSlot = (slot: unknown): { readonly title?: string; readonly chips: readonly string[] } => {
  if (typeof slot !== "object" || slot === null || Array.isArray(slot)) return { chips: [] }
  const record = slot as Record<string, unknown>
  return {
    ...(typeof record.title === "string" ? { title: record.title } : {}),
    chips: Array.isArray(record.chips) ? record.chips.filter((chip): chip is string => typeof chip === "string") : [],
  }
}

function SessionRow({ session, now }: { readonly session: TendBoardSession; readonly now: number }) {
  const { stage } = useRuntime()
  const state = sessionState(session)
  const agent = readSlot(session.card.agent)
  const context = readSlot(session.card.context)
  /* The agent's own line wears the hand: its status line, else what it
     drew on its slot; the chips are both slots' and the model. */
  const hand = session.conversation?.statusLine ?? agent.title
  const chips = [...agent.chips, ...context.chips, ...(session.conversation?.model === undefined ? [] : [session.conversation.model])]
  return (
    <Row
      {...(stage?.openSession === undefined ? {} : { onOpen: () => stage.openSession!(session.id, "replace"), onOpenBeside: () => stage.openSession!(session.id, "beside") })}
      {...(stage?.sessionMenu === undefined ? {} : { onMore: (event) => stage.sessionMenu!(session.id, { x: event.clientX, y: event.clientY }) })}
      menuOpen={stage?.menuFor === session.id}
      name={session.displayName.length > 0 ? session.displayName : session.id}
      state={state}
      word={STATE_WORD[state]}
      age={session.createdAt === undefined ? "" : ageOf(session.createdAt, now)}
      {...(hand === undefined ? {} : { hand })}
      {...(chips.length === 0 ? {} : { chips })}
    />
  )
}

function ObjectRow({ item }: { readonly item: ItemReading }) {
  const dispatch = useDispatch()
  /* The press waits on its dispatch and prints the refusal (codex #6). */
  const controls = useControls(dispatch ?? (() => Promise.reject(new Error("This context takes no actions here."))))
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
        <ExternalLink href={item.href}>Open</ExternalLink>
      )}
    </div>
  )
}

export function DefaultContextView({ now: given }: { readonly now?: number }) {
  /* The rows' ages tick with the shell's clock (ledger 210 #11); a caller
     may still pin the stamp. */
  const ticking = useNow()
  const now = given ?? ticking
  const { context } = useRuntime()
  const reading = readRegionDraw(context.draw ?? null)
  const rows = (sessions: readonly TendBoardSession[]): ReactNode =>
    sessions.map((session) => <SessionRow key={session.id} session={session} now={now} />)
  if (reading === null) {
    return context.sessions.length === 0 ? (
      <EmptyState icon="leaf">No sessions</EmptyState>
    ) : (
      <div className="px-2 pb-2 pt-1" data-default-view="">
        {rows(context.sessions)}
      </div>
    )
  }
  const placed = new Set<string>()
  for (const section of reading.sections) for (const item of section.items) if (item.sessionId !== undefined) placed.add(item.sessionId)
  const loose = context.sessions.filter((session) => !placed.has(session.id))
  const drewNothing = reading.sections.every((section) => section.items.length === 0)
  const bySession = new Map(context.sessions.map((session) => [session.id, session] as const))
  return (
    <div className="px-2 pb-2 pt-1" data-default-view="">
      {reading.note === undefined ? null : <p className="m-0 px-[10px] py-2 text-meta text-muted">{reading.note}</p>}
      {reading.sections.map((section, index) => (
        <div key={section.label ?? index} data-plate={section.label ?? index}>
          {section.label === undefined ? null : <Plate label={section.label} count={section.items.length} />}
          {section.items.map((item, itemIndex) => {
            const session = item.sessionId === undefined ? undefined : bySession.get(item.sessionId)
            const key = item.key ?? item.sessionId ?? `${index}-${itemIndex}`
            return session === undefined ? <ObjectRow key={key} item={item} /> : <SessionRow key={key} session={session} now={now} />
          })}
        </div>
      ))}
      {loose.length > 0 ? rows(loose) : drewNothing && reading.note === undefined ? <EmptyState icon="leaf">No sessions</EmptyState> : null}
    </div>
  )
}
