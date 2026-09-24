import { expect, test } from "bun:test"

import { decodeViewAction, openIsolatedViewChannel, viewPayloadFits } from "./isolated-view-bridge"

test("an isolated view has only a bounded action message, never a signing request", () => {
  expect(decodeViewAction({ kind: "sign", audience: "home.peer-seal", nonce: "stolen" })).toBeNull()
  expect(decodeViewAction({ kind: "key", name: "phone" })).toBeNull()
  expect(decodeViewAction({ kind: "action", id: 1, name: "fix", input: { pr: 42 } })).toEqual({ id: 1, name: "fix", input: { pr: 42 } })
  expect(decodeViewAction({ kind: "action", id: 1, name: "fix", input: { words: "x".repeat(17_000) } })).toBeNull()
  expect(decodeViewAction({ kind: "action", id: 1, name: "../sign", input: {} })).toBeNull()
  expect(viewPayloadFits("x".repeat(4 * 1024 * 1024 + 1), {})).toBe(false)
})

test("the message port dispatches only this context's bounded action", async () => {
  let visitor: MessagePort | undefined
  const frame = { sandbox: { value: "allow-scripts" }, contentWindow: {
    postMessage: (_message: unknown, _target: string, ports: MessagePort[]) => { visitor = ports[0] },
  } } as unknown as HTMLIFrameElement
  let release!: () => void
  const acted = new Promise<void>((resolve) => { release = resolve })
  const calls: unknown[] = []
  const channel = openIsolatedViewChannel(frame, "workers", async (context, action, input) => {
    calls.push({ context, action, input }); release(); return { accepted: true }
  })
  visitor!.postMessage({ kind: "sign", audience: "home.home-seal" })
  visitor!.postMessage({ kind: "action", id: 1, name: "fix", input: { pr: 42 } })
  await acted
  expect(calls).toEqual([{ context: "workers", action: "fix", input: { pr: 42 } }])
  channel.close()
})
