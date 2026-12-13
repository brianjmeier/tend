import type { Ask, AskId, TendyId } from "../../protocol/src/index"
import type { Caller } from "./ports"

export type OpenAsk = { readonly key: string; readonly ask: AskId }

export type OpenAsksRead = { readonly kind: "asks"; readonly asks: readonly OpenAsk[] } | { readonly kind: "refused"; readonly why: string }

export const OPEN_ASKS_OF_ITS_TENDY = "open asks are read by a Tendy, of its own, or by a toolkit's own code, of its garden's Tendy: the person and a supervisor read none"

const readerOf = (caller: Caller): TendyId | null => {
  if (caller.kind === "tendy") return caller.who.tendy
  if (caller.kind === "toolkit") return caller.garden
  return null
}

const isOpenOf = (tendy: TendyId) => (ask: Ask): ask is Ask & { readonly key: string } => ask.from === tendy && ask.askedBy === "tendy" && ask.key !== null

export const openAsksOf = (caller: Caller, open: readonly Ask[]): OpenAsksRead => {
  const tendy = readerOf(caller)
  if (tendy === null) return { kind: "refused", why: OPEN_ASKS_OF_ITS_TENDY }
  return { kind: "asks", asks: open.filter(isOpenOf(tendy)).map((ask) => ({ key: ask.key, ask: ask.id })) }
}
