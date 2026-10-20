import type { Receipt } from "../rules-engine"

export const APPROVED = "approved"
export const MAX_ROUNDS = 3

type Credit = Pick<Receipt, "assignmentId" | "scope">

export const roundsIn = (receipts: readonly Credit[]): number => new Set(receipts.map((receipt) => receipt.assignmentId)).size
export const isApprovedIn = (receipts: readonly Credit[]): boolean => receipts.at(-1)?.scope === APPROVED
export const isRoundOwed = (loop: { readonly approved: boolean; readonly rounds: number }): boolean => !loop.approved && loop.rounds < MAX_ROUNDS
