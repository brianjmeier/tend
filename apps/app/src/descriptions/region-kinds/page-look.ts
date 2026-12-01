import type { Face } from "../../settings/appearance"

export type TokenOf = (token: string) => string

export const PAGE_TOKENS: readonly string[] = []

export const pageLook = (_face: Face, _read: TokenOf): string => ""
