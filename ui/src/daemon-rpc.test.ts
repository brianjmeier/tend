import { describe, expect, test } from "bun:test"

import { MUTATION_WIRE_MESSAGES } from "../../src/wire-vocabulary"
import { TendMutationError } from "./client"
import { createDaemonRpc } from "./daemon-rpc"

const generalErrorStatuses = [400, 409, 503] as const

const response = (payload: unknown, status = 200) => ({
  status,
  contentType: "application/json; charset=utf-8",
  body: Array.from(new TextEncoder().encode(JSON.stringify(payload))),
})

const success = (result: unknown) =>
  response({ protocolVersion: 1, ok: true, result })

const request = {
  method: "GET" as const,
  path: "/v1/sessions",
  allowedErrorStatuses: generalErrorStatuses,
}

describe("daemon RPC", () => {
  test("builds exact GET, JSON POST, and empty POST native requests", async () => {
    const calls: Array<{
      command: string
      args?: Record<string, unknown>
    }> = []
    const rpc = createDaemonRpc(async (command, args) => {
      calls.push({ command, args })
      return success("decoded")
    })

    const decode = (value: unknown) => {
      if (value !== "decoded") throw new Error("invalid result")
      return value
    }
    await expect(rpc.request(request, decode)).resolves.toBe("decoded")
    await expect(
      rpc.request(
        {
          method: "POST",
          path: "/v1/sessions/archive",
          body: { sessionId: "review-login" },
          allowedErrorStatuses: generalErrorStatuses,
        },
        decode,
      ),
    ).resolves.toBe("decoded")
    await expect(
      rpc.request(
        {
          method: "POST",
          path: "/v1/context-builder/start",
          allowedErrorStatuses: generalErrorStatuses,
        },
        decode,
      ),
    ).resolves.toBe("decoded")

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
            path: "/v1/sessions/archive",
            body: Array.from(
              new TextEncoder().encode('{"sessionId":"review-login"}'),
            ),
          },
        },
      },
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
  })

  test("contains native invoke and request-encoding failures without replacing typed errors", async () => {
    const privateFailure = new Error("private bridge detail")
    const unavailableRpc = createDaemonRpc(async () => {
      throw privateFailure
    })
    await expect(
      unavailableRpc.request(request, (value) => value),
    ).rejects.toMatchObject({
      code: "daemon-unavailable",
      message: "Tend’s local service could not be reached. Retry to reconnect.",
    })

    const typedFailure = new TendMutationError(
      "context-unavailable",
      "That context is not available. Choose another context and retry.",
    )
    const typedRpc = createDaemonRpc(async () => {
      throw typedFailure
    })
    await expect(typedRpc.request(request, (value) => value)).rejects.toBe(
      typedFailure,
    )

    let invokes = 0
    const encodingRpc = createDaemonRpc(async () => {
      invokes += 1
      return success(null)
    })
    const cyclic: { self?: unknown } = {}
    cyclic.self = cyclic
    await expect(
      encodingRpc.request(
        {
          method: "POST",
          path: "/v1/sessions/archive",
          body: cyclic,
          allowedErrorStatuses: generalErrorStatuses,
        },
        (value) => value,
      ),
    ).rejects.toMatchObject({ code: "daemon-unavailable" })
    expect(invokes).toBe(0)
  })

  test.each([
    ["non-object response", null],
    [
      "excess response key",
      {
        ...success(null),
        privatePath: "/private/session",
      },
    ],
    ["unsupported status", { ...success(null), status: 201 }],
    ["inexact content type", { ...success(null), contentType: "application/json" }],
    [
      "invalid body byte",
      {
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: [256],
      },
    ],
    [
      "fatal UTF-8",
      {
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: [0xe2],
      },
    ],
    [
      "invalid JSON",
      {
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: Array.from(new TextEncoder().encode("not json")),
      },
    ],
    [
      "invalid success envelope",
      response({ protocolVersion: 1, ok: true, result: null, extra: true }),
    ],
    [
      "invalid error envelope",
      response(
        {
          protocolVersion: 1,
          ok: false,
          error: {
            code: "session-not-found",
            message: "The session does not exist.",
          },
          extra: true,
        },
        400,
      ),
    ],
  ])("maps %s to fixed protocol copy", async (_label, nativeResponse) => {
    const rpc = createDaemonRpc(async () => nativeResponse)

    await expect(rpc.request(request, (value) => value)).rejects.toMatchObject({
      code: "protocol-unavailable",
      message: "Tend received an invalid session response. Retry to reconnect.",
    })
  })

  test("tells a person how to install a Context Builder rather than repeating the wire's sentence", async () => {
    for (const [code, safeMessage] of [
      [
        "context-builder-unavailable",
        "No Context Builder program is installed. Copy one into profiles/context-builder, beside your contexts, then retry.",
      ],
      [
        "context-builder-load-failed",
        "The Context Builder program could not be loaded. Fix profiles/context-builder, then retry.",
      ],
    ] as const) {
      const rpc = createDaemonRpc(async () =>
        response(
          {
            protocolVersion: 1,
            ok: false,
            error: { code, message: MUTATION_WIRE_MESSAGES[code] },
          },
          503,
        ),
      )

      await expect(
        rpc.request(
          {
            method: "POST",
            path: "/v1/context-builder/start",
            allowedErrorStatuses: generalErrorStatuses,
          },
          (value) => value,
        ),
      ).rejects.toMatchObject({ code, message: safeMessage })
    }
  })

  test("accepts only allowed error statuses with exact code and wire message", async () => {
    const conflict = response(
      {
        protocolVersion: 1,
        ok: false,
        error: {
          code: "artifact-revision-conflict",
          message: "The Tend artifact revision has changed.",
        },
      },
      409,
    )
    const rpc = createDaemonRpc(async () => conflict)

    await expect(rpc.request(request, (value) => value)).rejects.toMatchObject({
      code: "artifact-revision-conflict",
      message: "That artifact changed. Reopen it before sending the action.",
    })
    await expect(
      rpc.request(
        { ...request, allowedErrorStatuses: [400, 503] },
        (value) => value,
      ),
    ).rejects.toMatchObject({ code: "protocol-unavailable" })

    const mismatchedRpc = createDaemonRpc(async () =>
      response(
        {
          protocolVersion: 1,
          ok: false,
          error: {
            code: "session-not-found",
            message: "private session path",
          },
        },
        400,
      ),
    )
    await expect(
      mismatchedRpc.request(request, (value) => value),
    ).rejects.toMatchObject({ code: "protocol-unavailable" })
  })

  test("contains domain decoder failures as protocol-unavailable", async () => {
    const rpc = createDaemonRpc(async () => success({ private: true }))

    await expect(
      rpc.request(request, () => {
        throw new Error("invalid session result")
      }),
    ).rejects.toMatchObject({
      code: "protocol-unavailable",
      message: "Tend received an invalid session response. Retry to reconnect.",
    })
  })
})
