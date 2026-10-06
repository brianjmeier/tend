import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { ConversationProgram } from "../../../tend/src/index"
import type { ProgramMenuTimers } from "../../../kit/src/index"
import { catalogAgeFromInfo, modelsFromInfo, type ModelChoice } from "./use-chat"

export type TargetCatalog = {
  readonly program: string
  readonly status: "loading" | "ok" | "unavailable"
  readonly rows: readonly ModelChoice[]
  readonly selectable: boolean
  readonly retry: boolean
  readonly note?: string
}

const targetCatalogOf = (program: string, answer: unknown): TargetCatalog => {
  const info = typeof answer === "object" && answer !== null ? answer as Record<string, unknown> : {}
  if (info.status !== "ok" || info.sourceProgram !== program) return { program, status: "unavailable", rows: [], selectable: false, retry: true }
  const catalog = catalogAgeFromInfo(answer)
  const age = catalog === null ? "" : !catalog.selectable ? " · too old to select; waiting for refresh" : catalog.stale ? " · may be stale" : ""
  const note = catalog === null ? undefined : `Catalog updated ${catalog.updatedAt.slice(0, 16).replace("T", " ")} UTC${age}`
  return { program, status: "ok", rows: modelsFromInfo(answer), selectable: catalog?.selectable !== false, retry: catalog?.stale === true || catalog?.selectable === false, ...(note === undefined ? {} : { note }) }
}

const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 4_000, 4_000, 4_000] as const

type Owner = {
  readonly catalogs: Map<string, TargetCatalog>
  read(program: string): Promise<TargetCatalog>
}

export function useProgramCatalogs({ sessionId, active, programs, currentProgram, tab, open, load, timers }: {
  readonly sessionId: string
  readonly active: boolean
  readonly programs: readonly ConversationProgram[]
  readonly currentProgram: string
  readonly tab: string
  readonly open: boolean
  readonly load: (program: string, signal: AbortSignal) => Promise<unknown>
  readonly timers: ProgramMenuTimers
}): TargetCatalog | null {
  const [catalogs, setCatalogs] = useState<{ sessionId: string; rows: ReadonlyMap<string, TargetCatalog> }>({ sessionId, rows: new Map() })
  const owner = useRef<Owner | null>(null)
  const loader = useRef(load)
  useLayoutEffect(() => { loader.current = load }, [load])
  const offered = programs.filter(program => program.available && program.id !== currentProgram).map(program => program.id).join("\n")

  useEffect(() => {
    if (!active) { setCatalogs({ sessionId, rows: new Map() }); return }
    let closed = false
    const held = new Map<string, TargetCatalog>()
    const pending = new Map<string, Promise<TargetCatalog>>()
    const reads = new Set<AbortController>()
    const publish = () => { if (!closed) setCatalogs({ sessionId, rows: new Map(held) }) }
    const read = (program: string): Promise<TargetCatalog> => {
      const standing = pending.get(program)
      if (standing !== undefined) return standing
      const controller = new AbortController()
      reads.add(controller)
      if (!held.has(program)) held.set(program, { program, status: "loading", rows: [], selectable: false, retry: false })
      publish()
      const result = Promise.resolve().then(() => loader.current(program, controller.signal)).then(
        answer => targetCatalogOf(program, answer),
        () => ({ program, status: "unavailable" as const, rows: [], selectable: false, retry: true }),
      ).then(next => {
        pending.delete(program)
        reads.delete(controller)
        if (!closed && !controller.signal.aborted) { held.set(program, next); publish() }
        return next
      })
      pending.set(program, result)
      return result
    }
    owner.current = { catalogs: held, read }
    publish()
    return () => {
      closed = true
      for (const read of reads) read.abort()
      held.clear()
      owner.current = null
    }
  }, [sessionId, active])

  useEffect(() => {
    const current = owner.current
    if (current === null) return
    for (const program of offered.split("\n").filter(Boolean)) {
      if (!current.catalogs.has(program)) void current.read(program)
    }
  }, [offered, sessionId, active])

  useEffect(() => {
    const current = owner.current
    if (!active || !open || tab === currentProgram || current === null) return
    let cancelled = false
    let timer: unknown = null
    let retries = 0
    const schedule = (catalog: TargetCatalog) => {
      if (cancelled || !catalog.retry || retries === RETRY_DELAYS_MS.length) return
      timer = timers.setTimeout(() => {
        timer = null
        void current.read(tab).then(schedule)
      }, RETRY_DELAYS_MS[retries++]!)
    }
    const cached = current.catalogs.get(tab)
    if (cached !== undefined && cached.status !== "loading") schedule(cached)
    else void current.read(tab).then(schedule)
    return () => { cancelled = true; if (timer !== null) timers.clearTimeout(timer) }
  }, [active, open, tab, currentProgram, sessionId, timers])

  return active && catalogs.sessionId === sessionId ? catalogs.rows.get(tab) ?? null : null
}
