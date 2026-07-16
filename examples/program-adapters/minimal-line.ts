import { fileURLToPath } from "node:url"
import { Effect } from "effect"

import type {
  SessionActivity,
  SessionLaunch,
  SessionProgramAdapter,
  StartTendDaemonOptions,
} from "../../src/index"

export const MINIMAL_LINE_ADAPTER_KEY = "minimal-line"

export interface MinimalLineHarnessClient {
  readonly reportActivity: (
    activity: SessionActivity,
  ) => Promise<unknown>
}

export interface RunMinimalLineHarnessOptions {
  readonly client: MinimalLineHarnessClient
  readonly lines: AsyncIterable<string>
  readonly write: (text: string) => void
}

export const runMinimalLineHarness = async ({
  client,
  lines,
  write,
}: RunMinimalLineHarnessOptions): Promise<void> => {
  await client.reportActivity("idle")
  for await (const source of lines) {
    const input = source.trim()
    if (input.length === 0) continue
    if (input === "/exit") return
    await client.reportActivity("running")
    write(`minimal-line received: ${input}\n`)
    await client.reportActivity("idle")
  }
}

export const createMinimalLineLaunch = (
  sessionId: string,
): SessionLaunch => ({
  executable: "/usr/bin/env",
  args: [
    "bun",
    fileURLToPath(new URL("./minimal-line-entry.ts", import.meta.url)),
    "--session-id",
    sessionId,
  ],
  adapterKey: MINIMAL_LINE_ADAPTER_KEY,
})

/**
 * The minimal harness has no separate process or history beyond its Zellij
 * session. Retaining history therefore requires no program-specific mutation;
 * Tend closes the owning Zellij transport immediately after this checkpoint.
 */
export const minimalLineProgramAdapter: SessionProgramAdapter = {
  close: () => Effect.void,
}

/** Pass this public configuration directly as `startTendDaemon({ sessions })`. */
export const minimalLineDaemonSessions = {
  programAdapters: {
    [MINIMAL_LINE_ADAPTER_KEY]: minimalLineProgramAdapter,
  },
} satisfies NonNullable<StartTendDaemonOptions["sessions"]>
