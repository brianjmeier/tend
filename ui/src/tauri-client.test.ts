import { describe, expect, test } from "bun:test"

import {
  createTauriTendClient,
  type NativeInvoke,
  type TauriTendClientOptions,
} from "./tauri-client"
import { TendMutationError } from "./client"
import { TEND_BUILD_ID } from "../../src/wire-vocabulary"

const makeCanvasHarness = (
  options: Pick<TauriTendClientOptions, "waitBeforeConnectionRecovery"> = {},
) => {
  const channel: { onmessage: (event: unknown) => void } = {
    onmessage: () => undefined,
  }
  const invoke: NativeInvoke = async (command) => {
    if (command === "native_bootstrap") {
      return {
        protocolVersion: 1,
        socketPath: "/private/tmp/tend.sock",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        daemon: { status: "joined" },
        loginAutostartEnabled: false,
      }
    }
    return new Promise(() => undefined)
  }
  const client = createTauriTendClient(invoke, {
    createChannel: () => channel,
    ...options,
  })
  const emit = (...events: readonly unknown[]) => {
    const bytes = new TextEncoder().encode(
      `${events.map((event) => JSON.stringify(event)).join("\n")}\n`,
    )
    channel.onmessage({ kind: "chunk", bytes: Array.from(bytes) })
  }
  return { channel, client, emit }
}

const helloEvent = {
  protocolVersion: 1,
  type: "hello",
  daemonInstanceId: "daemon-1",
  streamId: "stream-1",
  buildId: TEND_BUILD_ID,
  sequence: 0,
} as const

const readyEvent = {
  protocolVersion: 1,
  type: "status",
  daemonInstanceId: "daemon-1",
  streamId: "stream-1",
  sequence: 1,
  status: "ready",
} as const

const exactIssueMessages = {
  "daemon-unavailable": "The Tend daemon is unavailable.",
  "registry-unavailable": "The session registry is unavailable.",
  "contexts-unavailable": "The contexts directory is unavailable.",
  "duplicate-context-id": "Multiple contexts declare the same identity.",
  "context-discovery-failed": "The contexts directory could not be read.",
  "context-reload-failed": "The latest context version could not start.",
  "context-runtime-failed": "Context behavior stopped unexpectedly.",
  "zellij-unavailable": "Zellij state is unavailable.",
  "companion-unavailable": "A companion agent could not answer.",
} as const

const snapshotEvent = (revision: number, sequence: number, title = "Workers") => ({
  protocolVersion: 1,
  type: "snapshot",
  daemonInstanceId: "daemon-1",
  streamId: "stream-1",
  sequence,
  snapshot: {
    revision,
    contexts: [
      {
        id: "workers",
        title,
        availability: "active",
        sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
      },
    ],
  },
})

const daemonResponse = (payload: unknown) => ({
  status: 200,
  contentType: "application/json; charset=utf-8",
  body: Array.from(new TextEncoder().encode(JSON.stringify(payload))),
})

describe("Tauri Tend client adapter", () => {
  test("fetches one session's artifacts lazily through an exact strict native request", async () => {
    const requests: unknown[] = []
    const artifact = {
      sessionId: "agent-a",
      artifactId: "plan",
      title: "Implementation plan",
      lifecycle: "active",
      revision: 1,
      updatedAt: "2026-07-15T12:00:00.000Z",
      document: {
        version: 1,
        rootComponentId: "root",
        components: [
          { id: "root", type: "text-input", properties: { label: "Plan", binding: "plan" } },
        ],
        data: {},
      },
    } as const
    const invoke: NativeInvoke = async (command, args) => {
      expect(command).toBe("native_daemon_request")
      requests.push(args)
      return daemonResponse({
        protocolVersion: 1,
        ok: true,
        result: [artifact],
      })
    }
    const client = createTauriTendClient(invoke)

    await expect(client.inspectArtifacts("agent-a")).resolves.toEqual([
      artifact,
    ])
    expect(requests).toEqual([
      {
        request: {
          method: "GET",
          path: "/v1/sessions/agent-a/artifacts",
        },
      },
    ])
  })

  test("rejects a context board response carrying wire fields outside the protocol", async () => {
    const client = createTauriTendClient(async () =>
      daemonResponse({
        protocolVersion: 1,
        ok: true,
        result: {
          revision: 1,
          document: {
            version: 1,
            rootComponentId: "root",
            components: [{ id: "root", type: "stack" }],
            data: {},
          },
          unexpected: true,
        },
      }),
    )

    await expect(client.inspectContextBoard("workers")).rejects.toMatchObject({
      name: "TendMutationError",
    })
  })

  test("dispatches one typed artifact interaction through the exact owning-session request", async () => {
    const requests: unknown[] = []
    const invoke: NativeInvoke = async (command, args) => {
      expect(command).toBe("native_daemon_request")
      requests.push(args)
      return daemonResponse({
        protocolVersion: 1,
        ok: true,
        result: { delivered: true },
      })
    }
    const client = createTauriTendClient(invoke)
    const interaction = {
      artifactId: "plan",
      artifactRevision: 3,
      componentId: "apply",
      actionId: "apply-plan",
      data: { approved: true },
    } as const

    await expect(
      client.dispatchArtifactInteraction("agent-a", interaction),
    ).resolves.toBeUndefined()
    expect(requests).toEqual([
      {
        request: {
          method: "POST",
          path: "/v1/sessions/agent-a/artifacts/interactions",
          body: Array.from(
            new TextEncoder().encode(JSON.stringify(interaction)),
          ),
        },
      },
    ])
  })

  test("maps an exact stale artifact interaction to reopen guidance", async () => {
    const client = createTauriTendClient(async () => ({
      status: 409,
      contentType: "application/json; charset=utf-8",
      body: Array.from(new TextEncoder().encode(JSON.stringify({
        protocolVersion: 1,
        ok: false,
        error: {
          code: "artifact-revision-conflict",
          message: "The Tend artifact revision has changed.",
        },
      }))),
    }))

    await expect(client.dispatchArtifactInteraction("agent-a", {
      artifactId: "plan",
      artifactRevision: 3,
      componentId: "apply",
      actionId: "apply-plan",
      data: {},
    })).rejects.toMatchObject({
      code: "artifact-revision-conflict",
      message: "That artifact changed. Reopen it before sending the action.",
    })
  })

  test("rejects excess fields in an on-demand artifact document", async () => {
    const client = createTauriTendClient(async () =>
      daemonResponse({
        protocolVersion: 1,
        ok: true,
        result: [
          {
            sessionId: "agent-a",
            artifactId: "plan",
            title: "Implementation plan",
            lifecycle: "active",
            revision: 1,
            updatedAt: "2026-07-15T12:00:00.000Z",
            document: {
              version: 1,
              rootComponentId: "root",
              components: [{ id: "root", type: "canvas", executable: true }],
              data: {},
            },
          },
        ],
      }),
    )

    await expect(client.inspectArtifacts("agent-a")).rejects.toMatchObject({
      code: "protocol-unavailable",
    })
  })

  test("rejects artifact JSON record keys outside the durable protocol", async () => {
    const invalidRecords = [
      Object.fromEntries([["__proto__", "hidden"]]),
      { ["x".repeat(129)]: "too long" },
    ]

    for (const data of invalidRecords) {
      const client = createTauriTendClient(async () =>
        daemonResponse({
          protocolVersion: 1,
          ok: true,
          result: [
            {
              sessionId: "agent-a",
              artifactId: "plan",
              title: "Implementation plan",
              lifecycle: "active",
              revision: 1,
              updatedAt: "2026-07-15T12:00:00.000Z",
              document: {
                version: 1,
                rootComponentId: "root",
                components: [{ id: "root", type: "canvas" }],
                data,
              },
            },
          ],
        }),
      )

      await expect(client.inspectArtifacts("agent-a")).rejects.toMatchObject({
        code: "protocol-unavailable",
      })
    }
  })

  test("attaches a terminal through only the native attachment bridge", async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
    const channel: { onmessage: (event: unknown) => void } = {
      onmessage: () => undefined,
    }
    const events: unknown[] = []
    const client = createTauriTendClient(
      async (command, args) => {
        calls.push({ command, args })
        return undefined
      },
      { createAttachmentChannel: () => channel },
    )

    await client.attachment.attach({
      attachmentId: "review-attachment",
      rows: 30,
      cols: 100,
      onEvent: (event) => events.push(event),
    })
    channel.onmessage({ kind: "chunk", bytes: [104, 105] })
    await client.attachment.write("review-attachment", [104, 101, 108, 112])
    await client.attachment.resize("review-attachment", 32, 112)
    await client.attachment.detach("review-attachment")

    expect(events).toEqual([{ kind: "chunk", bytes: [104, 105] }])
    expect(calls).toEqual([
      {
        command: "native_attachment_attach",
        args: {
          attachmentId: "review-attachment",
          rows: 30,
          cols: 100,
          channel,
        },
      },
      {
        command: "native_attachment_write",
        args: { attachmentId: "review-attachment", bytes: [104, 101, 108, 112] },
      },
      {
        command: "native_attachment_resize",
        args: { attachmentId: "review-attachment", rows: 32, cols: 112 },
      },
      {
        command: "native_attachment_detach",
        args: { attachmentId: "review-attachment" },
      },
    ])
  })

  test("posts a door's answers on the transfer a move already used", async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
    const invoke: NativeInvoke = async (command, args) => {
      calls.push({ command, args })
      return {
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: Array.from(
          new TextEncoder().encode(
            JSON.stringify({
              protocolVersion: 1,
              ok: true,
              result: {
                id: "review-login",
                attachmentId: "attachment-7",
                contextId: "reviewers",
                archived: false,
              },
            }),
          ),
        ),
      }
    }
    const client = createTauriTendClient(invoke)

    await client.transferSession("review-login", "reviewers", { pr: "#479" })
    // A move with no answers keeps posting exactly the body it always did.
    await client.transferSession("review-login", "reviewers", {})

    expect(
      calls.map(({ args }) =>
        new TextDecoder().decode(
          new Uint8Array(
            ((args as { request: { body: number[] } }).request.body),
          ),
        ),
      ),
    ).toEqual([
      '{"sessionId":"review-login","toContextId":"reviewers","data":{"pr":"#479"}}',
      '{"sessionId":"review-login","toContextId":"reviewers"}',
    ])
  })

  test("transfers a session through the exact native daemon request", async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
    const invoke: NativeInvoke = async (command, args) => {
      calls.push({ command, args })
      return {
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: Array.from(
          new TextEncoder().encode(
            JSON.stringify({
              protocolVersion: 1,
              ok: true,
              result: {
                id: "review-login",
                attachmentId: "attachment-7",
                contextId: "workers",
                archived: false,
                lifecycle: "alive",
                activity: "running",
              },
            }),
          ),
        ),
      }
    }
    const client = createTauriTendClient(invoke)

    const result = await client.transferSession("review-login", "workers")

    expect(calls).toEqual([
      {
        command: "native_daemon_request",
        args: {
          request: {
            method: "POST",
            path: "/v1/sessions/transfer",
            body: Array.from(
              new TextEncoder().encode(
                '{"sessionId":"review-login","toContextId":"workers"}',
              ),
            ),
          },
        },
      },
    ])
    expect(result).toEqual({
      id: "review-login",
      attachmentId: "attachment-7",
      contextId: "workers",
      archived: false,
      lifecycle: "alive",
      activity: "running",
    })
  })

  test("revives a session through the exact native daemon request", async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
    const invoke: NativeInvoke = async (command, args) => {
      calls.push({ command, args })
      return {
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: Array.from(
          new TextEncoder().encode(
            JSON.stringify({
              protocolVersion: 1,
              ok: true,
              result: {
                id: "review-login",
                attachmentId: "attachment-7",
                contextId: "workers",
                archived: false,
                lifecycle: "alive",
                revivable: true,
              },
            }),
          ),
        ),
      }
    }
    const client = createTauriTendClient(invoke)

    const result = await client.reviveSession("review-login")

    expect(calls).toEqual([
      {
        command: "native_daemon_request",
        args: {
          request: {
            method: "POST",
            path: "/v1/sessions/revive",
            body: Array.from(
              new TextEncoder().encode('{"sessionId":"review-login"}'),
            ),
          },
        },
      },
    ])
    expect(result).toEqual({
      id: "review-login",
      attachmentId: "attachment-7",
      contextId: "workers",
      archived: false,
      lifecycle: "alive",
      revivable: true,
    })
  })

  /* `revivable` is a field the daemon either writes as `true` or leaves off.
     A `false` would be a second way of saying no, and a decoder that accepted
     it would let a daemon disable the button by a route the renderer's own
     `revivable === true` check does not read. */
  test("refuses a session response whose revivable field is anything but true", async () => {
    for (const revivable of [false, "true", 1, null]) {
      const invoke: NativeInvoke = async () => ({
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: Array.from(
          new TextEncoder().encode(
            JSON.stringify({
              protocolVersion: 1,
              ok: true,
              result: {
                id: "review-login",
                attachmentId: "attachment-7",
                contextId: "workers",
                archived: false,
                revivable,
              },
            }),
          ),
        ),
      })

      await expect(
        createTauriTendClient(invoke).reviveSession("review-login"),
      ).rejects.toMatchObject({ code: "protocol-unavailable" })
    }
  })

  test("changes a display name through the exact native daemon request", async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
    const invoke: NativeInvoke = async (command, args) => {
      calls.push({ command, args })
      return {
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: Array.from(
          new TextEncoder().encode(
            JSON.stringify({
              protocolVersion: 1,
              ok: true,
              result: {
                id: "review-login",
                displayName: "Review session metadata",
                attachmentId: "attachment-7",
                contextId: "workers",
                archived: false,
                lifecycle: "alive",
              },
            }),
          ),
        ),
      }
    }
    const client = createTauriTendClient(invoke)

    const result = await client.setSessionDisplayName(
      "review-login",
      "Review session metadata",
    )

    expect(result.displayName).toBe("Review session metadata")
    expect(calls).toEqual([
      {
        command: "native_daemon_request",
        args: {
          request: {
            method: "POST",
            path: "/v1/sessions/display-name",
            body: Array.from(
              new TextEncoder().encode(
                JSON.stringify({
                  sessionId: "review-login",
                  displayName: "Review session metadata",
                }),
              ),
            ),
          },
        },
      },
    ])
  })

  test("starts the Context Builder through the exact daemon request", async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
    const invoke: NativeInvoke = async (command, args) => {
      calls.push({ command, args })
      return {
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: Array.from(
          new TextEncoder().encode(
            JSON.stringify({
              protocolVersion: 1,
              ok: true,
              result: {
                id: "context-builder",
                name: "Context Builder",
                attachmentId: "attachment-context-builder",
              },
            }),
          ),
        ),
      }
    }
    const client = createTauriTendClient(invoke)

    const result = await client.startContextBuilder()

    expect(calls).toEqual([
      {
        command: "native_daemon_request",
        args: {
          request: {
            method: "POST",
            path: "/v1/context-builder/start",
            body: [],
          },
        },
      },
    ])
    expect(result).toEqual({
      id: "context-builder",
      name: "Context Builder",
      attachmentId: "attachment-context-builder",
    })
  })

  test("lists archived sessions and restores one through exact daemon requests", async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
    const invoke: NativeInvoke = async (command, args) => {
      calls.push({ command, args })
      const request = (args as { request?: { path?: string } }).request
      return daemonResponse({
        protocolVersion: 1,
        ok: true,
        result:
          request?.path === "/v1/sessions"
            ? {
                revision: 4,
                sessions: [
                  {
                    id: "archived-worker",
                    displayName: "Completed worker",
                    attachmentId: "attachment-archived-worker",
                    contextId: "workers",
                    archived: true,
                  },
                  {
                    id: "live-worker",
                    attachmentId: "attachment-live-worker",
                    contextId: "workers",
                    archived: false,
                    lifecycle: "alive",
                  },
                ],
              }
            : {
                id: "archived-worker",
                displayName: "Completed worker",
                attachmentId: "attachment-archived-worker",
                contextId: "workers",
                archived: false,
                lifecycle: "starting",
              },
      })
    }
    const client = createTauriTendClient(invoke)

    expect(await client.inspectArchivedSessions()).toEqual([
      {
        id: "archived-worker",
        displayName: "Completed worker",
        attachmentId: "attachment-archived-worker",
        contextId: "workers",
        archived: true,
      },
    ])
    expect(await client.restoreSession("archived-worker")).toMatchObject({
      id: "archived-worker",
      archived: false,
    })
    expect(calls).toEqual([
      {
        command: "native_daemon_request",
        args: { request: { method: "GET", path: "/v1/sessions" } },
      },
      {
        command: "native_daemon_request",
        args: {
          request: {
            method: "POST",
            path: "/v1/sessions/restore",
            body: Array.from(
              new TextEncoder().encode(JSON.stringify({ sessionId: "archived-worker" })),
            ),
          },
        },
      },
    ])
  })

  test("accepts only safe Context Builder attachment metadata", async () => {
    for (const result of [
      {
        id: "context-builder",
        name: "Context Builder",
        attachmentId: "attachment-context-builder",
        contextId: "private-builder-context",
      },
      {
        id: "context-builder",
        name: "Pi Builder",
        attachmentId: "attachment-context-builder",
      },
      {
        id: "context-builder",
        name: "Context Builder",
        attachmentId: "unsafe/attachment",
      },
    ]) {
      const client = createTauriTendClient(async () => ({
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: Array.from(
          new TextEncoder().encode(
            JSON.stringify({
              protocolVersion: 1,
              ok: true,
              result,
            }),
          ),
        ),
      }))

      await expect(client.startContextBuilder()).rejects.toThrow(
        "Tend received an invalid session response. Retry to reconnect.",
      )
    }
  })

  test("invokes a context action through opaque identities only", async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
    const invoke: NativeInvoke = async (command, args) => {
      calls.push({ command, args })
      return {
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: Array.from(
          new TextEncoder().encode(
            JSON.stringify({
              protocolVersion: 1,
              ok: true,
              result: { ok: true },
            }),
          ),
        ),
      }
    }
    const client = createTauriTendClient(invoke)

    await client.invokeContextAction("workers", "review-next")

    expect(calls).toEqual([
      {
        command: "native_daemon_request",
        args: {
          request: {
            method: "POST",
            path: "/v1/contexts/workers/actions/review-next",
            body: [],
          },
        },
      },
    ])
  })

  test("posts a context action's bound answers as the only body field", async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
    const invoke: NativeInvoke = async (command, args) => {
      calls.push({ command, args })
      return daemonResponse({
        protocolVersion: 1,
        ok: true,
        result: { ok: true },
      })
    }
    const client = createTauriTendClient(invoke)

    await client.invokeContextAction("workers", "answer", { reply: "ship it" })
    // An empty answer set stays on the bodiless wire an action already used.
    await client.invokeContextAction("workers", "answer", {})

    const bodies = calls.map(
      ({ args }) =>
        (args?.request as { body: readonly number[] }).body,
    )
    expect(new TextDecoder().decode(Uint8Array.from(bodies[0]!))).toBe(
      JSON.stringify({ data: { reply: "ship it" } }),
    )
    expect(bodies[1]).toEqual([])
  })

  test("maps an exact context action failure to fixed safe copy", async () => {
    const client = createTauriTendClient(async () => ({
      status: 400,
      contentType: "application/json; charset=utf-8",
      body: Array.from(
        new TextEncoder().encode(
          JSON.stringify({
            protocolVersion: 1,
            ok: false,
            error: {
              code: "context-action-unavailable",
              message: "The requested context action is unavailable.",
            },
          }),
        ),
      ),
    }))

    await expect(
      client.invokeContextAction("workers", "review-next"),
    ).rejects.toThrow(
      "That context action is no longer available. Refresh the canvas, then try again.",
    )
  })

  test("maps a rejected context action body to its own safe copy, not a protocol failure", async () => {
    const client = createTauriTendClient(async () => ({
      status: 400,
      contentType: "application/json; charset=utf-8",
      body: Array.from(
        new TextEncoder().encode(
          JSON.stringify({
            protocolVersion: 1,
            ok: false,
            error: {
              code: "context-action-invalid",
              message: "The context action request is invalid.",
            },
          }),
        ),
      ),
    }))

    await expect(
      client.invokeContextAction("workers", "answer", {
        reply: "x".repeat(4 * 1024),
      }),
    ).rejects.toThrow(
      "The context could not accept this answer. Shorten it, then try again.",
    )
  })

  test("archives a session through the exact native daemon request", async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
    const invoke: NativeInvoke = async (command, args) => {
      calls.push({ command, args })
      return {
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: Array.from(
          new TextEncoder().encode(
            JSON.stringify({
              protocolVersion: 1,
              ok: true,
              result: {
                id: "review-login",
                attachmentId: "attachment-7",
                contextId: "reviewers",
                archived: true,
              },
            }),
          ),
        ),
      }
    }
    const client = createTauriTendClient(invoke)

    const result = await client.archiveSession("review-login")

    expect(calls).toEqual([
      {
        command: "native_daemon_request",
        args: {
          request: {
            method: "POST",
            path: "/v1/sessions/archive",
            body: Array.from(
              new TextEncoder().encode('{"sessionId":"review-login"}'),
            ),
          },
        },
      },
    ])
    expect(result.archived).toBe(true)
  })

  test("maps an exact daemon mutation failure to fixed safe copy", async () => {
    const client = createTauriTendClient(async () => ({
      status: 503,
      contentType: "application/json; charset=utf-8",
      body: Array.from(
        new TextEncoder().encode(
          JSON.stringify({
            protocolVersion: 1,
            ok: false,
            error: {
              code: "program-close-failed",
              message: "The session program could not close.",
            },
          }),
        ),
      ),
    }))

    await expect(client.archiveSession("review-login")).rejects.toThrow(
      "Tend could not close the session program. Retry to try again.",
    )
  })

  test.each([
    ["invalid-session-input", "The session request is invalid.", "Tend could not use that session request."],
    ["context-unavailable", "The destination context is unavailable.", "That context is not available."],
    ["session-not-found", "The session does not exist.", "That session is no longer available."],
    ["session-preparation-failed", "The session could not be prepared.", "That context could not prepare the session."],
    ["session-cleanup-failed", "The session cleanup could not complete.", "Tend could not finish cleaning up the session."],
    ["registry-unavailable", "The session registry is unavailable.", "Tend could not update its saved session state."],
    ["zellij-unavailable", "Zellij is unavailable.", "The local session engine could not be reached."],
    ["daemon-unavailable", "The Tend daemon is unavailable.", "Tend’s local service could not be reached."],
    ["protocol-unavailable", "The Tend protocol is unavailable.", "Tend received an invalid session response."],
  ])("accepts only the exact %s mutation issue pair", async (code, message, safeCopy) => {
    const client = createTauriTendClient(async () => ({
      status: 400,
      contentType: "application/json; charset=utf-8",
      body: Array.from(
        new TextEncoder().encode(
          JSON.stringify({
            protocolVersion: 1,
            ok: false,
            error: { code, message },
          }),
        ),
      ),
    }))

    await expect(client.archiveSession("review-login")).rejects.toThrow(safeCopy)
  })

  test("rejects mismatched mutation issue text as a protocol failure", async () => {
    const client = createTauriTendClient(async () => ({
      status: 400,
      contentType: "application/json; charset=utf-8",
      body: Array.from(
        new TextEncoder().encode(
          JSON.stringify({
            protocolVersion: 1,
            ok: false,
            error: {
              code: "session-not-found",
              message: "private session path",
            },
          }),
        ),
      ),
    }))

    await expect(client.archiveSession("review-login")).rejects.toThrow(
      "Tend received an invalid session response. Retry to reconnect.",
    )
  })

  test("maps a rejected native mutation bridge to fixed safe copy", async () => {
    const client = createTauriTendClient(async () => {
      throw new Error("private bridge failure")
    })

    await expect(client.archiveSession("review-login")).rejects.toThrow(
      "Tend’s local service could not be reached. Retry to reconnect.",
    )
  })

  test("preserves an already safe typed bridge failure for daemon GETs", async () => {
    const failure = new TendMutationError(
      "context-unavailable",
      "That context is not available. Choose another context and retry.",
    )
    const client = createTauriTendClient(async () => {
      throw failure
    })

    await expect(client.inspectArchivedSessions()).rejects.toBe(failure)
    await expect(client.inspectArtifacts("review-login")).rejects.toBe(failure)
  })

  test("rejects a valid-looking 409 context action response as protocol-unavailable", async () => {
    const client = createTauriTendClient(async () => ({
      status: 409,
      contentType: "application/json; charset=utf-8",
      body: Array.from(
        new TextEncoder().encode(
          JSON.stringify({
            protocolVersion: 1,
            ok: false,
            error: {
              code: "context-action-unavailable",
              message: "The requested context action is unavailable.",
            },
          }),
        ),
      ),
    }))

    await expect(
      client.invokeContextAction("workers", "review-next"),
    ).rejects.toMatchObject({ code: "protocol-unavailable" })
  })

  test("bootstraps through the narrow native command and retains settings", async () => {
    const commands: string[] = []
    const invoke: NativeInvoke = async (command) => {
      commands.push(command)
      if (command === "native_canvas_stream") {
        return new Promise(() => undefined)
      }
      return {
        protocolVersion: 1,
        socketPath: "/tmp/tend.sock",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        daemon: { status: "joined" },
        loginAutostartEnabled: false,
      }
    }
    const client = createTauriTendClient(invoke, {
      createChannel: () => ({ onmessage: () => undefined }),
    })

    await client.start()

    expect(commands).toEqual(["native_bootstrap", "native_canvas_stream"])
    expect(client.getState()).toEqual({
      status: "connecting",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
        boardEnabled: false,
      },
    })
  })

  test("writes appearance and both configured paths through native_settings_update", async () => {
    const calls: Array<{
      command: string
      args?: Record<string, unknown>
    }> = []
    const invoke: NativeInvoke = async (command, args) => {
      calls.push({ command, args })
      return args?.settings
    }
    const client = createTauriTendClient(invoke)

    await client.updateSettings({
      appearance: "dark",
      contextsDirectory: "/Users/brian/.config/tend/contexts",
      repositoryPath: "/Users/brian/dev/tend-work",
    })

    expect(calls).toEqual([
      {
        command: "native_settings_update",
        args: {
          settings: {
            appearance: "dark",
            contextsDirectory: "/Users/brian/.config/tend/contexts",
            repositoryPath: "/Users/brian/dev/tend-work",
          },
        },
      },
    ])
    expect(client.getState().settings?.appearance).toBe("dark")
  })

  test("turns a rejected native bootstrap into a safe retryable state", async () => {
    const invoke: NativeInvoke = async () => {
      throw new Error("private native diagnostic")
    }
    const client = createTauriTendClient(invoke)

    await client.start()

    expect(client.getState()).toEqual({
      status: "unavailable",
      issue: {
        code: "daemon-unavailable",
        message: "Tend could not start its local service. Retry to try again.",
      },
    })
  })

  test("starts only once when the React shell mounts more than once", async () => {
    let bootstraps = 0
    const invoke: NativeInvoke = async (command) => {
      if (command === "native_canvas_stream") {
        return new Promise(() => undefined)
      }
      bootstraps++
      return {
        protocolVersion: 1,
        socketPath: "/tmp/tend.sock",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        daemon: { status: "joined" },
        loginAutostartEnabled: false,
      }
    }
    const client = createTauriTendClient(invoke, {
      createChannel: () => ({ onmessage: () => undefined }),
    })

    await client.start()
    await client.start()

    expect(bootstraps).toBe(1)
  })

  test("reads appearance and both paths through native_settings_get", async () => {
    const invoke: NativeInvoke = async (command) => {
      expect(command).toBe("native_settings_get")
      return {
        appearance: "dark",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      }
    }
    const client = createTauriTendClient(invoke)

    const settings = await client.refreshSettings()

    expect(settings).toEqual({
      appearance: "dark",
      contextsDirectory: "/Users/brian/.config/tend/contexts",
      repositoryPath: "/Users/brian/dev/project",
      boardEnabled: false,
    })
  })

  test("turns a mismatched native protocol into a safe unavailable state", async () => {
    const invoke: NativeInvoke = async () => ({
      protocolVersion: 2,
      socketPath: "/private/tmp/tend-secret.sock",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      daemon: { status: "joined" },
      loginAutostartEnabled: false,
    })
    const client = createTauriTendClient(invoke)

    await client.start()

    expect(client.getState()).toEqual({
      status: "unavailable",
      issue: {
        code: "protocol-unavailable",
        message: "Tend received an invalid response from its native service.",
      },
    })
  })

  test("rejects excess native bootstrap fields instead of exposing them", async () => {
    const invoke: NativeInvoke = async () => ({
      protocolVersion: 1,
      socketPath: "/private/tmp/tend.sock",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      daemon: { status: "joined" },
      loginAutostartEnabled: true,
      privateDiagnostic: "do not expose this",
    })
    const client = createTauriTendClient(invoke)

    await client.start()

    expect(client.getState()).toEqual({
      status: "unavailable",
      issue: {
        code: "protocol-unavailable",
        message: "Tend received an invalid response from its native service.",
      },
    })
  })

  test("rejects excess fields returned by native_settings_get", async () => {
    const invoke: NativeInvoke = async () => ({
      contextsDirectory: "/Users/brian/.config/tend/contexts",
      repositoryPath: "/Users/brian/dev/project",
      privateDiagnostic: "do not expose this",
    })
    const client = createTauriTendClient(invoke)

    await expect(client.refreshSettings()).rejects.toThrow(
      "Tend received an invalid response from its native settings service.",
    )
  })

  test("rejects malformed fields returned by native_settings_update", async () => {
    const invoke: NativeInvoke = async () => ({
      contextsDirectory: 42,
      repositoryPath: "/Users/brian/dev/project",
    })
    const client = createTauriTendClient(invoke)

    await expect(
      client.updateSettings({
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      }),
    ).rejects.toThrow(
      "Tend received an invalid response from its native settings service.",
    )
    expect(client.getState()).toEqual({ status: "connecting" })
  })

  test("rejects settings paths that are ambiguous or unsafe", async () => {
    const invalidPaths = [
      "relative/repository",
      " /Users/brian/dev/project",
      "/Users/brian/dev/project ",
      "/Users/brian/dev/\0project",
      "/Users/brian/dev/./project",
      "/Users/brian/dev/../project",
    ]

    for (const repositoryPath of invalidPaths) {
      const client = createTauriTendClient(async () => ({
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath,
      }))

      await expect(client.refreshSettings()).rejects.toThrow(
        "Tend received an invalid response from its native settings service.",
      )
    }
  })

  test("replaces daemon-provided issue text with Tend's safe copy", async () => {
    const client = createTauriTendClient(async () => ({
      protocolVersion: 1,
      socketPath: "/private/tmp/tend.sock",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      daemon: {
        status: "unavailable",
        issue: {
          code: "daemon-unavailable",
          message: "private path: /Users/brian/secret",
        },
      },
      loginAutostartEnabled: false,
    }))

    await client.start()

    expect(client.getState()).toEqual({
      status: "unavailable",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
        boardEnabled: false,
      },
      issue: {
        code: "daemon-unavailable",
        message:
          "Tend’s local service could not be reached. Retry to reconnect.",
      },
    })
  })

  test("publishes the first ordered canvas snapshot as ready", async () => {
    const channel: { onmessage: (event: unknown) => void } = {
      onmessage: () => undefined,
    }
    const invoke: NativeInvoke = async (command) => {
      if (command === "native_bootstrap") {
        return {
          protocolVersion: 1,
          socketPath: "/private/tmp/tend.sock",
          settings: {
            appearance: "light",
            contextsDirectory: "/Users/brian/.config/tend/contexts",
            repositoryPath: "/Users/brian/dev/project",
          },
          daemon: { status: "joined" },
          loginAutostartEnabled: false,
        }
      }
      return new Promise(() => undefined)
    }
    const client = createTauriTendClient(invoke, {
      createChannel: () => channel,
    })

    await client.start()
    const events = [
      {
        protocolVersion: 1,
        type: "hello",
        daemonInstanceId: "daemon-1",
        streamId: "stream-1",
        buildId: TEND_BUILD_ID,
        sequence: 0,
      },
      {
        protocolVersion: 1,
        type: "status",
        daemonInstanceId: "daemon-1",
        streamId: "stream-1",
        sequence: 1,
        status: "ready",
      },
      {
        protocolVersion: 1,
        type: "snapshot",
        daemonInstanceId: "daemon-1",
        streamId: "stream-1",
        sequence: 2,
        snapshot: {
          revision: 4,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
            },
          ],
        },
      },
    ]
    const bytes = new TextEncoder().encode(
      `${events.map((event) => JSON.stringify(event)).join("\n")}\n`,
    )
    channel.onmessage({ kind: "chunk", bytes: Array.from(bytes) })

    expect(client.getState()).toEqual({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
        boardEnabled: false,
      },
      snapshot: {
        revision: 4,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
          },
        ],
      },
    })
  })

  test("rejects a canvas session without its attachment identity", async () => {
    const { client, emit } = makeCanvasHarness()

    await client.start()
    emit(helloEvent, readyEvent, {
      protocolVersion: 1,
      type: "snapshot",
      daemonInstanceId: "daemon-1",
      streamId: "stream-1",
      sequence: 2,
      snapshot: {
        revision: 4,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [{ id: "fix-login", lifecycle: "alive" }],
          },
        ],
      },
    })

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: { code: "protocol-unavailable" },
    })
  })

  test("carries a session's revivability from the canvas stream onto the card", async () => {
    const { client, emit } = makeCanvasHarness()

    await client.start()
    emit(helloEvent, readyEvent, {
      protocolVersion: 1,
      type: "snapshot",
      daemonInstanceId: "daemon-1",
      streamId: "stream-1",
      sequence: 2,
      snapshot: {
        revision: 4,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [
              {
                id: "fix-login",
                attachmentId: "attachment-fix-login",
                lifecycle: "missing",
                revivable: true,
              },
              // Created before Tend kept launches: nothing to revive from.
              {
                id: "old-one",
                attachmentId: "attachment-old-one",
                lifecycle: "missing",
              },
            ],
          },
        ],
      },
    })

    expect(client.getState()).toMatchObject({
      status: "ready",
      snapshot: {
        contexts: [
          {
            sessions: [
              {
                id: "fix-login",
                lifecycle: "missing",
                revivable: true,
              },
              { id: "old-one", lifecycle: "missing" },
            ],
          },
        ],
      },
    })
    // Absent, not `false`: the field is how the daemon says yes, and there is
    // exactly one way to say no.
    const legacy = client.getState().snapshot?.contexts[0]?.sessions[1]
    expect(legacy?.id).toBe("old-one")
    expect(Object.hasOwn(legacy!, "revivable")).toBe(false)
  })

  test("refuses a canvas session whose revivable field is anything but true", async () => {
    for (const revivable of [false, "true", 0]) {
      const { client, emit } = makeCanvasHarness()

      await client.start()
      emit(helloEvent, readyEvent, {
        protocolVersion: 1,
        type: "snapshot",
        daemonInstanceId: "daemon-1",
        streamId: "stream-1",
        sequence: 2,
        snapshot: {
          revision: 4,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [
                {
                  id: "fix-login",
                  attachmentId: "attachment-fix-login",
                  lifecycle: "missing",
                  revivable,
                },
              ],
            },
          ],
        },
      })

      expect(client.getState()).toMatchObject({
        status: "unavailable",
        issue: { code: "protocol-unavailable" },
      })
    }
  })

  /* A daemon left over from an earlier install answers protocol 1, passes the
     shell's health probe, and gets adopted — and then speaks a canvas the
     renderer was not built for. Without a build fingerprint that arrives as
     "invalid canvas data", which is what a corrupted stream looks like, so the
     one fix that works — replace the daemon — is the one nothing suggests. */
  test("names a local daemon on a foreign Tend build instead of calling its data corrupt", async () => {
    const { client, emit } = makeCanvasHarness()

    await client.start()
    emit({ ...helloEvent, buildId: "0.0.9-someone-elses-build" })

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: { code: "daemon-build-skew" },
    })
  })

  /* A daemon too old to carry a build id at all is the *common* skew, not an
     exotic one: the daemon outlives the GUI and the shell joins any protocol-1
     daemon, so upgrading Tend while yesterday's daemon still runs is the
     ordinary upgrade path. Reporting that as corrupt data sent the person
     looking for a broken stream instead of a stale daemon. */
  test("names a daemon too old to carry a build id as skew, not corruption", async () => {
    const { buildId: _omitted, ...helloWithoutBuildId } = helloEvent
    const { client, emit } = makeCanvasHarness()

    await client.start()
    emit(helloWithoutBuildId)

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: { code: "daemon-build-skew" },
    })
  })

  test("still calls a hello with an unusable build identity what it is — corruption", async () => {
    for (const hello of [
      { ...helloEvent, buildId: "" },
      { ...helloEvent, buildId: " 0.1.0" },
      { ...helloEvent, buildId: "a".repeat(65) },
    ]) {
      const { client, emit } = makeCanvasHarness()
      await client.start()
      emit(hello)
      expect(client.getState()).toMatchObject({
        status: "unavailable",
        issue: { code: "protocol-unavailable" },
      })
    }
  })

  test("carries a context's intake whole and refuses one past its cap", async () => {
    const intakeSnapshot = (componentCount: number) => ({
      protocolVersion: 1,
      type: "snapshot",
      daemonInstanceId: "daemon-1",
      streamId: "stream-1",
      sequence: 2,
      snapshot: {
        revision: 4,
        contexts: [
          {
            id: "reviewers",
            title: "Reviewers",
            availability: "active",
            sessions: [],
            intake: {
              revision: 3,
              document: {
                version: 1,
                rootComponentId: "root",
                components: [
                  {
                    id: "root",
                    type: "stack",
                    children: Array.from(
                      { length: componentCount },
                      (_unused, index) => `c${index}`,
                    ),
                  },
                  ...Array.from({ length: componentCount }, (_unused, index) => ({
                    id: `c${index}`,
                    type: "checkbox",
                    properties: { label: `line ${index}`, binding: `b${index}` },
                  })),
                ],
                data: {},
              },
            },
          },
        ],
      },
    })

    const asked = makeCanvasHarness()
    await asked.client.start()
    asked.emit(helloEvent, readyEvent, intakeSnapshot(2))
    // Inline and whole: the drop gesture reads it off the snapshot it already
    // has, with no round trip to the context's home.
    expect(asked.client.getState().snapshot?.contexts[0]?.intake).toMatchObject({
      revision: 3,
      document: { rootComponentId: "root" },
    })

    const oversized = makeCanvasHarness()
    await oversized.client.start()
    oversized.emit(helloEvent, readyEvent, intakeSnapshot(17))
    // The daemon capped this before it reached the wire, so anything larger is
    // a protocol violation and refused as strictly as every other field.
    expect(oversized.client.getState()).toMatchObject({
      status: "unavailable",
      issue: { code: "protocol-unavailable" },
    })
  })

  test("ignores a stale snapshot revision while preserving stream order", async () => {
    const { client, emit } = makeCanvasHarness()

    await client.start()
    emit(helloEvent, readyEvent, snapshotEvent(4, 2))
    emit(snapshotEvent(3, 3, "Stale workers"))

    expect(client.getState().snapshot?.revision).toBe(4)
    expect(client.getState().snapshot?.contexts[0]?.title).toBe("Workers")
  })

  test("retains the last good snapshot while silently recovering a closed native stream", async () => {
    const { channel, client, emit } = makeCanvasHarness({
      waitBeforeConnectionRecovery: () => new Promise(() => undefined),
    })

    await client.start()
    emit(helloEvent, readyEvent, snapshotEvent(4, 2))
    channel.onmessage({ kind: "closed" })

    expect(client.getState().status).not.toBe("unavailable")
    expect(client.getState().snapshot?.revision).toBe(4)
  })

  test("silently exhausts two post-snapshot recovery cycles before showing connection loss", async () => {
    const calls: string[] = []
    const channels: Array<{ onmessage: (event: unknown) => void }> = []
    const recoveryWaits: Array<{
      readonly attempt: number
      readonly continue: () => void
    }> = []
    const bootstrapResult = {
      protocolVersion: 1,
      socketPath: "/private/tmp/tend.sock",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      daemon: { status: "joined" },
      loginAutostartEnabled: false,
    } as const
    const client = createTauriTendClient(
      async (command) => {
        calls.push(command)
        if (command === "native_bootstrap") return bootstrapResult
        if (command === "native_canvas_stream") {
          return new Promise(() => undefined)
        }
        throw new Error(`unexpected native command: ${command}`)
      },
      {
        createChannel: () => {
          const channel = { onmessage: (_event: unknown) => undefined }
          channels.push(channel)
          return channel
        },
        waitBeforeConnectionRecovery: (attempt) =>
          new Promise<void>((resolve) => {
            recoveryWaits.push({ attempt, continue: resolve })
          }),
      },
    )
    const settle = async () => {
      for (let index = 0; index < 6; index++) await Promise.resolve()
    }

    await client.start()
    const initialChannel = channels[0]
    if (initialChannel === undefined) throw new Error("initial stream did not start")
    const initialBytes = new TextEncoder().encode(
      `${[helloEvent, readyEvent, snapshotEvent(4, 2)]
        .map((event) => JSON.stringify(event))
        .join("\n")}\n`,
    )
    initialChannel.onmessage({ kind: "chunk", bytes: Array.from(initialBytes) })
    initialChannel.onmessage({ kind: "closed" })

    expect(recoveryWaits.map(({ attempt }) => attempt)).toEqual([1])
    expect(client.getState().status).not.toBe("unavailable")
    expect(client.getState().snapshot?.revision).toBe(4)

    recoveryWaits[0]?.continue()
    await settle()
    expect(calls.filter((command) => command === "native_bootstrap")).toHaveLength(2)
    const firstRecoveryChannel = channels[1]
    if (firstRecoveryChannel === undefined) {
      throw new Error("first recovery stream did not start")
    }
    firstRecoveryChannel.onmessage({ kind: "closed" })
    expect(recoveryWaits.map(({ attempt }) => attempt)).toEqual([1, 2])
    expect(client.getState().status).not.toBe("unavailable")

    recoveryWaits[1]?.continue()
    await settle()
    expect(calls.filter((command) => command === "native_bootstrap")).toHaveLength(3)
    const secondRecoveryChannel = channels[2]
    if (secondRecoveryChannel === undefined) {
      throw new Error("second recovery stream did not start")
    }
    secondRecoveryChannel.onmessage({ kind: "closed" })

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: {
        code: "daemon-unavailable",
        message: "Tend lost its local service connection. Retry to reconnect.",
      },
      snapshot: { revision: 4 },
    })
  })

  test("a recovered snapshot resets the budget and manual retry joins automatic recovery", async () => {
    const calls: string[] = []
    const channels: Array<{ onmessage: (event: unknown) => void }> = []
    const recoveryWaits: Array<{
      readonly attempt: number
      readonly continue: () => void
    }> = []
    const bootstrapResult = {
      protocolVersion: 1,
      socketPath: "/private/tmp/tend.sock",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      daemon: { status: "joined" },
      loginAutostartEnabled: false,
    } as const
    const invoke: NativeInvoke = async (command) => {
      calls.push(command)
      if (command === "native_bootstrap") return bootstrapResult
      if (command === "native_canvas_stream") {
        return new Promise(() => undefined)
      }
      throw new Error(`unexpected native command: ${command}`)
    }
    const client = createTauriTendClient(invoke, {
      createChannel: () => {
        const channel = { onmessage: (_event: unknown) => undefined }
        channels.push(channel)
        return channel
      },
      waitBeforeConnectionRecovery: (attempt) =>
        new Promise<void>((resolve) => {
          recoveryWaits.push({ attempt, continue: resolve })
        }),
    })
    const settle = async () => {
      for (let index = 0; index < 6; index++) await Promise.resolve()
    }

    await client.start()
    const firstChannel = channels[0]
    if (firstChannel === undefined) throw new Error("initial stream did not start")
    const initialBytes = new TextEncoder().encode(
      `${[helloEvent, readyEvent, snapshotEvent(4, 2)]
        .map((event) => JSON.stringify(event))
        .join("\n")}\n`,
    )
    firstChannel.onmessage({ kind: "chunk", bytes: Array.from(initialBytes) })
    firstChannel.onmessage({ kind: "closed" })

    const firstRetry = client.retry()
    const joinedRetry = client.retry()
    expect(recoveryWaits.map(({ attempt }) => attempt)).toEqual([1])
    expect(calls.filter((command) => command === "native_bootstrap")).toHaveLength(1)
    expect(client.getState().status).not.toBe("unavailable")
    expect(client.getState().snapshot?.revision).toBe(4)

    recoveryWaits[0]?.continue()
    await settle()
    const recoveredChannel = channels[1]
    if (recoveredChannel === undefined) {
      throw new Error("recovery stream did not start")
    }
    const recoveredBytes = new TextEncoder().encode(
      `${[helloEvent, readyEvent, snapshotEvent(5, 2)]
        .map((event) => JSON.stringify(event))
        .join("\n")}\n`,
    )
    recoveredChannel.onmessage({
      kind: "chunk",
      bytes: Array.from(recoveredBytes),
    })
    await Promise.all([firstRetry, joinedRetry])
    expect(client.getState()).toMatchObject({
      status: "ready",
      snapshot: { revision: 5 },
    })

    recoveredChannel.onmessage({ kind: "closed" })
    expect(recoveryWaits.map(({ attempt }) => attempt)).toEqual([1, 1])
    recoveryWaits[1]?.continue()
    await settle()
    const resetFirstChannel = channels[2]
    if (resetFirstChannel === undefined) {
      throw new Error("reset recovery stream did not start")
    }
    resetFirstChannel.onmessage({ kind: "closed" })
    expect(recoveryWaits.map(({ attempt }) => attempt)).toEqual([1, 1, 2])

    recoveryWaits[2]?.continue()
    await settle()
    const resetSecondChannel = channels[3]
    if (resetSecondChannel === undefined) {
      throw new Error("second reset recovery stream did not start")
    }
    resetSecondChannel.onmessage({ kind: "closed" })

    expect(calls.filter((command) => command === "native_bootstrap")).toHaveLength(4)
    expect(client.getState()).toMatchObject({
      status: "unavailable",
      snapshot: { revision: 5 },
    })
  })

  test("automatic recovery contains bootstrap failures until its budget is exhausted", async () => {
    const channels: Array<{ onmessage: (event: unknown) => void }> = []
    const recoveryWaits: Array<{
      readonly attempt: number
      readonly continue: () => void
    }> = []
    let bootstrapCount = 0
    const availableBootstrap = {
      protocolVersion: 1,
      socketPath: "/private/tmp/tend.sock",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      daemon: { status: "joined" },
      loginAutostartEnabled: false,
    } as const
    const client = createTauriTendClient(
      async (command) => {
        if (command === "native_bootstrap") {
          bootstrapCount++
          if (bootstrapCount === 1) return availableBootstrap
          if (bootstrapCount === 2) throw new Error("daemon disappeared")
          return {
            ...availableBootstrap,
            daemon: {
              status: "unavailable",
              issue: {
                code: "daemon-unavailable",
                message: "The Tend daemon is unavailable.",
              },
            },
          }
        }
        if (command === "native_canvas_stream") {
          return new Promise(() => undefined)
        }
        throw new Error(`unexpected native command: ${command}`)
      },
      {
        createChannel: () => {
          const channel = { onmessage: (_event: unknown) => undefined }
          channels.push(channel)
          return channel
        },
        waitBeforeConnectionRecovery: (attempt) =>
          new Promise<void>((resolve) => {
            recoveryWaits.push({ attempt, continue: resolve })
          }),
      },
    )
    const settle = async () => {
      for (let index = 0; index < 6; index++) await Promise.resolve()
    }

    await client.start()
    const initialChannel = channels[0]
    if (initialChannel === undefined) throw new Error("initial stream did not start")
    const initialBytes = new TextEncoder().encode(
      `${[helloEvent, readyEvent, snapshotEvent(4, 2)]
        .map((event) => JSON.stringify(event))
        .join("\n")}\n`,
    )
    initialChannel.onmessage({ kind: "chunk", bytes: Array.from(initialBytes) })
    initialChannel.onmessage({ kind: "closed" })

    recoveryWaits[0]?.continue()
    await settle()
    expect(recoveryWaits.map(({ attempt }) => attempt)).toEqual([1, 2])
    expect(client.getState().status).not.toBe("unavailable")
    expect(client.getState().snapshot?.revision).toBe(4)

    recoveryWaits[1]?.continue()
    await settle()
    expect(bootstrapCount).toBe(3)
    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: {
        code: "daemon-unavailable",
        message: "Tend lost its local service connection. Retry to reconnect.",
      },
      snapshot: { revision: 4 },
    })
  })

  test.each([
    ["partial JSON", Array.from(new TextEncoder().encode('{"protocolVersion":1'))],
    ["partial UTF-8", [0xe2]],
  ])("treats close after %s as a protocol failure", async (_name, bytes) => {
    const { channel, client } = makeCanvasHarness()

    await client.start()
    channel.onmessage({ kind: "chunk", bytes })
    channel.onmessage({ kind: "closed" })

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: {
        code: "protocol-unavailable",
        message: "Tend received invalid canvas data. Retry to reconnect.",
      },
    })
  })

  test("makes a final spawned-daemon probe when its scheduled retry wait crosses the startup deadline", async () => {
    let elapsed = 0
    let streamStarts = 0
    const retries: number[] = []
    const channels: Array<{ onmessage: (event: unknown) => void }> = []
    const invoke: NativeInvoke = async (command) => {
      if (command === "native_bootstrap") {
        return {
          protocolVersion: 1,
          socketPath: "/private/tmp/tend.sock",
          settings: {
            appearance: "light",
            contextsDirectory: "/Users/brian/.config/tend/contexts",
            repositoryPath: "/Users/brian/dev/project",
          },
          daemon: { status: "spawned" },
          loginAutostartEnabled: false,
        }
      }
      streamStarts++
      if (streamStarts === 1) {
        elapsed = 2_900
        throw new Error("socket not ready")
      }
      return new Promise(() => undefined)
    }
    const client = createTauriTendClient(invoke, {
      createChannel: () => {
        const channel = { onmessage: (_event: unknown) => undefined }
        channels.push(channel)
        return channel
      },
      now: () => elapsed,
      waitBeforeStreamRetry: async (retry) => {
        retries.push(retry)
        elapsed = 3_010
      },
    })

    await client.start()
    for (let index = 0; index < 32; index++) await Promise.resolve()

    expect(streamStarts).toBe(2)
    expect(retries).toEqual([1])
    expect(client.getState().status).toBe("connecting")

    const readyChannel = channels[1]
    if (readyChannel === undefined) throw new Error("ready stream did not start")
    const bytes = new TextEncoder().encode(
      `${[helloEvent, readyEvent, snapshotEvent(1, 2)]
        .map((event) => JSON.stringify(event))
        .join("\n")}\n`,
    )
    readyChannel.onmessage({ kind: "chunk", bytes: Array.from(bytes) })

    expect(client.getState()).toMatchObject({
      status: "ready",
      snapshot: { revision: 1 },
    })
  })

  test("stops after a failed final spawned-daemon probe beyond the startup deadline", async () => {
    let elapsed = 0
    let streamStarts = 0
    const retries: number[] = []
    const invoke: NativeInvoke = async (command) => {
      if (command === "native_bootstrap") {
        return {
          protocolVersion: 1,
          socketPath: "/private/tmp/tend.sock",
          settings: {
            appearance: "light",
            contextsDirectory: "/Users/brian/.config/tend/contexts",
            repositoryPath: "/Users/brian/dev/project",
          },
          daemon: { status: "spawned" },
          loginAutostartEnabled: false,
        }
      }
      streamStarts++
      if (streamStarts === 1) elapsed = 2_900
      throw new Error("socket not ready")
    }
    const client = createTauriTendClient(invoke, {
      createChannel: () => ({ onmessage: () => undefined }),
      now: () => elapsed,
      waitBeforeStreamRetry: async (retry) => {
        retries.push(retry)
        elapsed = 3_010
      },
    })

    await client.start()
    for (let index = 0; index < 32; index++) await Promise.resolve()

    expect(streamStarts).toBe(2)
    expect(retries).toEqual([1])
    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: {
        code: "daemon-unavailable",
        message: "Tend lost its local service connection. Retry to reconnect.",
      },
    })
  })

  test("keeps joined-daemon startup retries at the short bounded limit", async () => {
    let streamStarts = 0
    let markExhausted: (() => void) | undefined
    const exhausted = new Promise<void>((resolve) => {
      markExhausted = resolve
    })
    const invoke: NativeInvoke = async (command) => {
      if (command === "native_bootstrap") {
        return {
          protocolVersion: 1,
          socketPath: "/private/tmp/tend.sock",
          settings: {
            appearance: "light",
            contextsDirectory: "/Users/brian/.config/tend/contexts",
            repositoryPath: "/Users/brian/dev/project",
          },
          daemon: { status: "joined" },
          loginAutostartEnabled: false,
        }
      }
      streamStarts++
      if (streamStarts === 3) markExhausted?.()
      throw new Error("socket not ready")
    }
    const client = createTauriTendClient(invoke, {
      createChannel: () => ({ onmessage: () => undefined }),
      waitBeforeStreamRetry: async () => undefined,
    })

    await client.start()
    await exhausted
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(streamStarts).toBe(3)
    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: { code: "daemon-unavailable" },
    })
  })

  test("maps a contexts-folder status failure to fixed safe copy", async () => {
    const { client, emit } = makeCanvasHarness()

    await client.start()
    emit(helloEvent, {
      protocolVersion: 1,
      type: "status",
      daemonInstanceId: "daemon-1",
      streamId: "stream-1",
      sequence: 1,
      status: "unavailable",
      issue: {
        code: "contexts-unavailable",
        message: exactIssueMessages["contexts-unavailable"],
      },
    })

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: {
        code: "contexts-unavailable",
        message: "Tend could not read the contexts folder. Check Settings, then retry.",
      },
    })
  })

  test("maps exact context and session wire issues to product-safe copy", async () => {
    const { client, emit } = makeCanvasHarness()

    await client.start()
    emit(helloEvent, readyEvent, {
      protocolVersion: 1,
      type: "snapshot",
      daemonInstanceId: "daemon-1",
      streamId: "stream-1",
      sequence: 2,
      snapshot: {
        revision: 5,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "unavailable",
            issue: {
              code: "context-runtime-failed",
              message: exactIssueMessages["context-runtime-failed"],
            },
            sessions: [
              {
                id: "fix-login",
                attachmentId: "attachment-fix-login",
                issue: {
                  code: "zellij-unavailable",
                  message: exactIssueMessages["zellij-unavailable"],
                },
              },
            ],
          },
        ],
      },
    })

    expect(client.getState().snapshot?.contexts[0]).toEqual({
      id: "workers",
      title: "Workers",
      availability: "unavailable",
      issue: {
        code: "context-runtime-failed",
        message: "This context could not start. Its known sessions remain visible.",
      },
      sessions: [
        {
          id: "fix-login",
          attachmentId: "attachment-fix-login",
          issue: {
            code: "zellij-unavailable",
            message:
              "The local session engine could not be reached. Check that Tend’s session dependency is available, then retry.",
          },
        },
      ],
    })
  })

  test("maps a failed companion onto the session it accompanies", async () => {
    const { client, emit } = makeCanvasHarness()

    await client.start()
    const event = snapshotEvent(5, 2)
    event.snapshot.contexts[0]!.sessions[0] = {
      ...event.snapshot.contexts[0]!.sessions[0]!,
      issue: {
        code: "companion-unavailable",
        message: exactIssueMessages["companion-unavailable"],
      },
    } as (typeof event.snapshot.contexts)[number]["sessions"][number] & {
      issue: { code: string; message: string }
    }
    emit(helloEvent, readyEvent, event)

    expect(client.getState().snapshot?.contexts[0]?.sessions[0]?.issue).toEqual({
      code: "companion-unavailable",
      message:
        "A companion agent for this session could not answer. The next consult will try again.",
    })
  })

  test.each(["running", "idle", "requires-attention"] as const)(
    "accepts the %s harness-derived session activity",
    async (activity) => {
      const { client, emit } = makeCanvasHarness()

      await client.start()
      const event = snapshotEvent(5, 2)
      event.snapshot.contexts[0]!.sessions[0] = {
        ...event.snapshot.contexts[0]!.sessions[0]!,
        activity,
      } as (typeof event.snapshot.contexts)[number]["sessions"][number] & {
        activity: typeof activity
      }
      emit(helloEvent, readyEvent, event)

      expect(client.getState().snapshot?.contexts[0]?.sessions[0]?.activity).toBe(
        activity,
      )
    },
  )

  test("accepts a bounded session display name in canvas snapshots", async () => {
    const { client, emit } = makeCanvasHarness()
    await client.start()
    const event = snapshotEvent(5, 2) as ReturnType<typeof snapshotEvent> & {
      snapshot: {
        contexts: Array<{
          sessions: Array<{
            displayName?: string
          }>
        }>
      }
    }
    event.snapshot.contexts[0]!.sessions[0]!.displayName =
      "Review session metadata"

    emit(helloEvent, readyEvent, event)

    expect(
      client.getState().snapshot?.contexts[0]?.sessions[0]?.displayName,
    ).toBe("Review session metadata")
  })

  test("accepts a bounded agent-authored status separately from activity", async () => {
    const { client, emit } = makeCanvasHarness()
    await client.start()
    const event = snapshotEvent(5, 2) as ReturnType<typeof snapshotEvent> & {
      snapshot: {
        contexts: Array<{
          sessions: Array<Record<string, unknown>>
        }>
      }
    }
    event.snapshot.contexts[0]!.sessions[0]!.agentStatus =
      "Implementing the authenticated status tracer"
    event.snapshot.contexts[0]!.sessions[0]!.activity = "running"

    emit(helloEvent, readyEvent, event)

    expect(client.getState().snapshot?.contexts[0]?.sessions[0]).toMatchObject({
      activity: "running",
      agentStatus: "Implementing the authenticated status tracer",
    })
  })

  test("accepts only bounded artifact summaries in canvas snapshots", async () => {
    const { client, emit } = makeCanvasHarness()
    await client.start()
    const event = snapshotEvent(5, 2) as ReturnType<typeof snapshotEvent> & {
      snapshot: {
        contexts: Array<{
          sessions: Array<Record<string, unknown>>
        }>
      }
    }
    event.snapshot.contexts[0]!.sessions[0]!.artifacts = [
      {
        artifactId: "plan",
        title: "Implementation plan",
        lifecycle: "active",
        revision: 2,
        updatedAt: "2026-07-15T12:01:00.000Z",
      },
    ]

    emit(helloEvent, readyEvent, event)

    expect(
      client.getState().snapshot?.contexts[0]?.sessions[0]?.artifacts,
    ).toEqual([
      {
        artifactId: "plan",
        title: "Implementation plan",
        lifecycle: "active",
        revision: 2,
        updatedAt: "2026-07-15T12:01:00.000Z",
      },
    ])
  })

  test("rejects a full artifact document smuggled into a canvas summary", async () => {
    const { client, emit } = makeCanvasHarness()
    await client.start()
    const event = snapshotEvent(5, 2) as ReturnType<typeof snapshotEvent> & {
      snapshot: {
        contexts: Array<{
          sessions: Array<Record<string, unknown>>
        }>
      }
    }
    event.snapshot.contexts[0]!.sessions[0]!.artifacts = [
      {
        artifactId: "plan",
        title: "Implementation plan",
        lifecycle: "active",
        revision: 2,
        updatedAt: "2026-07-15T12:01:00.000Z",
        document: { version: 1 },
      },
    ]

    emit(helloEvent, readyEvent, event)

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: { code: "protocol-unavailable" },
    })
  })

  test("decodes a context's own inline presentation surface from the canvas stream", async () => {
    const { client, emit } = makeCanvasHarness()
    await client.start()
    const event = snapshotEvent(5, 2) as ReturnType<typeof snapshotEvent> & {
      snapshot: { contexts: Array<Record<string, unknown>> }
    }
    event.snapshot.contexts[0]!.presentation = {
      revision: 3,
      status: { text: "Ready", tone: "positive" },
      // The action carries no label: the button in the document names it.
      actions: [{ id: "start-worker" }],
      document: {
        version: 1,
        rootComponentId: "root",
        components: [
          { id: "root", type: "stack", children: ["c0"] },
          {
            id: "c0",
            type: "button",
            properties: { label: "Start worker", actionId: "start-worker" },
          },
        ],
        data: {},
      },
    }

    emit(helloEvent, readyEvent, event)

    expect(client.getState()).toMatchObject({
      status: "ready",
      snapshot: {
        contexts: [
          {
            presentation: {
              revision: 3,
              actions: [{ id: "start-worker" }],
              document: {
                rootComponentId: "root",
                components: [
                  { id: "root", type: "stack", children: ["c0"] },
                  {
                    id: "c0",
                    type: "button",
                    properties: {
                      label: "Start worker",
                      actionId: "start-worker",
                    },
                  },
                ],
              },
            },
          },
        ],
      },
    })
  })

  test("carries a context's data payload across the canvas stream, uncapped", async () => {
    const { client, emit } = makeCanvasHarness()
    await client.start()
    const event = snapshotEvent(5, 2) as ReturnType<typeof snapshotEvent> & {
      snapshot: { contexts: Array<Record<string, unknown>> }
    }
    // Far past every other bound on this wire — the data channel has none, and
    // a heavy payload is the author's rope rather than a protocol failure.
    const lanes = Array.from({ length: 400 }, (_unused, index) => ({
      name: `lane-${index}`,
      ids: [`s-${index}`],
      depth: index % 5,
    }))
    event.snapshot.contexts[0]!.presentation = {
      revision: 3,
      data: { lanes },
      actions: [],
    }

    emit(helloEvent, readyEvent, event)

    const decoded = client.getState().snapshot?.contexts[0]?.presentation
      ?.data as
      | { readonly lanes: readonly { readonly name: string }[] }
      | undefined
    expect(decoded?.lanes.length).toBe(400)
    expect(decoded?.lanes[399]?.name).toBe("lane-399")
    // Frozen along the branch, like everything else this decoder hands over.
    expect(Object.isFrozen(decoded)).toBe(true)
    expect(Object.isFrozen(decoded?.lanes[0])).toBe(true)
  })

  test("refuses a presentation still carrying the retired text channel", async () => {
    const { client, emit } = makeCanvasHarness()
    await client.start()
    const event = snapshotEvent(5, 2) as ReturnType<typeof snapshotEvent> & {
      snapshot: { contexts: Array<Record<string, unknown>> }
    }
    event.snapshot.contexts[0]!.presentation = {
      revision: 3,
      text: ["Review incoming pull requests."],
      actions: [],
    }

    emit(helloEvent, readyEvent, event)

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: { code: "protocol-unavailable" },
    })
  })

  test("rejects an inline presentation surface beyond the region's component cap", async () => {
    const { client, emit } = makeCanvasHarness()
    await client.start()
    const event = snapshotEvent(5, 2) as ReturnType<typeof snapshotEvent> & {
      snapshot: { contexts: Array<Record<string, unknown>> }
    }
    const overCap = Array.from({ length: 25 }, (_unused, index) => ({
      id: `c${index}`,
      type: "checkbox",
      properties: { label: "x", binding: `b${index}` },
    }))
    event.snapshot.contexts[0]!.presentation = {
      revision: 3,
      actions: [],
      document: {
        version: 1,
        rootComponentId: "root",
        components: [
          { id: "root", type: "stack", children: overCap.map(({ id }) => id) },
          ...overCap,
        ],
        data: {},
      },
    }

    emit(helloEvent, readyEvent, event)

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: { code: "protocol-unavailable" },
    })
  })

  test("rejects an ambiguous session display name in canvas snapshots", async () => {
    const { client, emit } = makeCanvasHarness()
    await client.start()
    const event = snapshotEvent(5, 2) as ReturnType<typeof snapshotEvent> & {
      snapshot: {
        contexts: Array<{
          sessions: Array<Record<string, unknown>>
        }>
      }
    }
    event.snapshot.contexts[0]!.sessions[0]!.displayName = "forged\nname"

    emit(helloEvent, readyEvent, event)

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: { code: "protocol-unavailable" },
    })
  })

  test("rejects an ambiguous agent-authored status in canvas snapshots", async () => {
    const { client, emit } = makeCanvasHarness()
    await client.start()
    const event = snapshotEvent(5, 2) as ReturnType<typeof snapshotEvent> & {
      snapshot: {
        contexts: Array<{
          sessions: Array<Record<string, unknown>>
        }>
      }
    }
    event.snapshot.contexts[0]!.sessions[0]!.agentStatus = " forged status "

    emit(helloEvent, readyEvent, event)

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: { code: "protocol-unavailable" },
    })
  })

  test("rejects an unknown harness-derived session activity", async () => {
    const { client, emit } = makeCanvasHarness()

    await client.start()
    const event = snapshotEvent(5, 2) as ReturnType<typeof snapshotEvent> & {
      snapshot: {
        contexts: Array<{
          sessions: Array<Record<string, unknown>>
        }>
      }
    }
    event.snapshot.contexts[0]!.sessions[0]!.activity = "waiting"
    emit(helloEvent, readyEvent, event)

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: { code: "protocol-unavailable" },
    })
  })

  test.each([
    [
      "status",
      {
        protocolVersion: 1,
        type: "status",
        daemonInstanceId: "daemon-1",
        streamId: "stream-1",
        sequence: 1,
        status: "unavailable",
        issue: {
          code: "contexts-unavailable",
          message: "The wrong contexts message.",
        },
      },
    ],
    [
      "context",
      {
        protocolVersion: 1,
        type: "snapshot",
        daemonInstanceId: "daemon-1",
        streamId: "stream-1",
        sequence: 2,
        snapshot: {
          revision: 5,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "unavailable",
              issue: {
                code: "context-runtime-failed",
                message: "The wrong context message.",
              },
              sessions: [],
            },
          ],
        },
      },
    ],
    [
      "session",
      {
        protocolVersion: 1,
        type: "snapshot",
        daemonInstanceId: "daemon-1",
        streamId: "stream-1",
        sequence: 2,
        snapshot: {
          revision: 5,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [
                {
                  id: "fix-login",
                  attachmentId: "attachment-fix-login",
                  issue: {
                    code: "zellij-unavailable",
                    message: "The wrong session message.",
                  },
                },
              ],
            },
          ],
        },
      },
    ],
  ])("rejects a mismatched %s issue message", async (kind, event) => {
    const { client, emit } = makeCanvasHarness()

    await client.start()
    if (kind === "status") emit(helloEvent, event)
    else emit(helloEvent, readyEvent, event)

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: { code: "protocol-unavailable" },
    })
  })

  test("accepts the context discovery wire issue", async () => {
    const { client, emit } = makeCanvasHarness()

    await client.start()
    emit(helloEvent, readyEvent, {
      protocolVersion: 1,
      type: "snapshot",
      daemonInstanceId: "daemon-1",
      streamId: "stream-1",
      sequence: 2,
      snapshot: {
        revision: 5,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "unavailable",
            issue: {
              code: "context-discovery-failed",
              message: exactIssueMessages["context-discovery-failed"],
            },
            sessions: [],
          },
        ],
      },
    })

    expect(client.getState().snapshot?.contexts[0]?.issue).toEqual({
      code: "context-discovery-failed",
      message:
        "Tend could not read this context source. Check Settings or open its source, then retry.",
    })
  })

  test("rejects excess canvas event fields and retains the last snapshot", async () => {
    const { client, emit } = makeCanvasHarness()

    await client.start()
    emit(helloEvent, readyEvent, snapshotEvent(4, 2))
    emit({ ...snapshotEvent(5, 3), privateDiagnostic: "do not expose this" })

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: {
        code: "protocol-unavailable",
        message: "Tend received invalid canvas data. Retry to reconnect.",
      },
      snapshot: { revision: 4 },
    })
  })

  test("decodes a context's UI-safe execution target from the canvas stream", async () => {
    const { client, emit } = makeCanvasHarness()
    await client.start()

    emit(helloEvent, readyEvent, {
      protocolVersion: 1,
      type: "snapshot",
      daemonInstanceId: "daemon-1",
      streamId: "stream-1",
      sequence: 2,
      snapshot: {
        revision: 3,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            execution: { kind: "ssh", host: "devbox" },
            sessions: [
              {
                id: "medic-1",
                attachmentId: "attachment-medic-1",
                lifecycle: "alive",
              },
            ],
          },
        ],
      },
    })

    const state = client.getState()
    expect(state.status).toBe("ready")
    expect(state.snapshot?.contexts[0]?.execution).toEqual({
      kind: "ssh",
      host: "devbox",
    })
  })

  test("rejects an execution target outside the ssh protocol", async () => {
    const { client, emit } = makeCanvasHarness()
    await client.start()

    emit(helloEvent, readyEvent, {
      protocolVersion: 1,
      type: "snapshot",
      daemonInstanceId: "daemon-1",
      streamId: "stream-1",
      sequence: 2,
      snapshot: {
        revision: 3,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            execution: { kind: "telnet", host: "devbox" },
            sessions: [],
          },
        ],
      },
    })

    const state = client.getState()
    expect(state.status).toBe("unavailable")
    expect(
      state.status === "unavailable" ? state.issue.code : undefined,
    ).toBe("protocol-unavailable")
  })

  test("sends one line of session input through the exact native daemon request", async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
    const invoke: NativeInvoke = async (command, args) => {
      calls.push({ command, args })
      return daemonResponse({
        protocolVersion: 1,
        ok: true,
        result: { delivered: true },
      })
    }
    const client = createTauriTendClient(invoke)

    await client.sendSessionInput("fix-login", "Please rerun the tests.")

    expect(calls).toEqual([
      {
        command: "native_daemon_request",
        args: {
          request: {
            method: "POST",
            path: "/v1/sessions/input",
            body: Array.from(
              new TextEncoder().encode(
                '{"sessionId":"fix-login","input":"Please rerun the tests."}',
              ),
            ),
          },
        },
      },
    ])
  })

  test("maps an exact session input failure to fixed safe copy", async () => {
    const invoke: NativeInvoke = async () => ({
      status: 400,
      contentType: "application/json; charset=utf-8",
      body: Array.from(
        new TextEncoder().encode(
          JSON.stringify({
            protocolVersion: 1,
            ok: false,
            error: {
              code: "program-input-failed",
              message: "The session program could not accept input.",
            },
          }),
        ),
      ),
    })
    const client = createTauriTendClient(invoke)

    expect.assertions(2)
    try {
      await client.sendSessionInput("fix-login", "Please continue.")
    } catch (error) {
      expect(error).toBeInstanceOf(TendMutationError)
      expect((error as TendMutationError).code).toBe("program-input-failed")
    }
  })
})

describe("Tauri Tend client canvas wire", () => {
  /* The wire's exact-keys contract, held at the boundary that enforces it: a
     context carrying a key the decoder does not know is refused outright rather
     than passed through with a field nothing downstream reads. */
  test("rejects a snapshot context carrying a key the wire does not name", async () => {
    const { client, emit } = makeCanvasHarness()
    await client.start()
    emit(helloEvent, readyEvent, {
      protocolVersion: 1,
      type: "snapshot",
      daemonInstanceId: "daemon-1",
      streamId: "stream-1",
      sequence: 2,
      snapshot: {
        revision: 5,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            unreachable: true,
            sessions: [],
          },
        ],
      },
    })

    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: { code: "protocol-unavailable" },
    })
  })
})
