import { testIds } from "../../../apps/daemon/src/test-support/ids"
const TEST_IDS = testIds(0)
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createDaemonRuntime } from "../../../apps/daemon/src/runtime/daemon-runtime"
import { openStateWriter } from "../../../apps/daemon/src/state/state-writer"
import { withTendyAdded } from "../../../apps/daemon/src/state/tendies"
import { createSessionHost, type ConversationCustody } from "../../../apps/daemon/src/sessions/session-host"
import { createConversationPager } from "../../../apps/daemon/src/conversations/conversation-pages"
import { initialConversationState, withItems, type ConversationRow } from "../../../apps/daemon/src/conversations/conversation-state"
import { startDaemonServer, objectProcedure } from "../../../apps/daemon/src/transport/daemon-server"
import { createPageTendClient } from "../../../packages/renderer/src/client/page-client"
import { realTimers } from "../../../packages/protocol/src/timers"
import { randomLeaseId } from "../../../packages/renderer/src/client/page-attachments"
import type { ConversationRead } from "../../../packages/protocol/src/conversation-pages"
import { testClock } from "../../../packages/protocol/src/test-clock"
import { sameVersion } from "../../../packages/protocol/src/build-version"
import { NO_ATTACHMENTS, TEST_LAUNCH_ENVIRONMENT } from "../../../apps/daemon/src/test-support/launch-environment"

export type MobileLink = { latencyMs: number; bytesPerSecond: number; fragmentBytes: number }
export const createMobileStreamingWorld = async (turns: number, link: MobileLink, lastOutputBytes = 0) => {
  const directory = await mkdtemp(join(tmpdir(), "tend-performance-"))
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  const session = { id: "chat", callsign: "called-chat", identityRevision: 0, displayName: "Performance conversation", alive: true, machine: "local", terminal: "conversation" as const,
    terminalSessionId: null, token: "synthetic", launch: { executable: "unused" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
    run: { kind: "conversation" as const, keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile: "/unused", summary: { status: "idle" as const, revision: 1, epoch: 1, pendingRequests: 0 } } }
  await writer.write(document => withTendyAdded({ ...document, stations: [{ id: "station", title: "Synthetic", updatedRevision: 1,
    draw: null, view: null, conditions: [] }] }, "station", session))
  const messages = Array.from({ length: turns * 2 }, (_, n) => ({ role: n % 2 ? "assistant" : "user", content: `${n}: ${"Synthetic conversation output. ".repeat(n % 2 ? 450 : 15)}` }))
  if (lastOutputBytes) messages.at(-1)!.content = "Large synthetic result. ".repeat(Math.ceil(lastOutputBytes / 24))
  const rows: ConversationRow[] = messages.map((message) => ({
    item: { role: message.role === "user" ? "user" : "agent", parts: [{ kind: "text", text: message.content }], detail: message },
  }))
  const state = { ...withItems(initialConversationState(1), rows), revision: 1, draft: "Keep my draft" }
  const pager = createConversationPager({ incarnation: "fixture-incarnation" })
  const host = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: "/unused", conversationPager: pager })
  host.wireConversations({ transcript: () => state } as unknown as ConversationCustody)
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, conversationPager: pager,
    socketPath: join(directory, "daemon.sock"),
    procedures: { "sessions.transcript": objectProcedure(input => host.userVerbs().transcript(input as { id: string } & ConversationRead)) },
    conversations: { transcript: () => state, subscribe(_id, listener) {
      listener({ type: "hello", epoch: 1 }); listener({ type: "snapshot", state }); return () => {}
    } },
  })
  let closed = false
  const traffic: Array<{ path: string; bytes: number }> = []
  const cancellations = new Set<() => Promise<void>>()
  const delay = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => {
    if (signal.aborted) { resolve(); return }
    const finish = () => { clearTimeout(timer); signal.removeEventListener("abort", finish); resolve() }
    const timer = setTimeout(finish, ms)
    signal.addEventListener("abort", finish, { once: true })
  })
  const client = createPageTendClient({ buildRule: sameVersion, isolatedViews: null, timers: realTimers, now: Date.now, leaseId: randomLeaseId, fetch: async (path, init) => {
    if (closed) throw new Error("Test connection closed")
    const abort = new AbortController()
    const response = await server.arm.wire(new Request(`http://tend.local${path}`, init), path, { deviceId: "synthetic-phone", name: "Synthetic phone" })
    if (closed) { await response.body?.cancel(); throw new Error("Test connection closed") }
    const meter = { path, bytes: 0 }; traffic.push(meter)
    if (!response.body) return response
    const reader = response.body.getReader()
    let pending: Uint8Array | undefined, offset = 0, ended = false
    const cancel = async () => {
      if (ended) return
      ended = true; abort.abort(); cancellations.delete(cancel)
      await reader.cancel().catch(() => {}); reader.releaseLock()
    }
    cancellations.add(cancel)
    await delay(link.latencyMs, abort.signal)
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          if (!pending || offset === pending.length) {
            const next = await reader.read()
            if (ended) { controller.close(); return }
            if (next.done) { await cancel(); controller.close(); return }
            pending = next.value; offset = 0
          }
          const bytes = pending.subarray(offset, offset + link.fragmentBytes)
          await delay(bytes.length / link.bytesPerSecond * 1000, abort.signal)
          if (ended) { controller.close(); return }
          offset += bytes.length; meter.bytes += bytes.length; controller.enqueue(bytes)
        } catch (error) { if (!ended) controller.error(error); await cancel() }
      }, cancel,
    }, { highWaterMark: 0 })
    return new Response(body, { status: response.status, headers: response.headers })
  } })
  return { client, traffic,
    sourceBytes: () => Buffer.byteLength(JSON.stringify(state)),
    publishBoard: (draw: unknown) => writer.write(document => ({ ...document, stations: document.stations.map(station => ({ ...station, draw })) })),
    disconnect: () => Promise.all([...cancellations].map(cancel => cancel())),
    async close() { closed = true; await Promise.all([...cancellations].map(cancel => cancel())); await server.stop(); await runtime.dispose(); pager.close(); await rm(directory, { recursive: true, force: true }) },
  }
}
