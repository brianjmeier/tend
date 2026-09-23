/**
 * Comments on the board, drawn: the pins, the composer, the batch panel.
 *
 * A pin stands on the sheet for every comment the board holds — a draft
 * (the person's own, unsent), a sent one (the thread is open), a resolved
 * one (behind the panel's filter) — at the point it was made, on the
 * shape or the element it is about, at any zoom and under any tool; its
 * number is the comment's place on the board. The composer opens BESIDE
 * its pin (never over what it is about; a bottom sheet on the phone): a
 * new draft's words, a draft's rewrite, or a sent comment's thread with
 * the agent's replies under it, a field to answer in it, and Resolve /
 * Reopen / Delete. The panel lists the batch — the drafts, each ticked to
 * go, with Send to one session (the ids it shows, so a draft finished on
 * another device is never sent unseen, and a message too big is sent in
 * parts) — then the sent ones, the resolved ones when asked. A pin says
 * in its name what it is: draft, sent with its replies, resolved, on an
 * element the page has since changed, on a shape removed; under a finger
 * each pin takes a 44px hit zone, and over a shape too small to share the
 * room it draws as a dot.
 *
 * Words are never lost: as a composer goes — a press outside it, another
 * pin or element picked, the tool put down, the sheet leaving — a new
 * comment's words go out as a draft and a draft's rewrite as its rewrite
 * (unless Add or Save sent them already), and a thread's unsent answer is
 * handed back to the canvas to be remembered until the thread is opened
 * again. A thread never grows past the sheet: the composer is bounded by
 * the room it is given and its replies scroll inside it.
 *
 * Presentational: every verb is the canvas's (it holds the address and the
 * client), every place is computed by board-comment-layout.ts, and the
 * comments themselves come off the snapshot — drafts included, so a draft
 * started on the iPad is on the desk. Nothing here is stored on the
 * device. Tokens throughout; no colour of its own.
 */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"

import type { BoardComment, BoardCommentState } from "../../../boards/src/board-comments"
import { Icon } from "../../../kit/src/icons"
import { FOCUS_RING, IconButton, Press } from "../../../kit/src/primitives"
import { useDismiss } from "../../../kit/src/use-dismiss"
import { Switch } from "../../../kit/src/view"
import { ageWord, authorWord, PIN_PX, placeBeside } from "./board-comment-layout"

export type CommentNames = { session: (id: string) => string; context: (id: string) => string }

/** A pin as the canvas placed it, in the sheet's own pixels. */
export type PinView = {
  id: string
  /** The comment's place on the board, 1-based. */
  number: number
  left: number
  top: number
  state: BoardCommentState
  replies: number
  label: string
  removed: boolean
  /** The selector now finds another element than the one commented on. */
  stale?: boolean
  /** The comment being written: where it will land, not yet a comment. */
  provisional?: boolean
  /** The shape under it is smaller than two pins on screen: the pin draws
   *  as a dot, so the shape can still be read and pressed. */
  small?: boolean
}

/** A dot's diameter: a pin over a shape too small to share the room. */
export const PIN_SMALL_PX = 12

const pinName = (pin: PinView): string => {
  const facts = [
    pin.state === "draft" ? "draft" : pin.state,
    ...(pin.replies > 0 ? [`${pin.replies} repl${pin.replies === 1 ? "y" : "ies"}`] : []),
    ...(pin.stale === true ? ["element changed"] : []),
    ...(pin.removed ? ["shape removed"] : []),
  ]
  return `${pin.provisional === true ? "New comment" : `Comment ${pin.number}`} (${facts.join(" · ")}): ${pin.label}`
}

const pinTitle = (pin: PinView): string =>
  pin.removed ? `${pin.label} — the shape was removed` : pin.stale === true ? `${pin.label} — the page's element has changed since` : pin.label

const PIN_LOOK: Readonly<Record<BoardCommentState, string>> = {
  draft: "border border-dashed border-accent bg-surface text-accent-text",
  sent: "border border-solid border-accent bg-accent text-accent-foreground",
  resolved: "border border-solid border-line-strong bg-surface text-muted",
}

/* ——— the pins ——— */

/** The room the panel takes at the sheet's right while it stands: the
 *  drawing narrows by this much rather than being covered — on a sheet
 *  wide enough to give it (two and a half panels' worth, so the drawing
 *  keeps at least its own width and a half). A narrower sheet — the
 *  iPad's beside its chat, the phone — keeps its drawing whole: the
 *  batch rides a bar above the strip and the list opens as a sheet. */
export const PANEL_RESERVE_PX = 312
export const panelReserveOf = (sheetWidth: number): number => (sheetWidth >= PANEL_RESERVE_PX * 2.5 ? PANEL_RESERVE_PX : 0)

export function CommentPins({ pins, open, reserve = 0, touch = false, onOpen }: {
  readonly pins: readonly PinView[]
  /** The comment whose composer stands open — its pin is pressed. */
  readonly open?: string
  /** Room kept at the right (the panel's): pins never draw under it. */
  readonly reserve?: number
  /** A finger's sheet: every pin takes a 44px hit zone around what it draws. */
  readonly touch?: boolean
  readonly onOpen: (id: string) => void
}) {
  if (pins.length === 0) return null
  /* The hit zone: a 44px square behind a 24px pin, a 44px square behind a
     12px dot — invisible, the pin's own. */
  const zone = touch ? "before:absolute before:left-1/2 before:top-1/2 before:size-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-['']" : ""
  return (
    <div data-comment-pins="" className="pointer-events-none absolute inset-y-0 left-0 z-[3] overflow-hidden" style={{ right: reserve }}>
      {pins.map((pin) => {
        const px = pin.small === true ? PIN_SMALL_PX : PIN_PX
        const look = `${PIN_LOOK[pin.state]} ${open === pin.id ? "ring-2 ring-accent ring-offset-1 ring-offset-surface" : ""}`
        const shape = pin.small === true ? "rounded-full" : "rounded-full rounded-bl-[3px]"
        const place = { left: pin.left, top: pin.top - px, width: px, height: px }
        if (pin.provisional === true) {
          return (
            <span key={pin.id} role="img" data-comment-pin={pin.id} data-state={pin.state} data-provisional="" aria-label={pinName(pin)} title={pin.label}
              className={`absolute flex items-center justify-center p-0 font-mono text-fact shadow-card ${shape} ${look}`} style={place}>
              {pin.small === true ? null : pin.number}
            </span>
          )
        }
        return (
          <button
            key={pin.id}
            type="button"
            data-comment-pin={pin.id}
            data-state={pin.state}
            {...(pin.stale === true ? { "data-stale": "" } : {})}
            {...(pin.small === true ? { "data-small": "" } : {})}
            aria-label={pinName(pin)}
            aria-pressed={open === pin.id}
            title={pinTitle(pin)}
            className={`pointer-events-auto absolute flex cursor-pointer items-center justify-center p-0 font-mono text-fact shadow-card ${shape} ${look} ${zone} ${FOCUS_RING}`}
            style={place}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onOpen(pin.id)}
          >
            {pin.small === true ? null : pin.state === "resolved" ? <Icon name="check" size={12} stroke={2.2} /> : pin.number}
            {pin.replies > 0 && pin.small !== true ? (
              <span data-replies={pin.replies} aria-hidden="true" className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-green px-1 font-mono text-fact leading-none text-accent-foreground ring-2 ring-surface">{pin.replies}</span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}

/* ——— the composer ——— */

/** Beside its anchor on the sheet, or the phone's bottom sheet. */
export type ComposerPlace =
  | {
      readonly kind: "beside"
      readonly anchor: { readonly left: number; readonly top: number }
      readonly room: { readonly width: number; readonly height: number }
      /** What the comment is about, on the sheet — never laid over. */
      readonly avoid?: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }
    }
  | { readonly kind: "sheet" }

const COMPOSER_GUESS = { width: 304, height: 200 }
/** The composer keeps this much from the sheet's edges … */
const COMPOSER_MARGIN_PX = 8
/** … is never bounded below this, whatever the room … */
const COMPOSER_MIN_PX = 120
/** … and never grows past this beside its pin: a long thread scrolls
 *  inside it, so there is always room beside what it is about (a composer
 *  as tall as the sheet could only ever be laid over it). */
export const COMPOSER_MAX_PX = 440

const Number_ = ({ number, state }: { readonly number: number; readonly state: BoardCommentState }) => (
  <span aria-hidden="true" className={`flex size-5 shrink-0 items-center justify-center rounded-full rounded-bl-[2px] font-mono text-fact ${PIN_LOOK[state]}`}>
    {state === "resolved" ? <Icon name="check" size={11} stroke={2.2} /> : number}
  </span>
)

export function CommentComposer({ place, number, label, detail, comment, names, now = Date.now(), busy = false, error, unsent, onUnsent, onAdd, onRewrite, onReply, onDelete, onResolve, onClose }: {
  readonly place: ComposerPlace
  /** The comment's number on the board; a new one's is the next. */
  readonly number: number
  /** What it is about: the element's words, or the shape's. */
  readonly label: string
  /** The finer name: the selector, or the shape's id and kind. */
  readonly detail: string
  /** Absent: a new draft is being written. */
  readonly comment?: BoardComment
  readonly names: CommentNames
  readonly now?: number
  readonly busy?: boolean
  /** The daemon's sentence, when it refused. */
  readonly error?: string
  /** A thread's answer written earlier and not sent: back in the field. */
  readonly unsent?: string
  /** The thread's answer as it is written (and "" once sent), for the
   *  canvas to remember across the composer's comings and goings. */
  readonly onUnsent?: (words: string) => void
  readonly onAdd: (body: string) => void
  readonly onRewrite: (body: string) => void
  /** The person's answer in a sent comment's thread; `landed` once the
   *  daemon took it, so the field empties only then. */
  readonly onReply: (body: string, landed: () => void) => void
  readonly onDelete: () => void
  readonly onResolve: (resolved: boolean) => void
  readonly onClose: () => void
}) {
  const root = useRef<HTMLElement | null>(null)
  const editor = useRef<HTMLTextAreaElement | null>(null)
  const [body, setBody] = useState(comment?.state === "draft" ? comment.body : comment?.state === "sent" ? unsent ?? "" : "")
  const [size, setSize] = useState(COMPOSER_GUESS)
  const editing = comment === undefined || comment.state === "draft"
  /* An open thread is answered here; a resolved one is reopened first. */
  const answering = comment?.state === "sent"
  /* The words handed out by Add or Save: never handed out twice. A
     refusal hands them back, so they go out again rather than nowhere. */
  const handedOut = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (error !== undefined) handedOut.current = undefined
  }, [error])
  /* Whether the field holds this hand's own typing: a draft's words are
     only ever handed out once they were touched here, and until they are,
     a rewrite from another hand (the same draft on the iPad) takes the
     field — never the other way round. */
  const touched = useRef(false)
  const latest = useRef({ words: "", busy, comment, onAdd, onRewrite })
  latest.current = { words: body.trim(), busy, comment, onAdd, onRewrite }
  const remoteBody = comment?.state === "draft" ? comment.body : undefined
  useEffect(() => {
    if (remoteBody === undefined) return
    if (!touched.current) setBody(remoteBody)
    /* This hand's Save landed: the field is the draft's again. */
    else if (remoteBody === latest.current.words) touched.current = false
  }, [remoteBody])
  /* As the composer goes, whatever was written and not yet handed out
     goes out: a new comment's words as a draft, a draft's rewrite as its
     rewrite — never lost to the press that closed it. Not while a verb is
     in flight: its words land on their own. And never a draft's words
     this hand did not write: a field left untouched hands nothing back. */
  useEffect(
    () => () => {
      const held = latest.current
      if (held.busy || held.words.length === 0 || held.words === handedOut.current) return
      if (held.comment === undefined) held.onAdd(held.words)
      else if (held.comment.state === "draft" && touched.current && held.words !== held.comment.body) held.onRewrite(held.words)
    },
    [],
  )
  const write = (value: string) => {
    touched.current = true
    setBody(value)
    if (answering) onUnsent?.(value)
  }
  useEffect(() => {
    if (editing) editor.current?.focus()
  }, [editing, comment?.id])
  /* The composer's own size places it: measured after every render, and
     again whenever it grows under the hand (a thread landing, a font
     arriving), so it is never placed by a size it no longer has. */
  const measure = () => {
    const rect = root.current?.getBoundingClientRect()
    if (rect === undefined || rect.width === 0 || rect.height === 0) return
    setSize((held) => (rect.width !== held.width || rect.height !== held.height ? { width: rect.width, height: rect.height } : held))
  }
  useLayoutEffect(measure)
  useEffect(() => {
    if (typeof ResizeObserver === "undefined" || root.current === null) return
    const observer = new ResizeObserver(measure)
    observer.observe(root.current)
    return () => observer.disconnect()
  }, [])
  /* A press outside the composer closes it — a pin is not outside, it
     opens its own — and so does Esc. */
  useDismiss(
    true,
    (target) => target instanceof Node && ((root.current?.contains(target) ?? false) || (target instanceof Element && target.closest("[data-comment-pin]") !== null)),
    onClose,
  )
  const words = body.trim()
  const commit = () => {
    if (words.length === 0 || busy) return
    if (answering) {
      onReply(words, () => write(""))
    } else if (comment === undefined) {
      handedOut.current = words
      onAdd(words)
    } else if (touched.current && words !== comment.body) {
      handedOut.current = words
      onRewrite(words)
    } else onClose()
  }
  const state: BoardCommentState = comment?.state ?? "draft"
  const at = place.kind === "beside" ? placeBeside(place.anchor, size, place.room, place.avoid) : undefined
  const box = place.kind === "beside"
    ? "absolute z-[7] min-h-0 w-[304px] max-w-[calc(100%-16px)] rounded-pane"
    : "fixed inset-x-0 bottom-0 z-[calc(var(--z-menu)+1)] max-h-[calc(100dvh-56px)] rounded-t-[16px] pb-[calc(12px+env(safe-area-inset-bottom))]"
  /* Beside its pin the composer is bounded by the room, less the margin
     at either edge: a long thread scrolls inside it, its Reply field and
     buttons always on the sheet. */
  const bound = place.kind === "beside" ? { ...at, maxHeight: Math.max(COMPOSER_MIN_PX, Math.min(COMPOSER_MAX_PX, place.room.height - 2 * COMPOSER_MARGIN_PX)) } : undefined
  const meta: ReactNode = comment === undefined || comment.state === "draft"
    ? <span className="text-fact text-muted">Draft · not sent</span>
    : <span className="text-fact text-muted">
        sent to {comment.to === undefined ? "?" : names.session(comment.to)} · {comment.sentAt === undefined ? "" : ageWord(comment.sentAt, now)}
        {comment.state === "resolved" && comment.resolvedBy !== undefined ? ` · resolved by ${authorWord(comment.resolvedBy, names)}${comment.resolvedAt === undefined ? "" : ` ${ageWord(comment.resolvedAt, now)}`}` : ""}
      </span>
  return (
    <>
      {place.kind === "sheet" ? <div data-scrim="" aria-hidden="true" className="fixed inset-0 z-[var(--z-menu)] bg-scrim" /> : null}
      <section
        ref={root}
        role="dialog"
        aria-label={comment === undefined ? "New comment" : `Comment ${number}`}
        data-comment-composer={comment?.id ?? "new"}
        className={`${box} flex flex-col overflow-hidden bg-surface text-ink shadow-pop`}
        style={bound}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === "Escape") onClose()
        }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {place.kind === "sheet" ? <span aria-hidden="true" className="mx-auto mb-1 mt-[6px] block h-1 w-9 rounded-[2px] bg-line-strong" /> : null}
        <div className="flex shrink-0 items-center gap-2 px-3 pt-2">
          <Number_ number={number} state={state} />
          <span title={detail} className="min-w-0 flex-1 truncate text-meta text-muted">{label}</span>
          <IconButton name="x" label="Close comment" size={14} box={24} onClick={onClose} />
        </div>
        {editing ? (
          <textarea
            ref={editor}
            aria-label="Comment"
            placeholder="Leave a comment…"
            value={body}
            disabled={busy}
            maxLength={4000}
            rows={3}
            onChange={(event) => write(event.target.value)}
            className={`m-0 box-border block min-h-[84px] w-full resize-none border-0 bg-transparent px-3 py-2 font-sans text-ui leading-relaxed text-ink outline-none placeholder:text-muted ${FOCUS_RING}`}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault()
                commit()
              }
            }}
          />
        ) : (
          <div data-thread="" className="min-h-0 flex-auto overflow-y-auto px-3 py-2">
            <p className="m-0 whitespace-pre-wrap break-words text-ui leading-relaxed">{comment.body}</p>
            {(comment.replies ?? []).length > 0 ? (
              <ol aria-label="Replies" className="m-0 mt-2 flex list-none flex-col gap-2 border-x-0 border-b-0 border-t border-solid border-line p-0 pt-2">
                {(comment.replies ?? []).map((reply, index) => (
                  <li key={index} data-reply="" className="flex flex-col gap-0.5">
                    <span className="text-fact text-muted"><span className="font-medium text-ink">{authorWord(reply.author, names)}</span> · {ageWord(reply.at, now)}</span>
                    <p className="m-0 whitespace-pre-wrap break-words text-ui leading-relaxed">{reply.body}</p>
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        )}
        {answering ? (
          <textarea
            aria-label="Reply"
            placeholder="Reply…"
            value={body}
            disabled={busy}
            maxLength={4000}
            rows={2}
            onChange={(event) => write(event.target.value)}
            className={`m-0 box-border block min-h-[56px] w-full shrink-0 resize-none border-x-0 border-b-0 border-t border-solid border-line bg-transparent px-3 py-2 font-sans text-ui leading-relaxed text-ink outline-none placeholder:text-muted ${FOCUS_RING}`}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault()
                commit()
              }
            }}
          />
        ) : null}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-x-0 border-b-0 border-t border-solid border-line px-3 py-2">
          {meta}
          <span className="ml-auto flex items-center gap-1">
            {comment === undefined ? (
              <Press size="sm" kind="primary" icon="plus" disabled={words.length === 0 || busy} busy={busy} onClick={commit} title="⌘↩">Add</Press>
            ) : comment.state === "draft" ? (
              <>
                <IconButton name="trash" label="Delete draft" size={14} box={24} tone="faint" disabled={busy} onClick={onDelete} />
                <Press size="sm" kind="primary" disabled={words.length === 0 || busy} busy={busy} onClick={commit} title="⌘↩">Save</Press>
              </>
            ) : (
              <>
                <IconButton name="trash" label="Delete comment" size={14} box={24} tone="faint" disabled={busy} onClick={onDelete} />
                {comment.state === "resolved"
                  ? <Press size="sm" kind="quiet" disabled={busy} busy={busy} onClick={() => onResolve(false)}>Reopen</Press>
                  : <>
                      <Press size="sm" kind="quiet" icon="check" disabled={busy} busy={busy} onClick={() => onResolve(true)}>Resolve</Press>
                      <Press size="sm" kind="primary" icon="send" disabled={words.length === 0 || busy} busy={busy} onClick={commit} title="⌘↩">Reply</Press>
                    </>}
              </>
            )}
          </span>
        </div>
        {error === undefined ? null : <p role="alert" className="m-0 px-3 pb-2 text-meta text-red">{error}</p>}
      </section>
    </>
  )
}

/* ——— the batch panel ——— */

const EMPTY_SET: ReadonlySet<string> = new Set()

export type PanelRow = { readonly comment: BoardComment; readonly number: number; readonly label: string }

/** Who the batch goes to: fixed (a session's own board goes to its
 *  session) or chosen among the sessions that may draw on the board. */
export type Recipient = {
  readonly to?: string
  readonly options: readonly { readonly id: string; readonly name: string }[]
  readonly onChoose?: (id: string) => void
}

/** One comment in the panel. A component of the module, not of the
 *  panel's render: React keeps the row's elements — and the keyboard's
 *  focus on them — across every re-render (a reply landing, a tick of
 *  presence, the row's own checkbox). */
const PanelRowView = ({ row, held, sending, onExclude, onOpen, onDelete }: {
  readonly row: PanelRow
  readonly held: boolean
  readonly sending: boolean
  readonly onExclude?: (id: string, held: boolean) => void
  readonly onOpen: (id: string) => void
  readonly onDelete: (id: string) => void
}) => (
  <li className="group flex items-start gap-2 py-1">
    {row.comment.state === "draft" ? (
      <input
        type="checkbox"
        aria-label={`Send draft ${row.number}`}
        className={`m-0 mt-1 size-4 shrink-0 cursor-pointer accent-accent ${FOCUS_RING}`}
        checked={!held}
        disabled={sending}
        onChange={(event) => onExclude?.(row.comment.id, !event.target.checked)}
      />
    ) : null}
    <button
      type="button"
      data-panel-comment={row.comment.id}
      aria-label={`Open comment ${row.number}: ${row.label}`}
      className={`m-0 flex min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-chip border-0 bg-transparent p-0 text-left hover:bg-hover ${FOCUS_RING}`}
      onClick={() => onOpen(row.comment.id)}
    >
      <span className="mt-0.5"><Number_ number={row.number} state={row.comment.state} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-fact text-muted">
          {row.label}
          {row.comment.state !== "draft" && (row.comment.replies?.length ?? 0) > 0 ? ` · ${row.comment.replies!.length} repl${row.comment.replies!.length === 1 ? "y" : "ies"}` : ""}
        </span>
        <span className="block truncate text-ui leading-relaxed text-ink">{row.comment.body}</span>
      </span>
    </button>
    {row.comment.state === "draft" ? (
      <IconButton name="x" label={`Remove draft ${row.number}`} size={12} box={24} tone="faint" disabled={sending} onClick={() => onDelete(row.comment.id)} />
    ) : null}
  </li>
)

const PanelGroup = ({ title, count, children }: { readonly title: string; readonly count: number; readonly children: ReactNode }) => (
  <section aria-label={title} className="flex flex-col">
    <h3 className="m-0 flex items-center gap-1.5 pb-0.5 pt-2 text-eyebrow uppercase text-muted">{title}<span className="font-mono text-fact text-faint">{count}</span></h3>
    {children}
  </section>
)

/** The list's width on a sheet too narrow for the side panel's band. */
export const PANEL_FLOAT_PX = 360

export function CommentPanel({ layout, bottom = 0, rows, showResolved, onShowResolved, recipient, names, sending = false, sent, error, excluded = EMPTY_SET, onExclude, onSend, onOpen, onDelete, onClose }: {
  /** The wide sheet's side panel; a narrower sheet's list, afloat inside
   *  the sheet where its bar stood (the desk's board beside its chat, the
   *  iPad's) — never over the chat or the sidebar; the phone's bottom
   *  sheet over the whole window. */
  readonly layout: "side" | "float" | "sheet"
  /** Afloat: its distance from the sheet's bottom (the bar's). */
  readonly bottom?: number
  readonly rows: readonly PanelRow[]
  readonly showResolved: boolean
  readonly onShowResolved: (on: boolean) => void
  readonly recipient: Recipient
  readonly names: CommentNames
  readonly sending?: boolean
  /** The last send's word, once it landed. */
  readonly sent?: string
  readonly error?: string
  /** The drafts held back from the next send: every draft goes unless the
   *  person unticks it — the way to send fewer when one message would be
   *  too big, or to keep one back. */
  readonly excluded?: ReadonlySet<string>
  readonly onExclude?: (id: string, held: boolean) => void
  /** Send the drafts named — the ones the panel shows ticked — as one message. */
  readonly onSend: (ids: readonly string[]) => void
  readonly onOpen: (id: string) => void
  readonly onDelete: (id: string) => void
  readonly onClose: () => void
}) {
  const drafts = rows.filter((row) => row.comment.state === "draft")
  const going = drafts.filter((row) => !excluded.has(row.comment.id)).map((row) => row.comment.id)
  const open = rows.filter((row) => row.comment.state === "sent")
  const resolved = rows.filter((row) => row.comment.state === "resolved")
  const chosen = recipient.to ?? ""
  const toName = chosen === "" ? undefined : names.session(chosen)
  const box = layout === "side"
    ? "absolute bottom-3 right-3 top-[52px] z-[6] w-[300px] max-w-[calc(100%-24px)] rounded-pane"
    : layout === "float"
      ? "absolute right-3 z-[6] max-w-[calc(100%-24px)] rounded-pane"
      : "fixed inset-x-0 bottom-0 z-[calc(var(--z-menu)+1)] rounded-t-[16px] pb-[calc(8px+env(safe-area-inset-bottom))]"
  /* Afloat, the list stands where the bar stood and never reaches the
     tabs at the sheet's top. */
  const bound = layout === "float" ? { width: PANEL_FLOAT_PX, bottom, maxHeight: `calc(100% - ${bottom + 60}px)` } : undefined
  const list = (group: readonly PanelRow[]) => (
    <ol className="m-0 flex list-none flex-col p-0">
      {group.map((row) => <PanelRowView key={row.comment.id} row={row} held={excluded.has(row.comment.id)} sending={sending} {...(onExclude === undefined ? {} : { onExclude })} onOpen={onOpen} onDelete={onDelete} />)}
    </ol>
  )
  return (
    <>
      {layout === "sheet" ? <div data-scrim="" aria-hidden="true" className="fixed inset-0 z-[var(--z-menu)] bg-scrim" /> : null}
      <aside
        aria-label="Board comments"
        data-comment-panel={layout}
        className={`${box} flex ${layout === "sheet" ? "max-h-[calc(100dvh-56px)]" : ""} flex-col overflow-hidden bg-surface text-ink shadow-pop`}
        style={bound}
        onKeyDown={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {layout === "sheet" ? <span aria-hidden="true" className="mx-auto mb-1 mt-[6px] block h-1 w-9 rounded-[2px] bg-line-strong" /> : null}
        <div className="flex shrink-0 items-center gap-2 px-3 py-2">
          <span className="flex-1 text-ui font-medium">Comments</span>
          <Switch label="Show resolved" on={showResolved} onFlip={onShowResolved} />
          <IconButton name="x" label="Close comments" size={14} box={24} onClick={onClose} />
        </div>
        <div className="min-h-0 overflow-y-auto px-3 pb-2">
          {rows.length === 0 ? (
            <p className="m-0 pb-2 text-ui leading-relaxed text-muted">Press a shape, or an element inside a page, to leave a comment. Drafts stay yours until you send them.</p>
          ) : null}
          {drafts.length > 0 ? <PanelGroup title="Drafts" count={drafts.length}>{list(drafts)}</PanelGroup> : null}
          {open.length > 0 ? <PanelGroup title="Sent" count={open.length}>{list(open)}</PanelGroup> : null}
          {resolved.length > 0 ? (
            showResolved ? (
              <PanelGroup title="Resolved" count={resolved.length}>{list(resolved)}</PanelGroup>
            ) : (
              <p data-resolved-hidden={resolved.length} className="m-0 pt-2 text-fact text-muted">{resolved.length} resolved, hidden</p>
            )
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col gap-2 border-x-0 border-b-0 border-t border-solid border-line px-3 py-2">
          {recipient.onChoose === undefined || recipient.options.length <= 1 ? (
            <span className="flex items-center gap-1.5 text-meta text-muted"><Icon name="send" size={12} />{toName === undefined ? "No session can take these comments." : `To ${toName}`}</span>
          ) : (
            <label className="flex items-center gap-2 text-meta text-muted">
              <span className="shrink-0">To</span>
              <span className="relative min-w-0 flex-1">
                <select
                  aria-label="Comment recipient"
                  value={chosen}
                  disabled={sending}
                  onChange={(event) => recipient.onChoose?.(event.target.value)}
                  className={`h-7 w-full cursor-pointer appearance-none rounded-press border border-solid border-line-strong bg-surface py-0 pl-2 pr-7 font-sans text-ui text-ink ${FOCUS_RING}`}
                >
                  <option value="">Choose a session</option>
                  {recipient.options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                </select>
                <Icon name="chevron_d" size={12} className="pointer-events-none absolute right-2 top-2 text-muted" />
              </span>
            </label>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-fact text-muted">
              {drafts.length === 0 ? "Nothing to send." : going.length === drafts.length ? "All drafts go in one message." : going.length === 0 ? "Every draft held back." : `${going.length} of ${drafts.length} drafts in one message.`}
            </span>
            <Press kind="primary" size="sm" icon="send" busy={sending} label={`Send comments (${going.length})`} disabled={sending || chosen === "" || going.length === 0} onClick={() => onSend(going)}>
              {sending ? "Sending…" : `Send${going.length > 0 ? ` ${going.length}` : ""}`}
            </Press>
          </div>
          {error === undefined ? null : <p role="alert" className="m-0 text-meta text-red">{error}</p>}
          {sent === undefined || error !== undefined ? null : <p role="status" className="m-0 flex items-center gap-1.5 text-meta text-green"><Icon name="check" size={12} />{sent}</p>}
        </div>
      </aside>
    </>
  )
}

/* ——— the narrow sheet's bar ——— */

/** A sheet too narrow for the side panel's band (the desk's board beside
 *  its chat, the iPad's, the phone) has no room for it: while the Comment
 *  tool is on, a bar above the strip counts the drafts and sends them,
 *  and opens the list — afloat in the bar's place, or the phone's sheet. */
export function CommentBar({ drafts, toName, sending = false, bottom, onSend, onList }: {
  readonly drafts: number
  readonly toName?: string
  readonly sending?: boolean
  readonly bottom: number
  readonly onSend: () => void
  readonly onList: () => void
}) {
  return (
    <div data-comment-bar="" className="absolute inset-x-3 z-[6] flex h-11 items-center gap-2 rounded-card bg-surface px-3 shadow-pop" style={{ bottom }}>
      <button type="button" aria-label="Comment list" className={`m-0 flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-chip border-0 bg-transparent p-0 text-left text-ui text-ink ${FOCUS_RING}`} onClick={onList}>
        <Icon name="list" size={14} className="text-muted" />
        <span className="truncate">{drafts === 0 ? "No drafts" : `${drafts} draft${drafts === 1 ? "" : "s"}`}{toName === undefined ? "" : ` · to ${toName}`}</span>
      </button>
      <Press kind="primary" size="sm" icon="send" busy={sending} label={`Send comments (${drafts})`} disabled={sending || drafts === 0 || toName === undefined} onClick={onSend}>Send</Press>
    </div>
  )
}
