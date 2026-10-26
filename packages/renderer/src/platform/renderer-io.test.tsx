import { afterEach, expect, test } from "bun:test"
import { act, cleanup, renderHook } from "@testing-library/react"
import { useEffect, useState } from "react"
import { testClock } from "../../../protocol/src/test-clock"
import { makeMinuteClock, MINUTE_MS } from "../shell/clock"
import { createRendererRoot } from "./renderer-io"
import { useTimers } from "../../../kit/src/clock"
import { useNow } from "../shell/clock"
import { useMintId } from "./ids"
import { useClipboard } from "./clipboard"
import { useCommentOutbox } from "../boards/comment-outboxes"
import { createFakeTendClient } from "../../../protocol/src/client"

afterEach(cleanup)

test("timers refuse to run without their root provider", () => {
  expect(() => renderHook(useTimers)).toThrow("TimersContext.Provider")
})

test("ages refuse to read without their root provider", () => {
  expect(() => renderHook(useNow)).toThrow("ClockContext.Provider")
})

test("ids refuse to mint without their root provider", () => {
  expect(() => renderHook(useMintId)).toThrow("IdsContext.Provider")
})

test("the clipboard refuses to write without its root provider", () => {
  expect(() => renderHook(useClipboard)).toThrow("ClipboardContext.Provider")
})

test("comment outboxes refuse to hold work without their root provider", () => {
  expect(() => renderHook(() => useCommentOutbox(createFakeTendClient({ status: "ready" } as never).boardComments))).toThrow("CommentOutboxesContext.Provider")
})

test("a renderer root retains its ids and advances its ages and timers on the supplied clock", async () => {
  const clock = testClock({ startsAt: 0 })
  let nextId = 0
  function Surface({ label }: { label: string }) {
    const mint = useMintId()
    const timers = useTimers()
    const now = useNow()
    const [id] = useState(mint)
    const [hasFired, setHasFired] = useState(false)
    useEffect(() => {
      const handle = timers.setTimeout(() => setHasFired(true), 100)
      return () => timers.clearTimeout(handle)
    }, [timers])
    return <p>{label} · {id} · {now} · {hasFired ? "ready" : "waiting"}</p>
  }
  const container = document.createElement("div")
  const root = createRendererRoot(container, {
    timers: { ...clock.timers, now: clock.now },
    clock: makeMinuteClock({ timers: clock.timers, read: clock.now, period: MINUTE_MS }),
    mintId: () => `id-${++nextId}`,
    clipboard: { write: async () => {} },
  })
  try {
    await act(async () => root.render(<Surface label="First" />))
    expect(container.textContent).toBe("First · id-1 · 0 · waiting")
    await act(async () => clock.advance(MINUTE_MS))
    expect(container.textContent).toBe("First · id-1 · 60000 · ready")
    await act(async () => root.render(<Surface label="Second" />))
    expect(container.textContent).toBe("Second · id-1 · 60000 · ready")
  } finally {
    act(() => root.unmount())
  }
  expect(clock.armed()).toBe(0)
})
