import "../../test-support/test-dom"
import { setScreenWidth } from "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "../../test-support/render"
import { SessionSurface } from "./SessionSurface"
import { createMobileStreamingWorld } from "../../../../tooling/benchmarks/test-support/mobile-streaming-world"
import type { TendClientPort } from "../../../protocol/src/client"

const ready = async (client: TendClientPort): Promise<void> => {
  const received = Promise.withResolvers<void>()
  const observe = () => { if (client.getState().snapshot) received.resolve() }
  const stop = client.subscribe(observe)
  observe()
  try { await received.promise }
  finally { stop() }
}

afterEach(() => { cleanup(); setScreenWidth(1440) })

for (const width of [390, 820]) {
  test(`a ${width}px mobile view shows recent work and an enabled composer within its download budget`, async () => {
    setScreenWidth(width)
    const world = await createMobileStreamingWorld(200, { latencyMs: 120, bytesPerSecond: 128 * 1024, fragmentBytes: 1024 })
    let unmount = () => {}
    try {
      await world.client.start()
      await ready(world.client)
      const station = world.client.getState().snapshot!.stations[0]!
      const session = station.sessions[0]!
      const view = render(<SessionSurface client={world.client} session={session} station={station} sessions={new Map([[session.id, session]])} />)
      unmount = view.unmount
      await view.findByText(/^398: Synthetic conversation output/, {}, { timeout: 1500 })
      const composer = view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement
      expect(composer.disabled).toBe(false)
      expect(composer.value).toBe("Keep my draft")
      expect(world.traffic.reduce((sum, request) => sum + request.bytes, 0)).toBeLessThan(64 * 1024)
    } finally { unmount(); await world.close() }
  })
}
