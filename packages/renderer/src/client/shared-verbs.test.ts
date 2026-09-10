import { describe, expect, test } from "bun:test"

import { wireVerbs } from "./shared-verbs"

describe("the closed-board archive port", () => {
  test("reads summaries and restores through the ordinary board patch", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return name === "boards.archived"
        ? {
            boards: [
              {
                sessionId: "sess-plan",
                boardId: "cycle-26-priorities",
                name: "Cycle 26 Priorities",
              },
            ],
          }
        : {}
    })

    expect(await ports.boardArchive.archived("sess-plan")).toEqual([
      {
        sessionId: "sess-plan",
        boardId: "cycle-26-priorities",
        name: "Cycle 26 Priorities",
      },
    ])
    await ports.boardArchive.restore("sess-plan", "cycle-26-priorities")

    expect(calls).toEqual([
      { name: "boards.archived", body: { session: "sess-plan" } },
      {
        name: "board.patch",
        body: {
          session: "sess-plan",
          board: "cycle-26-priorities",
          ops: [{ op: "restore" }],
        },
      },
    ])
  })

  test("refuses a malformed archive answer before the drawer sees it", async () => {
    const ports = wireVerbs(async () => ({
      boards: [{ sessionId: "sess-plan", boardId: 26 }],
    }))

    await expect(ports.boardArchive.archived("sess-plan")).rejects.toThrow(
      /malformed archived-boards list/,
    )
  })
})

/* The desk a session was left on (DK-08): the shell's job is to carry the
   desk's bytes to the daemon and read none of them. */
describe("the desk a session was left on", () => {
  test("goes to the daemon exactly as the desk wrote it, and null forgets it", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return {}
    })
    const bytes = 'not json { "opened": \u27e8desk\u27e9'
    await ports.sessions.desk("sess-a1", bytes)
    await ports.sessions.desk("sess-a1", null)
    expect(calls).toEqual([
      { name: "sessions.desk", body: { id: "sess-a1", desk: bytes } },
      { name: "sessions.desk", body: { id: "sess-a1", desk: null } },
    ])
  })
})

describe("the machine file upload", () => {
  test("uploads bytes to the named machine and decodes its opaque handle", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return {
        type: "file",
        machine: "dev@host",
        id: "hosted-notes.txt",
        name: "notes.txt",
        mimeType: "text/plain",
        sizeBytes: 5,
      }
    })

    await expect(
      ports.machineFiles.upload("dev@host", {
        name: "notes.txt",
        mimeType: "text/plain",
        sizeBytes: 5,
        data: "bm90ZXM=",
      }),
    ).resolves.toEqual({
      type: "file",
      machine: "dev@host",
      id: "hosted-notes.txt",
      name: "notes.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
    })
    expect(calls).toEqual([
      {
        name: "machines.upload",
        body: {
          machine: "dev@host",
          name: "notes.txt",
          mimeType: "text/plain",
          sizeBytes: 5,
          data: "bm90ZXM=",
        },
      },
    ])
  })

  test("discards an uploaded handle on its owning machine", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return null
    })
    const uploaded = {
      type: "file" as const,
      machine: "dev@host",
      id: "hosted-notes.txt",
      name: "notes.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
    }

    await ports.machineFiles.discard(uploaded)

    expect(calls).toEqual([{ name: "machines.discard", body: uploaded }])
  })
})

describe("the user's hand on contexts.load (CB-01)", () => {
  const request = {
    requestId: "new-context-1",
    source: { machine: "local" as const, directory: "/Users/sample/src/tend/examples/contexts/context-builder" },
    destinationName: "context-builder",
    operation: { kind: "create" as const },
  }

  test("rides contexts.load whole and decodes the receipt", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return {
        requestId: "new-context-1",
        contextId: "context-builder",
        sourceDigest: "a".repeat(64),
        destinationName: "context-builder",
        activation: { machine: "local", fingerprint: "fp-1", revision: 1 },
        viewStatus: "absent",
      }
    })

    expect(await ports.loadContext(request)).toEqual({
      requestId: "new-context-1",
      contextId: "context-builder",
      destinationName: "context-builder",
      activation: { machine: "local", fingerprint: "fp-1", revision: 1 },
      viewStatus: "absent",
    })
    expect(calls).toEqual([{ name: "contexts.load", body: request }])
  })

  test("refuses a malformed receipt before the page opens anything", async () => {
    const ports = wireVerbs(async () => ({ contextId: "context-builder" }))
    await expect(ports.loadContext(request)).rejects.toThrow(/malformed context load receipt/)
  })
})
