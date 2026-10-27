import { Fragment, useCallback, useEffect, useRef, useState } from "react"

import { EMPTY_STORED_FILTER, filterCount, filterWords, type Filter, type FilterAdapter, type PageFilterStore, type StoredFilter } from "./filters"
import { Icon } from "./icons"
import { Chip } from "./primitives"

export type PageFilter = {
  readonly stored: StoredFilter
  readonly ready: boolean
  readonly failure: string | null
  readonly change: (next: StoredFilter) => void
}

export type PageFilterOpening = {
  readonly seed: StoredFilter | null
  readonly override: Filter | null
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export function usePageFilter(store: PageFilterStore, page: string, opening: PageFilterOpening): PageFilter {
  const [stored, setStored] = useState<StoredFilter>(opening.seed ?? EMPTY_STORED_FILTER)
  const [ready, setReady] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const latest = useRef(opening)
  latest.current = opening
  const seeded = opening.seed !== null
  const overrideKey = opening.override === null ? null : JSON.stringify(opening.override)
  useEffect(() => {
    const { seed, override } = latest.current
    if (seed === null) return
    let live = true
    store.read(page).then(
      (found) => {
        if (!live) return
        const base = found ?? seed
        const next = override === null ? base : { ...base, current: override }
        setStored(next)
        setReady(true)
        const writes = found === null ? seed !== EMPTY_STORED_FILTER || override !== null : override !== null
        if (writes) store.write(page, next).catch((error: unknown) => { if (live) setFailure(messageOf(error)) })
      },
      (error: unknown) => {
        if (!live) return
        setStored(override === null ? seed : { ...seed, current: override })
        setReady(true)
        setFailure(messageOf(error))
      },
    )
    return () => { live = false }
  }, [store, page, seeded, overrideKey])
  const change = useCallback((next: StoredFilter) => {
    setStored(next)
    setFailure(null)
    store.write(page, next).catch((error: unknown) => setFailure(messageOf(error)))
  }, [store, page])
  return { stored, ready, failure, change }
}

export function FiltersButton<Item>({ adapter, stored, onOpen, disabled = false }: {
  readonly adapter: FilterAdapter<Item>
  readonly stored: StoredFilter
  readonly onOpen: () => void
  readonly disabled?: boolean
}) {
  const count = filterCount(adapter, stored.current)
  return (
    <button type="button" aria-haspopup="dialog" aria-label="Filters" disabled={disabled}
      className="inline-flex h-7 flex-none cursor-pointer appearance-none items-center gap-1 whitespace-nowrap rounded-press border border-solid border-line bg-transparent px-2 text-note text-muted hover:bg-hover hover:text-ink focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-40"
      onClick={onOpen}><Icon name="search" size={13} /> Filters{count > 0 ? ` · ${count}` : ""}</button>
  )
}

export function FilterReadout<Item>({ adapter, filter }: {
  readonly adapter: FilterAdapter<Item>
  readonly filter: PageFilter
}) {
  const words = filterWords(adapter, filter.stored.current)
  if (words.length === 0 && filter.failure === null) return null
  const clauses = [...new Set(words.map((word) => word.clause))]
  return (
    <span aria-label="Applied filters" data-filter-readout="" className="flex flex-wrap items-center gap-1 text-note text-muted">
      {clauses.map((clause, index) => (
        <Fragment key={clause}>
          {index > 0 && clause >= 0 ? <span className="text-faint">or</span> : null}
          {words.filter((word) => word.clause === clause).map((word) => <Chip key={word.text} mono={false}>{word.text}</Chip>)}
        </Fragment>
      ))}
      {filter.failure === null ? null : <span role="alert" className="text-red">{`Not saved: ${filter.failure}`}</span>}
    </span>
  )
}
