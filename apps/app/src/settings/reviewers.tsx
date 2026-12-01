import type { Call } from "../../../../packages/client/src/index"
import type { TendyId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"

export function Reviewers(_: { readonly data: Data; readonly now: number; readonly call: Call; readonly onOpen: (tendy: TendyId) => void }) {
  return null
}
