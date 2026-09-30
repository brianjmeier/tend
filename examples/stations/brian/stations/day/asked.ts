// asked.ts — what Day asked the publisher, as one pass reads it off `ctx.asked` (tend.requests, SDK-08): each request's outcome by its id; and a request Day is to open, under its own key. Plain data: the verbs are station.ts's. Imports lib/request-pass (types only).

import type { Outcome } from "./lib/request-pass"

/** Where each request Day opened stands, by its id. */
export type Asked = ReadonlyMap<string, Outcome<unknown>>

/** A request Day opens with the publisher: its kind and input are the two stations' business, its id Day's key. */
export type Opening = { id: string; kind: string; input: unknown }

export const NOTHING_ASKED: Asked = new Map()
