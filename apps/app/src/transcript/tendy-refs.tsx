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
  const pattern = words.length === 0 ? null : new RegExp(`(\\S)?(${BEFORE}(?:${words.map(escaped).join("|")})${AFTER})(\\S{1,3}(?=\\s|$)|\\S)?`, "gu")
  return { pattern, find: (word) => byWord.get(word) ?? null, open }
}

export function TendyChip({ tendy, open }: { readonly tendy: TendyRef; readonly open: (tendy: TendyId) => void }) {
  return (
    <button
      type="button"
      data-tendy-ref={tendy.id}
      title={tendy.id}
      className="inline-flex max-w-[240px] cursor-pointer items-center gap-[4px] rounded-chip border-0 bg-accent-wash py-px pl-[5px] pr-[7px] align-baseline text-[0.9em] leading-[1.4] text-accent-text hover:underline"
      onClick={(event) => {
        event.stopPropagation()
        open(tendy.id)
      }}
    >
      <Icon name="users" size={11} />
      <span className="truncate">{tendy.name}</span>
    </button>
  )
}

export const withTendyChips = (text: string, keyPrefix: string, refs: TendyRefs): ReactNode[] => {
  if (refs.pattern === null) return [text]
  const nodes: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(refs.pattern)) {
    const [whole, head = "", name = "", tail = ""] = match
    const tendy = refs.find(name)
    if (tendy !== null) {
      if (match.index > last) nodes.push(text.slice(last, match.index))
      const key = `${keyPrefix}-t${match.index}`
      nodes.push(
        head === "" && tail === "" ? (
          <TendyChip key={key} tendy={tendy} open={refs.open} />
        ) : (
          <span key={key} className="whitespace-nowrap">
            {head}
            <TendyChip tendy={tendy} open={refs.open} />
            {tail}
          </span>
        ),
      )
      last = match.index + whole.length
    }
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}
