import { describe, expect, test } from "bun:test"

import { isTransientFailure, TransientFailure, UNREACHABLE_AFTER_MS } from "./connection-state"
import { createRideOut, SustainedAway } from "./ride-out"
import { testClock } from "./test-clock"

const rideOutOn = () => {
  const clock = testClock({ startsAt: 0 })
  let minted = 0
  const rideOut = createRideOut({ clock, mintInvocationId: () => `inv-${++minted}` })
  const drive = async <T>(running: Promise<T>): Promise<T> => {
    let settled = false
    const outcome = running.finally(() => { settled = true })
    void outcome.catch(() => undefined)
    while (!settled) {
      await Promise.race([clock.whenPending(pending => pending.length > 0), outcome.catch(() => undefined)])
      if (!settled) await clock.next()
    }
    return outcome
  }
  return { clock, rideOut, minted: () => minted, drive }
}

describe("an action rides a machine's absence out under one invocation id", () => {
  test("a transient refusal is retried with the same id until the machine answers", async () => {
    const { drive, rideOut, minted } = rideOutOn()
    const ids: string[] = []
    let answers = 0
    const pressed = rideOut(async (invocationId) => {
      ids.push(invocationId)
      answers += 1
      if (answers < 4) throw new TransientFailure('The machine "dev-brian" is unreachable.')
      return "pressed"
    })
    await expect(drive(pressed)).resolves.toBe("pressed")
    expect(ids).toEqual(["inv-1", "inv-1", "inv-1", "inv-1"])
    expect(minted()).toBe(1)
  })

  test("a definitive refusal fails at once, without a retry", async () => {
    const { rideOut } = rideOutOn()
    let attempts = 0
    const refused = rideOut(async () => {
      attempts += 1
      throw new Error("The station refused.")
    })
    await expect(refused).rejects.toThrow("The station refused.")
    expect(attempts).toBe(1)
  })

  test("past the two-minute window the action fails for the person to see, no longer as a transient", async () => {
    const { clock, drive, rideOut } = rideOutOn()
    let attempts = 0
    let lastAttemptAt = 0
    const pressed = rideOut(async () => {
      attempts += 1
      lastAttemptAt = clock.now()
      throw new TransientFailure('The machine "dev-brian" is unreachable.')
    })
    const failure = await drive(pressed).catch((error: unknown) => error)
    expect(lastAttemptAt).toBeGreaterThanOrEqual(UNREACHABLE_AFTER_MS)
    expect(lastAttemptAt).toBeLessThan(UNREACHABLE_AFTER_MS + 15_000)
    expect(failure).toBeInstanceOf(SustainedAway)
    expect(isTransientFailure(failure)).toBe(false)
    expect((failure as Error).message).toBe('The machine "dev-brian" is unreachable.')
    expect(attempts).toBeGreaterThan(5)
  })

  test("attempts that each hang for minutes count toward the window, so the action fails within it instead of riding out for as long as the machine stalls", async () => {
    const { clock, drive, rideOut } = rideOutOn()
    let attempts = 0
    const pressed = rideOut(async () => {
      attempts += 1
      await clock.wait(60_000)
      throw new TransientFailure('The machine "dev-brian" is unreachable.')
    })
    const failure = await drive(pressed).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(SustainedAway)
    expect(attempts).toBe(2)
    expect(clock.now()).toBeLessThan(UNREACHABLE_AFTER_MS + 60_000)
  })
})
