/** `runtime/deadline.ts` and the launcher's `bootstrap/deadline.js` are one
 *  contract in two languages; this table is what both must answer. */
import { describe, expect, test } from "bun:test"

import * as daemon from "../../apps/daemon/src/runtime/deadline"
import * as launcher from "../../apps/mobile/bootstrap/deadline.js"

type Twin = {
  withDeadline: typeof daemon.withDeadline
  DeadlineExceeded: typeof daemon.DeadlineExceeded
}

const twins: ReadonlyArray<[string, Twin]> = [
  ["runtime/deadline.ts", daemon],
  /* Plain JS: the inferred signature is looser than the TypeScript one. */
  ["bootstrap/deadline.js", launcher as unknown as Twin],
]

describe.each(twins)("%s", (_name, twin) => {
  const scheduled: Array<{ callback: () => void; delayMs: number; cleared: boolean }> = []
  const timers = {
    setTimeout: (callback: () => void, delayMs: number) => {
      const entry = { callback, delayMs, cleared: false }
      scheduled.push(entry)
      return entry
    },
    clearTimeout: (handle: unknown) => { if (handle) (handle as { cleared: boolean }).cleared = true },
  }

  test("answers the work and clears the timer", async () => {
    scheduled.length = 0
    await expect(twin.withDeadline(Promise.resolve("ok"), { ms: 10, timers })).resolves.toBe("ok")
    expect(scheduled.map((entry) => [entry.delayMs, entry.cleared])).toEqual([[10, true]])
  })

  test("default expiry is DeadlineExceeded with the bound", async () => {
    scheduled.length = 0
    const waited = twin.withDeadline(new Promise<never>(() => {}), { ms: 3, timers })
    scheduled[0]!.callback()
    const error = await waited.catch((e: unknown) => e)
    expect(error).toBeInstanceOf(twin.DeadlineExceeded)
    expect((error as { deadlineMs: number }).deadlineMs).toBe(3)
    expect((error as Error).message).toBe("The wait exceeded its 3 ms deadline.")
  })

  test("`expired` returns a value or throws the caller's own", async () => {
    scheduled.length = 0
    const value = twin.withDeadline(new Promise<boolean>(() => {}), { ms: 1, timers, expired: () => false })
    scheduled[0]!.callback()
    await expect(value).resolves.toBe(false)
    const own = new Error("own")
    const refused = twin.withDeadline(new Promise<never>(() => {}), { ms: 1, timers, expired: () => { throw own } })
    scheduled[1]!.callback()
    await expect(refused).rejects.toBe(own)
  })
})
