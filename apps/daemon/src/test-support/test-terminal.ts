import type { RetirableTerminalSpawn } from "../../../../packages/tend/src/index"

/** Small fake-adapter operation used by tests whose process settles at once. */
export const fakeTerminalSpawn = (
  result: string | Promise<string>,
  retire: (terminalSessionId: string) => Promise<void> = async () => {},
): RetirableTerminalSpawn => {
  const settledResult = Promise.resolve(result)
  let retirement: Promise<void> | undefined
  return {
    result: settledResult,
    retire: () => {
      retirement ??= settledResult.then(retire, async () => {})
      return retirement
    },
  }
}

/** Delay starting a fake operation while preserving retirement ownership. */
export const gatedTerminalSpawn = (
  gate: Promise<void>,
  start: () => RetirableTerminalSpawn,
): RetirableTerminalSpawn => {
  let inner: RetirableTerminalSpawn | undefined
  let retirementRequested = false
  let retirement: Promise<void> | undefined
  const result = gate.then(async () => {
    if (retirementRequested) {
      throw new Error("The terminal adapter did not answer within 5 seconds.")
    }
    inner = start()
    return inner.result
  })
  return {
    result,
    retire: () => {
      retirementRequested = true
      retirement ??= inner?.retire() ?? Promise.resolve()
      return retirement
    },
  }
}
