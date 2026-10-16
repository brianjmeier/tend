import type { TendArchiveRefusal } from "./client"
import { hasExactKeys, isRecord } from "./wire-vocabulary"

export type DeleteArchivedReceipt = {
  readonly deleted: number
  readonly alreadyDeleting: number
  readonly refused: readonly TendArchiveRefusal[]
}

export const MALFORMED_DELETE_RECEIPT = "The daemon answered a malformed archived-session delete receipt."

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0

const isRefusal = (value: unknown): value is TendArchiveRefusal =>
  isRecord(value) &&
  hasExactKeys(value, ["id", "title", "reason"]) &&
  typeof value.id === "string" &&
  typeof value.title === "string" &&
  typeof value.reason === "string"

export const decodeDeleteArchivedReceipt = (
  value: unknown,
  refusedReceipt: string,
): DeleteArchivedReceipt => {
  if (
    !isRecord(value) ||
    !isCount(value.deleted) ||
    !isCount(value.alreadyDeleting) ||
    !Array.isArray(value.refused) ||
    !value.refused.every(isRefusal)
  ) {
    throw new Error(refusedReceipt)
  }
  return {
    deleted: value.deleted,
    alreadyDeleting: value.alreadyDeleting,
    refused: value.refused.map(({ id, title, reason }) => ({ id, title, reason })),
  }
}
