import { afterEach, expect, test } from "bun:test"

import { boardTable } from "../../packages/kit/src/board-authoring/board-table"
import { TEST_TIMEOUT_MS, closeWorlds, delegateWorker, expectOk, installStation, openWorld, rpc, sessionById } from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  test("a lead links its index's cells to its explainers' boards through board.patch, and no link widens anyone's reach", async () => {
    const world = await openWorld()
    await installStation(world, "workers")
    const { sessionId: lead } = await delegateWorker(world, { role: "frontline", goal: "Lead the explainers", scenario: { kind: "idle", tag: "lead" } })
    const workers: string[] = []
    for (let index = 0; index < 7; index += 1) {
      const { sessionId } = await delegateWorker(world, { role: "frontline", goal: `Explain part ${index + 1}`, scenario: { kind: "idle", tag: `explainer-${index}` } })
      workers.push(sessionId)
    }
    const leadToken = sessionById(world, lead).token
    const tokenOf = (id: string) => sessionById(world, id).token
    const everyone = [lead, ...workers]
    for (const sessionId of everyone) {
      await world.sessions.verbsFor("workers").mintGrant!({ sessionId, for: "session", resources: everyone, operations: ["board.patch", "board.read"], epoch: "links" })
    }

    for (const [index, worker] of workers.entries()) {
      await expectOk(world, "board.patch", { session: worker, board: "explainer", create: true, ops: [
        { op: "rename", name: `Explainer ${index + 1}` },
        { op: "add", shape: { id: "page", kind: "html", x: 0, y: 0, w: 600, h: 400,
          html: `<h1>Part ${index + 1}</h1><p data-board-link="index" data-board-session="${lead}">Back to the index</p>` } },
      ] }, tokenOf(worker))
    }

    await expectOk(world, "board.patch", { session: lead, board: "index", create: true, ops: [{ op: "rename", name: "Index" }] }, leadToken)
    const blank = (await expectOk(world, "board.read", { session: lead, board: "index" }, leadToken)).boards.index
    const rows = Array.from({ length: 22 }, (_, row) => [
      { text: `${row + 1}`, color: null },
      { text: `Topic ${row + 1}`, color: null },
      { text: `explainer ${(row % 7) + 1} · row ${row + 1}`, color: null },
    ])
    const table = boardTable({ namespace: "index", header: ["#", "Topic", "Board"], rows, widths: "fit", destination: { session: lead, board: "index" }, board: blank, origin: { x: 0, y: 0 } })
    await expectOk(world, "board.patch", table.patch, leadToken)
    const drawn = (await expectOk(world, "board.read", { session: lead, board: "index" }, leadToken)).boards.index
    const cellOf = (row: number) => drawn.shapes.find((shape: { text?: string }) => shape.text === `explainer ${(row % 7) + 1} · row ${row + 1}`)
    const links = rows.map((_, row) => ({
      op: "link",
      id: cellOf(row).id,
      to: { session: workers[row % 7]!, board: "explainer", ...(row < 2 ? { shape: "page" } : {}) },
    }))
    await expectOk(world, "board.patch", { session: lead, board: "index", ops: links }, leadToken)

    const linked = (await expectOk(world, "board.read", { session: lead, board: "index" }, leadToken)).boards.index
    expect(linked.shapes.filter((shape: { link?: unknown }) => shape.link !== undefined).map((shape: { link: unknown }) => shape.link)).toEqual(links.map((op) => ({ to: op.to })))

    for (const worker of workers) {
      const read = await rpc(world, "board.read", { session: lead, board: "index" }, tokenOf(worker))
      expect(read.body.error.message).toContain(`"${worker}" is neither for "index"`)
      const draw = await rpc(world, "board.patch", { session: lead, board: "index", ops: [{ op: "clear" }] }, tokenOf(worker))
      expect(draw.body.error.message).toContain(`"${worker}" is neither for "index"`)
      const look = await rpc(world, "board.read", { session: worker, board: "explainer" }, leadToken)
      expect(look.body.error.message).toContain(`"${lead}" is neither for "explainer"`)
    }

    await expectOk(world, "sessions.archive", { id: workers[6]! })
    const archived = await rpc(world, "board.patch", { session: lead, board: "index", ops: [{ op: "link", id: cellOf(6).id, to: { session: workers[6]!, board: "explainer" } }] }, leadToken)
    expect(archived.status).not.toBe(200)
    expect(JSON.stringify(archived.body)).toContain(`no live board \\"explainer\\" on the session \\"${workers[6]}\\" to link to.`)
    const kept = (await expectOk(world, "board.read", { session: lead, board: "index" }, leadToken)).boards.index
    expect(kept.shapes.find((shape: { id: string }) => shape.id === cellOf(6).id).link).toEqual({ to: { session: workers[6]!, board: "explainer" } })
  }, TEST_TIMEOUT_MS * 2)
}
