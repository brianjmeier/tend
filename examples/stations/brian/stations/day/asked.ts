
import type { Outcome } from "./lib/request-pass"

export type Asked = ReadonlyMap<string, Outcome<unknown>>

export type Opening = { id: string; kind: string; input: unknown }

export const NOTHING_ASKED: Asked = new Map()
