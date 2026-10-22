import { expect, test } from "bun:test"

import type { Session, Trouble } from "./memory"
import { stuckToLead, type StuckSubject } from "./station-trouble"

const SUBJECT: StuckSubject = { key: "412", whole: "pr", label: "#412", title: "Emit events", inspect: { verb: "inspectPr", input: "pr: 412" }, stopped: "at this head", extra: [] }
const EFFECT: Trouble<"fix"> = { kind: "effect", lane: "fix", at: "h1", since: 0, attempts: 1, retryable: false, why: "the answer was lost", wait: 0, routed: false }

test("an effect's mail names what the station did and where, in the station's own words", async () => {
  const mailed: { body: string; requestId: string }[] = []
  const onStuck = stuckToLead<{ memory: { sessions: Partial<Record<"fix", Session>> } }, "fix">({ name: "PRs", verb: "posted", place: "GitHub" }, () => SUBJECT)
  await onStuck({ memory: { sessions: {} } }, EFFECT, { lead: { mail: async (body, requestId) => { mailed.push({ body, requestId }) } } })
  expect(mailed).toEqual([{
    body: [
      "Station trouble on #412 (Emit events, fix lane): the station cannot tell whether what it posted reached GitHub.",
      "What failed: the answer was lost",
      "Retrying cannot fix it; the station stopped trying at this head.",
      "Its transcript: inspectPr {pr: 412, lane: \"fix\"}.",
    ].join("\n"),
    requestId: "station-trouble-412-effect-fix-0",
  }])
})
