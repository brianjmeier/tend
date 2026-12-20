import { describe, expect, test } from "bun:test";

import {
  boxesOverlap,
  layDiagram,
  shapeDiagram,
  type Box,
  type DiagramShapeInput,
  type LaidDiagram,
  type Point,
} from "../graph/layout";

type Fixture = DiagramShapeInput & { readonly room: number };

const lay = (fixture: Fixture): LaidDiagram =>
  layDiagram(shapeDiagram(fixture), fixture.room);

const NODE = { width: 168, height: 64 };
const ENTITY = { width: 204, height: 120 };
const LABEL = { width: 72, height: 18 };
const NO_LABEL = { width: 0, height: 0 };
const PIN_NOTE = { width: 180, height: 48 };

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
    {
      id: "daemon",
      title: "Daemon",
      parent: null,
      depth: 1,
      label: { width: 64, height: 18 },
    },
    {
      id: "remote",
      title: "Linked machine",
      parent: null,
      depth: 1,
      label: { width: 112, height: 18 },
    },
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
};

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
};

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
    {
      id: "packages",
      title: "packages/",
      parent: null,
      depth: 1,
      label: { width: 72, height: 18 },
    },
    {
      id: "apps",
      title: "apps/",
      parent: null,
      depth: 1,
      label: { width: 48, height: 18 },
    },
    {
      id: "app-render",
      title: "descriptions/",
      parent: "apps",
      depth: 2,
      label: { width: 96, height: 18 },
    },
  ],
  edges: [
    { from: "kit", to: "daemon", label: LABEL },
    { from: "tend", to: "daemon", label: LABEL },
    { from: "kit", to: "surface", label: LABEL },
    { from: "surface", to: "parts", label: NO_LABEL },
  ],
  pins: [{ target: "app-render", note: PIN_NOTE }],
};

const LANES: Fixture = {
  kind: "flow",
  room: 1100,
  nodes: [
    { id: "email", ...NODE, group: "gc" },
    { id: "backfill", ...NODE, group: "gc" },
    { id: "retire-gc", ...NODE, group: "gc" },
    { id: "pl-backfill", ...NODE, group: "pl" },
    { id: "retire-pl", ...NODE, group: "pl" },
    { id: "leaks", ...NODE, group: "stop" },
    { id: "finish", ...NODE, group: null },
  ],
  groups: [
    {
      id: "gc",
      title: "Lane 3: GC retirement",
      parent: null,
      depth: 1,
      label: { width: 140, height: 18 },
    },
    {
      id: "pl",
      title: "Lane 2: PL retirement",
      parent: null,
      depth: 1,
      label: { width: 140, height: 18 },
    },
    {
      id: "stop",
      title: "Lane 1: Stop leaks",
      parent: null,
      depth: 1,
      label: { width: 120, height: 18 },
    },
  ],
  edges: [
    { from: "email", to: "retire-gc", label: LABEL },
    { from: "backfill", to: "retire-gc", label: LABEL },
    { from: "pl-backfill", to: "backfill", label: LABEL },
    { from: "pl-backfill", to: "retire-pl", label: LABEL },
    { from: "retire-pl", to: "finish", label: LABEL },
    { from: "retire-gc", to: "finish", label: NO_LABEL },
    { from: "leaks", to: "finish", label: LABEL },
  ],
  pins: [
    { target: "email->retire-gc", note: PIN_NOTE },
    { target: "backfill", note: PIN_NOTE },
    { target: "retire-gc", note: PIN_NOTE },
    { target: "gc", note: PIN_NOTE },
    { target: "pl-backfill->retire-pl", note: PIN_NOTE },
  ],
};

const CROWDED: Fixture = {
  kind: "flow",
  room: 980,
  nodes: [
    { id: "a", ...NODE, group: null },
    { id: "b", ...NODE, group: "g" },
    { id: "c", ...NODE, group: "g" },
    { id: "d", ...NODE, group: "g" },
  ],
  groups: [
    {
      id: "g",
      title: "Beds",
      parent: null,
      depth: 1,
      label: { width: 52, height: 18 },
    },
  ],
  edges: [
    { from: "a", to: "b", label: NO_LABEL },
    { from: "a", to: "c", label: NO_LABEL },
    { from: "c", to: "d", label: NO_LABEL },
  ],
  pins: [
    { target: "b", note: PIN_NOTE },
    { target: "c", note: PIN_NOTE },
    { target: "d", note: PIN_NOTE },
    { target: "a->c", note: PIN_NOTE },
  ],
};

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
    {
      id: "g1",
      title: "Auth",
      parent: null,
      depth: 1,
      label: { width: 52, height: 18 },
    },
    {
      id: "g2",
      title: "Sync",
      parent: null,
      depth: 1,
      label: { width: 52, height: 18 },
    },
    {
      id: "g3",
      title: "Relay",
      parent: null,
      depth: 1,
      label: { width: 56, height: 18 },
    },
  ],
  edges: [
    { from: "a1", to: "a2", label: NO_LABEL },
    { from: "b1", to: "b2", label: NO_LABEL },
    { from: "c1", to: "c2", label: NO_LABEL },
  ],
  pins: [],
};

describe("Diagram geometric readability scorecard", () => {
  const CORPUS: readonly (readonly [string, Fixture])[] = [
    ["sync flow with groups and pins", SYNC_FLOW],
    ["ERD schema with self-loop and pin", ERD_SCHEMA],
    ["nested code modules", NESTED_MODULES],
    ["disconnected clusters packed in 2D", DISCONNECTED_CLUSTERS],
  ];

  test("every fixture meets hard readability invariants: zero node-edge hits, zero node overlaps, zero label overlaps, zero pin overlaps", () => {
    for (const [name, fixture] of CORPUS) {
      const laid = lay(fixture);
      const nodeOverlaps = laid.nodes.flatMap((a, i) =>
        laid.nodes
          .slice(i + 1)
          .filter((b) => boxesOverlap(a, b, 1))
          .map((b) => `${a.id} over ${b.id}`),
      );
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
      });
    }
  });

  const ROOMS = [560, 720, 980, 1400] as const;

  const insideOf = (inner: Box, outer: Box): boolean =>
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height;

  const meets = (a: Point, b: Point, box: Box): boolean => {
    const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
    return Array.from({ length: steps + 1 }, (_, at) => ({
      x: a.x + ((b.x - a.x) * at) / steps,
      y: a.y + ((b.y - a.y) * at) / steps,
    })).some(
      (p) =>
        p.x > box.x &&
        p.x < box.x + box.width &&
        p.y > box.y &&
        p.y < box.y + box.height,
    );
  };

  const side = (o: Point, a: Point, b: Point): number =>
    Math.sign((a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x));

  const cross = (a: Point, b: Point, c: Point, d: Point): boolean =>
    side(c, d, a) * side(c, d, b) < 0 && side(a, b, c) * side(a, b, d) < 0;

  const holds = (box: Box, point: Point): boolean =>
    point.x > box.x &&
    point.x < box.x + box.width &&
    point.y > box.y &&
    point.y < box.y + box.height;

  const troubleOf = (
    laid: LaidDiagram,
    fixture: Fixture,
  ): readonly string[] => {
    const whole = { x: 0, y: 0, width: laid.width, height: laid.height };
    const labels = laid.edges.flatMap((edge) =>
      edge.label === null
        ? []
        : [{ name: `label ${edge.from}->${edge.to}`, box: edge.label }],
    );
    const titles = laid.groups.map((group) => {
      const label = fixture.groups.find(
        (given) => given.id === group.id,
      )!.label;
      return {
        name: `title of group ${group.id}`,
        box: { ...group.label, ...label },
      };
    });
    const notes = laid.pins.flatMap((pin) =>
      pin.callout === null
        ? []
        : [
            {
              name: `note on ${pin.target}`,
              target: pin.target,
              ...pin.callout,
            },
          ],
    );
    const solids = [
      ...laid.nodes.map((node) => ({
        name: `node ${node.id}`,
        box: node as Box,
      })),
      ...labels,
      ...titles,
    ];
    const isTarget = (name: string, target: string): boolean =>
      name === `node ${target}` || name === `label ${target}`;
    return [
      ...[
        ...solids,
        ...notes,
        ...laid.groups.map((group) => ({
          name: `group ${group.id}`,
          box: group as Box,
        })),
      ]
        .filter(({ box }) => !insideOf(box, whole))
        .map(({ name }) => `${name} is outside the drawing`),
      ...notes.flatMap(({ name, target, box, leader: [from, to] }, at) => [
        ...[...solids, ...notes.slice(at + 1)]
          .filter((other) => boxesOverlap(box, other.box, 0))
          .map((other) => `${name} covers ${other.name}`),
        ...laid.groups
          .filter(
            (group) => boxesOverlap(box, group, 0) && !insideOf(box, group),
          )
          .map((group) => `${name} crosses the border of group ${group.id}`),
        ...laid.edges
          .filter((edge) =>
            edge.points.some(
              (point, i) => i > 0 && meets(edge.points[i - 1]!, point, box),
            ),
          )
          .map((edge) => `${name} sits on the line ${edge.from}->${edge.to}`),
        ...solids
          .filter(
            (other) =>
              !isTarget(other.name, target) && meets(from, to, other.box),
          )
          .map((other) => `the leader of ${name} runs over ${other.name}`),
        ...laid.groups
          .filter(
            (group) =>
              group.id !== target &&
              !holds(group, from) &&
              meets(from, to, group),
          )
          .map((group) => `the leader of ${name} runs into group ${group.id}`),
        ...laid.edges
          .filter(
            (edge) =>
              `${edge.from}->${edge.to}` !== target &&
              edge.points.some(
                (point, i) =>
                  i > 0 && cross(from, to, edge.points[i - 1]!, point),
              ),
          )
          .map(
            (edge) =>
              `the leader of ${name} crosses the line ${edge.from}->${edge.to}`,
          ),
        ...notes
          .slice(at + 1)
          .filter((other) => cross(from, to, other.leader[0], other.leader[1]))
          .map(
            (other) =>
              `the leader of ${name} crosses the leader of ${other.name}`,
          ),
      ]),
    ];
  };

  test("at every room, no note covers a box, a label, a group's title, another note or a line, crosses a group's border, or falls outside the drawing, its leader crosses nothing but its own target, and no box or label falls outside", () => {
    const corpus = [
      ...CORPUS,
      ["lanes with notes on boxes, edges and a group", LANES] as const,
      ["a group crowded with notes and lines", CROWDED] as const,
    ];
    const trouble = corpus.flatMap(([name, fixture]) =>
      ROOMS.flatMap((room) =>
        troubleOf(lay({ ...fixture, room }), fixture).map(
          (one) => `${name} at ${room}: ${one}`,
        ),
      ),
    );
    expect(trouble).toEqual([]);
  });

  test("an edge's words reaching left of every box are shifted into the drawing, not cut at its edge", () => {
    const LOOPED: Fixture = {
      kind: "flow",
      room: 700,
      nodes: [
        { id: "plan", width: 174, height: 62, group: null },
        { id: "build", width: 160, height: 89, group: null },
      ],
      groups: [],
      edges: [
        { from: "build", to: "build", label: { width: 146, height: 18 } },
        { from: "build", to: "build", label: { width: 112, height: 18 } },
      ],
      pins: [],
    };
    expect(troubleOf(lay(LOOPED), LOOPED)).toEqual([]);
  });

  test("when no spot beside its target is clear, a note folds to a badge on its target instead of standing over something", () => {
    const CROWDED_HUB: Fixture = {
      kind: "flow",
      room: 980,
      nodes: [
        { id: "hub", ...NODE, group: null },
        { id: "spoke", ...NODE, group: null },
      ],
      groups: [],
      edges: [{ from: "hub", to: "spoke", label: NO_LABEL }],
      pins: Array.from({ length: 7 }, () => ({
        target: "hub",
        note: PIN_NOTE,
      })),
    };
    const laid = lay(CROWDED_HUB);
    const hub = laid.nodes.find((node) => node.id === "hub")!;
    const badges = laid.pins.filter((pin) => pin.callout === null);
    expect([
      badges.length > 0,
      badges.length < CROWDED_HUB.pins.length,
    ]).toEqual([true, true]);
    expect(
      badges.filter(
        (pin) =>
          !holds(
            {
              x: hub.x - 1,
              y: hub.y - 1,
              width: hub.width + 2,
              height: hub.height + 2,
            },
            pin.anchor,
          ),
      ),
    ).toEqual([]);
    expect(troubleOf(laid, CROWDED_HUB)).toEqual([]);
  });

  test("nested groups fully enclose their child groups and nodes with clear header room", () => {
    const laid = lay(NESTED_MODULES);
    const apps = laid.groups.find((g) => g.id === "apps")!;
    const inner = laid.groups.find((g) => g.id === "app-render")!;
    const surface = laid.nodes.find((n) => n.id === "surface")!;
    expect(inner.x).toBeGreaterThanOrEqual(apps.x);
    expect(inner.y).toBeGreaterThanOrEqual(apps.y + 20);
    expect(inner.x + inner.width).toBeLessThanOrEqual(apps.x + apps.width);
    expect(surface.y).toBeGreaterThanOrEqual(inner.y + 20);
  });

  test("disconnected clusters wrap into 2D rows instead of stretching into one skinny flat strip", () => {
    const laid = lay(DISCONNECTED_CLUSTERS);
    const g1 = laid.groups.find((g) => g.id === "g1")!;
    const g3 = laid.groups.find((g) => g.id === "g3")!;
    expect(g3.y).toBeGreaterThan(g1.y + g1.height);
    expect(laid.metrics.aspectRatio).toBeLessThan(2.5);
  });

  test("narrow containers (phone 360px) switch to vertical layout and badge-mode pins clear of edge labels and group headers", () => {
    const laid = lay({ ...SYNC_FLOW, room: 340 });
    expect(laid.direction).toBe("down");
    expect(laid.pins.every((pin) => pin.callout === null)).toBe(true);
    expect(laid.metrics.edgeNodeIntersections).toBe(0);
    const edgePin = laid.pins.find((pin) => pin.target === "seal->recv")!;
    const edgeLabel = laid.edges.find(
      (edge) => edge.from === "seal" && edge.to === "recv",
    )!.label!;
    expect(edgePin.anchor.x).toBeGreaterThan(edgeLabel.x + edgeLabel.width);
  });
});
