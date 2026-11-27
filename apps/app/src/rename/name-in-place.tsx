import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react"

import { useOffered } from "../kit/offered"

const LEAVING_KEEPS = true

type Shown = { readonly kind: "reading" } | { readonly kind: "writing"; readonly value: string }

const READING: Shown = { kind: "reading" }

const keep = (event: { readonly stopPropagation: () => void }) => event.stopPropagation()

const noWordPicked = (event: MouseEvent) => {
  if (event.detail > 1) event.preventDefault()
}

export function NameInPlace({ name, onName }: { readonly name: string; readonly onName: (name: string) => void }) {
  const offers = useOffered()
  const [shown, setShown] = useState<Shown>(READING)
  const box = useRef<HTMLInputElement | null>(null)
  const settled = useRef(false)
  useEffect(() => {
    if (shown.kind !== "writing") return
    box.current?.focus()
    box.current?.select()
  }, [shown.kind])
  if (!offers.tendTendies) return <span>{name}</span>
  if (shown.kind === "reading")
    return (
      <span
        data-name-in-place=""
        onMouseDown={noWordPicked}
        onDoubleClick={(event) => {
          keep(event)
          settled.current = false
          setShown({ kind: "writing", value: name })
        }}
      >
        {name}
      </span>
    )
  const putBack = () => {
    settled.current = true
    setShown(READING)
  }
  const kept = () => {
    if (settled.current) return
    putBack()
    const next = shown.value.trim()
    if (next !== "" && next !== name) onName(next)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    keep(event)
    if (event.key === "Enter") kept()
    if (event.key === "Escape") putBack()
  }
  return (
    <input
      ref={box}
      aria-label="Tendy name"
      value={shown.value}
      size={Math.max(shown.value.length, 1)}
      className="min-w-0 max-w-full rounded-press border border-line-strong bg-paper px-1 font-[inherit] text-[length:inherit] text-ink outline-none focus-visible:outline-2 focus-visible:outline-focus"
      onChange={(event) => setShown({ kind: "writing", value: event.target.value })}
      onKeyDown={onKeyDown}
      onClick={keep}
      onDoubleClick={keep}
      onBlur={() => (LEAVING_KEEPS ? kept() : putBack())}
    />
  )
}
