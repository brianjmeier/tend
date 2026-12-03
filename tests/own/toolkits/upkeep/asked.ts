import type { Tend } from "tend"

import type { AskSeen } from "./moves"

export const askKey = (path: string): string => `upkeep:${path}`

export type Asked = (path: string) => AskSeen

export const asksOf = (tend: Tend): Asked => {
  const read = tend.openAsks()
  if (read.kind === "refused") return () => "not readable"
  const open = new Set(read.asks.map((one) => one.key))
  return (path) => (open.has(askKey(path)) ? "open" : "not open")
}
