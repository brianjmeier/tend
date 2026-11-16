import { describe, expect, test } from "bun:test"

import { fixture } from "../../view/src/fake"
import { clientContract } from "./contract"
import { fakeClient } from "./fake"

clientContract("the fake", async (scene) => ({ client: fakeClient(scene), close: async () => {} }))

describe("the fake client's own edge", () => {
  test("counts every dial of the data stream, answered or not", async () => {
    const client = fakeClient({ reachable: false, script: {}, stream: [fixture()] })
    await client.data(new AbortController().signal, () => {}).catch(() => undefined)
    const stop = new AbortController()
    client.reaches(true)
    const followed = client.data(stop.signal, () => stop.abort())
    await followed
    expect(client.dials()).toBe(2)
  })

  test("a stream it ends settles the dial with no error and stops handing data on", async () => {
    const client = fakeClient({ reachable: true, script: {}, stream: [] })
    const seen: unknown[] = []
    const followed = client.data(new AbortController().signal, (data) => seen.push(data))
    client.ends()
    await followed
    client.show(fixture())
    expect(seen).toEqual([])
  })

  test("a daemon that goes away refuses calls and dials until it comes back", async () => {
    const client = fakeClient({ reachable: true, script: {}, stream: [] })
    client.reaches(false)
    expect(await client.call("tendies.archived", {})).toMatchObject({ kind: "unreachable" })
    await expect(client.data(new AbortController().signal, () => {})).rejects.toThrow("nothing answers at the daemon's address")
    client.reaches(true)
    expect(await client.call("tendies.archived", {})).toMatchObject({ kind: "unknown" })
  })

  test("holds every call answered until it is let go, then answers each as scripted", async () => {
    const client = fakeClient({ reachable: true, script: {}, stream: [] })
    const letGo = client.holds()
    const answers: unknown[] = []
    const first = client.call("tendies.archived", {}).then((answer) => answers.push(answer))
    await Promise.resolve()
    expect(client.calls).toHaveLength(1)
    expect(answers).toEqual([])
    letGo()
    await first
    expect(answers).toEqual([expect.objectContaining({ kind: "unknown" })])
    expect(await client.call("tendies.archived", {})).toMatchObject({ kind: "unknown" })
  })
})
