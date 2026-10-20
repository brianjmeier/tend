import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { SETTLE_REFUSAL } from "../../examples/stations/brian/lib/pending-programs"

test("the station's settle refusal is the words the daemon speaks", () => {
  const daemon = readFileSync(join(import.meta.dir, "../../apps/daemon/src/conversations/conversation-host.ts"), "utf8")
  expect(daemon).toContain(`speakably("${SETTLE_REFUSAL}")`)
})
