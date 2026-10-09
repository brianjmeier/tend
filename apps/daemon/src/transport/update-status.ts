import { speakably } from "../../../../packages/protocol/src/errors"
import type { UpdateStatusAnswer } from "../../../../packages/tend/src/index"

export type UpdateLine = {
  report(line: string): void
  status(): UpdateStatusAnswer
}

export const createUpdateLine = (): UpdateLine => {
  let reported: string | undefined
  return {
    report: line => { reported = line },
    status: () => reported === undefined
      ? speakably("The Tend app has not reported its update state to this daemon.")
      : { line: reported },
  }
}
