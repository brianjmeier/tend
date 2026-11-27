import { createContext, useContext, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"

import type { TendyId } from "../../../../packages/protocol/src/index"
import type { Acts } from "../../../../packages/view/src/index"
import { useOffered } from "../kit/offered"
import { TYPED } from "../kit/primitives"

const LEAVING_KEEPS = true

export const HEAD_SPOT = "head"

export const FOOT_SPOT = "foot"

export const sideSpot = (tendy: TendyId): string => `side:${tendy}`

export const lineSpot = (tendy: TendyId): string => `line:${tendy}`

export type Renaming = { readonly tendy: TendyId; readonly spot: string; readonly refusal: string | null }

export type Named = { readonly renaming: Renaming | null }

export const Naming = createContext<Named | null>(null)

const useRenamingAt = (tendy: TendyId, spot: string): Renaming | null => {
  const named = useContext(Naming)
  if (named === null) throw new Error("Which name is being renamed is handed in where it is drawn.")
  const { renaming } = named
  return renaming !== null && renaming.tendy === tendy && renaming.spot === spot ? renaming : null
}

const stopped = (event: { readonly stopPropagation: () => void }) => event.stopPropagation()

const noWordPicked = (event: MouseEvent) => {
  if (event.detail > 1) event.preventDefault()
}

function NameField({ tendy, name, renaming, act }: { readonly tendy: TendyId; readonly name: string; readonly renaming: Renaming; readonly act: Acts }) {
  const [value, setValue] = useState(name)
  const box = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    box.current?.focus()
    box.current?.select()
  }, [])
  const named = (kept: string) => void act({ kind: "name", tendy, name: kept })
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    stopped(event)
    if (event.key === "Enter") named(value.trim())
    if (event.key === "Escape") named(name)
  }
  const refusal = renaming.refusal
  return (
    <span className="inline-flex min-w-0 max-w-full flex-wrap items-baseline gap-2">
      <input
        ref={box}
        {...TYPED}
        aria-label="Tendy name"
        value={value}
        size={Math.max(value.length, 1)}
        className="min-w-0 max-w-full select-text rounded-press border border-line-strong bg-card px-1 font-[inherit] text-[length:inherit] text-ink outline-none focus-visible:outline-2 focus-visible:outline-focus"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={onKeyDown}
        onClick={stopped}
        onDoubleClick={stopped}
        onBlur={() => named(LEAVING_KEEPS ? value.trim() : name)}
      />
      {refusal === null ? null : (
        <span role="alert" className="text-meta font-normal text-red [overflow-wrap:anywhere]">
          {refusal}
        </span>
      )}
    </span>
  )
}

export function NameInPlace({ tendy, name, spot, act, children }: { readonly tendy: TendyId; readonly name: string; readonly spot: string; readonly act: Acts; readonly children: ReactNode }) {
  const offers = useOffered()
  const renaming = useRenamingAt(tendy, spot)
  if (!offers.tendTendies) return <span>{children}</span>
  if (renaming !== null) return <NameField tendy={tendy} name={name} renaming={renaming} act={act} />
  return (
    <span
      data-name-in-place={spot}
      onMouseDown={noWordPicked}
      onDoubleClick={(event) => {
        stopped(event)
        void act({ kind: "rename", tendy, spot })
      }}
    >
      {children}
    </span>
  )
}
