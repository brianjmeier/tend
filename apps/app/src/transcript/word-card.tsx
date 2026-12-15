import { useEffect, useRef, useState, type ReactNode } from "react"

import { WORD_BODY_LIMIT, type FoundWord, type RowTone, type TendyId, type WordButton, type WordCard, type WordOpened } from "../../../../packages/protocol/src/index"
import type { Ask } from "../descriptions/acts"
import { GlyphPress } from "../kit/glyph-press"
import { cx, Icon } from "../kit/icons"
import { PressMenu } from "../kit/menu"
import { FOCUS_RING, labelledPress } from "../kit/primitives"
import { NO_TENDY_REFS } from "./tendy-refs"
import { useWords, WordsContext } from "./words-context"
import { OutsideLink } from "./outside-link"

export type WordAccess = { readonly garden: TendyId | null; readonly ask: Ask }
type Props = {
  readonly access: WordAccess | undefined
  readonly found: FoundWord
  readonly draw: (card: string) => ReactNode
  readonly onRefresh?: () => void
}

const STATUS: Record<RowTone, string> = {
  plain: "bg-control text-muted",
  ok: "bg-green-wash text-green",
  warn: "bg-amber-wash text-amber",
  waits: "bg-accent-wash text-accent-text",
}

function Actions({ actions, choose }: { readonly actions: readonly WordButton[]; readonly choose: (action: WordButton) => void }) {
  const [first, ...rest] = actions
  if (!first) return null
  const direct = rest.length > 1 ? [first] : actions
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      {direct.map(action => (
        <button key={action.id} type="button" className={labelledPress("quiet")} onClick={() => choose(action)}>
          <Icon name={action.prompt ? "comment" : "swap"} size={14} />
          {action.label}
        </button>
      ))}
      {rest.length > 1 && (
        <PressMenu
          kind="quiet" label="More actions" menuLabel="More actions" word="More actions" glyph={<Icon name="chevron_d" size={14} />} width={226}
          items={rest.map(action => ({ kind: "glyph", label: action.label, icon: action.prompt ? "comment" : "arrow_ur", onSelect: () => choose(action) }))}
        />
      )}
    </div>
  )
}

function Details({ detail, draw }: { readonly detail: WordCard; readonly draw: Props["draw"] }) {
  return (
    <div className="min-w-0 space-y-2 px-4 pb-3 [overflow-wrap:anywhere]">
      <h3 className="m-0 text-[17px] font-semibold leading-snug text-ink">{detail.title}</h3>
      {detail.subtitle && <div className="text-meta text-muted">{detail.subtitle}</div>}
      {detail.card && <div className="min-w-0 pt-1">{draw(detail.card)}</div>}
    </div>
  )
}

function ConnectedPanel({ found, draw, ask, garden, onRefresh }: Props & { readonly ask: Ask; readonly garden: TendyId }) {
  const words = useWords()
  const { copy, notice } = words
  const [read, setRead] = useState<WordOpened | null>(null)
  const [version, reread] = useState(0)
  const [selected, select] = useState<WordButton | null>(null)
  const [body, write] = useState("")
  const [sending, send] = useState(false)
  const [result, show] = useState<{ error: boolean; words: string } | null>(null)
  const busy = useRef(false)
  const refreshed = useRef(onRefresh)
  refreshed.current = onRefresh
  const said = found.said
  useEffect(() => {
    let active = true
    const receive = (next: WordOpened) => {
      if (!active) return
      setRead(next)
      if (next.kind === "card" || next.kind === "plain") refreshed.current?.()
    }
    ask({ kind: "openWord", garden, said }).then(receive, () => receive({ kind: "failed", why: "The card could not be loaded." }))
    return () => { active = false }
  }, [ask, garden, said, version])

  const refresh = () => {
    setRead(null)
    reread(n => n + 1)
  }
  const choose = (action: WordButton | null) => {
    show(null)
    select(action)
    write("")
  }
  const submit = async () => {
    if (!selected || busy.current) return
    const text = selected.prompt === null ? null : body.trim()
    if (text === "") return
    busy.current = true
    send(true)
    show(null)
    try {
      const outcome = await ask({ kind: "pressWord", garden, said, id: selected.id, body: text })
      if (outcome.kind === "refused") return show({ error: true, words: outcome.words })
      choose(null)
      show({ error: false, words: outcome.kind === "waits" ? outcome.waitsFor : text === null ? "Updated" : "Comment posted" })
      refresh()
    } catch {
      show({ error: true, words: "No confirmation arrived. Refresh before trying again." })
    } finally {
      busy.current = false
      send(false)
    }
  }
  const detail = read?.kind === "card" ? read.detail : null
  return (
    <div data-word-card="" className="min-w-0 text-left text-ui text-ink">
      <div className="flex min-w-0 items-center gap-2 py-2 pl-4 pr-2">
        <span className="min-w-0 flex-1 font-mono text-meta text-muted [overflow-wrap:anywhere]">{detail?.reference ?? said}</span>
        {detail && <span className={cx("max-w-[44%] rounded-chip px-2 py-0.5 text-meta font-medium [overflow-wrap:anywhere]", STATUS[detail.status.tone])}>{detail.status.words}</span>}
        <GlyphPress glyph="retry" words="Refresh" look="square" disabled={!read || !!selected} current={false} keys={null} onPress={() => { show(null); refresh() }} />
      </div>
      {!read && <div className="px-4 pb-4 text-meta text-muted" role="status">Loading…</div>}
      {read?.kind === "original" && <div className="px-4 pb-4">{draw(found.card)}</div>}
      {read?.kind === "plain" && <div role="status" className="px-4 pb-4 text-muted">No matching item was found.</div>}
      {read?.kind === "failed" && <div role="alert" className="px-4 pb-4 text-meta text-red [overflow-wrap:anywhere]">{read.why}</div>}
      {detail && <>
        <WordsContext.Provider value={{ ...words, tendies: NO_TENDY_REFS }}>
          <Details detail={detail} draw={draw} />
        </WordsContext.Provider>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-paper px-3 py-2.5">
          {selected ? (
            <div className="flex w-full min-w-0 flex-col gap-2">
              <p className="m-0 font-medium [overflow-wrap:anywhere]">{selected.confirm}</p>
              {selected.prompt !== null &&
                <textarea autoFocus rows={3} disabled={sending} aria-label={selected.prompt} maxLength={WORD_BODY_LIMIT} placeholder={selected.prompt} className={cx("min-w-0 resize-y rounded-press border border-line bg-surface p-2 text-ui text-ink", FOCUS_RING)} value={body} onChange={event => write(event.currentTarget.value)} />}
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" disabled={sending} onClick={() => choose(null)} className={labelledPress("ghost")}><Icon name="x" size={14} />Cancel</button>
                <button type="button" disabled={sending || (selected.prompt !== null && body.trim() === "")} onClick={() => void submit()} className={labelledPress("primary")}>
                  <Icon name={selected.prompt ? "send" : "check"} size={14} />
                  {sending ? "Sending…" : selected.prompt ? "Post comment" : selected.label}
                </button>
              </div>
            </div>
          ) : <Actions actions={detail.actions} choose={choose} />}
          <div className="ml-auto flex min-w-0 items-center gap-1">
            <GlyphPress glyph="copy" words="Copy link" look="square" current={false} keys={null} disabled={false} onPress={() => {
              void copy(detail.url).then(() => notice({ words: "Link copied", tone: "info" }), () => notice({ words: "Could not copy the link", tone: "error" }))
            }} />
            <OutsideLink href={detail.url} className={cx("inline-flex min-h-8 items-center gap-1 rounded-press px-1 text-meta font-medium text-accent-text hover:underline touch:min-h-11", FOCUS_RING)}>
              Open in {detail.provider}<Icon name="external" size={13} />
            </OutsideLink>
          </div>
        </div>
      </>}
      {result && <div role={result.error ? "alert" : "status"} className={cx("px-4 py-2 text-meta [overflow-wrap:anywhere]", result.error ? "text-red" : "text-green")}>{result.words}</div>}
    </div>
  )
}

export function WordPanel(props: Props) {
  const access = props.access
  if (!access?.garden) return <div className="p-3">{props.draw(props.found.card)}</div>
  return <ConnectedPanel key={JSON.stringify([access.garden, props.found.said])} {...props} garden={access.garden} ask={access.ask} />
}
