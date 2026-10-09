import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "../../test-support/render"

afterEach(cleanup)
import { createPageTendClient } from "../client/page-client"
import { manualTimers } from "../shell/manual-timers.test-support"
import { createChatController } from "../chat/chat-session"
import { ConversationDetail } from "./ConversationDetail"
import { sameBuild } from "../../../protocol/src/build-version"

test("replacing and closing the detail dialog cancel response bodies while the conversation stays open", async () => {
  const signals: AbortSignal[] = []; let cancelled = 0
  const clock = manualTimers({ startsAt: 0 })
  const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, timers: clock.timers, now: clock.now, leaseId: () => "lease", fetch: async (_url, init) => {
    signals.push(init!.signal!)
    return new Response(new ReadableStream({ cancel() { cancelled++ } }))
  } })
  const controller = createChatController({ ...client.chat, subscribe: () => () => {} }, "s", { timers: clock.timers, mintId: () => "invocation" })
  const view = render(<ConversationDetail controller={controller} content={{ id: "one", byteLength: 1 }} onClose={() => {}} />)
  await Promise.resolve(); await Promise.resolve()
  view.rerender(<ConversationDetail controller={controller} content={{ id: "two", byteLength: 1 }} onClose={() => {}} />)
  await Promise.resolve(); await Promise.resolve()
  expect(signals[0]!.aborted).toBe(true); expect(signals[1]!.aborted).toBe(false)
  view.unmount(); await Promise.resolve(); await Promise.resolve()
  expect(signals[1]!.aborted).toBe(true); expect(cancelled).toBe(2)
  controller.stop()
})
