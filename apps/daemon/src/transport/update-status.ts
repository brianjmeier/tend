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

export const createRemoteUpdateLine = (machineId: string): UpdateLine => {
  const refuse = (): never => speakably(`Tend's update state is known only to the daemon on the computer that runs the Tend app; this daemon runs on ${machineId}.`)
  return { report: refuse, status: refuse }
}
