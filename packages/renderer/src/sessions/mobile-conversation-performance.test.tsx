import "../../test-support/test-dom"
import { setScreenWidth } from "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import { SessionSurface } from "./SessionSurface"
import { createMobileStreamingWorld } from "../../../../tooling/benchmarks/test-support/mobile-streaming-world"

afterEach(() => { cleanup(); setScreenWidth(1440) })

for (const width of [390, 820]) {
  test(`a ${width}px mobile view shows recent work and an enabled composer within 1.5s`, async () => {
    setScreenWidth(width)
    const world = await createMobileStreamingWorld(200, { latencyMs: 120, bytesPerSecond: 128 * 1024, fragmentBytes: 1024 })
    let unmount = () => {}
    try {
      await world.client.start()
      const deadline = performance.now() + 2000
      while (!world.client.getState().snapshot && performance.now() < deadline) await Bun.sleep(5)
      const context = world.client.getState().snapshot!.contexts[0]!
      const session = context.sessions[0]!
      const start = performance.now()
      const view = render(<SessionSurface client={world.client} session={session} context={context} sessions={new Map([[session.id, session]])} />)
      unmount = view.unmount
      await view.findByText(/^398: Synthetic conversation output/, {}, { timeout: 1500 })
      const composer = view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement
      expect(composer.disabled).toBe(false)
      expect(composer.value).toBe("Keep my draft")
      expect(performance.now() - start).toBeLessThan(1500)
      expect(world.traffic.reduce((sum, request) => sum + request.bytes, 0)).toBeLessThan(64 * 1024)
    } finally { unmount(); await world.close() }
  })
}
