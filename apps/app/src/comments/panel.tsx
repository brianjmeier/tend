import { createContext, useState, type CSSProperties, type ReactNode } from "react"

import { commentPlace, type AskId, type CommentAbout, type TendyId, type Thread } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { cx, Icon } from "../kit/icons"
import { FOCUS_RING, iconButtonClass, pressClass } from "../kit/primitives"
import { Switch } from "../kit/switch"
import { Tip } from "../kit/tip"
import { heldIn, standsIn, type Draft } from "./book"
import { SendTrouble } from "./composer"
import { useCommenting } from "./context"
import type { Commented } from "./dots"
import { useNamedCard, type CardFacts } from "./naming"

export const PANEL_RESERVE_PX = 312

export const PANEL_WIDE_PX = 300

export const PANEL_FLOAT_PX = 360

export const BAR_TALL_PX = 44

export const panelReserveOf = (width: number): number => (width >= PANEL_RESERVE_PX * 2.5 ? PANEL_RESERVE_PX : 0)

const counted = (count: number, one: string): string => (count === 1 ? `1 ${one}` : `${count} ${one}s`)

export const toSendWords = (count: number): string => (count === 0 ? "Nothing to send" : `${counted(count, "comment")} to send`)

const sendWords = (count: number): string => (count === 0 ? "Send" : `Send ${count}`)

const repliesWord = (count: number): string => (count === 1 ? "1 reply" : `${count} replies`)

export const ResolvedShownContext = createContext(false)

export const NumbersContext = createContext<ReadonlyMap<string, number>>(new Map())

export const numbersOf = (drafts: readonly Draft[], threads: readonly Thread[]): ReadonlyMap<string, number> => new Map(rowsOf(drafts, threads, []).map((row) => [row.key, row.number]))

export type Held = { readonly back: ReadonlySet<string>; readonly hold: (draft: string, held: boolean) => void }

export const useHeldBack = (): Held => {
  const [back, setBack] = useState<ReadonlySet<string>>(new Set())
  return { back, hold: (draft, held) => setBack((was) => new Set(held ? [...was, draft] : [...was].filter((one) => one !== draft))) }
}

type State = "draft" | "sent" | "resolved"

type Row = { readonly key: string; readonly number: number; readonly state: State; readonly tendy: TendyId; readonly about: CommentAbout; readonly body: string; readonly replies: number; readonly open: (() => void) | null }

export const rowsOf = (drafts: readonly Draft[], threads: readonly Thread[], entries: readonly Commented[]): readonly Row[] => {
  const ordered = [...threads].sort((one, other) => Date.parse(one.at) - Date.parse(other.at))
  const sent = ordered.map((thread, at): Row => {
    const entry = entries.find((one) => one.threads.some((held) => held.id === thread.id))
    return { key: thread.id, number: at + 1, state: thread.resolved === null ? "sent" : "resolved", tendy: thread.tendy, about: thread.about, body: thread.body, replies: thread.replies.length, open: entry === undefined ? null : () => entry.open(thread.id) }
  })
  const kept = drafts.map((draft, at): Row => ({ key: draft.id, number: ordered.length + at + 1, state: "draft", tendy: draft.tendy, about: draft.about, body: draft.body, replies: 0, open: null }))
  return [...kept, ...sent]
}

const askLeftWords = (facts: CardFacts, ask: AskId): string => {
  const kept = facts.ask(ask)
  if (kept === null) return "On an ask that is no longer kept"
  return kept.waiting ? `On the ask "${kept.question}"` : `On the ask "${kept.question}", answered`
}

const leftWords = (facts: CardFacts, about: CommentAbout): string => {
  if (about.kind === "ask") return askLeftWords(facts, about.ask)
  if (about.kind === "region") return `On ${facts.region(about.region)}, taken off the board`
  if (about.kind === "page") return `On ${facts.page(about.page)}, no longer drawn`
  return `On ${about.name}`
}

const NUMBER_LOOK: Readonly<Record<State, string>> = {
  draft: "bg-paper text-accent ring-1 ring-accent",
  sent: "bg-accent text-accent-foreground",
  resolved: "bg-paper text-muted ring-1 ring-line",
}

export function NumberChip({ number, state }: { readonly number: number; readonly state: State }) {
  return (
    <span data-number="" aria-hidden="true" className={cx("flex size-5 flex-none items-center justify-center rounded-full rounded-bl-[2px] font-mono text-fact", NUMBER_LOOK[state])}>
      {state === "resolved" ? <Icon name="check" size={11} /> : number}
    </span>
  )
}

function RowShown({ row, data, held, pinOf, onOpen }: { readonly row: Row; readonly data: Data; readonly held: Held; readonly pinOf: (key: string) => HTMLElement | null; readonly onOpen: (open: () => void) => void }) {
  const { drafting, naming } = useCommenting()
  const namedCard = useNamedCard()
  const facts = namedCard(naming(row.tendy), row.tendy)
  const stands = standsIn(data, row)
  const place = stands ? commentPlace(row.about, facts) : leftWords(facts, row.about)
  const label = row.replies > 0 ? `${place} · ${repliesWord(row.replies)}` : place
  const parts = (
    <>
      <span className="mt-0.5">
        <NumberChip number={row.number} state={row.state} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span data-panel-place="" className="text-fact text-muted [overflow-wrap:anywhere]">{label}</span>
        <span data-panel-words="" className="text-ui text-ink [overflow-wrap:anywhere]">{row.body.split("\n")[0] ?? ""}</span>
      </span>
    </>
  )
  const open = row.open ?? (stands ? () => pinOf(row.key)?.click() : null)
  return (
    <li className="flex items-start gap-2 py-1">
      {row.state === "draft" ? <input type="checkbox" aria-label={`Send draft ${row.number}`} className={cx("m-0 mt-1 size-4 flex-none cursor-pointer accent-accent touch:size-6", FOCUS_RING)} checked={!held.back.has(row.key)} onChange={(event) => held.hold(row.key, !event.target.checked)} /> : null}
      {open === null ? (
        <div data-panel-comment={row.key} className="flex min-w-0 flex-1 items-start gap-2">
          {parts}
        </div>
      ) : (
        <button type="button" data-panel-comment={row.key} aria-label={`Open comment ${row.number}: ${label}`} className={cx("m-0 flex min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-press border-0 bg-transparent p-0 text-left hover:bg-hover touch:min-h-11", FOCUS_RING)} onClick={() => onOpen(open)}>
          {parts}
        </button>
      )}
      {row.state === "draft" ? (
        <Tip text={`Remove draft ${row.number}`}>
          <button type="button" aria-label={`Remove draft ${row.number}`} className={iconButtonClass(false, "size-6")} onClick={() => drafting.remove(row.key)}>
            <Icon name="x" size={12} />
          </button>
        </Tip>
      ) : null}
    </li>
  )
}

function Group({ title, count, children }: { readonly title: string; readonly count: number; readonly children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col">
      <h3 className="m-0 flex items-center gap-1.5 pt-2 pb-0.5 text-meta font-medium text-muted">
        {title}
        <span className="font-mono text-fact text-faint">{count}</span>
      </h3>
      <ol className="m-0 flex list-none flex-col p-0">{children}</ol>
    </section>
  )
}

const namesOf = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`)

export const goingOf = (drafts: readonly Draft[], held: Held, busy: ReadonlySet<string>): readonly Draft[] => drafts.filter((draft) => !held.back.has(draft.id) && !busy.has(draft.id))

const toWhom = (drafts: readonly Draft[], tendy: TendyId, whoOf: (tendy: TendyId) => string): string => namesOf([...new Set(drafts.length === 0 ? [tendy] : drafts.map((draft) => draft.tendy))].map(whoOf))

export type Layout = { readonly kind: "side" | "float" | "sheet"; readonly style: CSSProperties }

export function CommentPanel({ layout, data, tendy, drafts, threads, entries, held, showResolved, onShowResolved, pinOf, onOpen, onClose }: {
  readonly layout: Layout
  readonly data: Data
  readonly tendy: TendyId
  readonly drafts: readonly Draft[]
  readonly threads: readonly Thread[]
  readonly entries: readonly Commented[]
  readonly held: Held
  readonly showResolved: boolean
  readonly onShowResolved: (on: boolean) => void
  readonly pinOf: (key: string) => HTMLElement | null
  readonly onOpen: (open: () => void) => void
  readonly onClose: () => void
}) {
  const { drafting, whoOf } = useCommenting()
  const rows = rowsOf(drafts, threads, entries)
  const going = goingOf(drafts, held, heldIn(drafting.book))
  const backs = drafts.filter((draft) => held.back.has(draft.id)).length
  const sending = [...drafting.book.sends.values()].some((one) => one.kind === "going" && drafts.some((draft) => one.going.includes(draft.id)))
  const shown = (state: State) => rows.filter((row) => row.state === state)
  const listOf = (state: State) => shown(state).map((row) => <RowShown key={row.key} row={row} data={data} held={held} pinOf={pinOf} onOpen={onOpen} />)
  const resolved = shown("resolved").length
  const count = going.length === 0 && drafts.length > 0 ? "Every draft held back" : `${toSendWords(going.length)}${backs === 0 ? "" : ` · ${backs} held back`}`
  const tendies = [...new Set(drafts.map((draft) => draft.tendy))]
  return (
    <aside aria-label="Board comments" data-comment-panel={layout.kind} className={cx("pointer-events-auto flex flex-col overflow-hidden border border-line bg-paper text-ink shadow-card", layout.kind === "sheet" ? "absolute inset-x-0 bottom-0 max-h-[70%] rounded-t-card" : "absolute rounded-card")} style={layout.style}>
      <div className="flex flex-none items-center gap-2 px-3 py-2">
        <span className="flex-1 text-ui font-medium">Comments</span>
        <Switch label="Show resolved" on={showResolved} onFlip={onShowResolved} />
        <Tip text="Close comments">
          <button type="button" aria-label="Close comments" className={iconButtonClass(false, "size-6")} onClick={onClose}>
            <Icon name="x" size={14} />
          </button>
        </Tip>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
        {rows.length === 0 ? <p className="m-0 pb-2 text-ui text-muted">Press a card, or the words on a page, to leave a comment. Drafts stay yours until you send them.</p> : null}
        {shown("draft").length > 0 ? <Group title="Drafts" count={shown("draft").length}>{listOf("draft")}</Group> : null}
        {shown("sent").length > 0 ? <Group title="Sent" count={shown("sent").length}>{listOf("sent")}</Group> : null}
        {resolved > 0 && showResolved ? <Group title="Resolved" count={resolved}>{listOf("resolved")}</Group> : null}
        {resolved > 0 && !showResolved ? <p data-resolved-hidden={resolved} className="m-0 pt-2 text-fact text-muted">{`${resolved} resolved, hidden`}</p> : null}
      </div>
      <div className="flex flex-none flex-col gap-2 border-t border-line px-3 py-2">
        <span data-panel-to="" className="flex items-center gap-1.5 text-meta text-muted">
          <Icon name="send" size={12} />
          {`To ${toWhom(drafts, tendy, (one) => whoOf({ kind: "tendy", tendy: one }))}`}
        </span>
        <div className="flex items-center justify-between gap-2">
          <span className="text-fact text-muted">{count}</span>
          <button type="button" disabled={going.length === 0 || sending} className={pressClass("primary")} onClick={() => drafting.sendThese(going.map((draft) => draft.id))}>
            <Icon name="send" size={14} />
            {sending ? "Sending" : sendWords(going.length)}
          </button>
        </div>
        {tendies.map((one) => (
          <SendTrouble key={one} tendy={one} />
        ))}
      </div>
    </aside>
  )
}

export function CommentBar({ tendy, drafts, held, onList }: { readonly tendy: TendyId; readonly drafts: readonly Draft[]; readonly held: Held; readonly onList: () => void }) {
  const { drafting, whoOf } = useCommenting()
  const going = goingOf(drafts, held, heldIn(drafting.book))
  const sending = [...drafting.book.sends.values()].some((one) => one.kind === "going" && drafts.some((draft) => one.going.includes(draft.id)))
  const to = going.length === 0 ? "" : ` · to ${toWhom(going, tendy, (one) => whoOf({ kind: "tendy", tendy: one }))}`
  return (
    <div className="flex flex-col gap-1">
      {[...new Set(drafts.map((draft) => draft.tendy))].map((one) => (
        <SendTrouble key={one} tendy={one} />
      ))}
      <div data-comment-bar="" className="pointer-events-auto flex min-h-11 items-center gap-2 rounded-card border border-line bg-paper pr-1 pl-3 shadow-card">
        <button type="button" aria-label="Comment list" className={cx("m-0 flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-press border-0 bg-transparent p-0 text-left text-ui text-ink", FOCUS_RING)} onClick={onList}>
          <Icon name="list" size={14} />
          <span className="min-w-0 [overflow-wrap:anywhere]">{`${toSendWords(going.length)}${to}`}</span>
        </button>
        <button type="button" disabled={going.length === 0 || sending} className={pressClass("primary")} onClick={() => drafting.sendThese(going.map((draft) => draft.id))}>
          <Icon name="send" size={14} />
          {sending ? "Sending" : "Send"}
        </button>
      </div>
    </div>
  )
}
