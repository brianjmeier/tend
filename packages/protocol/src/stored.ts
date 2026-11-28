import { json, nullable, struct, text, type Json } from "./decode"

export const STORED_NAME_BYTES = 200

export const STORED_FACT_BYTES = 16 * 1024

export const STORED_FACTS = 256

export const STORED_WAIT_MS = 25_000

export type StoredOf = { readonly key: string }

export const storedOf = struct<StoredOf>({ key: text })

export type StoredWrite = { readonly key: string; readonly value: Json | null }

export const storedWrite = struct<StoredWrite>({ key: text, value: nullable(json) })

export type StoredNext = { readonly key: string; readonly held: Json | null }

export const storedNext = struct<StoredNext>({ key: text, held: nullable(json) })

export type StoredFact = { readonly value: Json | null }

export const storedFact = struct<StoredFact>({ value: nullable(json) })
