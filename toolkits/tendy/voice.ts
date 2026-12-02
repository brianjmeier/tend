export const SPROUT = ""
export const SIGN_OFFS: readonly string[] = []
export const LOADING_PHRASES: readonly string[] = []
export const CLOSING_VERBS: readonly string[] = []
export const CATCHES: readonly string[] = []

export type Reply = { readonly kind: "fixed"; readonly commit: string } | { readonly kind: "left as it is" } | { readonly kind: "asked"; readonly login: string | null }

export type Stance = "approve" | "request-changes" | "comment"

export const goodbyeOf = (_seed: number): string => ""

export const replied = (_reply: Reply, _seed: number, _words: string): string => ""

export const commented = (_words: string): string => ""

export const reviewOpening = (_stance: Stance, _commit: string): string => ""

export const progressOf = (_seed: number, _edit: number, _lines: readonly string[], _ended: string | null): string => ""

export const movedToDraft = (_unmet: readonly string[], _release: string): string => ""

export const movedToReady = ""

export const rulesChanged = (_by: string, _changed: string, _waits: string): string => ""
