import { describe, expect, test } from "bun:test"

import { boxesOverlap, layDiagram, shapeDiagram, type DiagramShapeInput, type LaidDiagram } from "../graph/layout"

type Fixture = DiagramShapeInput & { readonly room: number }

const lay = (fixture: Fixture): LaidDiagram => layDiagram(shapeDiagram(fixture), fixture.room)

const NODE = { width: 168, height: 64 }
const ENTITY = { width: 204, height: 120 }
const LABEL = { width: 72, height: 18 }
const NO_LABEL = { width: 0, height: 0 }
const PIN_NOTE = { width: 180, height: 48 }

const SYNC_FLOW: Fixture = {
  kind: "flow",
  room: 980,
  nodes: [
    { id: "watch", ...NODE, group: "daemon" },
    { id: "queue", ...NODE, group: "daemon" },
    { id: "seal", ...NODE, group: "daemon" },
    { id: "recv", ...NODE, group: "remote" },
    { id: "apply", ...NODE, group: "remote" },
  ],
  groups: [
    { id: "daemon", title: "Daemon", parent: null, depth: 1, label: { width: 64, height: 18 } },
    { id: "remote", title: "Linked machine", parent: null, depth: 1, label: { width: 112, height: 18 } },
  ],
  edges: [
    { from: "watch", to: "queue", label: LABEL },
    { from: "queue", to: "seal", label: LABEL },
    { from: "seal", to: "recv", label: LABEL },
    { from: "recv", to: "apply", label: NO_LABEL },
  ],
  pins: [
    { target: "queue", note: PIN_NOTE },
    { target: "seal->recv", note: PIN_NOTE },
  ],
}

const ERD_SCHEMA: Fixture = {
  kind: "erd",
  room: 960,
  nodes: [
    { id: "gardens", ...ENTITY, group: null },
    { id: "tendies", ...ENTITY, group: null },
    { id: "asks", ...ENTITY, group: null },
    { id: "comments", ...ENTITY, group: null },
  ],
  groups: [],
  edges: [
    { from: "gardens", to: "gardens", label: LABEL },
    { from: "gardens", to: "tendies", label: LABEL },
    { from: "tendies", to: "asks", label: LABEL },
    { from: "tendies", to: "comments", label: LABEL },
  ],
  pins: [{ target: "asks", note: PIN_NOTE }],
}

const NESTED_MODULES: Fixture = {
  kind: "map",
  room: 1020,
  nodes: [
    { id: "kit", ...NODE, group: "packages" },
    { id: "tend", ...NODE, group: "packages" },
    { id: "daemon", ...NODE, group: "apps" },
    { id: "surface", ...NODE, group: "app-render" },
    { id: "parts", ...NODE, group: "app-render" },
  ],
  groups: [
    { id: "packages", title: "packages/", parent: null, depth: 1, label: { width: 72, height: 18 } },
    { id: "apps", title: "apps/", parent: null, depth: 1, label: { width: 48, height: 18 } },
    { id: "app-render", title: "descriptions/", parent: "apps", depth: 2, label: { width: 96, height: 18 } },
  ],
  edges: [
    { from: "kit", to: "daemon", label: LABEL },
    { from: "tend", to: "daemon", label: LABEL },
    { from: "kit", to: "surface", label: LABEL },
    { from: "surface", to: "parts", label: NO_LABEL },
  ],
  pins: [{ target: "app-render", note: PIN_NOTE }],
}

const DISCONNECTED_CLUSTERS: Fixture = {
  kind: "map",
  room: 720,
  nodes: [
    { id: "a1", ...NODE, group: "g1" },
    { id: "a2", ...NODE, group: "g1" },
    { id: "b1", ...NODE, group: "g2" },
    { id: "b2", ...NODE, group: "g2" },
    { id: "c1", ...NODE, group: "g3" },
    { id: "c2", ...NODE, group: "g3" },
  ],
  groups: [
    { id: "g1", title: "Auth", parent: null, depth: 1, label: { width: 52, height: 18 } },
    { id: "g2", title: "Sync", parent: null, depth: 1, label: { width: 52, height: 18 } },
    { id: "g3", title: "Relay", parent: null, depth: 1, label: { width: 56, height: 18 } },
  ],
  edges: [
    { from: "a1", to: "a2", label: NO_LABEL },
    { from: "b1", to: "b2", label: NO_LABEL },
    { from: "c1", to: "c2", label: NO_LABEL },
  ],
  pins: [],
}

describe("Diagram geometric readability scorecard", () => {
  const CORPUS: readonly (readonly [string, Fixture])[] = [
    ["sync flow with groups and pins", SYNC_FLOW],
    ["ERD schema with self-loop and pin", ERD_SCHEMA],
    ["nested code modules", NESTED_MODULES],
    ["disconnected clusters packed in 2D", DISCONNECTED_CLUSTERS],
  ]

  test("every fixture meets hard readability invariants: zero node-edge hits, zero node overlaps, zero label overlaps, zero pin overlaps", () => {
    for (const [name, fixture] of CORPUS) {
      const laid = lay(fixture)
      const nodeOverlaps = laid.nodes.flatMap((a, i) => laid.nodes.slice(i + 1).filter((b) => boxesOverlap(a, b, 1)).map((b) => `${a.id} over ${b.id}`))
      expect({
        name,
        nodeOverlaps,
        edgeNodeIntersections: laid.metrics.edgeNodeIntersections,
        labelOverlaps: laid.metrics.labelOverlaps,
        pinOverlaps: laid.metrics.pinOverlaps,
      }).toEqual({
        name,
        nodeOverlaps: [],
        edgeNodeIntersections: 0,
        labelOverlaps: 0,
        pinOverlaps: 0,
      })
    }
  })

  test("nested groups fully enclose their child groups and nodes with clear header room", () => {
    const laid = lay(NESTED_MODULES)
    const apps = laid.groups.find((g) => g.id === "apps")!
    const inner = laid.groups.find((g) => g.id === "app-render")!
    const surface = laid.nodes.find((n) => n.id === "surface")!
    expect(inner.x).toBeGreaterThanOrEqual(apps.x)
    expect(inner.y).toBeGreaterThanOrEqual(apps.y + 20)
    expect(inner.x + inner.width).toBeLessThanOrEqual(apps.x + apps.width)
    expect(surface.y).toBeGreaterThanOrEqual(inner.y + 20)
  })

  test("disconnected clusters wrap into 2D rows instead of stretching into one skinny flat strip", () => {
    const laid = lay(DISCONNECTED_CLUSTERS)
    const g1 = laid.groups.find((g) => g.id === "g1")!
    const g3 = laid.groups.find((g) => g.id === "g3")!
    expect(g3.y).toBeGreaterThan(g1.y + g1.height)
    expect(laid.metrics.aspectRatio).toBeLessThan(2.5)
  })

  test("narrow containers (phone 360px) switch to vertical layout and badge-mode pins clear of edge labels and group headers", () => {
    const laid = lay({ ...SYNC_FLOW, room: 340 })
    expect(laid.direction).toBe("down")
    expect(laid.pins.every((pin) => pin.callout === null)).toBe(true)
    expect(laid.metrics.edgeNodeIntersections).toBe(0)
    const edgePin = laid.pins.find((pin) => pin.target === "seal->recv")!
    const edgeLabel = laid.edges.find((edge) => edge.from === "seal" && edge.to === "recv")!.label!
    expect(edgePin.anchor.x).toBeGreaterThan(edgeLabel.x + edgeLabel.width)
  })
})
