import type { ReactNode } from "react"

import type { TendyId } from "../../../../packages/protocol/src/index"
import { Icon } from "../kit/icons"

export type TendyRef = { readonly id: TendyId; readonly name: string }

export type TendyRefs = { readonly pattern: RegExp | null; readonly find: (word: string) => TendyRef | null; readonly open: (tendy: TendyId) => void }

export const NO_TENDY_REFS: TendyRefs = { pattern: null, find: () => null, open: () => {} }

const escaped = (word: string): string => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const BEFORE = "(?<![\\p{L}\\p{N}_-])"

const AFTER = "(?![\\p{L}\\p{N}_-])"

export const tendyRefsOf = (tendies: readonly TendyRef[], open: (tendy: TendyId) => void): TendyRefs => {
  const counted = new Map<string, number>()
  for (const tendy of tendies) counted.set(tendy.name, (counted.get(tendy.name) ?? 0) + 1)
  const byWord = new Map<string, TendyRef>()
  for (const tendy of tendies) if (counted.get(tendy.name) === 1 && tendy.name.trim() !== "") byWord.set(tendy.name, tendy)
  for (const tendy of tendies) byWord.set(tendy.id, tendy)
  const words = [...byWord.keys()].sort((one, other) => other.length - one.length)
  const pattern = words.length === 0 ? null : new RegExp(`${BEFORE}(?:${words.map(escaped).join("|")})${AFTER}`, "gu")
  return { pattern, find: (word) => byWord.get(word) ?? null, open }
}

export function TendyChip({ tendy, refs }: { readonly tendy: TendyRef; readonly refs: TendyRefs }) {
  return (
    <button
      type="button"
      data-tendy-ref={tendy.id}
      title={tendy.id}
      className="inline-flex max-w-[240px] cursor-pointer items-center gap-[4px] rounded-chip border-0 bg-accent-wash py-px pl-[5px] pr-[7px] align-baseline text-[0.9em] leading-[1.4] text-accent-text hover:underline"
      onClick={(event) => {
        event.stopPropagation()
        refs.open(tendy.id)
      }}
    >
      <Icon name="users" size={11} />
      <span className="truncate">{tendy.name}</span>
    </button>
  )
}

const GLUED_BEFORE = /(?<=^|\s)\S$/u

const GLUED_AFTER = /^\S{1,3}(?=\s|$)/u

type Piece = { readonly kind: "text"; readonly text: string } | { readonly kind: "chip"; readonly tendy: TendyRef }

const piecesOf = (text: string, refs: TendyRefs, pattern: RegExp): readonly Piece[] => {
  const pieces: Piece[] = []
  let last = 0
  for (const match of text.matchAll(pattern)) {
    const tendy = refs.find(match[0])
    if (tendy !== null) {
      pieces.push({ kind: "text", text: text.slice(last, match.index) }, { kind: "chip", tendy })
      last = match.index + match[0].length
    }
  }
  pieces.push({ kind: "text", text: text.slice(last) })
  return pieces
}

export const withTendyChips = (text: string, keyPrefix: string, refs: TendyRefs): ReactNode[] => {
  if (refs.pattern === null) return [text]
  const pieces = piecesOf(text, refs, refs.pattern)
  const taken = pieces.map(() => ({ head: 0, tail: 0 }))
  pieces.forEach((piece, at) => {
    if (piece.kind !== "chip") return
    const before = pieces[at - 1]!
    const after = pieces[at + 1]!
    const leading = before.kind === "text" ? Math.min(GLUED_BEFORE.exec(before.text)?.[0].length ?? 0, before.text.length - taken[at - 1]!.head) : 0
    const trailing = after.kind === "text" ? (GLUED_AFTER.exec(after.text)?.[0].length ?? 0) : 0
    taken[at - 1] = { ...taken[at - 1]!, tail: leading }
    taken[at + 1] = { ...taken[at + 1]!, head: trailing }
  })
  return pieces.flatMap((piece, at): ReactNode[] => {
    if (piece.kind === "text") {
      const kept = piece.text.slice(taken[at]!.head, piece.text.length - taken[at]!.tail)
      return kept === "" ? [] : [kept]
    }
    const before = pieces[at - 1]!
    const after = pieces[at + 1]!
    const head = before.kind === "text" ? before.text.slice(before.text.length - taken[at - 1]!.tail) : ""
    const tail = after.kind === "text" ? after.text.slice(0, taken[at + 1]!.head) : ""
    const chip = <TendyChip key={`${keyPrefix}-t${at}`} tendy={piece.tendy} refs={refs} />
    if (head === "" && tail === "") return [chip]
    return [
      <span key={`${keyPrefix}-g${at}`} className="whitespace-nowrap">
        {head}
        <TendyChip tendy={piece.tendy} refs={refs} />
        {tail}
      </span>,
    ]
  })
}
