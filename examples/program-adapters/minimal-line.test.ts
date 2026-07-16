import { expect, test } from "bun:test"
import { Effect } from "effect"

import {
  createMinimalLineLaunch,
  minimalLineDaemonSessions,
  MINIMAL_LINE_ADAPTER_KEY,
  minimalLineProgramAdapter,
  runMinimalLineHarness,
} from "./minimal-line"

async function* inputs() {
  yield ""
  yield "Review the adapter tracer."
  yield "/exit"
  yield "must not run"
}

test("the minimal second harness launches, accepts input, and reports activity", async () => {
  const activities: string[] = []
  const output: string[] = []

  await runMinimalLineHarness({
    client: {
      reportActivity: async (activity) => {
        activities.push(activity)
      },
    },
    lines: inputs(),
    write: (text) => output.push(text),
  })

  const launch = createMinimalLineLaunch("worker-1")
  expect(launch).toMatchObject({
    executable: "/usr/bin/env",
    adapterKey: MINIMAL_LINE_ADAPTER_KEY,
  })
  expect(launch.args).toEqual([
    "bun",
    expect.stringContaining("minimal-line-entry.ts"),
    "--session-id",
    "worker-1",
  ])
  expect(activities).toEqual(["idle", "running", "idle"])
  expect(output).toEqual([
    "minimal-line received: Review the adapter tracer.\n",
  ])
  expect(minimalLineDaemonSessions).toEqual({
    programAdapters: {
      [MINIMAL_LINE_ADAPTER_KEY]: minimalLineProgramAdapter,
    },
  })
  await expect(
    Effect.runPromise(
      minimalLineProgramAdapter.close({
        archiveOperationId: "archive-tend-worker-1",
        retainHistory: true,
        sessionId: "worker-1",
        zellijSessionId: "tend-worker-1",
      }),
    ),
  ).resolves.toBeUndefined()
})
