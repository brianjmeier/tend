import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { orderedAfter, type After, type TendyId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"

type Tendies = Data["tendies"]

type Placing = { readonly tendy: TendyId; readonly after: After; readonly landed: boolean }

const placed = (tendies: Tendies, { tendy, after }: Placing): Tendies => {
  const byId = new Map(tendies.map((one) => [one.id, one]))
  const moving = byId.get(tendy)
  if (moving === undefined || (after !== "first" && !byId.has(after))) return tendies
  const parent = moving.parent
  byId.set(tendy, { ...moving, sidebar: { ...moving.sidebar, pinned: true } })
  return orderedAfter(
    tendies.map((one) => one.id),
    tendy,
    after,
    (id) => byId.get(id)?.parent === parent,
  ).map((id) => byId.get(id)!)
}

export const withPlacing = (data: Data, placing: readonly Placing[]): Data => (placing.length === 0 ? data : { ...data, tendies: placing.reduce(placed, data.tendies) })

const settles = (tendies: Tendies, one: Placing): boolean => placed(tendies, one).every((tendy, at) => tendy.id === tendies[at]!.id && tendy.sidebar.pinned === tendies[at]!.sidebar.pinned)

export type Ordering = (tendy: TendyId, after: After, landed: Promise<boolean>) => void

const NONE: readonly Placing[] = []

export const useOrdering = (data: Data | null): { readonly shown: Data | null; readonly ordering: Ordering } => {
  const [placing, setPlacing] = useState(NONE)
  const tendies = data?.tendies ?? null
  const latest = useRef(tendies)
  latest.current = tendies
  useEffect(() => {
    setPlacing((held) => (held.some((one) => one.landed) ? held.filter((one) => !one.landed) : held))
  }, [tendies])
  const ordering: Ordering = useCallback((tendy, after, landed) => {
    const asked: Placing = { tendy, after, landed: false }
    setPlacing((held) => [...held, asked])
    const back = (): void => setPlacing((held) => held.filter((one) => one !== asked))
    void landed.then((done) => {
      if (!done) return back()
      const now = latest.current
      if (now !== null && settles(now, asked)) return back()
      setPlacing((held) => held.map((one) => (one === asked ? { ...one, landed: true } : one)))
    }, back)
  }, [])
  const shown = useMemo(() => (data === null ? null : withPlacing(data, placing)), [data, placing])
  return { shown, ordering }
}
