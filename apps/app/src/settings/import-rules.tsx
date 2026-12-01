import { useRef, useState } from "react"

import { isRecord, type Json } from "../../../../packages/protocol/src/index"
import { thrownWords } from "../../../../packages/world/src/index"
import { Press } from "../kit/primitives"

type Counts = { readonly allow: number; readonly refuse: number; readonly review: number }

type Picked = { readonly kind: "none" } | { readonly kind: "read"; readonly name: string; readonly value: Json; readonly counts: Counts } | { readonly kind: "refused"; readonly words: string }

const NONE: Picked = { kind: "none" }

const lengthOf = (value: unknown): number => (Array.isArray(value) ? value.length : 0)

const tiersIn = (value: unknown): Counts => {
  if (!isRecord(value)) return { allow: 0, refuse: 0, review: 0 }
  return { allow: lengthOf(value.allow), refuse: lengthOf(value.deny) + lengthOf(value.denyAbsolute), review: lengthOf(value.check) }
}

const summed = (all: readonly Counts[]): Counts => all.reduce((sum, one) => ({ allow: sum.allow + one.allow, refuse: sum.refuse + one.refuse, review: sum.review + one.review }), { allow: 0, refuse: 0, review: 0 })

const countsOf = (file: Readonly<Record<string, unknown>>): Counts => summed([tiersIn(file.bash), ...(isRecord(file.tend) ? Object.values(file.tend).map(tiersIn) : [])])

const total = (counts: Counts): number => counts.allow + counts.refuse + counts.review

const listed = (keys: readonly string[]): string => (keys.length < 2 ? (keys[0] ?? "nothing") : `${keys.slice(0, -1).join(", ")} and ${keys.at(-1)}`)

const heldWords = (value: Json): string => {
  if (Array.isArray(value)) return "a list"
  if (isRecord(value)) return listed(Object.keys(value))
  return "a single value"
}

const readOf = (name: string, text: string): Picked => {
  const parsed = ((): { readonly kind: "json"; readonly value: Json } | { readonly kind: "broken"; readonly why: string } => {
    try {
      return { kind: "json", value: JSON.parse(text) as Json }
    } catch (error) {
      return { kind: "broken", why: thrownWords(error) }
    }
  })()
  if (parsed.kind === "broken") return { kind: "refused", words: `${name} is not JSON, so no rules were read: ${parsed.why}` }
  const value = parsed.value
  if (!isRecord(value) || (!("bash" in value) && !("tend" in value))) return { kind: "refused", words: `${name} holds ${heldWords(value)}, and rules are read from its bash and tend.` }
  return { kind: "read", name, value, counts: countsOf(value) }
}

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

const holdsWords = (name: string, counts: Counts): string =>
  `${name} holds ${counted(counts.allow, "rule that allows", "rules that allow")}, ${counted(counts.refuse, "that refuses", "that refuse")} and ${counted(counts.review, "that asks the reviewer", "that ask the reviewer")}.`

const replacesWords = (place: string, own: number): string => (own === 0 ? `${place} has no rules of its own, so nothing is replaced.` : `Importing it replaces ${place}'s ${counted(own, "rule", "rules")}.`)

export function ImportRules({ place, own, onImport }: { readonly place: string; readonly own: number; readonly onImport: (value: Json) => void }) {
  const [picked, setPicked] = useState<Picked>(NONE)
  const input = useRef<HTMLInputElement>(null)
  const read = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return
    setPicked(readOf(file.name, await file.text()))
  }
  return (
    <div className="flex flex-col gap-1 pb-1">
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ""
          void read(file)
        }}
      />
      <div>
        <Press kind="quiet" icon="file" onClick={() => input.current?.click()}>
          Import rules from a file
        </Press>
      </div>
      {picked.kind === "refused" ? <p className="m-0 text-meta text-muted">{picked.words}</p> : null}
      {picked.kind === "read" ? (
        <>
          <p className="m-0 text-meta text-muted">{holdsWords(picked.name, picked.counts)}</p>
          <p className="m-0 text-meta text-muted">{replacesWords(place, own)}</p>
          <div className="flex flex-wrap gap-2">
            <Press
              kind="quiet"
              icon="check"
              onClick={() => {
                onImport(picked.value)
                setPicked(NONE)
              }}
            >
              {`Import these ${counted(total(picked.counts), "rule", "rules")}`}
            </Press>
            <Press kind="ghost" icon="x" onClick={() => setPicked(NONE)}>
              Keep the rules as they are
            </Press>
          </div>
        </>
      ) : null}
    </div>
  )
}
