import { describe, expect, test } from "bun:test"

import { rewriteRemoteStateDocumentV1 } from "./remote-state-migration"
import type { SessionRecord, StateDocument } from "./state-document"

const sourceRoot = "/tmp/tend-daemon-1000"
const targetState = "/home/brian/.local/share/dev.michiadas.tend/state"

const conversation = (id: string): SessionRecord => {
  const sessionFile = `${sourceRoot}/conversations/${id}.jsonl`
  return {
    id,
    displayName: id,
    alive: false,
    machine: "brian@dev.internal",
    terminal: "pi",
    terminalSessionId: null,
    token: `token-${id}`,
    launch: {
      executable: "/usr/bin/pi",
      args: ["--session", sessionFile, `opaque=${sourceRoot}`],
      cwd: `${sourceRoot}/opaque-cwd`,
      env: { OPAQUE_PATH: `${sourceRoot}/opaque-env` },
    },
    card: {
      context: { opaque: `${sourceRoot}/opaque-card` },
      agent: null,
    },
    run: {
      kind: "conversation",
      program: "pi",
      sessionFile,
      summary: {
        status: "exited",
        revision: 7,
        epoch: 2,
        pendingRequests: 0,
      },
      restedByDaemon: true,
    },
  }
}

const document = (): StateDocument => ({
  revision: 19,
  contexts: [
    {
      id: "workers",
      title: "Workers",
      updatedRevision: 18,
      draw: { opaque: `${sourceRoot}/opaque-draw` },
      view: null,
      pendingVersion: null,
      conditions: [],
      sessions: [conversation("active")],
    },
  ],
  archived: [
    { contextId: "workers", session: conversation("archived") },
  ],
  invocations: {
    "inv-1": {
      outcome: "result",
      result: { opaque: `${sourceRoot}/opaque-invocation` },
    },
  },
  retainedInvocations: ["inv-1"],
})

describe("remote durable-state migration", () => {
  test("only typed active and archived conversation paths move to persistent state", () => {
    const source = document()
    const before = JSON.stringify(source)

    const migrated = rewriteRemoteStateDocumentV1({
      remoteUid: "1000",
      legacyStateDirectory: sourceRoot,
      persistentStateDirectory: targetState,
      document: source,
    })

    const active = migrated.contexts[0]!.sessions[0]!
    const archived = migrated.archived[0]!.session
    expect(active.run?.kind === "conversation" && active.run.sessionFile).toBe(
      `${targetState}/conversations/active.jsonl`,
    )
    expect(archived.run?.kind === "conversation" && archived.run.sessionFile).toBe(
      `${targetState}/conversations/archived.jsonl`,
    )
    expect(active.launch.args).toEqual([
      "--session",
      `${targetState}/conversations/active.jsonl`,
      `opaque=${sourceRoot}`,
    ])
    expect(archived.launch.args).toEqual([
      "--session",
      `${targetState}/conversations/archived.jsonl`,
      `opaque=${sourceRoot}`,
    ])
    expect({
      cwd: active.launch.cwd,
      env: active.launch.env,
      card: active.card,
      draw: migrated.contexts[0]!.draw,
      invocations: migrated.invocations,
      revision: migrated.revision,
      token: active.token,
    }).toEqual({
      cwd: `${sourceRoot}/opaque-cwd`,
      env: { OPAQUE_PATH: `${sourceRoot}/opaque-env` },
      card: {
        context: { opaque: `${sourceRoot}/opaque-card` },
        agent: null,
      },
      draw: { opaque: `${sourceRoot}/opaque-draw` },
      invocations: {
        "inv-1": {
          outcome: "result",
          result: { opaque: `${sourceRoot}/opaque-invocation` },
        },
      },
      revision: 19,
      token: "token-active",
    })
    expect(JSON.stringify(source)).toBe(before)
  })

  test("missing, duplicate, or out-of-root transcript bindings are refused", () => {
    const missing = document()
    missing.contexts[0]!.sessions[0]!.launch.args = ["--session"]
    const duplicate = document()
    const duplicateSession = duplicate.contexts[0]!.sessions[0]!
    duplicateSession.launch.args!.push(
      (duplicateSession.run as { sessionFile: string }).sessionFile,
    )
    const outside = document()
    ;(
      outside.contexts[0]!.sessions[0]!.run as { sessionFile: string }
    ).sessionFile = "/home/brian/other.jsonl"

    for (const refused of [missing, duplicate, outside]) {
      expect(() =>
        rewriteRemoteStateDocumentV1({
          remoteUid: "1000",
          legacyStateDirectory: sourceRoot,
          persistentStateDirectory: targetState,
          document: refused,
        }),
      ).toThrow("The remote state migration was refused.")
    }
  })
})
