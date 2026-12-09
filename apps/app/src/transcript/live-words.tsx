import { Popover } from "@base-ui/react/popover"
import { createContext, Fragment, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react"

import type { FoundWord, RowTone, WordsFound } from "../../../../packages/protocol/src/index"
import { cx } from "../kit/icons"
import { FOCUS_RING } from "../kit/primitives"
import { useTimers, type Timers } from "../kit/timers"
import { escaped, withTendyChips, type TendyRefs } from "./tendy-refs"

export const GATHER_MS = 16

export const AGAIN_MS = 60_000

export type FindWords = (texts: readonly string[]) => Promise<WordsFound | null>

export type Heard = ReadonlyMap<string, FoundWord>

export type LiveWords = {
  readonly heard: () => Heard
  readonly listen: (told: () => void) => () => void
  readonly see: (text: string) => () => void
  readonly stop: () => void
}

export const liveWordsOf = (find: FindWords, timers: Timers): LiveWords => {
  const shown = new Map<string, number>()
  const unasked = new Set<string>()
  const listening = new Set<() => void>()
  let heard: Heard = new Map()
  let gathering: unknown = null
  let again: unknown = null
  let live = true
  const ask = async (texts: readonly string[]): Promise<void> => {
    const read = await find(texts)
    if (!live || read === null) return
    const kept = new Map(heard)
    for (const said of read.plain) kept.delete(said)
    for (const one of read.found) kept.set(one.said, one)
    heard = kept
    for (const told of listening) told()
  }
  const gather = (): void => {
    gathering = null
    const texts = [...unasked]
    unasked.clear()
    if (texts.length > 0) void ask(texts)
  }
  const askAgain = (): void => {
    if (shown.size === 0) return void (again = null)
    again = timers.setTimeout(askAgain, AGAIN_MS)
    void ask([...shown.keys()])
  }
  const unsee = (text: string): void => {
    const left = (shown.get(text) ?? 1) - 1
    if (left > 0) return void shown.set(text, left)
    shown.delete(text)
    unasked.delete(text)
  }
  return {
    heard: () => heard,
    listen: (told) => {
      listening.add(told)
      return () => void listening.delete(told)
    },
    see: (text) => {
      const seen = shown.get(text) ?? 0
      shown.set(text, seen + 1)
      if (seen === 0) unasked.add(text)
      if (seen === 0 && gathering === null) gathering = timers.setTimeout(gather, GATHER_MS)
      if (again === null) again = timers.setTimeout(askAgain, AGAIN_MS)
      return () => unsee(text)
    },
    stop: () => {
      live = false
      timers.clearTimeout(gathering)
      timers.clearTimeout(again)
    },
  }
}

export type Piece = { readonly kind: "text"; readonly text: string } | { readonly kind: "word"; readonly found: FoundWord }

const BEFORE = "(?<![\\p{L}\\p{N}_#/])"

const AFTER = "(?![\\p{L}\\p{N}_])"

export const piecesOf = (text: string, heard: Heard): readonly Piece[] => {
  const saids = [...heard.keys()].filter((said) => text.includes(said)).sort((one, other) => other.length - one.length)
  if (saids.length === 0) return [{ kind: "text", text }]
  const pieces: Piece[] = []
  let last = 0
  for (const match of text.matchAll(new RegExp(`${BEFORE}(?:${saids.map(escaped).join("|")})${AFTER}`, "gu"))) {
    if (match.index > last) pieces.push({ kind: "text", text: text.slice(last, match.index) })
    pieces.push({ kind: "word", found: heard.get(match[0])! })
    last = match.index + match[0].length
  }
  if (last < text.length) pieces.push({ kind: "text", text: text.slice(last) })
  return pieces
}

type Drawn = { readonly words: LiveWords; readonly draw: (card: string) => ReactNode }

const LiveWordsContext = createContext<Drawn | null>(null)

export function LiveWordsIn({ find, draw, children }: { readonly find: FindWords | null; readonly draw: (card: string) => ReactNode; readonly children: ReactNode }) {
  const timers = useTimers()
  const [words, setWords] = useState<LiveWords | null>(null)
  useEffect(() => {
    if (find === null) return setWords(null)
    const made = liveWordsOf(find, timers)
    setWords(made)
    return made.stop
  }, [find, timers])
  const drawn = useMemo(() => (words === null ? null : { words, draw }), [words, draw])
  return <LiveWordsContext.Provider value={drawn}>{children}</LiveWordsContext.Provider>
}

const DOT: Readonly<Record<RowTone, string>> = { plain: "bg-faint", ok: "bg-green", warn: "bg-amber", waits: "bg-waits" }

function WordChip({ found, draw }: { readonly found: FoundWord; readonly draw: (card: string) => ReactNode }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        data-live-word={found.said}
        className={cx("relative inline-block max-w-full cursor-pointer rounded-chip border-0 bg-hover py-px pl-[6px] pr-[7px] align-baseline text-[max(0.9em,var(--text-meta))] leading-[1.4] font-sans text-ink text-left [overflow-wrap:anywhere] hover:underline", FOCUS_RING)}
      >
        <span aria-hidden="true" className={cx("mr-[5px] inline-block size-[7px] rounded-full align-[1px]", DOT[found.chip.tone])} />
        <span className="font-mono">{found.said}</span>
        <span className="ml-[5px] text-muted">{found.chip.words}</span>
        <span data-hit="" aria-hidden="true" className="absolute inset-x-0 top-1/2 hidden h-11 -translate-y-1/2 touch:block" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={4} collisionPadding={8} className="z-[var(--z-menu)]">
          <Popover.Popup aria-label={found.said} className="pops-in w-[420px] max-w-[calc(100vw-16px)] rounded-palette bg-surface p-3 shadow-pop outline-none">
            {draw(found.card)}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

function HeardText({ drawn, text, keyPrefix, tendies }: { readonly drawn: Drawn; readonly text: string; readonly keyPrefix: string; readonly tendies: TendyRefs }) {
  useEffect(() => drawn.words.see(text), [drawn, text])
  const heard = useSyncExternalStore(drawn.words.listen, drawn.words.heard)
  const pieces = useMemo(() => piecesOf(text, heard), [text, heard])
  return pieces.map((piece, at) =>
    piece.kind === "text" ? <Fragment key={`${keyPrefix}-l${at}`}>{withTendyChips(piece.text, `${keyPrefix}-l${at}`, tendies)}</Fragment> : <WordChip key={`${keyPrefix}-l${at}`} found={piece.found} draw={drawn.draw} />,
  )
}

export function LiveText({ text, keyPrefix, tendies }: { readonly text: string; readonly keyPrefix: string; readonly tendies: TendyRefs }) {
  const drawn = useContext(LiveWordsContext)
  return drawn === null ? withTendyChips(text, keyPrefix, tendies) : <HeardText drawn={drawn} text={text} keyPrefix={keyPrefix} tendies={tendies} />
}
