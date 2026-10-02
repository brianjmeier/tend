import { afterEach, expect, test } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { TEND_BOARD_SKILL } from "../../packages/tend/src/agent-guidance"
import { closeWorlds, expectOk, openWorld, rpc, installTerminal, TEST_TIMEOUT_MS } from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  test("the kit's board helpers work through authored actions and preserve editable geometry", async () => {
    const world = await openWorld()
    const directory = join(world.stationsRoot, "drawing")
    await mkdir(directory)
    const { import: terminalImport, terminal } = await installTerminal(world, directory)
    await writeFile(join(directory, "tend.station.ts"), `
import { defineStation, local } from 'tend'
${terminalImport}import { boardActions, relativePlacement, mermaidFlowchart } from 'tend/kit'
const terminal = ${terminal}
const boardId = 'design'
async function read(tend, station) {
  const answer = await tend.board.read({ station, board: boardId })
  if (!('boards' in answer) || !answer.boards[boardId]) throw new Error('Missing drawing')
  return answer.boards[boardId]
}
export default defineStation({ id: 'drawing', title: 'Drawing', machine: local({terminal}), actions: {
  ...boardActions,
  place: {
    description: 'Place one box beside an existing box.',
    input: { anchor: 'string', relation: 'string', newId: 'string', gap: 'number', alignment: 'string' },
    async run(tend, input, ctx) {
      const { basedOnRevision, ...geometry } = relativePlacement(await read(tend, ctx.id), {
        anchor: input.anchor, relation: input.relation, gap: input.gap, alignment: input.alignment, size: { w: 160, h: 80 },
      })
      await tend.board.patch({ station: ctx.id, board: boardId, ops: [{op: 'add', shape: {id: input.newId, kind: 'rect', ...geometry, text: 'Work'}}] })
      return { basedOnRevision }
    },
  },
  diagram: {
    description: 'Insert an editable flowchart into this drawing.',
    input: { source: 'string', namespace: 'string' },
    async run(tend, input, ctx) {
      const plan = mermaidFlowchart(input.source, {
        destination: {station: ctx.id, board: boardId}, board: await read(tend, ctx.id),
        namespace: input.namespace, origin: {x: 600, y: 100},
      })
      await tend.board.patch(plan.patch)
      return { basedOnRevision: plan.basedOnRevision }
    },
  },
} })
`)
    await world.host.tick()
    /* The station spreads Tend's board actions from tend/kit: the catalogue
       lists them under its own id, as any action it declares. */
    const tools = await expectOk(world, "tools", {})
    const names = (tools.tools as Array<{ name: string }>).map((tool) => tool.name)
    for (const action of ["boardPlace", "boardFlowchart", "boardFlowchartSource", "boardFlowchartRevise"]) {
      expect(names).toContain(`actions.drawing.${action}`)
    }
    /* WB-11: this station has no board guidance of its own. The one skill
       every agent gets, as shipped, names each call in the catalogue's form
       `actions.<station>.<name>`; with this station's id in place of
       `<station>` (what `tend tools` prints), each is a call it holds. */
    const named = [...TEND_BOARD_SKILL.matchAll(/actions\.<station>\.(\w+)/g)].map((match) => match[1]!)
    expect(new Set(named)).toEqual(new Set(["boardPlace", "boardFlowchart", "boardFlowchartSource", "boardFlowchartRevise", "boardMermaid", "boardMermaidSource", "boardMermaidRevise", "boardTable"]))
    const boardTools = names.filter((name) => name.startsWith("actions.drawing.board"))
    expect(new Set(boardTools)).toEqual(new Set([...named, "boardConvertLegacy"].map((action) => `actions.drawing.${action}`)))
    const target = { station: "drawing", board: "design" }
    await expectOk(world, "board.patch", { ...target, create: true, ops: [
      { op: "add", shape: { id: "plan", kind: "rect", x: 100, y: 50, w: 200, h: 100, text: "Plan" } },
      { op: "add", shape: { id: "note", kind: "text", x: -200, y: -100, text: "Keep this note" } },
    ] })
    const read = async () => (await expectOk(world, "board.read", target)).boards.design
    const initial = await read()
    const initialPlan = initial.shapes.find((shape: { id: string }) => shape.id === "plan")
    const initialNote = initial.shapes.find((shape: { id: string }) => shape.id === "note")
    const placed = await expectOk(world, "actions.drawing.place", {
      anchor: "plan", relation: "below", newId: "implementation", gap: 25, alignment: "center",
    })
    expect(placed.basedOnRevision).toBe(initial.revision)
    const afterBelow = await read()
    const placedRight = await expectOk(world, "actions.drawing.place", {
      anchor: "plan", relation: "rightOf", newId: "verification", gap: 45, alignment: "end",
    })
    expect(placedRight.basedOnRevision).toBe(afterBelow.revision)
    const positions = await read()
    expect(positions.shapes.find((shape: { id: string }) => shape.id === "implementation")).toMatchObject({ x: 120, y: 175, w: 160, h: 80, text: "Work" })
    expect(positions.shapes.find((shape: { id: string }) => shape.id === "verification")).toMatchObject({ x: 345, y: 70, w: 160, h: 80, text: "Work" })
    expect(positions.shapes.find((shape: { id: string }) => shape.id === "plan")).toEqual(initialPlan)
    expect(positions.shapes.find((shape: { id: string }) => shape.id === "note")).toEqual(initialNote)
    const source = "flowchart TD\nA[Request] --> B{Valid?}\nB -->|yes| C[Publish]\nB -->|no| D[Revise]\nD --> A"
    await expectOk(world, "actions.drawing.diagram", { source, namespace: "review" })
    const converted = await read()
    expect(converted.shapes).toHaveLength(12)
    for (const original of positions.shapes) expect(converted.shapes).toContainEqual(original)
    await expectOk(world, "board.patch", { ...target, ops: [
      { op: "set", id: "implementation", fields: { x: 130, w: 180, text: "Edited implementation" } },
      { op: "set", id: "verification", fields: { y: 80, h: 90, text: "Edited verification" } },
    ] })
    const placedEdited = await read()
    expect(placedEdited.shapes.find((shape: { id: string }) => shape.id === "implementation")).toMatchObject({ x: 130, y: 175, w: 180, h: 80, text: "Edited implementation" })
    expect(placedEdited.shapes.find((shape: { id: string }) => shape.id === "verification")).toMatchObject({ x: 345, y: 80, w: 160, h: 90, text: "Edited verification" })
    for (const original of converted.shapes) {
      if (original.id !== "implementation" && original.id !== "verification") {
        expect(placedEdited.shapes).toContainEqual(original)
      }
    }
    await expectOk(world, "board.patch", { ...target, ops: [
      { op: "set", id: "review:0:node:A", fields: { x: 650, text: "Edited request" } },
      { op: "set", id: "review:0:edge:0", fields: { text: "Check" } },
    ] })
    const edited = await read()
    expect(edited.shapes.find((shape: { id: string }) => shape.id === "review:0:node:A")).toMatchObject({ x: 650, text: "Edited request" })
    expect(edited.shapes.find((shape: { id: string }) => shape.id === "review:0:edge:0")).toMatchObject({ text: "Check" })
    for (const [name, input] of [
      ["place", { anchor: "missing", relation: "below", newId: "bad", gap: 20, alignment: "center" }],
      /* Markup in an unquoted label refuses; a `click` line is read past
         and listed as unsaid (BD-30), so it no longer stands for refusal. */
      ["diagram", { source: "flowchart TD\nA[<b>Unsafe</b>]", namespace: "invalid" }],
      ["diagram", { source, namespace: "review" }],
    ] as const) {
      expect((await rpc(world, `actions.drawing.${name}`, input)).status).toBe(400)
      expect(await read()).toEqual(edited)
    }
  }, TEST_TIMEOUT_MS)
}
