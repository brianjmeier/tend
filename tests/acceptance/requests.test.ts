/**
 * SDK-08 over a real daemon: two stations speak only through a request. The
 * asker opens one; the daemon holds it across a restart; the answerer's
 * ordinary loop settles it from `ctx.requests`; the asker reads the outcome
 * from `ctx.asked` — and `requests.list` over the socket answers the same
 * record at every step.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"

import { closeWorlds, expectOk, installStation, openWorld, region, rpc, TEST_TIMEOUT_MS, until } from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  describe("a request between two stations on one daemon", () => {
    test("survives a daemon restart between the open and the settle, and the answer reaches the sender's props", async () => {
      const world = await openWorld()
      await installStation(world, "asker")
      await installStation(world, "answerer")

      expect(await expectOk(world, "actions.asker.ask", { goal: "water the plants" })).toEqual({ id: "errand-1" })
      const opened = (await expectOk(world, "requests.list", { stationId: "answerer" })).requests
      expect(opened).toEqual([{
        id: "errand-1",
        from: { kind: "station", stationId: "asker" },
        to: "answerer",
        kind: "errand",
        input: { goal: "water the plants" },
        openedAt: expect.any(String),
        outcome: { state: "pending" },
      }])
      await until("the answerer's loop to see the request", () => region(world, "answerer")?.waiting?.length === 1 || undefined)
      /* The document holds it; the snapshot a renderer reads carries its count, never its body. */
      expect(world.writer.current().requests.map((request) => request.id)).toEqual(["errand-1"])

      await world.restart()
      expect((await expectOk(world, "requests.list", { stationId: "answerer" })).requests).toEqual(opened)

      await writeFile(join(world.home, "answer"), "")
      await until("the answerer's loop to settle the request", async () => {
        const [request] = (await expectOk(world, "requests.list", { id: "errand-1" })).requests
        return request.outcome.state === "settled" ? request : undefined
      })
      const [settled] = (await expectOk(world, "requests.list", { stationId: "asker" })).requests
      expect(settled.outcome).toEqual({ state: "settled", result: { done: "water the plants" }, at: expect.any(String), by: { kind: "station", stationId: "answerer" } })
      await until("the asker's loop to read the answer", () => region(world, "asker")?.asked?.[0]?.outcome?.state === "settled" || undefined)

      /* A request to a station this daemon does not hold is refused, speakably. */
      const refused = await rpc(world, "requests.open", { to: "elsewhere", kind: "errand", input: {} })
      expect(refused.status).not.toBe(200)
      expect(JSON.stringify(refused.body)).toContain("No station elsewhere on this daemon; a request reaches only stations this daemon holds.")
    }, TEST_TIMEOUT_MS)
  })
}
