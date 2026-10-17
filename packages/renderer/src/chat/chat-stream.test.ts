import { testClock } from "../../../protocol/src/test-clock"
import { expect, test } from "bun:test"
import { TEND_BUILD_ID, TEND_BUILD_VERSION } from "../../../protocol/src/wire-vocabulary"
import { encodeStreamObject } from "../../../protocol/src/stream-objects"
import { createChatStreamConsumer } from "./chat-stream"
import { buildSkewSentence, sameBuild, sameVersion } from "../../../protocol/src/build-version"
const envelope = { protocolVersion: 1, daemonInstanceId: "d", streamId: "s" }
const hello = { ...envelope, sequence: 0, type: "hello", buildId: TEND_BUILD_ID, epoch: 1 }
test("framed chat publishes a complete semantic snapshot and keeps small greetings synchronous", async () => {
  const lines: unknown[] = []; const failures: string[] = []
  const consumer = createChatStreamConsumer({ buildRule: sameBuild, timers: testClock({ startsAt: 0 }).timers, onLine: line => lines.push(line), onProtocolFailure: error => failures.push(error), onClosed: () => {} })
  consumer.receive(new TextEncoder().encode(JSON.stringify(hello) + "\n")); expect(lines).toHaveLength(1)
  const state = { messages: [{ role: "user", content: "😀".repeat(40000) }] }
  const blocks = await Array.fromAsync(encodeStreamObject({ ...envelope, sequence: 1, type: "snapshot", state }, { transferId: () => "renderer-transfer" }))
  for (const block of blocks.slice(0,-1)) { await consumer.receive(block); expect(lines).toHaveLength(1) }
  await consumer.receive(blocks.at(-1)!); expect(lines[1]).toEqual({ kind: "snapshot", state }); expect(failures).toEqual([]); consumer.cancel()
})
test("cancelling a partial chat transfer is silent and cannot publish later", async () => {
  const lines: unknown[] = []; const failures: string[] = []
  const consumer = createChatStreamConsumer({ buildRule: sameBuild, timers: testClock({ startsAt: 0 }).timers, onLine: line => lines.push(line), onProtocolFailure: error => failures.push(error), onClosed: () => {} })
  consumer.receive(new TextEncoder().encode(JSON.stringify(hello) + "\n"))
  const blocks = await Array.fromAsync(encodeStreamObject({ ...envelope, sequence: 1, type: "snapshot", state: { messages: ["x".repeat(10000)] } }, { transferId: () => "renderer-transfer" }))
  await consumer.receive(blocks[0]!); consumer.cancel()
  for (const block of blocks.slice(1)) await consumer.receive(block)
  expect(lines).toHaveLength(1); expect(failures).toEqual([])
})

test("transport EOF during a partial chat object closes for reconnect without a protocol refusal", async () => {
  const lines: unknown[] = []; const failures: string[] = []; let closed = 0
  const consumer = createChatStreamConsumer({ buildRule: sameBuild, timers: testClock({ startsAt: 0 }).timers, onLine: line => lines.push(line), onProtocolFailure: error => failures.push(error), onClosed: () => { closed++ } })
  consumer.receive(new TextEncoder().encode(JSON.stringify(hello) + "\n"))
  const blocks = await Array.fromAsync(encodeStreamObject({ ...envelope, sequence: 1, type: "snapshot", state: { messages: ["x".repeat(10000)] } }, { transferId: () => "renderer-transfer" }))
  await consumer.receive(blocks[0]!); await consumer.closed()
  expect(lines).toHaveLength(1); expect(failures).toEqual([]); expect(closed).toBe(1)
})

test("a chat greeting from another build of this version is refused by the desktop rule and taken by the phone rule", () => {
  const rebuilt = { ...hello, buildId: `${TEND_BUILD_VERSION}+ffffffffffff` }
  const greet = (buildRule: typeof sameBuild) => {
    const lines: unknown[] = []; const failures: string[] = []
    const consumer = createChatStreamConsumer({ buildRule, timers: testClock({ startsAt: 0 }).timers, onLine: line => lines.push(line), onProtocolFailure: error => failures.push(error), onClosed: () => {} })
    consumer.receive(new TextEncoder().encode(JSON.stringify(rebuilt) + "\n")); consumer.cancel()
    return { lines, failures }
  }
  expect(greet(sameBuild)).toEqual({ lines: [], failures: [buildSkewSentence(TEND_BUILD_ID, `${TEND_BUILD_VERSION}+ffffffffffff`)] })
  expect(greet(sameVersion)).toEqual({ lines: [{ kind: "hello", epoch: 1 }], failures: [] })
})
