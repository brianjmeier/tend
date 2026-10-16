import type { DeleteArchivedAnswer } from "../../tend/src/index"
import { decoderWith, expectList } from "./decode"

type Unreachable = { readonly machineId: string; readonly detail: string }

export type DeleteArchivedReceipt = DeleteArchivedAnswer & { readonly unreachable: readonly Unreachable[] }

const d = decoderWith(() => {
  throw new Error("The daemon answered a malformed archived-session delete receipt.")
})

export const unreachableReceipt = (unreachable: readonly Unreachable[]): DeleteArchivedReceipt =>
  ({ deleted: 0, alreadyDeleting: 0, refused: [], unreachable })

export const decodeDeleteArchivedReceipt = (value: unknown): DeleteArchivedReceipt => {
  const receipt = d.expectRecord(value, "receipt")
  d.expectKeys(receipt, ["deleted", "alreadyDeleting", "refused"], ["unreachable"], "receipt")
  return {
    deleted: d.expectNonNegativeInteger(receipt.deleted, "receipt.deleted"),
    alreadyDeleting: d.expectNonNegativeInteger(receipt.alreadyDeleting, "receipt.alreadyDeleting"),
    refused: expectList(receipt.refused, "receipt.refused", d.refuse, (entry, at) => {
      const refusal = d.expectExactRecord(entry, ["id", "title", "reason"], at)
      return {
        id: d.expectString(refusal.id, `${at}.id`),
        title: d.expectString(refusal.title, `${at}.title`),
        reason: d.expectString(refusal.reason, `${at}.reason`),
      }
    }),
    unreachable: expectList(receipt.unreachable ?? [], "receipt.unreachable", d.refuse, (entry, at) => {
      const machine = d.expectExactRecord(entry, ["machineId", "detail"], at)
      return {
        machineId: d.expectString(machine.machineId, `${at}.machineId`),
        detail: d.expectString(machine.detail, `${at}.detail`),
      }
    }),
  }
}
