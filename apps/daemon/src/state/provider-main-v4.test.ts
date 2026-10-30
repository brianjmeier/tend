import { describe, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { encodeStateDocumentFile, NO_ADDED_ACCOUNTS, restoreStateDocument, STATE_DOCUMENT_SCHEMA_VERSION } from "./state-document-version"
import { versionsFrom } from "../test-support/state-ladder"

const stationSpelled = (value: unknown): ReturnType<typeof JSON.parse> =>
  JSON.parse(JSON.stringify(value).replaceAll('"kind":"context"', '"kind":"station"').replaceAll('"contextId":', '"stationId":'))

describe("the provider migration from a main schema-v4 file", () => {
  test("preserves SDK-08 requests and their opaque bodies while advancing the provider rungs", async () => {
    const raw = JSON.parse(await readFile(join(import.meta.dir, "fixtures", "v4-before-providers.json"), "utf8"))
    const restored = restoreStateDocument(raw, {
      now: Date.parse("2026-09-24T12:00:00Z"),
      buildId: "0.0.1-alpha.46",
      homeAccounts: NO_ADDED_ACCOUNTS,
    })

    expect(restored.schemaVersion).toBe(4)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(4))
    expect(restored.document.requests).toEqual(stationSpelled(raw.requests))
    expect(restored.document.stations[0]!.sessions[0]!.run).toMatchObject({
      kind: "conversation",
      program: "pi",
      sessionFile: "/state/conversations/conv-1/session.jsonl",
      summary: { status: "waiting", ask: { requestId: "ask-1", kind: "select" } },
    })
    expect(restored.document.stations[0]!.sessions[0]!.run?.kind === "conversation"
      ? restored.document.stations[0]!.sessions[0]!.run.summary.ask
      : undefined).not.toHaveProperty("options")

    const written = JSON.parse(encodeStateDocumentFile(restored.document, "0.0.1-alpha.46"))
    expect(written.schemaVersion).toBe(STATE_DOCUMENT_SCHEMA_VERSION)
    expect(written.requests).toEqual(stationSpelled(raw.requests))
    expect(restoreStateDocument(written, { now: Date.now(), buildId: "0.0.1-alpha.46", homeAccounts: NO_ADDED_ACCOUNTS }).document)
      .toEqual(restored.document)
  })
})
