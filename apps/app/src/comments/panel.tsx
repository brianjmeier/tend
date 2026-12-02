import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"

import { commentPlace, onWords, spotWords, type AskId, type CommentAbout, type TendyId, type Thread } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { cx, Icon } from "../kit/icons"
import { FOCUS_RING, iconButtonClass, Press, pressClass } from "../kit/primitives"
import { Switch } from "../kit/switch"
import { Tip } from "../kit/tip"
import { heldIn, standsIn, type Draft } from "./book"
import { SendTrouble } from "./composer"
import { isAboutTendy, isWaiting, procedureWords, waitsWords } from "../../../../packages/view/src/waiting"
import { Loader } from "../kit/loader"
import { usePresses } from "../descriptions/presses"
import { useScroll } from "../transcript/scroll"
import { focusKept, useCommenting } from "./context"
import type { BoardComments, Commented } from "./context"
import { useNamedCard, type CardFacts } from "./naming"
import { NumberChip, rowsOf, type Row, type State } from "./numbered"
import { ThreadShown } from "./thread"

export const PANEL_RESERVE_PX = 312

export const PANEL_WIDE_PX = 300

export const PANEL_FLOAT_PX = 360

export const BAR_TALL_PX = 44

export const panelReserveOf = (width: number): number => (width >= PANEL_RESERVE_PX * 2.5 ? PANEL_RESERVE_PX : 0)

const counted = (count: number, one: string): string => (count === 1 ? `1 ${one}` : `${count} ${one}s`)

export const toSendWords = (count: number): string => (count === 0 ? "Nothing to send" : `${counted(count, "comment")} to send`)

const sendWords = (count: number): string => (count === 0 ? "Send" : `Send ${count}`)

const repliesWord = (count: number): string => (count === 1 ? "1 reply" : `${count} replies`)

export type Held = { readonly back: ReadonlySet<string>; readonly hold: (draft: string, held: boolean) => void }

export const useHeldBack = (): Held => {
  const [back, setBack] = useState<ReadonlySet<string>>(new Set())
  return { back, hold: (draft, held) => setBack((was) => new Set(held ? [...was, draft] : [...was].filter((one) => one !== draft))) }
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

const newWords = (count: number): string => (count === 1 ? "1 new reply" : `${count} new replies`)

function Fresh({ thread, board }: { readonly thread: Thread | null; readonly board: BoardComments }) {
  const { whoOf } = useCommenting()
  const count = thread === null ? 0 : board.fresh(thread)
  const last = thread?.replies.at(-1)
  if (count === 0 || last === undefined) return null
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <span data-panel-unread="" className="flex items-center gap-1 text-fact font-medium text-waits-text">
        <span aria-hidden="true" className="size-2 rounded-full bg-waits" />
        {newWords(count)}
      </span>
      <span data-panel-reply="" className="text-meta text-muted">{`${whoOf(last.from)} replied`}</span>
    </span>
  )
}

const ROW_PRESS = cx("m-0 flex min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-press border-0 bg-transparent p-0 text-left hover:bg-hover touch:min-h-11", FOCUS_RING)

const firstLine = (body: string): string => body.split("\n")[0] ?? ""

const EMPTY_WORDS = "A comment needs words: write some, or remove the draft."

const ON_BOARD_WORDS = "This draft is open beside its pin on the board: save or close it there first."

const isCommit = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => event.key === "Enter" && (event.metaKey || event.ctrlKey)

function DraftField({ number, body, onSave, onClose }: { readonly number: number; readonly body: string; readonly onSave: (words: string) => void; readonly onClose: () => void }) {
  const [words, setWords] = useState(body)
  const [empty, setEmpty] = useState(false)
  const typed = useRef({ words: body, left: false })
  typed.current.words = words
  useEffect(
    () => () => {
      const last = typed.current
      if (!last.left && last.words.trim() !== "" && last.words !== body) onSave(last.words)
    },
    [],
  )
  const leave = (then: () => void): void => {
    typed.current.left = true
    then()
  }
  const save = (): void => {
    if (words.trim() === "") return setEmpty(true)
    leave(() => onSave(words))
  }
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1.5">
      <textarea
        ref={focusKept}
        aria-label={`Draft ${number}`}
        rows={2}
        value={words}
        className={cx("w-full resize-y rounded-press border border-input-line bg-paper px-2 py-1 text-ui text-ink touch:min-h-11", FOCUS_RING)}
        onChange={(event) => {
          setWords(event.target.value)
          setEmpty(false)
        }}
        onKeyDown={(event) => {
          if (isCommit(event)) {
            event.preventDefault()
            save()
          }
          if (event.key !== "Escape") return
          event.preventDefault()
          event.stopPropagation()
          leave(onClose)
        }}
      />
      <span className="flex flex-wrap items-center gap-1">
        <Press kind="primary" icon="check" onClick={save}>
          Save
        </Press>
        <Press kind="quiet" icon="x" onClick={() => leave(onClose)}>
          Cancel
        </Press>
      </span>
      {empty ? (
        <span role="alert" className="text-meta text-red">
          {EMPTY_WORDS}
        </span>
      ) : null}
    </span>
  )
}

function DraftRow({ row, data, held, board }: { readonly row: Row; readonly data: Data; readonly held: Held; readonly board: BoardComments }) {
  const { drafting, naming } = useCommenting()
  const namedCard = useNamedCard()
  const facts = namedCard(naming(row.tendy), row.tendy)
  const place = standsIn(data, row) ? commentPlace(row.about, facts) : leftWords(facts, row.about)
  const taken = board.inPanel === row.key
  const elsewhere = board.onBoard.has(row.key)
  const editing = taken && !elsewhere
  const edit = (): void => board.hold(row.key)
  return (
    <li data-panel-row={row.key} className="flex flex-col gap-1 py-1">
      <div data-panel-comment={row.key} className="flex items-start gap-2">
        <label data-panel-tick="" className="flex flex-none cursor-pointer justify-center pt-1 touch:size-11 touch:items-center touch:pt-0">
          <input type="checkbox" aria-label={`Send draft ${row.number}`} className={cx("m-0 size-4 cursor-pointer accent-accent touch:size-6", FOCUS_RING)} checked={!held.back.has(row.key)} onChange={(event) => held.hold(row.key, !event.target.checked)} />
        </label>
        <span className="mt-0.5">
          <NumberChip number={row.number} state={row.state} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span data-panel-place="" className="text-fact text-muted [overflow-wrap:anywhere]">{place}</span>
          {editing ? (
            <DraftField key={row.body} number={row.number} body={row.body} onSave={(words) => {
              drafting.reword(row.key, words)
              board.hold(null)
            }} onClose={() => board.hold(null)} />
          ) : (
            <button type="button" data-panel-words="" aria-label={`Edit the words of draft ${row.number}: ${row.body}`} className={cx("m-0 cursor-text rounded-press border-0 bg-transparent p-0 text-left text-ui whitespace-pre-wrap text-ink hover:bg-hover [overflow-wrap:anywhere] touch:min-h-11", FOCUS_RING)} onClick={edit}>
              {row.body}
            </button>
          )}
        </span>
        {editing ? null : (
          <span className="flex flex-none items-center">
            <Tip text={`Edit draft ${row.number}`}>
              <button type="button" aria-label={`Edit draft ${row.number}`} className={iconButtonClass(false, "size-6")} onClick={edit}>
                <Icon name="pencil" size={12} />
              </button>
            </Tip>
            <Tip text={`Remove draft ${row.number}`}>
              <button type="button" aria-label={`Remove draft ${row.number}`} className={iconButtonClass(false, "size-6")} onClick={() => drafting.remove(row.key)}>
                <Icon name="x" size={12} />
              </button>
            </Tip>
          </span>
        )}
      </div>
      {taken && elsewhere ? (
        <p role="status" className="m-0 pl-7 text-meta text-muted">
          {ON_BOARD_WORDS}
        </p>
      ) : null}
    </li>
  )
}

function ThreadRow({ row, thread, place, board, open, onOpen }: { readonly row: Row; readonly thread: Thread; readonly place: string; readonly board: BoardComments; readonly open: boolean; readonly onOpen: (open: boolean) => void }) {
  const saw = board.saw
  const read = thread.replies.length
  useEffect(() => {
    if (open) saw([thread])
  }, [open, read, saw])
  const label = row.replies > 0 && (open || board.fresh(thread) === 0) ? `${place} · ${repliesWord(row.replies)}` : place
  return (
    <li data-panel-row={row.key} className="flex flex-col gap-1 py-1">
      <button type="button" data-panel-comment={row.key} aria-expanded={open} aria-label={`${open ? "Close" : "Open"} comment ${row.number}: ${label}`} className={ROW_PRESS} onClick={() => onOpen(!open)}>
        <span className="mt-0.5">
          <NumberChip number={row.number} state={row.state} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span data-panel-place="" className="text-fact text-muted [overflow-wrap:anywhere]">{label}</span>
          {open ? null : <span data-panel-words="" className="text-ui text-ink [overflow-wrap:anywhere]">{firstLine(row.body)}</span>}
          {open ? null : <Fresh thread={thread} board={board} />}
        </span>
        <span aria-hidden="true" className="mt-0.5 flex-none text-faint">
          <Icon name={open ? "chevron_d" : "chevron_r"} size={14} />
        </span>
      </button>
      {open ? <ThreadShown thread={thread} named={place} headed={false} changed={null} /> : null}
    </li>
  )
}

const goneWords = (facts: CardFacts, about: CommentAbout): string => {
  if (about.kind === "ask") return askLeftWords(facts, about.ask)
  if (about.kind === "region") return `On ${facts.region(about.region)}`
  if (about.kind === "part") return `On ${about.name}`
  const worded = about.on.kind === "element" || (about.on.kind === "spot" && about.on.words !== "")
  return worded ? `On ${onWords(about.on)}` : `On ${facts.page(about.page)}`
}

function PlacedRow({ row, thread, board, gone, onOpen }: { readonly row: Row; readonly thread: Thread; readonly board: BoardComments; readonly gone: boolean; readonly onOpen: (key: string | null) => void }) {
  const { naming } = useCommenting()
  const namedCard = useNamedCard()
  const facts = namedCard(naming(row.tendy), row.tendy)
  const place = gone ? goneWords(facts, row.about) : commentPlace(row.about, facts)
  return <ThreadRow row={row} thread={thread} place={place} board={board} open={board.inPanel === row.key} onOpen={(open) => onOpen(open ? row.key : null)} />
}

type Clearing = { readonly kind: "idle" } | { readonly kind: "going" } | { readonly kind: "refused"; readonly why: string }

function ClearResolved({ tendies }: { readonly tendies: readonly TendyId[] }) {
  const { ask } = usePresses()
  const commenting = useCommenting()
  const [clearing, setClearing] = useState<Clearing>({ kind: "idle" })
  const clear = (): void => {
    setClearing({ kind: "going" })
    void Promise.all(tendies.map((tendy) => ask({ kind: "clearComments", tendy }))).then((answers) => {
      const refused = answers.flatMap((answer) => (answer.kind === "refused" ? [answer.why] : []))[0]
      setClearing(refused === undefined ? { kind: "idle" } : { kind: "refused", why: refused })
    })
  }
  const waits = tendies.flatMap((tendy) => commenting.waiting.filter((call) => isWaiting(call) && call.procedure === "comments.clear" && isAboutTendy(call, tendy)).map((call) => ({ call, to: commenting.whoOf({ kind: "tendy", tendy }) })))
  const going = clearing.kind === "going"
  return (
    <>
      <button type="button" aria-busy={going || undefined} disabled={going} className={cx(pressClass("ghost"), "ml-auto")} onClick={clear}>
        {going ? <Loader /> : <Icon name="trash" size={14} />}
        Clear resolved
      </button>
      <span className="flex w-full flex-col gap-1">
        {waits.map(({ call, to }) => (
          <span key={call.id} role="status" className="flex items-center gap-[6px] text-meta font-normal text-muted">
            <span className="text-faint">
              <Icon name="clock" size={14} />
            </span>
            {`${waitsWords(procedureWords(call.procedure, to), call.machine)}.`}
          </span>
        ))}
        {clearing.kind === "refused" ? (
          <span className="flex flex-wrap items-center gap-2 font-normal">
            <span role="alert" className="min-w-0 text-meta text-red">
              {clearing.why}
            </span>
            <Press kind="quiet" icon="retry" onClick={clear}>
              Try again
            </Press>
          </span>
        ) : null}
      </span>
    </>
  )
}

function Group({ title, count, head, children }: { readonly title: string; readonly count: number; readonly head: ReactNode; readonly children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col">
      <div className="flex flex-wrap items-center gap-x-1.5 pt-2 pb-0.5 text-meta font-medium text-muted">
        <h3 className="m-0 flex items-center gap-1.5 text-meta font-medium">
          {title}
          <span className="font-mono text-fact text-faint">{count}</span>
        </h3>
        {head}
      </div>
      <ol className="m-0 flex list-none flex-col p-0">{children}</ol>
    </section>
  )
}

const namesOf = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`)

export const goingOf = (drafts: readonly Draft[], held: Held, busy: ReadonlySet<string>): readonly Draft[] => drafts.filter((draft) => !held.back.has(draft.id) && !busy.has(draft.id))

const toWhom = (drafts: readonly Draft[], tendy: TendyId, whoOf: (tendy: TendyId) => string): string => namesOf([...new Set(drafts.length === 0 ? [tendy] : drafts.map((draft) => draft.tendy))].map(whoOf))

export type Layout = { readonly kind: "side" | "float" | "sheet"; readonly style: CSSProperties }

export function CommentPanel({ layout, board, data, tendy, drafts, threads, entries, held, showResolved, onShowResolved, onBring, onClose }: {
  readonly layout: Layout
  readonly board: BoardComments
  readonly data: Data
  readonly tendy: TendyId
  readonly drafts: readonly Draft[]
  readonly threads: readonly Thread[]
  readonly entries: readonly Commented[]
  readonly held: Held
  readonly showResolved: boolean
  readonly onShowResolved: (on: boolean) => void
  readonly onBring: (key: string) => void
  readonly onClose: () => void
}) {
  const { drafting, whoOf } = useCommenting()
  const scroll = useScroll()
  const [list, setList] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    if (list === null) return
    return scroll.resized(list, () => {
      const focused = list.ownerDocument.activeElement
      if (focused instanceof HTMLElement && list.contains(focused)) focused.scrollIntoView?.({ block: "nearest" })
    })
  }, [list, scroll])
  const rows = rowsOf(drafts, threads, entries)
  const going = goingOf(drafts, held, heldIn(drafting.book))
  const backs = drafts.filter((draft) => held.back.has(draft.id)).length
  const sending = [...drafting.book.sends.values()].some((one) => one.kind === "going" && drafts.some((draft) => one.going.includes(draft.id)))
  const stands = (row: Row): boolean => row.state === "draft" || standsIn(data, row)
  const shown = (state: State) => rows.filter((row) => row.state === state && stands(row))
  const opened = (key: string | null): void => {
    board.hold(key)
    if (key !== null) onBring(key)
  }
  const threadRow = (row: Row, gone: boolean) => {
    const thread = threads.find((one) => one.id === row.key)
    return thread === undefined ? null : <PlacedRow key={row.key} row={row} thread={thread} board={board} gone={gone} onOpen={opened} />
  }
  const listOf = (state: State) => shown(state).map((row) => (row.state === "draft" ? <DraftRow key={row.key} row={row} data={data} held={held} board={board} /> : threadRow(row, false)))
  const resolved = rows.filter((row) => row.state === "resolved").length
  const gone = rows.flatMap((row) => {
    const thread = threads.find((one) => one.id === row.key)
    return thread === undefined || stands(row) || (row.state === "resolved" && !showResolved) ? [] : [{ row, thread }]
  })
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
      <div ref={setList} className="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
        {rows.length === 0 ? <p className="m-0 pb-2 text-ui text-muted">Press a card, or the words on a page, to leave a comment. Drafts stay yours until you send them.</p> : null}
        {shown("draft").length > 0 ? <Group title="Drafts" count={shown("draft").length} head={null}>{listOf("draft")}</Group> : null}
        {shown("sent").length > 0 ? <Group title="Sent" count={shown("sent").length} head={null}>{listOf("sent")}</Group> : null}
        {shown("resolved").length > 0 && showResolved ? <Group title="Resolved" count={shown("resolved").length} head={<ClearResolved tendies={[...new Set(shown("resolved").map((row) => row.tendy))]} />}>{listOf("resolved")}</Group> : null}
        {gone.length > 0 ? (
          <Group title="No longer on the board" count={gone.length} head={null}>
            {gone.map(({ row }) => threadRow(row, true))}
          </Group>
        ) : null}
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

const barWords = (going: number, to: string, fresh: number): string => {
  if (fresh === 0) return `${toSendWords(going)}${to}`
  return going === 0 ? newWords(fresh) : `${toSendWords(going)}${to} · ${newWords(fresh)}`
}

export function CommentBar({ tendy, drafts, held, fresh, onList }: { readonly tendy: TendyId; readonly drafts: readonly Draft[]; readonly held: Held; readonly fresh: number; readonly onList: () => void }) {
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
          {fresh > 0 ? <span aria-hidden="true" className="size-2 flex-none rounded-full bg-waits" /> : null}
          <span className="min-w-0 [overflow-wrap:anywhere]">{barWords(going.length, to, fresh)}</span>
        </button>
        {drafts.length === 0 && fresh > 0 ? null : (
          <button type="button" disabled={going.length === 0 || sending} className={pressClass("primary")} onClick={() => drafting.sendThese(going.map((draft) => draft.id))}>
            <Icon name="send" size={14} />
            {sending ? "Sending" : "Send"}
          </button>
        )}
      </div>
    </div>
  )
}
