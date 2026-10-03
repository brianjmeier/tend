import "../../test-support/test-dom"
import { expect, test } from "bun:test"

import { decodeViewAction, openIsolatedViewChannel, postIsolatedViewPort, viewPayloadFits } from "./isolated-view-bridge"

test("the real frame poster refuses a frame with no receiving window", () => {
  const frame = document.createElement("iframe")
  const channel = new MessageChannel()
  try {
    expect(frame.contentWindow).toBeNull()
    expect(() => postIsolatedViewPort(frame, channel.port2)).toThrow("The authored view frame has no receiving window.")
  } finally {
    channel.port1.close()
    channel.port2.close()
  }
})

test("an isolated view has only a bounded action message, never a signing request", () => {
  expect(decodeViewAction({ kind: "sign", audience: "home.peer-seal", nonce: "stolen" })).toBeNull()
  expect(decodeViewAction({ kind: "key", name: "phone" })).toBeNull()
  expect(decodeViewAction({ kind: "action", id: 1, name: "fix", input: { pr: 42 } })).toEqual({ id: 1, name: "fix", input: { pr: 42 } })
  expect(decodeViewAction({ kind: "action", id: 1, name: "fix", input: { words: "x".repeat(17_000) } })).toBeNull()
  expect(decodeViewAction({ kind: "action", id: 1, name: "../sign", input: {} })).toBeNull()
  expect(viewPayloadFits("x".repeat(4 * 1024 * 1024 + 1), {})).toBe(false)
})

test("the message port dispatches only this station's bounded action", async () => {
  let visitor: MessagePort | undefined
  const frame = document.createElement("iframe")
  frame.setAttribute("sandbox", "allow-scripts")
  let release!: () => void
  const acted = new Promise<void>((resolve) => { release = resolve })
  const calls: unknown[] = []
  const channel = openIsolatedViewChannel(frame, "workers", async (station, action, input) => {
    calls.push({ station, action, input }); release(); return { accepted: true }
  }, (_frame, port) => { visitor = port })
  visitor!.postMessage({ kind: "sign", audience: "home.home-seal" })
  visitor!.postMessage({ kind: "action", id: 1, name: "fix", input: { pr: 42 } })
  await acted
  expect(calls).toEqual([{ station: "workers", action: "fix", input: { pr: 42 } }])
  channel.close()
})
