/** The launcher's plain-JS `REOPEN_LADDER_MS` is a copy of the protocol's;
 *  static files cannot import TypeScript, so this pin is the seam. */
import { expect, test } from "bun:test"

import { REOPEN_LADDER_MS, ladderDelay } from "../../packages/protocol/src/backoff"
import * as launcher from "../../apps/mobile/bootstrap/reconnect.js"

test("the launcher's reopen ladder is the protocol's", () => {
  expect([...launcher.REOPEN_LADDER_MS]).toEqual([...REOPEN_LADDER_MS])
  for (const rung of [0, 2, 4, 9]) {
    expect(launcher.reopenDelay(rung)).toBe(ladderDelay(REOPEN_LADDER_MS, rung))
  }
})
