import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import { isLongMessage, PROGRAMS_OWN_CHOICE, SENT_AS_FILE, type Goes } from "../../../../packages/protocol/src/index"
import { FileChip } from "../kit/file-chip"
import { cx, Icon } from "../kit/icons"
import { ProgramMark } from "../kit/program-mark"
import { Tip } from "../kit/tip"
import { useScroll } from "../transcript/scroll"
import { PaletteRow } from "../kit/palette"
import { BOX_FOCUS_RING, FOCUS_RING } from "../kit/primitives"
import { GlyphPress, withKey } from "./glyph-press"
import { printedFor, printedForBox } from "../shell/keys"
import { UsageLimitMark } from "../kit/usage-limit"
import { attachmentLabel, pastedFiles, type Slot } from "./attachments"
import { commandRowsOf, completeCommand, slashQueryOf, type CommandRow } from "./commands"
import { composerCommandOf, type ComposerCommand } from "./keys"
import { completeMention, mentionQueryOf, mentionRowsOf, type Mentionable } from "./mentions"
import { shortModel } from "./names"
import type { PrintLine } from "./print-line"

export type BoxCommand = Extract<ComposerCommand, { readonly kind: "stash" | "history" | "effort" }>

export type Route = { readonly program: string; readonly model: string | null; readonly effort: string | null; readonly kind: string | null }

export type RouteShown =
  | { readonly kind: "chosen"; readonly route: Route }
  | { readonly kind: "stale"; readonly route: Route; readonly why: string }
  | { readonly kind: "reading" }
  | { readonly kind: "unread"; readonly why: string }
  | { readonly kind: "none" }

export type Commands = { readonly tend: readonly CommandRow[]; readonly program: readonly CommandRow[]; readonly foot: string | null }

export type ForkRow = { readonly key: string; readonly label: string; readonly choose: () => void }

export type Forks = { readonly kind: "closed" } | { readonly kind: "open"; readonly rows: readonly ForkRow[]; readonly onClose: () => void }

export const FORKS_CLOSED: Forks = { kind: "closed" }

export const FORK_LIST = "Fork from a message"

export type Stop = { readonly kind: "none" } | { readonly kind: "stopping" } | { readonly kind: "stillStopping" }

export const STOP_WORD: Readonly<Record<Exclude<Stop["kind"], "none">, string>> = { stopping: "Stopping…", stillStopping: "Still stopping…" }

const STOPPING_WORDS: Readonly<Record<Exclude<Stop["kind"], "none">, (name: string) => string>> = { stopping: (name) => `Stopping ${name}…`, stillStopping: (name) => `Still stopping ${name}…` }

export type CarryOn = { readonly kind: "none" } | { readonly kind: "offered"; readonly onContinue: () => void } | { readonly kind: "going" }

export const NO_CARRY_ON: CarryOn = { kind: "none" }

export const CONTINUE_TITLE = "Continue interrupted turn"

export type Garden = { readonly name: string; readonly tend: () => void; readonly start: (() => void) | null; readonly escStops: boolean }

export type ComposerProps = {
  readonly placeholder: string
  readonly draft: string
  readonly onDraft: (draft: string) => void
  readonly working: boolean
  readonly route: RouteShown
  readonly onRoute: (() => void) | null
  readonly picker: ReactNode
  readonly routeRefusal: string | null
  readonly stop: Stop
  readonly carryOn: CarryOn
  readonly commands: Commands
  readonly tendies: readonly Mentionable[]
  readonly own: string
  readonly onSend: (goes: Goes) => void
  readonly onBox: (command: BoxCommand) => boolean
  readonly stash: readonly string[]
  readonly onRestore: (index: number) => void
  readonly onDiscard: (index: number) => void
  readonly onStop: (() => void) | null
  readonly files: readonly Slot[]
  readonly onAttach: (() => void) | null
  readonly onFiles: ((files: readonly File[]) => void) | null
  readonly onRemove: (key: string) => void
  readonly printLine: PrintLine
  readonly forks: Forks
  readonly garden: Garden
}

const STASH_SHOWN = 60

type Caret = "start" | "end" | number

type MenuRow = { readonly key: string; readonly label: string; readonly sub: string; readonly choose: () => void }

type Menu = { readonly name: "Commands" | "Tendies" | typeof FORK_LIST; readonly icon: "program" | "users" | "pencil"; readonly key: string; readonly rows: readonly MenuRow[]; readonly foot: string | null; readonly dismiss: () => void }

const caretOf = (at: Caret, length: number): number => {
  if (at === "start") return 0
  return at === "end" ? length : at
}

const MENU_KEYS = new Set(["ArrowDown", "ArrowUp", "Tab", "Enter", "Escape"])

function BoxMenu({ menu, selected, onHover }: { readonly menu: Menu; readonly selected: number; readonly onHover: (index: number) => void }) {
  const ids = useId()
  return (
    <div data-menu="" className="absolute inset-x-[6px] bottom-full z-[var(--z-menu)] mb-1 overflow-hidden rounded-menu bg-card p-1 shadow-pop">
      <div role="listbox" aria-label={menu.name}>
        {menu.rows.map((row, index) => (
          <PaletteRow key={row.key} id={`${ids}-${index}`} icon={menu.icon} parts={[{ text: row.label, matched: false }]} sub={row.sub} keys={null} selected={index === selected} onSelect={row.choose} onHover={() => onHover(index)} />
        ))}
      </div>
      <div data-menu-foot="">{menu.foot === null ? null : <p className="m-0 px-2 pb-1 pt-[6px] text-meta text-faint">{menu.foot}</p>}</div>
    </div>
  )
}

const goesOf = (command: ComposerCommand): Goes | null => {
  if (command.kind === "send") return "now"
  return command.kind === "follow-up" || command.kind === "queue" ? "after" : null
}

function StashChips({ stash, onRestore, onDiscard }: { readonly stash: readonly string[]; readonly onRestore: (index: number) => void; readonly onDiscard: (index: number) => void }) {
  return (
    <div className="flex flex-wrap gap-1 px-3 pt-2" data-stash="">
      {stash.map((text, index) => (
        <span key={`stash-${index}`} data-stashed="" className="inline-flex h-[22px] min-w-0 max-w-full items-center gap-[2px] rounded-chip bg-accent-wash pl-[6px] text-meta text-accent-text">
          <button
            type="button"
            title="Restore"
            aria-label={`Restore stashed message: ${text.slice(0, STASH_SHOWN)}`}
            className={cx("flex min-w-0 cursor-pointer items-center gap-1 rounded-chip border-0 bg-transparent p-0 text-meta text-accent-text hover:text-ink", FOCUS_RING)}
            onClick={() => onRestore(index)}
          >
            <Icon name="restore" size={12} />
            <span className="truncate">stashed · {text.slice(0, STASH_SHOWN)}</span>
          </button>
          <button
            type="button"
            title="Discard"
            aria-label="Discard stashed message"
            className={cx("flex size-[18px] flex-none cursor-pointer items-center justify-center rounded-chip border-0 bg-transparent p-0 text-faint hover:text-ink", FOCUS_RING)}
            onClick={() => onDiscard(index)}
          >
            <Icon name="x" size={10} />
          </button>
        </span>
      ))}
    </div>
  )
}

const REMOVE_PRESS = cx("flex size-[18px] flex-none cursor-pointer items-center justify-center rounded-chip border-0 bg-transparent p-0 text-faint hover:text-ink", FOCUS_RING)

function BoxFiles({ files, onRemove }: { readonly files: readonly Slot[]; readonly onRemove: (key: string) => void }) {
  const attaching = files.some((slot) => slot.kind === "attaching")
  return (
    <div className="flex flex-wrap gap-1 px-3 pt-2" data-box-files="">
      {files.flatMap((slot) =>
        slot.kind === "attached"
          ? [
              <span key={slot.key} className="inline-flex min-w-0 max-w-full items-center">
                <FileChip icon="paperclip" tone="plain" label={attachmentLabel(slot.file)}>
                  {attachmentLabel(slot.file)}
                </FileChip>
                <button type="button" title="Remove" aria-label={`Remove ${slot.file.name}`} className={REMOVE_PRESS} onClick={() => onRemove(slot.key)}>
                  <Icon name="x" size={10} />
                </button>
              </span>,
            ]
          : [],
      )}
      {attaching ? (
        <FileChip icon="clock" tone="plain" label="attaching…">
          attaching…
        </FileChip>
      ) : null}
    </div>
  )
}

const ATTACH = "Attach a file"

const TEND = "Tend: go to what waits on you"

const START = "Start a Tendy"

const SEND = "Send"

const NO_ROUTE = "Choose a program"

const READING_ROUTE = "Reading the program…"

const UNREAD_ROUTE = "Unknown program"

const sentence = (why: string): string => (/[.!?…]$/.test(why) ? why : `${why}.`)

export const routeWords = (route: Omit<Route, "kind">): string => {
  const model = route.model === null ? PROGRAMS_OWN_CHOICE : shortModel(route.model)
  return [route.program, model, ...(route.effort === null ? [] : [route.effort])].join(" · ")
}

type Pressed = { readonly words: string; readonly kind: string | null }

const pressedOf = (shown: RouteShown): Pressed => {
  if (shown.kind === "chosen" || shown.kind === "stale") return { words: routeWords(shown.route), kind: shown.route.kind }
  if (shown.kind === "reading") return { words: READING_ROUTE, kind: null }
  if (shown.kind === "unread") return { words: UNREAD_ROUTE, kind: null }
  return { words: NO_ROUTE, kind: null }
}

const unreadWords = (shown: RouteShown): string | null => {
  if (shown.kind === "stale") return `The program was not read again: ${sentence(shown.why)}`
  if (shown.kind === "unread") return `The program could not be read: ${sentence(shown.why)}`
  return null
}

function RouteUnread({ route }: { readonly route: RouteShown }) {
  const words = unreadWords(route)
  return words === null ? null : (
    <p role="status" data-route-unread="" className="m-0 whitespace-pre-line px-[6px] pt-[5px] text-meta text-red">
      {words}
    </p>
  )
}

const ROOM_PX = 6

type Fit = { readonly fits: boolean; readonly words: number }

const useWordsFit = (spare: { readonly current: HTMLElement | null }, said: { readonly current: HTMLElement | null }, words: string): boolean => {
  const scroll = useScroll()
  const [fit, setFit] = useState<Fit>({ fits: true, words: 0 })
  useLayoutEffect(() => {
    const room = spare.current
    if (room === null) return
    const read = (): void => {
      const shown = said.current
      const left = scroll.size(room).width
      setFit((was) => {
        const wide = shown === null ? was.words : scroll.size(shown).width
        const fits = shown === null ? left >= wide + ROOM_PX : left >= 1
        return fits === was.fits && wide === was.words ? was : { fits, words: wide }
      })
    }
    read()
    return scroll.resized(room, read)
  }, [scroll, spare, said, words, fit.fits])
  return fit.fits
}

function RoutePress({ route, open, onPress, fits, said }: { readonly route: RouteShown; readonly open: boolean; readonly onPress: () => void; readonly fits: boolean; readonly said: { current: HTMLSpanElement | null } }) {
  const { words, kind } = pressedOf(route)
  return (
    <Tip text={`Runs on: ${words}`}>
      <button
        type="button"
        aria-label={`Runs on: ${words}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-route-press=""
        className={cx("flex min-h-6 min-w-0 flex-none cursor-pointer items-center gap-1 rounded-press border-0 px-[6px] py-[2px] text-ui text-ink touch:min-h-11 touch:py-1", open ? "bg-selected" : "bg-transparent hover:bg-hover", FOCUS_RING)}
        onClick={onPress}
      >
        <ProgramMark kind={kind} size={14} />
        {fits ? (
          <span ref={said} data-route-words="" className="whitespace-nowrap text-left">
            {words}
          </span>
        ) : null}
        <Icon name="chevron_d" size={10} />
      </button>
    </Tip>
  )
}

function ContinuePress({ carryOn }: { readonly carryOn: CarryOn }) {
  const going = carryOn.kind !== "offered"
  return (
    <Tip text={CONTINUE_TITLE}>
      <button
        type="button"
        aria-label={CONTINUE_TITLE}
        disabled={going}
        data-continue-press=""
        className={cx("inline-flex size-[26px] cursor-pointer items-center justify-center rounded-full border-0 bg-ink text-paper disabled:cursor-default disabled:opacity-40", FOCUS_RING)}
        onClick={carryOn.kind === "offered" ? carryOn.onContinue : undefined}
      >
        <Icon name="play" size={13} />
      </button>
    </Tip>
  )
}

export function Composer({ placeholder, draft, onDraft, working, route, onRoute, picker, routeRefusal, stop, carryOn, commands, tendies, own, onSend, onBox, stash, onRestore, onDiscard, onStop, files, onAttach, onFiles, onRemove, printLine, forks, garden }: ComposerProps) {
  const stopWords = stop.kind === "none" ? withKey(`Stop ${garden.name}`, garden.escStops ? printedFor("out") : null) : STOPPING_WORDS[stop.kind](garden.name)
  const continues = carryOn.kind !== "none" && draft.trim() === "" && files.length === 0
  const field = useRef<HTMLTextAreaElement>(null)
  const spare = useRef<HTMLSpanElement | null>(null)
  const said = useRef<HTMLSpanElement | null>(null)
  const fits = useWordsFit(spare, said, pressedOf(route).words)
  const caret = useRef<Caret | null>(null)
  const [at, setAt] = useState(draft.length)
  const [selected, setSelected] = useState(0)
  const [dismissed, setDismissed] = useState<string | null>(() => {
    const query = slashQueryOf(draft)
    return query === null ? null : `/${query}`
  })
  useLayoutEffect(() => {
    setSelected(0)
    const wanted = caret.current
    const box = field.current
    caret.current = null
    if (wanted === null || box === null) return
    const to = caretOf(wanted, box.value.length)
    box.setSelectionRange(to, to)
    setAt(to)
  }, [draft])
  const completeTo = (next: string, to: Caret): void => {
    caret.current = to
    onDraft(next)
  }
  const menuOf = (): Menu | null => {
    if (forks.kind === "open") return { name: FORK_LIST, icon: "pencil", key: "fork", rows: forks.rows.map((row) => ({ key: row.key, label: row.label, sub: "", choose: row.choose })), foot: null, dismiss: forks.onClose }
    const query = slashQueryOf(draft)
    if (query !== null) {
      const key = `/${query}`
      const rows = commandRowsOf(query, commands.tend, commands.program).map((row) => ({ key: row.id, label: `/${row.id}`, sub: row.description ?? "", choose: () => completeTo(completeCommand(row), "end") }))
      return { name: "Commands", icon: "program", key, rows, foot: commands.foot, dismiss: () => setDismissed(key) }
    }
    const mention = mentionQueryOf(draft, Math.min(at, draft.length))
    if (mention === null) return null
    const rows = mentionRowsOf(tendies, mention.query, own).map((tendy) => {
      const done = completeMention(draft, mention, tendy.name)
      return { key: tendy.name, label: `@${tendy.name}`, sub: "", choose: () => completeTo(done.draft, done.caret) }
    })
    const key = `@${mention.start}:${mention.query}`
    return { name: "Tendies", icon: "users", key, rows, foot: null, dismiss: () => setDismissed(key) }
  }
  const found = menuOf()
  const menu = found === null || found.rows.length === 0 || found.key === dismissed ? null : found
  const chosen = menu === null ? 0 : Math.min(selected, menu.rows.length - 1)
  const menuKeyed = (open: Menu, event: KeyboardEvent<HTMLTextAreaElement>): void => {
    event.preventDefault()
    event.stopPropagation()
    const count = open.rows.length
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      setSelected((chosen + (event.key === "ArrowDown" ? 1 : count - 1)) % count)
      return
    }
    if (event.key === "Escape") {
      open.dismiss()
      return
    }
    open.rows[chosen]?.choose()
  }
  const keyed = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (menu !== null && MENU_KEYS.has(event.key)) {
      menuKeyed(menu, event)
      return
    }
    const box = event.currentTarget
    const collapsed = box.selectionStart === box.selectionEnd
    const command = composerCommandOf(
      { key: event.key, metaKey: event.metaKey, ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey, composing: event.nativeEvent.isComposing },
      { running: working, draft, caretAtStart: collapsed && box.selectionStart === 0, caretAtEnd: collapsed && box.selectionEnd === draft.length, menuOpen: picker !== null || menu !== null },
    )
    if (command === null || command.kind === "abort") return
    const goes = goesOf(command)
    if (goes !== null) {
      event.preventDefault()
      onSend(goes)
      return
    }
    if (command.kind === "send" || command.kind === "follow-up" || command.kind === "queue" || !onBox(command)) return
    event.preventDefault()
    if (command.kind === "history") caret.current = command.delta === -1 ? "start" : "end"
  }
  return (
    <div className="relative mt-auto pb-[6px] pt-2" data-composer="">
      {menu === null ? null : <BoxMenu menu={menu} selected={chosen} onHover={setSelected} />}
      {stop.kind === "none" ? null : (
        <p role="status" className="m-0 px-3 text-meta text-muted">
          {STOP_WORD[stop.kind]}
        </p>
      )}
      <div className={cx("border-t border-line", BOX_FOCUS_RING)}>
        {stash.length === 0 ? null : <StashChips stash={stash} onRestore={onRestore} onDiscard={onDiscard} />}
        {files.length === 0 ? null : <BoxFiles files={files} onRemove={onRemove} />}
        <textarea
          ref={field}
          aria-label="Message"
          rows={1}
          placeholder={placeholder}
          value={draft}
          onChange={(event) => {
            setAt(event.target.selectionStart)
            onDraft(event.target.value)
          }}
          onSelect={(event) => setAt(event.currentTarget.selectionStart)}
          onKeyDown={keyed}
          onPaste={(event) => {
            const pasted = pastedFiles(event.clipboardData)
            if (pasted.length === 0 || onFiles === null) return
            event.preventDefault()
            onFiles(pasted)
          }}
          className="block max-h-[40vh] w-full resize-none border-0 bg-transparent px-3 pb-[2px] pt-[10px] font-sans text-prose leading-[1.4] text-ink outline-none field-sizing-content placeholder:text-faint"
        />
        <div className="flex items-center gap-[2px] px-[6px] pb-[6px] pt-1">
          {onAttach === null ? null : <GlyphPress glyph="paperclip" words={ATTACH} look="quiet" disabled={false} onPress={onAttach} />}
          {onRoute === null ? null : <RoutePress route={route} open={picker !== null} onPress={onRoute} fits={fits} said={said} />}
          <span ref={spare} className="flex-1" />
          <GlyphPress glyph="inbox" words={withKey(TEND, printedFor("next"))} look="quiet" disabled={false} onPress={garden.tend} />
          {garden.start === null ? null : <GlyphPress glyph="sprout" words={withKey(START, printedFor("start"))} look="quiet" disabled={false} onPress={garden.start} />}
          {onStop !== null ? <GlyphPress glyph="square" words={stopWords} look="quiet" disabled={stop.kind !== "none"} onPress={onStop} /> : null}
          {continues ? <ContinuePress carryOn={carryOn} /> : <GlyphPress glyph="send" words={withKey(SEND, printedForBox("send"))} look="filled" disabled={false} onPress={() => onSend("now")} />}
        </div>
      </div>
      {isLongMessage(draft.trim()) ? (
        <p role="status" data-sent-as-file="" className="m-0 px-3 pt-[5px] text-meta text-muted">
          {SENT_AS_FILE}
        </p>
      ) : null}
      {picker}
      {onRoute === null ? null : <RouteUnread route={route} />}
      {routeRefusal === null ? null : (
        <p role="alert" data-route-refusal="" className="m-0 whitespace-pre-line px-[6px] pt-[5px] text-meta text-red">
          {routeRefusal}
        </p>
      )}
      <div className="relative flex flex-wrap items-center gap-x-[10px] gap-y-1 px-[6px] pt-[5px] font-mono text-[10.5px] text-faint" data-print-line="">
        {printLine.facts.map((fact) => (
          <span key={fact} className="min-w-0">
            {fact.split(" · ").map((part, at) => (
              <span key={part}>
                {at === 0 ? "" : " · "}
                <span className="whitespace-nowrap">{part}</span>
              </span>
            ))}
          </span>
        ))}
        <UsageLimitMark mark={printLine.mark} />
      </div>
    </div>
  )
}
