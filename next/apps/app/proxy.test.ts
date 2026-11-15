import { describe, expect, test } from "bun:test"

import { bearerOf, daemonOf } from "./proxy"

describe("where the page's /v1 goes", () => {
  test("both the socket and the credential file are named, as absolute paths", () => {
    expect(daemonOf({ TEND_NEXT_SOCKET: "/tmp/t/tend.sock", TEND_NEXT_CREDENTIAL: "/tmp/t/credentials/app" })).toEqual({
      kind: "ready",
      socket: "/tmp/t/tend.sock",
      credential: "/tmp/t/credentials/app",
    })
  })

  test("with either missing it refuses and says which; it never falls back to a socket of its own", () => {
    const socketless = daemonOf({ TEND_NEXT_CREDENTIAL: "/tmp/t/credentials/app", HOME: "/Users/someone" })
    expect(socketless.kind).toBe("refused")
    expect(socketless.kind === "refused" ? socketless.why : "").toStartWith("TEND_NEXT_SOCKET is not set")
    const credentialless = daemonOf({ TEND_NEXT_SOCKET: "/tmp/t/tend.sock" })
    expect(credentialless.kind === "refused" ? credentialless.why : "").toStartWith("TEND_NEXT_CREDENTIAL is not set")
    const neither = daemonOf({})
    expect(neither.kind === "refused" ? neither.why.split("\n").map((line) => line.split(" ")[0]) : []).toEqual(["TEND_NEXT_SOCKET", "TEND_NEXT_CREDENTIAL"])
  })

  test("a relative path is refused", () => {
    const relative = daemonOf({ TEND_NEXT_SOCKET: "tend.sock", TEND_NEXT_CREDENTIAL: "/tmp/t/credentials/app" })
    expect(relative).toEqual({ kind: "refused", why: "TEND_NEXT_SOCKET must be an absolute path, not tend.sock" })
  })

  test("the credential file's text rides as a bearer, without its line end", () => {
    expect(bearerOf("abc123\n")).toBe("Bearer abc123")
  })
})
