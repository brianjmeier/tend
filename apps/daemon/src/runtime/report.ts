
import { daemonLog } from "./daemon-log"

export type Report = (message: string, detail?: unknown) => void

export const report: Report = (message, detail) => daemonLog.error(message, detail)

export const reporterOf = (own: Report | undefined): Report => own ?? report

export const reportFailure = (message: string, to: Report = report) =>
  (error: unknown): void => { to(message, error) }

export type StateReport = {
  note(message: string, detail?: unknown): void
  settled(): void
}

const detailOf = (detail: unknown): string => {
  if (!(detail instanceof Error)) return String(detail)
  const own = `${detail.name}: ${detail.message}`
  if (!(detail instanceof AggregateError)) return own
  return [own, ...detail.errors.map(detailOf)].join("\n")
}

const stateOf = (message: string, detail: unknown): string => `${message}\n${detailOf(detail)}`

export const reportOnChange = (to: Report): StateReport => {
  let last: string | undefined
  return {
    note: (message, detail) => {
      const state = stateOf(message, detail)
      if (state === last) return
      last = state
      to(message, detail)
    },
    settled: () => { last = undefined },
  }
}

export const reportOnChangeOrEvery = (to: Report, input: { readonly now: () => number; readonly everyMs: number }): StateReport => {
  let last: string | undefined
  let writtenAt = 0
  return {
    note: (message, detail) => {
      const state = stateOf("", detail)
      const at = input.now()
      if (state === last && at - writtenAt < input.everyMs) return
      last = state
      writtenAt = at
      to(message, detail)
    },
    settled: () => { last = undefined },
  }
}
