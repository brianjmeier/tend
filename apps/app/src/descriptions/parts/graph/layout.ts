import dagre, {
  type EdgeLabel,
  type GraphLabel,
  type NodeLabel,
} from "@dagrejs/dagre";

import type { DiagramKind } from "../../../../../../packages/kit/src/parts/diagram/shared";

export type Direction = "across" | "down";

export type Point = { readonly x: number; readonly y: number };

export type Size = { readonly width: number; readonly height: number };

export type Box = Point & Size;

export type ToLay = {
  readonly direction: Direction;
  readonly nodes: readonly (Size & {
    readonly id: string;
    readonly lane: string | null;
  })[];
  readonly edges: readonly {
    readonly from: string;
    readonly to: string;
    readonly label: Size;
  }[];
  readonly lanes: readonly (Size & { readonly name: string })[];
};

export type Band = Box & { readonly name: string; readonly label: Point };

export type Laid = Size & {
  readonly nodes: readonly (Box & { readonly id: string })[];
  readonly edges: readonly {
    readonly points: readonly Point[];
    readonly label: Point | null;
  }[];
  readonly bands: readonly Band[];
};

const SPACE = {
  nodes: 28,
  ranks: 56,
  edges: 16,
  band: 8,
  gutter: 12,
  pad: 12,
  track: 8,
  crowd: 160,
} as const;

type Axes = {
  readonly along: (point: Point) => number;
  readonly across: (point: Point) => number;
  readonly length: (size: Size) => number;
  readonly breadth: (size: Size) => number;
  readonly at: (along: number, across: number) => Point;
  readonly box: (
    along: number,
    across: number,
    length: number,
    breadth: number,
  ) => Box;
};

const AXES: Record<Direction, Axes> = {
  across: {
    along: (point) => point.x,
    across: (point) => point.y,
    length: (size) => size.width,
    breadth: (size) => size.height,
    at: (x, y) => ({ x, y }),
    box: (x, y, width, height) => ({ x, y, width, height }),
  },
  down: {
    along: (point) => point.y,
    across: (point) => point.x,
    length: (size) => size.height,
    breadth: (size) => size.width,
    at: (y, x) => ({ x, y }),
    box: (y, x, height, width) => ({ x, y, width, height }),
  },
};

const edgeKey = (index: number): string => `edge ${index}`;

type Placed = {
  readonly whole: GraphLabel;
  readonly centre: (id: string) => Point;
  readonly bends: (index: number) => readonly Point[];
};

const nameOf = (index: number): string => `node ${index}`;

const placed = (given: ToLay, ranks: number): Placed => {
  const names = new Map(
    given.nodes.map((node, index) => [node.id, nameOf(index)]),
  );
  const named = (id: string): string => names.get(id)!;
  const graph = new dagre.graphlib.Graph<GraphLabel, NodeLabel, EdgeLabel>({
    multigraph: true,
  });
  graph.setGraph({
    rankdir: given.direction === "across" ? "LR" : "TB",
    nodesep: SPACE.nodes,
    ranksep: ranks,
    edgesep: SPACE.edges,
    marginx: SPACE.band,
    marginy: SPACE.band,
  });
  given.nodes.forEach((node, index) =>
    graph.setNode(nameOf(index), { width: node.width, height: node.height }),
  );
  given.edges.forEach((edge, index) =>
    graph.setEdge(
      named(edge.from),
      named(edge.to),
      { width: 0, height: 0 },
      edgeKey(index),
    ),
  );
  dagre.layout(graph);
  return {
    whole: graph.graph(),
    centre: (id) => ({
      x: graph.node(named(id)).x ?? 0,
      y: graph.node(named(id)).y ?? 0,
    }),
    bends: (index) =>
      graph.edge({
        v: named(given.edges[index]!.from),
        w: named(given.edges[index]!.to),
        name: edgeKey(index),
      }).points ?? [],
  };
};

const centreOf = (box: Box): Point => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

const distinctWithin =
  (within: number) =>
  (given: readonly Point[]): readonly Point[] => {
    const same = (one: number, other: number): boolean =>
      Math.abs(one - other) < within;
    const points = given.filter(
      (point, index) =>
        index === 0 ||
        !same(point.x, given[index - 1]!.x) ||
        !same(point.y, given[index - 1]!.y),
    );
    return points.filter((point, index) => {
      const [before, after] = [points[index - 1], points[index + 1]];
      if (before === undefined || after === undefined) return true;
      return !(
        (same(before.x, point.x) && same(point.x, after.x)) ||
        (same(before.y, point.y) && same(point.y, after.y))
      );
    });
  };

const distinct = distinctWithin(0.01);

const spread = (from: number, to: number, count: number, at: number): number =>
  from + ((to - from) * (at + 1)) / (count + 1);

const ranked = <T>(
  items: readonly T[],
  keyOf: (item: T) => number | string,
): ReadonlyMap<T, readonly [number, number]> => {
  const groups = new Map<number | string, readonly T[]>();
  items.forEach((item) =>
    groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]),
  );
  return new Map(
    [...groups.values()].flatMap((group) =>
      group.map((item, at) => [item, [at, group.length] as const] as const),
    ),
  );
};

const sum = (values: readonly number[]): number =>
  values.reduce((total, one) => total + one, 0);

const gapOf = (given: ToLay, axes: Axes): number =>
  Math.max(
    SPACE.ranks,
    Math.max(0, ...given.edges.map((edge) => axes.length(edge.label))) +
      2 * SPACE.gutter,
  );

type Ranks = {
  readonly columnOf: (id: string) => number;
  readonly alongs: readonly number[];
};

const columnsOf = (given: ToLay, axes: Axes, graph: Placed): Ranks => {
  const keyOf = (id: string): number =>
    Math.round(axes.along(graph.centre(id)));
  const alongs = [...new Set(given.nodes.map((node) => keyOf(node.id)))].sort(
    (one, other) => one - other,
  );
  return { columnOf: (id) => alongs.indexOf(keyOf(id)), alongs };
};

type Leg = {
  readonly index: number;
  readonly forward: boolean;
  readonly gaps: readonly number[];
  readonly holds: readonly number[];
};

type End = {
  readonly id: string;
  readonly side: 1 | -1;
  readonly toward: number;
  readonly index: number;
};

type Jog = {
  readonly leg: Leg;
  readonly step: number;
  readonly gap: number;
  readonly low: number;
  readonly high: number;
};

type Columns = {
  readonly start: number;
  readonly gap: number;
  readonly columnOf: (id: string) => number;
  readonly acrossOf: (id: string) => number;
  readonly runsOf: (
    index: number,
    from: number,
    to: number,
  ) => readonly number[];
  readonly names: readonly Box[];
};

type Squared = {
  readonly length: number;
  readonly boxes: ReadonlyMap<string, Box>;
  readonly edges: Laid["edges"];
};

const between = (at: number, jog: Jog): boolean =>
  at > Math.min(jog.low, jog.high) + 0.5 &&
  at < Math.max(jog.low, jog.high) - 0.5;

const level = (one: number, other: number): boolean =>
  Math.abs(one - other) < 0.5;

const crossed = (first: Jog, then: Jog): number =>
  Number(between(then.low, first)) +
  Number(between(first.high, then)) +
  2 * Number(level(first.high, then.low));

const jogsOf = (legs: readonly Leg[]): readonly Jog[] =>
  legs.flatMap((leg) =>
    leg.gaps.flatMap((gap, step) => {
      const [before, after] = [leg.holds[step]!, leg.holds[step + 1]!];
      return level(before, after)
        ? []
        : [
            {
              leg,
              step,
              gap,
              low: leg.forward ? before : after,
              high: leg.forward ? after : before,
            },
          ];
    }),
  );

const untangled = (jogs: readonly Jog[]): readonly Jog[] =>
  jogs.reduce<readonly Jog[]>((order, jog) => {
    const costs = Array.from(
      { length: order.length + 1 },
      (_, at) =>
        sum(order.slice(0, at).map((one) => crossed(one, jog))) +
        sum(order.slice(at).map((one) => crossed(jog, one))),
    );
    const at = costs.indexOf(Math.min(...costs));
    return [...order.slice(0, at), jog, ...order.slice(at)];
  }, []);

const squared = (given: ToLay, axes: Axes, columns: Columns): Squared => {
  const sizes = new Map(given.nodes.map((node) => [node.id, node]));
  const breadthOf = (id: string): number => axes.breadth(sizes.get(id)!);
  const middle = (id: string): number =>
    columns.acrossOf(id) + breadthOf(id) / 2;
  const count = Math.max(
    0,
    ...given.nodes.map((node) => columns.columnOf(node.id) + 1),
  );
  const runs = given.edges.map((edge, index) =>
    columns.runsOf(
      index,
      columns.columnOf(edge.from),
      columns.columnOf(edge.to),
    ),
  );
  const ends: readonly End[] = given.edges.flatMap((edge, index) => {
    const forward = columns.columnOf(edge.to) > columns.columnOf(edge.from);
    return [
      {
        id: edge.from,
        side: forward ? 1 : -1,
        toward: runs[index]![0] ?? middle(edge.to),
        index,
      },
      {
        id: edge.to,
        side: forward ? -1 : 1,
        toward: runs[index]!.at(-1) ?? middle(edge.from),
        index,
      },
    ];
  });
  const sides = ranked(
    [...ends].sort(
      (one, other) => one.toward - other.toward || one.index - other.index,
    ),
    (end) => `${end.side} ${end.id}`,
  );
  const acrossAt = (end: End): number => {
    const [at, many] = sides.get(end)!;
    const from = columns.acrossOf(end.id);
    return spread(from, from + breadthOf(end.id), many, at);
  };
  const first: readonly Leg[] = given.edges.map((edge, index) => {
    const [from, to] = [columns.columnOf(edge.from), columns.columnOf(edge.to)];
    const forward = to > from;
    return {
      index,
      forward,
      gaps: Array.from({ length: Math.abs(to - from) }, (_, step) =>
        forward ? from + step : from - 1 - step,
      ),
      holds: [
        acrossAt(ends[2 * index]!),
        ...runs[index]!,
        acrossAt(ends[2 * index + 1]!),
      ],
    };
  });
  const turns = jogsOf(first);
  const orders = Array.from({ length: Math.max(0, count - 1) }, (_, gap) =>
    untangled(turns.filter((jog) => jog.gap === gap)),
  );
  const slack = (leg: Leg, at: number): number | null => {
    if (at !== 0 && at !== leg.holds.length - 1) return null;
    const end = ends[2 * leg.index + (at === 0 ? 0 : 1)]!;
    const [, many] = sides.get(end)!;
    return Math.min(SPACE.track / 2, breadthOf(end.id) / (many + 1) / 3);
  };
  const moves = orders.flatMap((order) =>
    order.flatMap((one, place) =>
      order
        .slice(place + 1)
        .filter((then) => level(one.high, then.low))
        .flatMap((then) =>
          [
            { leg: then.leg, at: then.leg.forward ? then.step : then.step + 1 },
            { leg: one.leg, at: one.leg.forward ? one.step + 1 : one.step },
          ]
            .flatMap((end) => {
              const by = slack(end.leg, end.at);
              return by === null ? [] : [{ ...end, by }];
            })
            .slice(0, 1),
        ),
    ),
  );
  const legs = first.map((leg) => ({
    ...leg,
    holds: leg.holds.map(
      (hold, at) =>
        hold +
        (moves.find((move) => move.leg === leg && move.at === at)?.by ?? 0),
    ),
  }));
  const jogs = jogsOf(legs);
  const tracks = orders.map((order) =>
    order.flatMap((turn) =>
      jogs.filter(
        (jog) => jog.leg.index === turn.leg.index && jog.step === turn.step,
      ),
    ),
  );
  const reach = Array.from({ length: count }, (_, column) =>
    Math.max(
      0,
      ...given.nodes
        .filter((node) => columns.columnOf(node.id) === column)
        .map(axes.length),
    ),
  );
  const room = tracks.map((track) =>
    Math.max(
      columns.gap,
      Math.min(SPACE.crowd, SPACE.edges * (track.length + 1)),
    ),
  );
  const starts = reach.reduce<readonly number[]>(
    (at, _, column) => [
      ...at,
      column === 0
        ? columns.start
        : at[column - 1]! + reach[column - 1]! + room[column - 1]!,
    ],
    [],
  );
  const boxes = new Map(
    given.nodes.map((node) => {
      const column = columns.columnOf(node.id);
      return [
        node.id,
        axes.box(
          starts[column]! + (reach[column]! - axes.length(node)) / 2,
          columns.acrossOf(node.id),
          axes.length(node),
          axes.breadth(node),
        ),
      ] as const;
    }),
  );
  const trackOf = (jog: Jog): number =>
    spread(
      starts[jog.gap]! + reach[jog.gap]!,
      starts[jog.gap + 1]!,
      tracks[jog.gap]!.length,
      tracks[jog.gap]!.indexOf(jog),
    );
  const port = (end: End, across: number): Point => {
    const box = boxes.get(end.id)!;
    return axes.at(
      end.side === 1 ? axes.along(box) + axes.length(box) : axes.along(box),
      across,
    );
  };
  const lines = legs.map((leg) =>
    distinct([
      port(ends[2 * leg.index]!, leg.holds[0]!),
      ...jogs
        .filter((jog) => jog.leg === leg)
        .flatMap((jog) => [
          axes.at(trackOf(jog), leg.holds[jog.step]!),
          axes.at(trackOf(jog), leg.holds[jog.step + 1]!),
        ]),
      port(ends[2 * leg.index + 1]!, leg.holds.at(-1)!),
    ]),
  );
  const placedLabels: Box[] = [];
  const spans = lines.map(spanOf);
  const edges = lines.map((points, index) => {
    const size = given.edges[index]!.label;
    if (size.width === 0) return { points, label: null };
    const box = placeLabelClear(
      points,
      size,
      [...boxes.values(), ...columns.names],
      placedLabels,
      spans.filter((_, other) => other !== index),
    );
    placedLabels.push(box);
    return { points, label: centreOf(box) };
  });
  return {
    length: (starts.at(-1) ?? columns.start) + (reach.at(-1) ?? 0) + SPACE.band,
    boxes,
    edges,
  };
};

type Lane = {
  readonly name: string;
  readonly from: number;
  readonly thickness: number;
  readonly label: Point;
};

const framed = (
  given: ToLay,
  axes: Axes,
  square: Squared,
  breadth: number,
  lanes: readonly Lane[],
): Laid => {
  const words = square.edges.flatMap((edge, index) => {
    const size = given.edges[index]!.label;
    return edge.label === null
      ? []
      : [
          {
            x: edge.label.x - size.width / 2,
            y: edge.label.y - size.height / 2,
            ...size,
          },
        ];
  });
  const whole = axes.box(0, 0, square.length, breadth);
  const dx = SPACE.band - Math.min(SPACE.band, ...words.map((box) => box.x));
  const dy = SPACE.band - Math.min(SPACE.band, ...words.map((box) => box.y));
  const width = Math.max(
    whole.width + dx,
    ...words.map((box) => box.x + box.width + dx + SPACE.band),
  );
  const height = Math.max(
    whole.height + dy,
    ...words.map((box) => box.y + box.height + dy + SPACE.band),
  );
  const shifted = (point: Point): Point => ({
    x: point.x + dx,
    y: point.y + dy,
  });
  return {
    width,
    height,
    nodes: given.nodes.map((node) => ({
      id: node.id,
      ...moved(square.boxes.get(node.id)!, dx, dy),
    })),
    edges: square.edges.map((edge) => ({
      points: edge.points.map(shifted),
      label: edge.label === null ? null : shifted(edge.label),
    })),
    bands: lanes.map((lane) => ({
      name: lane.name,
      ...axes.box(
        0,
        lane.from + axes.across({ x: dx, y: dy }),
        axes.length({ width, height }),
        lane.thickness,
      ),
      label: shifted(lane.label),
    })),
  };
};

const plain = (given: ToLay): Laid => {
  const axes = AXES[given.direction];
  const gap = gapOf(given, axes);
  const graph = placed(given, gap);
  const { columnOf, alongs } = columnsOf(given, axes, graph);
  const square = squared(given, axes, {
    start: SPACE.band,
    gap,
    columnOf,
    acrossOf: (id) =>
      axes.across(graph.centre(id)) -
      axes.breadth(given.nodes.find((node) => node.id === id)!) / 2,
    runsOf: (index, from, to) => {
      const bends = graph.bends(index);
      return Array.from(
        { length: Math.max(0, Math.abs(to - from) - 1) },
        (_, step) => {
          const along = alongs[to > from ? from + 1 + step : from - 1 - step]!;
          return axes.across(
            bends.reduce((best, point) =>
              Math.abs(axes.along(point) - along) <
              Math.abs(axes.along(best) - along)
                ? point
                : best,
            ),
          );
        },
      );
    },
    names: [],
  });
  return framed(
    given,
    axes,
    square,
    axes.breadth({
      width: graph.whole.width ?? 0,
      height: graph.whole.height ?? 0,
    }),
    [],
  );
};

const banded = (given: ToLay): Laid => {
  const axes = AXES[given.direction];
  const gap = gapOf(given, axes);
  const graph = placed(given, gap);
  const head =
    SPACE.band + Math.max(...given.lanes.map(axes.length)) + SPACE.gutter;
  const { columnOf } = columnsOf(given, axes, graph);
  const workAcross = (id: string): number => axes.across(graph.centre(id));
  const laneOf = (id: string): number =>
    given.lanes.findIndex(
      (lane) => lane.name === given.nodes.find((node) => node.id === id)!.lane,
    );
  const count = Math.max(
    0,
    ...given.nodes.map((node) => columnOf(node.id) + 1),
  );
  const stacks = given.lanes.map((lane) =>
    Array.from({ length: count }, (_, column) =>
      given.nodes
        .filter(
          (node) => node.lane === lane.name && columnOf(node.id) === column,
        )
        .sort((one, other) => workAcross(one.id) - workAcross(other.id)),
    ),
  );
  const thickness = stacks.map((lane, at) =>
    Math.max(
      2 * SPACE.band + axes.breadth(given.lanes[at]!),
      2 * SPACE.pad +
        Math.max(
          0,
          ...lane.map(
            (stack) =>
              sum(stack.map(axes.breadth)) +
              SPACE.nodes * Math.max(0, stack.length - 1),
          ),
        ),
    ),
  );
  const corridorOf = (index: number): number => {
    const edge = given.edges[index]!;
    const [own, other] = [laneOf(edge.from), laneOf(edge.to)];
    const forward = columnOf(edge.to) > columnOf(edge.from);
    return other > own || (other === own && forward) ? own + 1 : own;
  };
  const far = given.edges
    .map((_, index) => index)
    .filter(
      (index) =>
        Math.abs(
          columnOf(given.edges[index]!.to) - columnOf(given.edges[index]!.from),
        ) > 1,
    );
  const corridorThickness = Array.from(
    { length: given.lanes.length + 1 },
    (_, corridor) => {
      const using = far.filter(
        (index) => corridorOf(index) === corridor,
      ).length;
      const least =
        corridor === 0 || corridor === given.lanes.length ? 0 : SPACE.gutter;
      return Math.max(least, using === 0 ? 0 : SPACE.track * (using + 1));
    },
  );
  const corridorStart = corridorThickness.map(
    (_, corridor) =>
      SPACE.band +
      sum(corridorThickness.slice(0, corridor)) +
      sum(thickness.slice(0, corridor)),
  );
  const bandStart = thickness.map(
    (_, lane) => corridorStart[lane]! + corridorThickness[lane]!,
  );
  const breadth =
    corridorStart.at(-1)! + corridorThickness.at(-1)! + SPACE.band;
  const across = new Map(
    stacks.flatMap((lane, at) =>
      lane.flatMap((stack) =>
        stack.map((node, place) => {
          const before = sum(
            stack.slice(0, place).map((one) => axes.breadth(one) + SPACE.nodes),
          );
          const room =
            thickness[at]! -
            sum(stack.map(axes.breadth)) -
            SPACE.nodes * (stack.length - 1);
          return [node.id, bandStart[at]! + room / 2 + before] as const;
        }),
      ),
    ),
  );
  const corridorPlace = ranked(far, corridorOf);
  const runOf = (index: number): number => {
    const [at, many] = corridorPlace.get(index)!;
    const corridor = corridorOf(index);
    return spread(
      corridorStart[corridor]!,
      corridorStart[corridor]! + corridorThickness[corridor]!,
      many,
      at,
    );
  };
  const labels = given.lanes.map((_, at) =>
    axes.at(SPACE.band, bandStart[at]! + SPACE.band),
  );
  const square = squared(given, axes, {
    start: head,
    gap,
    columnOf,
    acrossOf: (id) => across.get(id)!,
    runsOf: (index, from, to) =>
      Array.from({ length: Math.max(0, Math.abs(to - from) - 1) }, () =>
        runOf(index),
      ),
    names: labels.map((label, at) => ({
      ...label,
      width: given.lanes[at]!.width,
      height: given.lanes[at]!.height,
    })),
  });
  return framed(
    given,
    axes,
    square,
    breadth,
    given.lanes.map((lane, at) => ({
      name: lane.name,
      from: bandStart[at]!,
      thickness: thickness[at]!,
      label: labels[at]!,
    })),
  );
};

export const laidOut = (given: ToLay): Laid => {
  return given.lanes.length === 0 ? plain(given) : banded(given);
};

const topsOf = (nodes: readonly Size[], first: number): readonly number[] =>
  nodes.reduce<readonly number[]>(
    (at, node, index) => [
      ...at,
      index === 0
        ? first
        : at[index - 1]! + nodes[index - 1]!.height + SPACE.nodes,
    ],
    [],
  );

const bottomOf = (
  nodes: readonly Size[],
  tops: readonly number[],
  empty: number,
): number => (nodes.length === 0 ? empty : tops.at(-1)! + nodes.at(-1)!.height);

type Stack = {
  readonly at: number;
  readonly bands: readonly Band[];
  readonly boxes: ReadonlyMap<string, Box>;
};

export const columned = (given: ToLay): Laid => {
  const column = Math.max(
    0,
    ...given.nodes.map((node) => node.width),
    ...given.lanes.map((lane) => lane.width),
  );
  const inset = given.lanes.length === 0 ? SPACE.band : SPACE.band + SPACE.pad;
  const width = column + 2 * inset;
  const boxesOf = (
    nodes: readonly ToLay["nodes"][number][],
    tops: readonly number[],
  ): readonly (readonly [string, Box])[] =>
    nodes.map(
      (node, index) =>
        [
          node.id,
          {
            x: inset + (column - node.width) / 2,
            y: tops[index]!,
            width: node.width,
            height: node.height,
          },
        ] as const,
    );
  const laid = (stack: Stack, height: number): Laid => ({
    width,
    height,
    nodes: given.nodes.map((node) => ({
      id: node.id,
      ...stack.boxes.get(node.id)!,
    })),
    edges: [],
    bands: stack.bands,
  });
  if (given.lanes.length === 0) {
    const tops = topsOf(given.nodes, SPACE.band);
    return laid(
      { at: 0, bands: [], boxes: new Map(boxesOf(given.nodes, tops)) },
      bottomOf(given.nodes, tops, 0) + SPACE.band,
    );
  }
  const graph = placed({ ...given, direction: "down" }, SPACE.ranks);
  const workAt = (id: string): number => graph.centre(id).y;
  const stack = given.lanes.reduce<Stack>(
    (was, lane) => {
      const nodes = given.nodes
        .filter((node) => node.lane === lane.name)
        .sort((one, other) => workAt(one.id) - workAt(other.id));
      const first = was.at + SPACE.band + lane.height + SPACE.pad;
      const tops = topsOf(nodes, first);
      const end = bottomOf(nodes, tops, first) + SPACE.pad;
      return {
        at: end + 2 * SPACE.band,
        bands: [
          ...was.bands,
          {
            name: lane.name,
            x: 0,
            y: was.at,
            width,
            height: end - was.at,
            label: { x: inset, y: was.at + SPACE.band },
          },
        ],
        boxes: new Map([...was.boxes, ...boxesOf(nodes, tops)]),
      };
    },
    { at: SPACE.band, bands: [], boxes: new Map() },
  );
  return laid(stack, stack.at - SPACE.band);
};

const RANKERS = ["network-simplex", "tight-tree"] as const;

type Ranker = (typeof RANKERS)[number];

type DiagramNodeInput = Size & {
  readonly id: string;
  readonly group: string | null;
};

type DiagramGroupInput = {
  readonly id: string;
  readonly title: string;
  readonly parent: string | null;
  readonly depth: number;
  readonly label: Size;
};

type DiagramEdgeInput = {
  readonly from: string;
  readonly to: string;
  readonly label: Size;
};

type DiagramPinInput = { readonly target: string; readonly note: Size };

export type DiagramShapeInput = {
  readonly kind: DiagramKind;
  readonly nodes: readonly DiagramNodeInput[];
  readonly groups: readonly DiagramGroupInput[];
  readonly edges: readonly DiagramEdgeInput[];
  readonly pins: readonly DiagramPinInput[];
};

export type LaidGroup = Box & {
  readonly id: string;
  readonly title: string;
  readonly depth: number;
  readonly label: Point;
};

type LaidEdge = {
  readonly from: string;
  readonly to: string;
  readonly points: readonly Point[];
  readonly label: Box | null;
};

type LaidPin = {
  readonly target: string;
  readonly anchor: Point;
  readonly callout: {
    readonly box: Box;
    readonly leader: readonly [Point, Point];
  } | null;
};

type ReadabilityMetrics = {
  readonly edgeNodeIntersections: number;
  readonly edgeEdgeCrossings: number;
  readonly labelOverlaps: number;
  readonly pinOverlaps: number;
  readonly bends: number;
  readonly edgeSpan: number;
  readonly aspectRatio: number;
  readonly scale: number;
  readonly score: number;
};

export type LaidDiagram = Size & {
  readonly direction: Direction;
  readonly scale: number;
  readonly nodes: readonly (Box & { readonly id: string })[];
  readonly groups: readonly LaidGroup[];
  readonly edges: readonly LaidEdge[];
  readonly pins: readonly LaidPin[];
  readonly metrics: ReadabilityMetrics;
};

const GAP = {
  node: 34,
  rank: 64,
  edge: 20,
  margin: 16,
  groupPadX: 16,
  groupPadBottom: 16,
  groupHeadGap: 14,
  component: 36,
  pinGap: 14,
  labelPad: 4,
} as const;

const DEFAULT_ROOM = 880;

const CALLOUT_MIN_ROOM = 520;

export const boxesOverlap = (a: Box, b: Box, pad: number): boolean =>
  a.x - pad < b.x + b.width &&
  b.x - pad < a.x + a.width &&
  a.y - pad < b.y + b.height &&
  b.y - pad < a.y + a.height;

const samePoint = (a: Point, b: Point): boolean =>
  Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;

const cleanPolyline = distinctWithin(0.5);

const moved = <B extends Box>(box: B, dx: number, dy: number): B => ({
  ...box,
  x: box.x + dx,
  y: box.y + dy,
});

const movedGroup = (group: LaidGroup, dx: number, dy: number): LaidGroup => ({
  ...moved(group, dx, dy),
  label: { x: group.label.x + dx, y: group.label.y + dy },
});

const movedAll = (
  boxes: ReadonlyMap<string, Box>,
  groups: ReadonlyMap<string, LaidGroup>,
  dx: number,
  dy: number,
): {
  readonly nodes: ReadonlyMap<string, Box>;
  readonly groups: ReadonlyMap<string, LaidGroup>;
} => ({
  nodes: new Map([...boxes].map(([id, box]) => [id, moved(box, dx, dy)])),
  groups: new Map(
    [...groups].map(([id, group]) => [id, movedGroup(group, dx, dy)]),
  ),
});

const headerOf = (group: LaidGroup): Box => ({
  x: group.label.x - 2,
  y: group.label.y - 2,
  width: Math.min(
    Math.max(40, group.width - 12),
    Math.max(88, group.title.length * 8 + 72),
  ),
  height: 22,
});

const crossProduct = (o: Point, a: Point, b: Point): number =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

const onSegment = (p: Point, a: Point, b: Point): boolean =>
  p.x >= Math.min(a.x, b.x) - 0.5 &&
  p.x <= Math.max(a.x, b.x) + 0.5 &&
  p.y >= Math.min(a.y, b.y) - 0.5 &&
  p.y <= Math.max(a.y, b.y) + 0.5;

const segmentsCross = (a: Point, b: Point, c: Point, d: Point): boolean => {
  if (samePoint(a, c) || samePoint(a, d) || samePoint(b, c) || samePoint(b, d))
    return false;
  const d1 = crossProduct(c, d, a);
  const d2 = crossProduct(c, d, b);
  const d3 = crossProduct(a, b, c);
  const d4 = crossProduct(a, b, d);
  if (
    ((d1 > 0.5 && d2 < -0.5) || (d1 < -0.5 && d2 > 0.5)) &&
    ((d3 > 0.5 && d4 < -0.5) || (d3 < -0.5 && d4 > 0.5))
  )
    return true;
  if (Math.abs(d1) <= 0.5 && onSegment(a, c, d)) return true;
  if (Math.abs(d2) <= 0.5 && onSegment(b, c, d)) return true;
  if (Math.abs(d3) <= 0.5 && onSegment(c, a, b)) return true;
  if (Math.abs(d4) <= 0.5 && onSegment(d, a, b)) return true;
  return false;
};

const segmentHitsBox = (
  a: Point,
  b: Point,
  box: Box,
  inset: number,
): boolean => {
  const minX = box.x + inset;
  const maxX = box.x + box.width - inset;
  const minY = box.y + inset;
  const maxY = box.y + box.height - inset;
  if (minX >= maxX || minY >= maxY) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const sides: readonly (readonly [number, number])[] = [
    [-dx, a.x - minX],
    [dx, maxX - a.x],
    [-dy, a.y - minY],
    [dy, maxY - a.y],
  ];
  let from = 0;
  let to = 1;
  for (const [toward, room] of sides) {
    if (toward === 0) {
      if (room <= 0) return false;
      continue;
    }
    const at = room / toward;
    if (toward < 0) from = Math.max(from, at);
    else to = Math.min(to, at);
    if (from >= to) return false;
  }
  return true;
};

const lineHitsBox = (
  points: readonly Point[],
  box: Box,
  inset: number,
): boolean =>
  points.some(
    (point, at) => at > 0 && segmentHitsBox(points[at - 1]!, point, box, inset),
  );

const hitsOf = (points: readonly Point[], boxes: readonly Box[]): number => {
  let hits = 0;
  for (let i = 1; i < points.length; i += 1) {
    for (const box of boxes) {
      if (segmentHitsBox(points[i - 1]!, points[i]!, box, 1)) hits += 1;
    }
  }
  return hits;
};

const topAncestorOf = (
  id: string,
  nodeGroups: ReadonlyMap<string, string | null>,
  groupParents: ReadonlyMap<string, string | null>,
): string => {
  const start = nodeGroups.get(id) ?? (groupParents.has(id) ? id : null);
  if (start === null) return id;
  let cur: string = start;
  while (true) {
    const parent: string | null = groupParents.get(cur) ?? null;
    if (parent === null) return cur;
    cur = parent;
  }
};

const componentsOf = (
  input: DiagramShapeInput,
): readonly (readonly string[])[] => {
  const nodeGroups = new Map(input.nodes.map((node) => [node.id, node.group]));
  const groupParents = new Map(
    input.groups.map((group) => [group.id, group.parent]),
  );
  const roots = [
    ...input.groups
      .filter((group) => group.parent === null)
      .map((group) => group.id),
    ...input.nodes.filter((node) => node.group === null).map((node) => node.id),
  ];
  const adj = new Map<string, Set<string>>(
    roots.map((root) => [root, new Set()]),
  );
  input.edges.forEach((edge) => {
    const a = topAncestorOf(edge.from, nodeGroups, groupParents);
    const b = topAncestorOf(edge.to, nodeGroups, groupParents);
    if (a !== b && adj.has(a) && adj.has(b)) {
      adj.get(a)!.add(b);
      adj.get(b)!.add(a);
    }
  });
  const visited = new Set<string>();
  const parts: string[][] = [];
  roots.forEach((root) => {
    if (visited.has(root)) return;
    const comp: string[] = [];
    const queue = [root];
    visited.add(root);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      comp.push(cur);
      for (const next of adj.get(cur) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    parts.push(comp);
  });
  return parts;
};

type ComponentBoxes = {
  readonly width: number;
  readonly height: number;
  readonly nodes: ReadonlyMap<string, Box>;
  readonly groups: ReadonlyMap<string, LaidGroup>;
};

const descendantIdsOf = (
  rootSet: ReadonlySet<string>,
  input: DiagramShapeInput,
): {
  readonly nodes: readonly DiagramNodeInput[];
  readonly groups: readonly DiagramGroupInput[];
} => {
  const groupParents = new Map(input.groups.map((g) => [g.id, g.parent]));
  const nodeGroups = new Map(input.nodes.map((n) => [n.id, n.group]));
  const groups = input.groups.filter((g) =>
    rootSet.has(topAncestorOf(g.id, nodeGroups, groupParents)),
  );
  const nodes = input.nodes.filter((n) =>
    rootSet.has(topAncestorOf(n.id, nodeGroups, groupParents)),
  );
  return { nodes, groups };
};

const layoutComponent = (
  nodes: readonly DiagramNodeInput[],
  groups: readonly DiagramGroupInput[],
  edges: readonly DiagramEdgeInput[],
  direction: Direction,
  ranker: Ranker,
): ComponentBoxes => {
  const graph = new dagre.graphlib.Graph<GraphLabel, NodeLabel, EdgeLabel>({
    compound: groups.length > 0,
    multigraph: true,
  });
  const maxLabel = Math.max(
    0,
    ...edges.map((e) =>
      direction === "across" ? e.label.width : e.label.height,
    ),
  );
  const ranksep = Math.max(GAP.rank, maxLabel + 24);
  graph.setGraph({
    rankdir: direction === "across" ? "LR" : "TB",
    ranker,
    nodesep: GAP.node,
    ranksep,
    edgesep: GAP.edge,
    marginx: GAP.margin,
    marginy: GAP.margin,
  });
  const nodeIds = new Set(nodes.map((n) => n.id));
  const groupIds = new Set(groups.map((g) => g.id));
  const key = (id: string): string => `k:${id}`;

  groups.forEach((group) =>
    graph.setNode(key(group.id), { width: 0, height: 0 }),
  );
  nodes.forEach((node) => {
    graph.setNode(key(node.id), {
      width: Math.max(80, node.width),
      height: Math.max(36, node.height),
    });
  });
  groups.forEach((group) => {
    if (group.parent !== null && groupIds.has(group.parent))
      graph.setParent(key(group.id), key(group.parent));
  });
  nodes.forEach((node) => {
    if (node.group !== null && groupIds.has(node.group))
      graph.setParent(key(node.id), key(node.group));
  });
  edges.forEach((edge, index) => {
    if (
      edge.from === edge.to ||
      !nodeIds.has(edge.from) ||
      !nodeIds.has(edge.to)
    )
      return;
    graph.setEdge(
      key(edge.from),
      key(edge.to),
      { width: edge.label.width, height: edge.label.height, labelpos: "c" },
      `e:${index}`,
    );
  });

  dagre.layout(graph);

  const nodeBoxes = new Map<string, Box>();
  nodes.forEach((node) => {
    const placedNode = graph.node(key(node.id));
    const width = Math.max(80, node.width);
    const height = Math.max(36, node.height);
    nodeBoxes.set(node.id, {
      x: (placedNode?.x ?? width / 2) - width / 2,
      y: (placedNode?.y ?? height / 2) - height / 2,
      width,
      height,
    });
  });

  const groupBoxes = new Map<string, LaidGroup>();
  const byDeepest = [...groups].sort((a, b) => b.depth - a.depth);
  byDeepest.forEach((group) => {
    const childBoxes: Box[] = [
      ...nodes
        .filter((n) => n.group === group.id)
        .map((n) => nodeBoxes.get(n.id)!),
      ...groups
        .filter((g) => g.parent === group.id)
        .map((g) => groupBoxes.get(g.id)!),
    ];
    if (childBoxes.length === 0) {
      const placedGroup = graph.node(key(group.id));
      const w = Math.max(160, group.label.width + GAP.groupPadX * 2);
      const h = group.label.height + 56;
      const x = (placedGroup?.x ?? w / 2) - w / 2;
      const y = (placedGroup?.y ?? h / 2) - h / 2;
      groupBoxes.set(group.id, {
        id: group.id,
        title: group.title,
        depth: group.depth,
        x,
        y,
        width: w,
        height: h,
        label: { x: x + GAP.groupPadX, y: y + 10 },
      });
      return;
    }
    const minX = Math.min(...childBoxes.map((b) => b.x));
    const minY = Math.min(...childBoxes.map((b) => b.y));
    const maxX = Math.max(...childBoxes.map((b) => b.x + b.width));
    const maxY = Math.max(...childBoxes.map((b) => b.y + b.height));
    const headRoom = Math.max(24, group.label.height) + GAP.groupHeadGap;
    const x = minX - GAP.groupPadX;
    const y = minY - headRoom - 8;
    const width = Math.max(
      maxX - minX + GAP.groupPadX * 2,
      group.label.width + GAP.groupPadX * 2,
    );
    const height = maxY - minY + headRoom + 8 + GAP.groupPadBottom;
    groupBoxes.set(group.id, {
      id: group.id,
      title: group.title,
      depth: group.depth,
      x,
      y,
      width,
      height,
      label: { x: x + GAP.groupPadX, y: y + 10 },
    });
  });

  const allBoxes: Box[] = [...nodeBoxes.values(), ...groupBoxes.values()];
  if (allBoxes.length === 0)
    return { width: 0, height: 0, nodes: nodeBoxes, groups: groupBoxes };
  const minX = Math.min(...allBoxes.map((b) => b.x));
  const minY = Math.min(...allBoxes.map((b) => b.y));
  const dx = GAP.margin - minX;
  const dy = GAP.margin - minY;
  const shifted = movedAll(nodeBoxes, groupBoxes, dx, dy);
  const shiftedAll: Box[] = [
    ...shifted.nodes.values(),
    ...shifted.groups.values(),
  ];
  const width = Math.max(...shiftedAll.map((b) => b.x + b.width)) + GAP.margin;
  const height =
    Math.max(...shiftedAll.map((b) => b.y + b.height)) + GAP.margin;
  return { width, height, ...shifted };
};

const packComponents = (
  components: readonly ComponentBoxes[],
  targetWidth: number,
): ComponentBoxes => {
  if (components.length <= 1)
    return (
      components[0] ?? {
        width: 0,
        height: 0,
        nodes: new Map(),
        groups: new Map(),
      }
    );
  const limit = Math.max(targetWidth, ...components.map((c) => c.width));
  const nodes = new Map<string, Box>();
  const groups = new Map<string, LaidGroup>();
  let cursorX = 0;
  let cursorY = 0;
  let rowHeight = 0;
  let maxRight = 0;

  components.forEach((comp) => {
    if (cursorX > 0 && cursorX + comp.width > limit) {
      cursorX = 0;
      cursorY += rowHeight + GAP.component;
      rowHeight = 0;
    }
    comp.nodes.forEach((box, id) =>
      nodes.set(id, moved(box, cursorX, cursorY)),
    );
    comp.groups.forEach((group, id) =>
      groups.set(id, movedGroup(group, cursorX, cursorY)),
    );
    maxRight = Math.max(maxRight, cursorX + comp.width);
    rowHeight = Math.max(rowHeight, comp.height);
    cursorX += comp.width + GAP.component;
  });
  return { width: maxRight, height: cursorY + rowHeight, nodes, groups };
};

type Face = "left" | "right" | "top" | "bottom";

type PortSlot = {
  readonly edgeIndex: number;
  readonly isSource: boolean;
  readonly id: string;
  readonly face: Face;
  readonly toward: number;
};

const chooseFaces = (
  from: Box,
  to: Box,
  direction: Direction,
): readonly [Face, Face] => {
  const fc = centreOf(from);
  const tc = centreOf(to);
  const dx = tc.x - fc.x;
  const dy = tc.y - fc.y;
  const preferHorizontal =
    direction === "across"
      ? Math.abs(dx) >= Math.abs(dy) * 0.55
      : Math.abs(dx) > Math.abs(dy) * 1.45;
  if (preferHorizontal) return dx >= 0 ? ["right", "left"] : ["left", "right"];
  return dy >= 0 ? ["bottom", "top"] : ["top", "bottom"];
};

const portOnFace = (
  box: Box,
  face: Face,
  index: number,
  count: number,
): Point => {
  const frac = (index + 1) / (count + 1);
  if (face === "right")
    return { x: box.x + box.width, y: box.y + box.height * frac };
  if (face === "left") return { x: box.x, y: box.y + box.height * frac };
  if (face === "bottom")
    return { x: box.x + box.width * frac, y: box.y + box.height };
  return { x: box.x + box.width * frac, y: box.y };
};

const routeClearOrthogonal = (
  start: Point,
  startFace: Face,
  end: Point,
  endFace: Face,
  obstacles: readonly Box[],
  trackOffset: number,
): readonly Point[] => {
  const stub = 18 + (trackOffset % 4) * 6;
  const push = (point: Point, face: Face, dist: number): Point => {
    if (face === "right") return { x: point.x + dist, y: point.y };
    if (face === "left") return { x: point.x - dist, y: point.y };
    if (face === "bottom") return { x: point.x, y: point.y + dist };
    return { x: point.x, y: point.y - dist };
  };
  const s1 = push(start, startFace, stub);
  const e1 = push(end, endFace, stub);
  const startHoriz = startFace === "left" || startFace === "right";
  const endHoriz = endFace === "left" || endFace === "right";
  const mixed: readonly (readonly Point[])[] =
    startHoriz !== endHoriz
      ? [
          [
            start,
            s1,
            startHoriz ? { x: s1.x, y: e1.y } : { x: e1.x, y: s1.y },
            e1,
            end,
          ],
          [
            start,
            s1,
            { x: Math.max(s1.x, e1.x) + 28 + trackOffset * 6, y: s1.y },
            { x: Math.max(s1.x, e1.x) + 28 + trackOffset * 6, y: e1.y },
            e1,
            end,
          ],
          [
            start,
            s1,
            { x: Math.min(s1.x, e1.x) - 28 - trackOffset * 6, y: s1.y },
            { x: Math.min(s1.x, e1.x) - 28 - trackOffset * 6, y: e1.y },
            e1,
            end,
          ],
        ]
      : [];
  const sameAxis: readonly (readonly Point[])[] = startHoriz
    ? [
        [
          start,
          s1,
          { x: (s1.x + e1.x) / 2, y: s1.y },
          { x: (s1.x + e1.x) / 2, y: e1.y },
          e1,
          end,
        ],
        [
          start,
          s1,
          { x: s1.x, y: Math.min(s1.y, e1.y) - 36 - trackOffset * 8 },
          { x: e1.x, y: Math.min(s1.y, e1.y) - 36 - trackOffset * 8 },
          e1,
          end,
        ],
        [
          start,
          s1,
          { x: s1.x, y: Math.max(s1.y, e1.y) + 36 + trackOffset * 8 },
          { x: e1.x, y: Math.max(s1.y, e1.y) + 36 + trackOffset * 8 },
          e1,
          end,
        ],
      ]
    : [
        [
          start,
          s1,
          { x: s1.x, y: (s1.y + e1.y) / 2 },
          { x: e1.x, y: (s1.y + e1.y) / 2 },
          e1,
          end,
        ],
        [
          start,
          s1,
          { x: Math.min(s1.x, e1.x) - 36 - trackOffset * 8, y: s1.y },
          { x: Math.min(s1.x, e1.x) - 36 - trackOffset * 8, y: e1.y },
          e1,
          end,
        ],
        [
          start,
          s1,
          { x: Math.max(s1.x, e1.x) + 36 + trackOffset * 8, y: s1.y },
          { x: Math.max(s1.x, e1.x) + 36 + trackOffset * 8, y: e1.y },
          e1,
          end,
        ],
      ];
  const candidates: readonly (readonly Point[])[] =
    mixed.length > 0 ? mixed : sameAxis;

  const pad = 26 + (trackOffset % 5) * 10;
  const minY = Math.min(...obstacles.map((b) => b.y)) - pad;
  const maxY = Math.max(...obstacles.map((b) => b.y + b.height)) + pad;
  const minX = Math.min(...obstacles.map((b) => b.x)) - pad;
  const maxX = Math.max(...obstacles.map((b) => b.x + b.width)) + pad;
  const perimeter: readonly (readonly Point[])[] = [
    [start, s1, { x: s1.x, y: minY }, { x: e1.x, y: minY }, e1, end],
    [start, s1, { x: s1.x, y: maxY }, { x: e1.x, y: maxY }, e1, end],
    [start, s1, { x: minX, y: s1.y }, { x: minX, y: e1.y }, e1, end],
    [start, s1, { x: maxX, y: s1.y }, { x: maxX, y: e1.y }, e1, end],
  ];

  let best = candidates[0]!;
  let bestHits = hitsOf(best, obstacles);
  for (const candidate of [...candidates.slice(1), ...perimeter]) {
    if (bestHits === 0) break;
    const hits = hitsOf(candidate, obstacles);
    if (hits < bestHits) {
      best = candidate;
      bestHits = hits;
    }
  }
  return cleanPolyline(best);
};

const selfLoopPoints = (box: Box): readonly Point[] => {
  const start = { x: box.x + box.width * 0.72, y: box.y };
  const end = {
    x: box.x + box.width,
    y: box.y + Math.min(26, box.height * 0.35),
  };
  return [
    start,
    { x: start.x, y: box.y - 24 },
    { x: box.x + box.width + 26, y: box.y - 24 },
    { x: box.x + box.width + 26, y: end.y },
    end,
  ];
};

const pointAlongPolyline = (
  points: readonly Point[],
  fraction: number,
): { readonly point: Point; readonly horizontal: boolean } => {
  if (points.length < 2)
    return { point: points[0] ?? { x: 0, y: 0 }, horizontal: true };
  const lengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const len = Math.hypot(
      points[i]!.x - points[i - 1]!.x,
      points[i]!.y - points[i - 1]!.y,
    );
    lengths.push(len);
    total += len;
  }
  if (total === 0) return { point: points[0]!, horizontal: true };
  let target = total * fraction;
  for (let i = 0; i < lengths.length; i += 1) {
    const len = lengths[i]!;
    if (target <= len || i === lengths.length - 1) {
      const t = len === 0 ? 0.5 : target / len;
      const a = points[i]!;
      const b = points[i + 1]!;
      return {
        point: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
        horizontal: Math.abs(b.x - a.x) >= Math.abs(b.y - a.y),
      };
    }
    target -= len;
  }
  return { point: points[0]!, horizontal: true };
};

type Span = { readonly line: readonly Point[]; readonly bounds: Box };

const spanOf = (line: readonly Point[]): Span => {
  const [xs, ys] = [line.map((point) => point.x), line.map((point) => point.y)];
  return {
    line,
    bounds: {
      x: Math.min(...xs),
      y: Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    },
  };
};

const placeLabelClear = (
  points: readonly Point[],
  size: Size,
  obstacles: readonly Box[],
  placedLabels: readonly Box[],
  spans: readonly Span[],
): Box => {
  const fractions = [0.5, 0.36, 0.64, 0.25, 0.75];
  const offsets = [0, -16, 16, -30, 30];
  let fallback: Box | undefined;
  let leastPenalty = Number.POSITIVE_INFINITY;

  for (const frac of fractions) {
    const { point, horizontal } = pointAlongPolyline(points, frac);
    for (const shift of offsets) {
      const cx = horizontal ? point.x : point.x + shift;
      const cy = horizontal ? point.y + shift : point.y;
      const box: Box = {
        x: cx - size.width / 2,
        y: cy - size.height / 2,
        width: size.width,
        height: size.height,
      };
      const nodeHits = obstacles.filter((obs) =>
        boxesOverlap(box, obs, GAP.labelPad),
      ).length;
      const labelHits = placedLabels.filter((obs) =>
        boxesOverlap(box, obs, GAP.labelPad),
      ).length;
      const near = padded(box, GAP.labelPad);
      const lineHits = spans.filter(
        (span) =>
          boxesOverlap(span.bounds, near, 1) && hitsOf(span.line, [near]) > 0,
      ).length;
      if (nodeHits + labelHits + lineHits === 0) return box;
      const penalty =
        (nodeHits + labelHits) * 1000 + lineHits * 2 + (shift === 0 ? 0 : 1);
      if (penalty < leastPenalty) {
        leastPenalty = penalty;
        fallback = box;
      }
    }
  }
  return fallback!;
};

const routeAllEdges = (
  input: DiagramShapeInput,
  nodeBoxes: ReadonlyMap<string, Box>,
  groupBoxes: ReadonlyMap<string, LaidGroup>,
  direction: Direction,
): readonly LaidEdge[] => {
  const boxOf = (id: string): Box | undefined =>
    nodeBoxes.get(id) ?? groupBoxes.get(id);
  const groupHeaderBoxes: readonly Box[] = [...groupBoxes.values()].map(
    headerOf,
  );
  const slots: PortSlot[] = [];
  const facesByEdge = new Map<number, readonly [Face, Face]>();

  input.edges.forEach((edge, index) => {
    if (edge.from === edge.to) return;
    const from = boxOf(edge.from);
    const to = boxOf(edge.to);
    if (from === undefined || to === undefined) return;
    const [rawFrom, rawTo] = chooseFaces(from, to, direction);
    const topStubHitsHeader =
      rawTo === "top" &&
      groupHeaderBoxes.some((header) =>
        segmentHitsBox(
          { x: to.x + to.width / 2, y: to.y - 28 },
          { x: to.x + to.width / 2, y: to.y },
          header,
          1,
        ),
      );
    const toFace: Face = topStubHitsHeader ? "right" : rawTo;
    facesByEdge.set(index, [rawFrom, toFace]);
    const fc = centreOf(from);
    const tc = centreOf(to);
    slots.push({
      edgeIndex: index,
      isSource: true,
      id: edge.from,
      face: rawFrom,
      toward: rawFrom === "left" || rawFrom === "right" ? tc.y : tc.x,
    });
    slots.push({
      edgeIndex: index,
      isSource: false,
      id: edge.to,
      face: toFace,
      toward: toFace === "left" || toFace === "right" ? fc.y : fc.x,
    });
  });

  const slotPlace = ranked(
    [...slots].sort((a, b) => a.toward - b.toward || a.edgeIndex - b.edgeIndex),
    (slot) => `${slot.id} ${slot.face}`,
  );
  const slotOf = new Map(
    slots.map((slot) => [`${slot.edgeIndex} ${slot.isSource}`, slot]),
  );
  const portOf = (edgeIndex: number, isSource: boolean): Point => {
    const slot = slotOf.get(`${edgeIndex} ${isSource}`)!;
    const [at, count] = slotPlace.get(slot)!;
    return portOnFace(boxOf(slot.id)!, slot.face, at, count);
  };

  const placedLabels: Box[] = [];
  const labelObstacles = [...nodeBoxes.values(), ...groupHeaderBoxes];

  const pointsOf = (
    edge: DiagramEdgeInput,
    index: number,
    from: Box,
  ): readonly Point[] => {
    if (edge.from === edge.to) return selfLoopPoints(from);
    const [fromFace, toFace] = facesByEdge.get(index)!;
    const obstacles = [
      ...[...nodeBoxes.entries()]
        .filter(([id]) => id !== edge.from && id !== edge.to)
        .map(([, box]) => box),
      ...groupHeaderBoxes,
    ];
    return routeClearOrthogonal(
      portOf(index, true),
      fromFace,
      portOf(index, false),
      toFace,
      obstacles,
      index,
    );
  };

  const lines = input.edges.map((edge, index) => {
    const from = boxOf(edge.from);
    return from === undefined || boxOf(edge.to) === undefined
      ? []
      : pointsOf(edge, index, from);
  });
  const spans = lines.map(spanOf);
  return input.edges.map((edge, index) => {
    const points = lines[index]!;
    if (points.length === 0 || edge.label.width <= 0)
      return { from: edge.from, to: edge.to, points, label: null };
    const label = placeLabelClear(
      points,
      edge.label,
      labelObstacles,
      placedLabels,
      spans.filter((_, other) => other !== index),
    );
    placedLabels.push(label);
    return { from: edge.from, to: edge.to, points, label };
  });
};

const pinTargetBoxOf = (
  target: string,
  nodeBoxes: ReadonlyMap<string, Box>,
  groupBoxes: ReadonlyMap<string, LaidGroup>,
  edges: readonly LaidEdge[],
): {
  readonly box: Box;
  readonly isNode: boolean;
  readonly hasLabel: boolean;
} | null => {
  const direct = nodeBoxes.get(target) ?? groupBoxes.get(target);
  if (direct !== undefined)
    return { box: direct, isNode: true, hasLabel: false };
  const edgeMatch = edges.find((edge) => `${edge.from}->${edge.to}` === target);
  if (edgeMatch === undefined) return null;
  if (edgeMatch.label !== null)
    return { box: edgeMatch.label, isNode: false, hasLabel: true };
  const mid = pointAlongPolyline(edgeMatch.points, 0.5).point;
  return {
    box: { x: mid.x - 4, y: mid.y - 4, width: 8, height: 8 },
    isNode: false,
    hasLabel: false,
  };
};

const boxInside = (inner: Box, outer: Box): boolean =>
  inner.x >= outer.x - 1 &&
  inner.y >= outer.y - 1 &&
  inner.x + inner.width <= outer.x + outer.width + 1 &&
  inner.y + inner.height <= outer.y + outer.height + 1;

const padded = (box: Box, pad: number): Box => ({
  x: box.x - pad,
  y: box.y - pad,
  width: box.width + pad * 2,
  height: box.height + pad * 2,
});

const crossesBorder = (box: Box, group: Box): boolean =>
  boxesOverlap(box, group, 6) && !boxInside(padded(box, 4), group);

const badgeAnchorOf = (found: {
  readonly box: Box;
  readonly isNode: boolean;
  readonly hasLabel: boolean;
}): Point => {
  if (found.isNode)
    return { x: found.box.x + found.box.width - 4, y: found.box.y + 4 };
  if (found.hasLabel)
    return {
      x: found.box.x + found.box.width + 12,
      y: found.box.y + found.box.height / 2,
    };
  return centreOf(found.box);
};

type Callout = { readonly box: Box; readonly leader: readonly [Point, Point] };

const calloutsBeside = (
  target: Box,
  frame: Box,
  note: Size,
): readonly Callout[] => {
  const { width, height } = note;
  const g = GAP.pinGap;
  const row = target.y + Math.min(18, target.height / 2);
  const middle = target.y + target.height / 2;
  const column = target.x + Math.min(24, target.width / 2);
  const right = frame.x + frame.width + g;
  const below = frame.y + frame.height + g;
  const above = frame.y - height - g;
  const left = frame.x - width - g;
  return [
    {
      box: { x: right, y: row - Math.min(18, height / 2), width, height },
      leader: [
        { x: target.x + target.width, y: row },
        { x: right, y: row },
      ],
    },
    {
      box: { x: right, y: middle - height / 2, width, height },
      leader: [
        { x: target.x + target.width, y: middle },
        { x: right, y: middle },
      ],
    },
    {
      box: { x: target.x, y: below, width, height },
      leader: [
        { x: column, y: target.y + target.height },
        { x: column, y: below },
      ],
    },
    {
      box: { x: target.x, y: above, width, height },
      leader: [
        { x: column, y: target.y },
        { x: column, y: above + height },
      ],
    },
    {
      box: { x: left, y: row - Math.min(18, height / 2), width, height },
      leader: [
        { x: target.x, y: row },
        { x: left + width, y: row },
      ],
    },
  ];
};

type PlacedPins = {
  readonly pins: readonly LaidPin[];
  readonly folded: number;
  readonly width: number;
  readonly height: number;
};

const placePins = (
  input: DiagramShapeInput,
  room: number,
  nodeBoxes: ReadonlyMap<string, Box>,
  groupBoxes: ReadonlyMap<string, LaidGroup>,
  edges: readonly LaidEdge[],
  baseWidth: number,
  baseHeight: number,
): PlacedPins => {
  const allowCallout = room === 0 || room >= CALLOUT_MIN_ROOM;
  const labelBoxes = edges.flatMap((edge) =>
    edge.label === null ? [] : [edge.label],
  );
  const allGroups = [...groupBoxes.values()];
  const solid: readonly Box[] = [
    ...nodeBoxes.values(),
    ...labelBoxes,
    ...allGroups.map(headerOf),
  ];
  const placed: Callout[] = [];
  let folded = 0;
  let maxX = baseWidth;
  let maxY = baseHeight;

  const badge = (target: string, anchor: Point): LaidPin => {
    maxX = Math.max(maxX, anchor.x + 14 + GAP.margin);
    maxY = Math.max(maxY, anchor.y + 14 + GAP.margin);
    return { target, anchor, callout: null };
  };

  const pins: LaidPin[] = input.pins.map((pin) => {
    const found = pinTargetBoxOf(pin.target, nodeBoxes, groupBoxes, edges);
    if (found === null)
      return {
        target: pin.target,
        anchor: { x: GAP.margin, y: GAP.margin },
        callout: null,
      };
    const target = found.box;
    const anchor = badgeAnchorOf(found);
    if (!allowCallout || pin.note.width === 0) return badge(pin.target, anchor);

    const around = allGroups
      .filter((group) => group !== target && boxInside(target, group))
      .sort((a, b) => b.depth - a.depth);
    const walls = allGroups.filter((group) => !around.includes(group));
    const clear = ({ box, leader: [from, to] }: Callout): boolean =>
      box.x >= GAP.margin / 2 &&
      box.y >= GAP.margin / 2 &&
      solid.every(
        (one) =>
          !boxesOverlap(box, one, 6) &&
          (one === target || !segmentHitsBox(from, to, one, 0)),
      ) &&
      walls.every(
        (wall) =>
          !boxesOverlap(box, wall, 6) && !segmentHitsBox(from, to, wall, 0),
      ) &&
      around.every((group) => !crossesBorder(box, group)) &&
      edges.every(
        (edge) =>
          !lineHitsBox(edge.points, box, -4) &&
          (`${edge.from}->${edge.to}` === pin.target ||
            !edge.points.some(
              (point, at) =>
                at > 0 && segmentsCross(from, to, edge.points[at - 1]!, point),
            )),
      ) &&
      placed.every(
        (other) =>
          !boxesOverlap(box, other.box, 6) &&
          !segmentHitsBox(other.leader[0], other.leader[1], box, -4) &&
          !segmentHitsBox(from, to, other.box, -4) &&
          !segmentsCross(from, to, other.leader[0], other.leader[1]),
      );

    const chosen = [target, ...around]
      .flatMap((frame) => calloutsBeside(target, frame, pin.note))
      .find(clear);
    if (chosen === undefined) {
      folded += 1;
      return badge(pin.target, anchor);
    }
    placed.push(chosen);
    maxX = Math.max(maxX, chosen.box.x + chosen.box.width + GAP.margin);
    maxY = Math.max(maxY, chosen.box.y + chosen.box.height + GAP.margin);
    return { target: pin.target, anchor, callout: chosen };
  });

  return { pins, folded, width: maxX, height: maxY };
};

const aspectPenaltyOf = (ratio: number): number => {
  if (ratio > 3.2) return (ratio - 3.2) * 80;
  if (ratio < 0.35) return (0.35 - ratio) * 140;
  return 0;
};

const scoreDiagram = (
  nodes: readonly (Box & { readonly id: string })[],
  groups: readonly LaidGroup[],
  edges: readonly LaidEdge[],
  pins: PlacedPins,
  room: number,
  kind: DiagramKind,
  direction: Direction,
): ReadabilityMetrics => {
  const { width, height } = pins;
  const groupHeaders: Box[] = groups.map(headerOf);
  const edgeNodeIntersections = sum(
    edges.map((edge) =>
      hitsOf(edge.points, [
        ...nodes.filter((n) => n.id !== edge.from && n.id !== edge.to),
        ...groupHeaders,
      ]),
    ),
  );

  let edgeEdgeCrossings = 0;
  for (let i = 0; i < edges.length; i += 1) {
    const a = edges[i]!;
    for (let j = i + 1; j < edges.length; j += 1) {
      const b = edges[j]!;
      for (let sa = 1; sa < a.points.length; sa += 1) {
        for (let sb = 1; sb < b.points.length; sb += 1) {
          if (
            segmentsCross(
              a.points[sa - 1]!,
              a.points[sa]!,
              b.points[sb - 1]!,
              b.points[sb]!,
            )
          )
            edgeEdgeCrossings += 1;
        }
      }
    }
  }

  const labels = edges.flatMap((edge) =>
    edge.label === null ? [] : [edge.label],
  );
  let labelOverlaps = 0;
  labels.forEach((label, index) => {
    nodes.forEach((node) => {
      if (boxesOverlap(label, node, 1)) labelOverlaps += 1;
    });
    groupHeaders.forEach((header) => {
      if (boxesOverlap(label, header, 1)) labelOverlaps += 1;
    });
    labels.slice(index + 1).forEach((other) => {
      if (boxesOverlap(label, other, 1)) labelOverlaps += 1;
    });
  });

  const pinBoxes = pins.pins.flatMap((pin) =>
    pin.callout === null ? [] : [pin.callout.box],
  );
  let pinOverlaps = 0;
  pinBoxes.forEach((box, index) => {
    nodes.forEach((node) => {
      if (boxesOverlap(box, node, 1)) pinOverlaps += 1;
    });
    labels.forEach((label) => {
      if (boxesOverlap(box, label, 1)) pinOverlaps += 1;
    });
    pinBoxes.slice(index + 1).forEach((other) => {
      if (boxesOverlap(box, other, 1)) pinOverlaps += 1;
    });
  });

  let bends = 0;
  let edgeSpan = 0;
  edges.forEach((edge) => {
    bends += Math.max(0, edge.points.length - 2);
    for (let i = 1; i < edge.points.length; i += 1) {
      edgeSpan += Math.hypot(
        edge.points[i]!.x - edge.points[i - 1]!.x,
        edge.points[i]!.y - edge.points[i - 1]!.y,
      );
    }
  });

  const targetRoom = room > 0 ? room : DEFAULT_ROOM;
  const scale = width > 0 ? Math.min(1, targetRoom / width) : 1;
  const aspectRatio = height > 0 ? width / height : 1;
  const scalePenalty =
    scale < 0.85 ? (0.85 - scale) * 900 + 80 : (1 - scale) * 240;
  const aspectPenalty = aspectPenaltyOf(aspectRatio);
  const kindBias =
    (kind === "flow" && targetRoom >= 580 && direction === "across" ? -18 : 0) +
    (kind === "erd" && direction === "down" ? -12 : 0);

  const score =
    edgeNodeIntersections * 10_000 +
    edgeEdgeCrossings * 120 +
    labelOverlaps * 200 +
    pinOverlaps * 180 +
    pins.folded * 90 +
    scalePenalty +
    aspectPenalty +
    bends * 5 +
    edgeSpan * 0.02 +
    kindBias;

  return {
    edgeNodeIntersections,
    edgeEdgeCrossings,
    labelOverlaps,
    pinOverlaps,
    bends,
    edgeSpan,
    aspectRatio,
    scale,
    score,
  };
};

type Shaped = {
  readonly direction: Direction;
  readonly components: readonly ComponentBoxes[];
};

type ShapedDiagram = {
  readonly input: DiagramShapeInput;
  readonly shapes: readonly Shaped[];
};

const DIRECTIONS: readonly Direction[] = ["across", "down"];

export const shapeDiagram = (input: DiagramShapeInput): ShapedDiagram => {
  const pieces = componentsOf(input).map((rootIds) => {
    const { nodes, groups } = descendantIdsOf(new Set(rootIds), input);
    const allowed = new Set([
      ...nodes.map((n) => n.id),
      ...groups.map((g) => g.id),
    ]);
    return {
      nodes,
      groups,
      edges: input.edges.filter(
        (edge) => allowed.has(edge.from) && allowed.has(edge.to),
      ),
    };
  });
  const shapes = DIRECTIONS.flatMap((direction) =>
    RANKERS.map((ranker) => ({
      direction,
      components: pieces.map((piece) =>
        layoutComponent(
          piece.nodes,
          piece.groups,
          piece.edges,
          direction,
          ranker,
        ),
      ),
    })),
  );
  return { input, shapes };
};

export const READABLE_SCALE = 0.75;

const finished = (
  input: DiagramShapeInput,
  room: number,
  { direction, components }: Shaped,
): LaidDiagram => {
  const packed = packComponents(components, room > 0 ? room : DEFAULT_ROOM);
  const edges = routeAllEdges(input, packed.nodes, packed.groups, direction);
  const edgeBounds = edges.flatMap((edge) => [
    ...edge.points,
    ...(edge.label === null
      ? []
      : [
          edge.label,
          {
            x: edge.label.x + edge.label.width,
            y: edge.label.y + edge.label.height,
          },
        ]),
  ]);
  const shiftX = -Math.min(0, ...edgeBounds.map((p) => p.x - GAP.margin));
  const shiftY = -Math.min(0, ...edgeBounds.map((p) => p.y - GAP.margin));

  const { nodes: shiftedNodes, groups: shiftedGroups } = movedAll(
    packed.nodes,
    packed.groups,
    shiftX,
    shiftY,
  );
  const shiftedEdges: readonly LaidEdge[] = edges.map((edge) => ({
    ...edge,
    points: edge.points.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY })),
    label: edge.label === null ? null : moved(edge.label, shiftX, shiftY),
  }));

  const baseWidth = Math.max(
    packed.width + shiftX,
    ...edgeBounds.map((p) => p.x + shiftX + GAP.margin),
  );
  const baseHeight = Math.max(
    packed.height + shiftY,
    ...edgeBounds.map((p) => p.y + shiftY + GAP.margin),
  );

  const withPins = placePins(
    input,
    room,
    shiftedNodes,
    shiftedGroups,
    shiftedEdges,
    baseWidth,
    baseHeight,
  );
  const nodes = input.nodes.map((node) => ({
    id: node.id,
    ...(shiftedNodes.get(node.id) ?? {
      x: 0,
      y: 0,
      width: node.width,
      height: node.height,
    }),
  }));
  const groups = input.groups.map((group) => shiftedGroups.get(group.id)!);
  const metrics = scoreDiagram(
    nodes,
    groups,
    shiftedEdges,
    withPins,
    room,
    input.kind,
    direction,
  );

  return {
    width: withPins.width,
    height: withPins.height,
    direction,
    scale: Math.max(READABLE_SCALE, metrics.scale),
    nodes,
    groups,
    edges: shiftedEdges,
    pins: withPins.pins,
    metrics,
  };
};

const EMPTY: LaidDiagram = {
  width: 0,
  height: 0,
  direction: "across",
  scale: 1,
  nodes: [],
  groups: [],
  edges: [],
  pins: [],
  metrics: {
    edgeNodeIntersections: 0,
    edgeEdgeCrossings: 0,
    labelOverlaps: 0,
    pinOverlaps: 0,
    bends: 0,
    edgeSpan: 0,
    aspectRatio: 1,
    scale: 1,
    score: 0,
  },
};

export const layDiagram = (
  { input, shapes }: ShapedDiagram,
  room: number,
): LaidDiagram => {
  if (input.nodes.length === 0) return EMPTY;
  const narrow = room > 0 && room < 480;
  const candidates = shapes
    .filter((shape) => !narrow || shape.direction === "down")
    .map((shape) => finished(input, room, shape));
  return candidates.reduce((best, one) =>
    one.metrics.score < best.metrics.score ? one : best,
  );
};
