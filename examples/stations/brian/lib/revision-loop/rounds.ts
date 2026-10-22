import type { Receipt } from "../rules-engine"

export const APPROVED = "approved"
export const MAX_ROUNDS = 3

type Credit = Pick<Receipt, "assignmentId" | "scope">

export const roundsIn = (receipts: readonly Credit[]): number => new Set(receipts.map((receipt) => receipt.assignmentId)).size
