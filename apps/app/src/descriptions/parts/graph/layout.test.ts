import { describe, expect, test } from "bun:test";

import {
  columned,
  laidOut,
  type Box,
  type Direction,
  type Laid,
  type Point,
  type ToLay,
} from "./layout";

const BOX = { width: 150, height: 48 };

const NO_LABEL = { width: 0, height: 0 };

const plain = (
  ids: readonly string[],
  joins: readonly (readonly [string, string])[],
  direction: Direction,
): ToLay => ({
  direction,
  nodes: ids.map((id) => ({ id, ...BOX, lane: null })),
  edges: joins.map(([from, to]) => ({ from, to, label: NO_LABEL })),
  lanes: [],
});

const LANED: ToLay = {
  direction: "across",
  nodes: [
    ["a", "Alder"],
    ["b", "Alder"],
    ["c", "Alder"],
    ["d", "Birch"],
    ["e", "Birch"],
    ["f", "Cedar"],
    ["g", "Cedar"],
    ["h", "Cedar"],
    ["i", "Dogwood"],
    ["j", "Dogwood"],
  ].map(([id, lane]) => ({ id: id!, ...BOX, lane: lane! })),
  edges: [
    ["a", "b"],
    ["b", "c"],
    ["d", "e"],
    ["f", "g"],
    ["g", "h"],
    ["h", "f"],
    ["i", "j"],
    ["a", "d"],
    ["e", "j"],
  ].map(([from, to]) => ({
    from: from!,
    to: to!,
    label: from === "h" ? { width: 90, height: 18 } : NO_LABEL,
  })),
  lanes: ["Alder", "Birch", "Cedar", "Dogwood"].map((name) => ({
    name,
    width: 70,
    height: 18,
  })),
};

const at = (laid: Laid, id: string): Box =>
  laid.nodes.find((node) => node.id === id)!;

const inside = (point: Point, box: Box, give: number): boolean =>
  point.x > box.x + give &&
  point.x < box.x + box.width - give &&
  point.y > box.y + give &&
  point.y < box.y + box.height - give;

const along = (from: Point, to: Point): readonly Point[] =>
  Array.from({ length: 41 }, (_, step) => ({
    x: from.x + ((to.x - from.x) * step) / 40,
    y: from.y + ((to.y - from.y) * step) / 40,
  }));

const through = (laid: Laid): readonly string[] =>
  laid.edges.flatMap((edge, index) =>
    edge.points.slice(1).flatMap((point, step) => {
      const crossed = laid.nodes.filter((node) =>
        along(edge.points[step]!, point).some((on) => inside(on, node, 1)),
      );
      return crossed.map((node) => `edge ${index} runs through ${node.id}`);
    }),
  );

const overlap = (one: Box, other: Box): boolean =>
  one.x < other.x + other.width &&
  other.x < one.x + one.width &&
  one.y < other.y + other.height &&
  other.y < one.y + one.height;

const onBorder = (point: Point, box: Box): boolean =>
  point.x >= box.x - 1 &&
  point.x <= box.x + box.width + 1 &&
  point.y >= box.y - 1 &&
  point.y <= box.y + box.height + 1 &&
  !inside(point, box, 1);

const WORK: ToLay = {
  direction: "across",
  nodes: [
    ["cut", "Alder"],
    ["tests", "Alder"],
    ["review", "Alder"],
    ["draft", "Alder"],
    ["page", "Birch"],
    ["colours", "Birch"],
    ["demo", "Birch"],
    ["relay", "Cedar"],
    ["phone", "Cedar"],
    ["notes", "Dogwood"],
  ].map(([id, lane]) => ({ id: id!, ...BOX, lane: lane! })),
  edges: [
    ["cut", "tests", 0],
    ["tests", "review", 0],
    ["review", "tests", 96],
    ["review", "draft", 60],
    ["page", "colours", 0],
    ["colours", "demo", 0],
    ["relay", "phone", 0],
    ["cut", "page", 50],
    ["draft", "notes", 0],
    ["cut", "notes", 0],
  ].map(([from, to, width]) => ({
    from: from as string,
    to: to as string,
    label: width === 0 ? NO_LABEL : { width: width as number, height: 18 },
  })),
  lanes: ["Alder", "Birch", "Cedar", "Dogwood"].map((name) => ({
    name,
    width: 60,
    height: 18,
  })),
};

const bandsOver = (laid: Laid): readonly string[] =>
  laid.bands.flatMap((band, index) =>
    laid.bands
      .slice(index + 1)
      .filter((other) => overlap(band, other))
      .map((other) => `${band.name} over ${other.name}`),
  );

const parallel = (laid: Laid): readonly string[] =>
  laid.edges.flatMap((edge, index) =>
    laid.edges.slice(index + 1).flatMap((other, at) => {
      const runs = (one: Laid["edges"][number]) =>
        one.points
          .slice(1)
          .map((point, step) => [one.points[step]!, point] as const);
      const shared = runs(edge).some(([a, b]) =>
        runs(other).some(
          ([c, d]) =>
            Math.abs(a.x - c.x) +
              Math.abs(a.y - c.y) +
              Math.abs(b.x - d.x) +
              Math.abs(b.y - d.y) <
              1 ||
            Math.abs(a.x - d.x) +
              Math.abs(a.y - d.y) +
              Math.abs(b.x - c.x) +
              Math.abs(b.y - c.y) <
              1,
        ),
      );
      return shared
        ? [`edges ${index} and ${index + 1 + at} share a stretch`]
        : [];
    }),
  );

const besides = (laid: Laid): readonly string[] =>
  laid.nodes.flatMap((node, index) =>
    laid.nodes
      .slice(index + 1)
      .filter(
        (other) =>
          node.y < other.y + other.height && other.y < node.y + node.height,
      )
      .map((other) => `${node.id} beside ${other.id}`),
  );

const namesOf = (given: ToLay, laid: Laid): readonly Box[] =>
  laid.bands.map((band) => ({
    ...band.label,
    ...given.lanes.find((lane) => lane.name === band.name)!,
  }));

const acrossNames = (given: ToLay, laid: Laid): readonly string[] =>
  laid.edges.flatMap((edge, index) =>
    edge.points.slice(1).flatMap((point, step) =>
      namesOf(given, laid)
        .filter((name) =>
          along(edge.points[step]!, point).some((on) => inside(on, name, 0)),
        )
        .map(() => `edge ${index} runs across a lane's name`),
    ),
  );

const wordsOver = (given: ToLay, laid: Laid): readonly string[] =>
  given.edges.flatMap((edge, index) => {
    const label = laid.edges[index]!.label;
    if (label === null) return [];
    const box = {
      x: label.x - edge.label.width / 2,
      y: label.y - edge.label.height / 2,
      width: edge.label.width,
      height: edge.label.height,
    };
    return [...laid.nodes, ...namesOf(given, laid)]
      .filter((other) => overlap(other, box))
      .map(() => `the words of edge ${index} stand over a box or a name`);
  });

const CARD = { width: 184, height: 92 };

const LIVE = { width: 96, height: 32 };

const GOAL: ToLay = {
  direction: "across",
  nodes: ["a", "b", "c", "d", "s", "t", "x", "f", "g", "p", "e", "m", "z"].map(
    (id, at) => ({
      id,
      width: 128 + ((at * 37) % 65),
      height: 70 + ((at * 23) % 41),
      lane: null,
    }),
  ),
  edges: [
    ["a", "b"],
    ["a", "c"],
    ["b", "d"],
    ["c", "d"],
    ["s", "p"],
    ["s", "f"],
    ["s", "x"],
    ["s", "e"],
    ["t", "x"],
    ["x", "f", LIVE],
    ["x", "e", LIVE],
    ["f", "g"],
    ["d", "z"],
    ["p", "z"],
    ["g", "z"],
    ["e", "z"],
    ["m", "z"],
  ].map(([from, to, label]) => ({
    from: from as string,
    to: to as string,
    label: (label as typeof LIVE | undefined) ?? NO_LABEL,
  })),
  lanes: [],
};

const GOAL_IN_LANES: ToLay = {
  ...GOAL,
  nodes: GOAL.nodes.map((node) => ({
    ...node,
    lane: "abcd".includes(node.id)
      ? "Cards"
      : "st".includes(node.id)
        ? "Asks"
        : node.id === "z"
          ? "Goal"
          : "Work",
  })),
  lanes: ["Cards", "Asks", "Work", "Goal"].map((name) => ({
    name,
    width: 60,
    height: 18,
  })),
};

const FANS: ToLay = {
  direction: "across",
  nodes: ["hub", "n1", "n2", "n3", "n4", "n5", "late", "sink"].map((id) => ({
    id,
    ...CARD,
    lane: null,
  })),
  edges: [
    ["hub", "n1"],
    ["hub", "n2"],
    ["hub", "n3"],
    ["hub", "n4"],
    ["hub", "n5"],
    ["n1", "sink"],
    ["n2", "sink"],
    ["n3", "sink"],
    ["n4", "sink"],
    ["n5", "sink"],
    ["hub", "sink"],
    ["hub", "late"],
    ["late", "sink"],
  ].map(([from, to]) => ({ from: from!, to: to!, label: NO_LABEL })),
  lanes: [],
};

type Segment = readonly [Point, Point];

const segmentsOf = (points: readonly Point[]): readonly Segment[] =>
  points.slice(1).map((point, step) => [points[step]!, point] as const);

const level = (one: number, other: number): boolean =>
  Math.abs(one - other) < 0.5;

const flat = ([a, b]: Segment): boolean => level(a.y, b.y);

const within = (at: number, one: number, other: number): boolean =>
  at > Math.min(one, other) + 0.5 && at < Math.max(one, other) - 0.5;

const pairsOf = (laid: Laid): readonly (readonly [Segment, Segment])[] =>
  laid.edges.flatMap((edge, index) =>
    laid.edges
      .slice(index + 1)
      .flatMap((other) =>
        segmentsOf(edge.points).flatMap((one) =>
          segmentsOf(other.points).map((two) => [one, two] as const),
        ),
      ),
  );

const crossings = (laid: Laid): number =>
  pairsOf(laid).filter(([one, two]) => {
    if (flat(one) === flat(two)) return false;
    const [across, upright] = flat(one) ? [one, two] : [two, one];
    return (
      within(upright[0].x, across[0].x, across[1].x) &&
      within(across[0].y, upright[0].y, upright[1].y)
    );
  }).length;

const overlapOf = (
  one: number,
  two: number,
  three: number,
  four: number,
): number =>
  Math.min(Math.max(one, two), Math.max(three, four)) -
  Math.max(Math.min(one, two), Math.min(three, four));

const sharedStretches = (laid: Laid): number =>
  pairsOf(laid).filter(([one, two]) =>
    flat(one) && flat(two)
      ? level(one[0].y, two[0].y) &&
        overlapOf(one[0].x, one[1].x, two[0].x, two[1].x) > 1
      : !flat(one) &&
        !flat(two) &&
        level(one[0].x, two[0].x) &&
        overlapOf(one[0].y, one[1].y, two[0].y, two[1].y) > 1,
  ).length;

const labelBoxes = (given: ToLay, laid: Laid): readonly (Box | null)[] =>
  laid.edges.map((edge, index) =>
    edge.label === null
      ? null
      : {
          x: edge.label.x - given.edges[index]!.label.width / 2,
          y: edge.label.y - given.edges[index]!.label.height / 2,
          width: given.edges[index]!.label.width,
          height: given.edges[index]!.label.height,
        },
  );

const runsUnder = (points: readonly Point[], box: Box): boolean =>
  segmentsOf(points).some(([from, to]) =>
    along(from, to).some((on) => inside(on, box, 0)),
  );

type Face = "left" | "right" | "top" | "bottom";

const faceOf = (point: Point, box: Box): Face | null =>
  Math.abs(point.x - box.x) < 0.5
    ? "left"
    : Math.abs(point.x - box.x - box.width) < 0.5
      ? "right"
      : Math.abs(point.y - box.y) < 0.5
        ? "top"
        : Math.abs(point.y - box.y - box.height) < 0.5
          ? "bottom"
          : null;

const crowded = (given: ToLay, laid: Laid): readonly string[] => {
  const ends = given.edges.flatMap((edge, index) => [
    { id: edge.from, point: laid.edges[index]!.points[0]! },
    { id: edge.to, point: laid.edges[index]!.points.at(-1)! },
  ]);
  const sides = new Map<string, Point[]>();
  ends.forEach(({ id, point }) => {
    const key = `${id} ${faceOf(point, at(laid, id)) ?? "off its border"}`;
    sides.set(key, [...(sides.get(key) ?? []), point]);
  });
  return [...sides].flatMap(([side, points]) =>
    points.flatMap((point, index) =>
      points
        .slice(index + 1)
        .filter(
          (other) =>
            Math.abs(point.x - other.x) + Math.abs(point.y - other.y) < 8,
        )
        .map(() => `two ends on ${side} sit within 8 pixels of each other`),
    ),
  );
};

const squeezed = (given: ToLay, laid: Laid): readonly string[] => {
  const sides = new Map<string, { box: Box; flat: boolean; at: number[] }>();
  given.edges.forEach((edge, index) =>
    [
      [edge.from, laid.edges[index]!.points[0]!] as const,
      [edge.to, laid.edges[index]!.points.at(-1)!] as const,
    ].forEach(([id, point]) => {
      const box = at(laid, id);
      const face = faceOf(point, box);
      const flat = face === "top" || face === "bottom";
      const key = `${id} ${face}`;
      const side = sides.get(key) ?? { box, flat, at: [] };
      sides.set(key, { ...side, at: [...side.at, flat ? point.x : point.y] });
    }),
  );
  return [...sides].flatMap(([key, side]) => {
    const [from, length] = side.flat
      ? [side.box.x, side.box.width]
      : [side.box.y, side.box.height];
    const least = ((2 / 3) * length) / (side.at.length + 1) - 0.5;
    const stops = [
      from,
      ...[...side.at].sort((one, other) => one - other),
      from + length,
    ];
    return stops
      .slice(1)
      .flatMap((stop, step) =>
        stop - stops[step]! < least ? [`ends on ${key} stand too close`] : [],
      );
  });
};

const ring = (size: number, laned: boolean, height: number): ToLay => ({
  direction: "across",
  nodes: Array.from({ length: size }, (_, index) => [`s${index}`, `t${index}`])
    .flat()
    .map((id) => ({
      id,
      width: 150,
      height,
      lane: laned ? `Lane ${id.slice(1)}` : null,
    })),
  edges: Array.from({ length: size }, (_, index) => ({
    from: `s${index}`,
    to: `t${(index + 1) % size}`,
    label: NO_LABEL,
  })),
  lanes: laned
    ? Array.from({ length: size }, (_, index) => ({
        name: `Lane ${index}`,
        width: 60,
        height: 18,
      }))
    : [],
});

const wordsAstray = (given: ToLay, laid: Laid): readonly string[] => {
  const labels = labelBoxes(given, laid);
  return labels.flatMap((label, index) =>
    label === null
      ? []
      : [
          ...laid.nodes
            .filter((node) => overlap(label, node))
            .map((node) => `the words of edge ${index} stand over ${node.id}`),
          ...labels
            .slice(index + 1)
            .filter((other) => other !== null && overlap(label, other))
            .map(() => `the words of edge ${index} stand over other words`),
          ...(label.x < 0 ||
          label.y < 0 ||
          label.x + label.width > laid.width ||
          label.y + label.height > laid.height
            ? [`the words of edge ${index} stand outside the drawing`]
            : []),
        ],
  );
};

const flaws = (given: ToLay, laid: Laid): readonly string[] => {
  const labels = labelBoxes(given, laid);
  return [
    ...through(laid),
    ...laid.edges.flatMap((edge, index) =>
      segmentsOf(edge.points)
        .filter(
          ([a, b]) => Math.abs(a.x - b.x) > 0.5 && Math.abs(a.y - b.y) > 0.5,
        )
        .map(() => `edge ${index} runs on a slant`),
    ),
    ...(sharedStretches(laid) > 0 ? ["two edges share a stretch"] : []),
    ...crowded(given, laid),
    ...wordsAstray(given, laid),
    ...labels.flatMap((label, index) =>
      label === null
        ? []
        : laid.edges
            .filter(
              (other, at) => at !== index && runsUnder(other.points, label),
            )
            .map(() => `another edge runs under the words of edge ${index}`),
    ),
  ];
};

describe("the Graph's layout", () => {
  test("across, what comes before stands to the left; down, it stands above; every box keeps the size it was measured at", () => {
    const across = laidOut(
      plain(
        ["a", "b", "c"],
        [
          ["a", "b"],
          ["b", "c"],
        ],
        "across",
      ),
    );
    const down = laidOut(
      plain(
        ["a", "b", "c"],
        [
          ["a", "b"],
          ["b", "c"],
        ],
        "down",
      ),
    );
    expect([
      at(across, "a").x < at(across, "b").x,
      at(across, "b").x < at(across, "c").x,
      at(down, "a").y < at(down, "b").y,
      at(down, "b").y < at(down, "c").y,
    ]).toEqual([true, true, true, true]);
    expect(across.nodes.map((node) => [node.width, node.height])).toEqual([
      [150, 48],
      [150, 48],
      [150, 48],
    ]);
    expect(
      across.nodes.every(
        (node) =>
          node.x >= 0 &&
          node.y >= 0 &&
          node.x + node.width <= across.width &&
          node.y + node.height <= across.height,
      ),
    ).toBe(true);
  });

  test("each edge starts on the border of the box it comes from and ends on the border of the box it goes to, a cycle's way back included", () => {
    const laid = laidOut(
      plain(
        ["a", "b", "c"],
        [
          ["a", "b"],
          ["b", "c"],
          ["c", "a"],
        ],
        "across",
      ),
    );
    expect(
      laid.edges.map((edge, index) => [
        onBorder(edge.points[0]!, at(laid, ["a", "b", "c"][index]!)),
        onBorder(edge.points.at(-1)!, at(laid, ["b", "c", "a"][index]!)),
      ]),
    ).toEqual([
      [true, true],
      [true, true],
      [true, true],
    ]);
  });

  test("lanes are bands side by side across the whole graph, each named and holding its own boxes, none over another", () => {
    const laid = laidOut(LANED);
    expect(laid.bands.map((band) => band.name)).toEqual([
      "Alder",
      "Birch",
      "Cedar",
      "Dogwood",
    ]);
    expect(
      laid.bands.every((band) => band.x === 0 && band.width === laid.width),
    ).toBe(true);
    expect(
      laid.bands.flatMap((band, index) =>
        laid.bands
          .slice(index + 1)
          .filter((other) => overlap(band, other))
          .map((other) => `${band.name} over ${other.name}`),
      ),
    ).toEqual([]);
    expect(
      LANED.nodes
        .filter(
          (node) =>
            !overlap(
              at(laid, node.id),
              laid.bands.find((band) => band.name === node.lane)!,
            ),
        )
        .map((node) => node.id),
    ).toEqual([]);
    expect(
      laid.bands.every((band) =>
        laid.nodes.every((node) => node.x >= band.label.x + 70),
      ),
    ).toBe(true);
  });

  test("down, lanes are columns side by side down the whole height, across the way the work flows, each named above its boxes and holding them, none over another", () => {
    const laid = laidOut({ ...LANED, direction: "down" });
    expect(laid.bands.map((band) => band.name)).toEqual([
      "Alder",
      "Birch",
      "Cedar",
      "Dogwood",
    ]);
    expect(
      laid.bands.every((band) => band.y === 0 && band.height === laid.height),
    ).toBe(true);
    expect(
      laid.bands.every(
        (band, index) => index === 0 || band.x > laid.bands[index - 1]!.x,
      ),
    ).toBe(true);
    expect(bandsOver(laid)).toEqual([]);
    expect(
      LANED.nodes
        .filter(
          (node) =>
            !overlap(
              at(laid, node.id),
              laid.bands.find((band) => band.name === node.lane)!,
            ),
        )
        .map((node) => node.id),
    ).toEqual([]);
    expect(
      LANED.nodes
        .filter(
          (node) =>
            at(laid, node.id).y <
            laid.bands.find((band) => band.name === node.lane)!.label.y + 18,
        )
        .map((node) => node.id),
    ).toEqual([]);
    expect(laid.width).toBeGreaterThan(laid.bands.length * BOX.width);
  });

  test("in one column, lanes are bands stacked down the page, each lane's boxes one under another in the order the work moves through them, each lane's name above its first box", () => {
    const laid = columned({ ...LANED, direction: "down" });
    expect([
      at(laid, "a").y < at(laid, "b").y,
      at(laid, "b").y < at(laid, "c").y,
      at(laid, "d").y < at(laid, "e").y,
      at(laid, "i").y < at(laid, "j").y,
    ]).toEqual([true, true, true, true]);
    expect(laid.bands.map((band) => band.name)).toEqual([
      "Alder",
      "Birch",
      "Cedar",
      "Dogwood",
    ]);
    expect(
      laid.bands.every((band) => band.x === 0 && band.width === laid.width),
    ).toBe(true);
    expect(
      laid.bands.every(
        (band, index) => index === 0 || band.y > laid.bands[index - 1]!.y,
      ),
    ).toBe(true);
    expect([bandsOver(laid), besides(laid)]).toEqual([[], []]);
    expect(
      LANED.nodes
        .filter(
          (node) =>
            at(laid, node.id).y <
            laid.bands.find((band) => band.name === node.lane)!.label.y + 18,
        )
        .map((node) => node.id),
    ).toEqual([]);
    expect(laid.width).toBeLessThan(2 * BOX.width);
  });

  test("down with lanes, a lane's boxes stand in the order the work moves through them", () => {
    const laid = laidOut({ ...LANED, direction: "down" });
    expect([
      at(laid, "a").y < at(laid, "b").y,
      at(laid, "b").y < at(laid, "c").y,
      at(laid, "d").y < at(laid, "e").y,
      at(laid, "i").y < at(laid, "j").y,
    ]).toEqual([true, true, true, true]);
  });

  test("down with lanes, every edge leaves the border of its box and arrives on the border of the other, runs through no box and across no lane's name, shares no stretch, and its words stand clear of every box and every lane's name", () => {
    const cases = [LANED, WORK].map((given) => ({
      given: { ...given, direction: "down" as const },
      laid: laidOut({ ...given, direction: "down" }),
    }));
    expect(
      cases.map(({ given, laid }) =>
        given.edges
          .filter(
            (edge, index) =>
              !onBorder(laid.edges[index]!.points[0]!, at(laid, edge.from)) ||
              !onBorder(laid.edges[index]!.points.at(-1)!, at(laid, edge.to)),
          )
          .map((edge) => `${edge.from} to ${edge.to}`),
      ),
    ).toEqual([[], []]);
    expect(cases.map(({ laid }) => [through(laid), parallel(laid)])).toEqual([
      [[], []],
      [[], []],
    ]);
    expect(cases.map(({ given, laid }) => acrossNames(given, laid))).toEqual([
      [],
      [],
    ]);
    expect(cases.map(({ given, laid }) => wordsOver(given, laid))).toEqual([
      [],
      [],
    ]);
  });

  test("a lane whose only box stands where an earlier lane has none still gets a band of its own, across and down, and no edge runs through a box or shares a stretch with another", () => {
    const across = laidOut(WORK);
    const down = laidOut({ ...WORK, direction: "down" });
    expect([
      bandsOver(across),
      bandsOver(down),
      through(across),
      through(down),
      parallel(across),
      parallel(down),
    ]).toEqual([[], [], [], [], [], []]);
    expect(
      [across, down].map((laid) =>
        WORK.nodes
          .filter(
            (node) =>
              !overlap(
                at(laid, node.id),
                laid.bands.find((band) => band.name === node.lane)!,
              ),
          )
          .map((node) => node.id),
      ),
    ).toEqual([[], []]);
  });

  test("with lanes, a box alone in its rank stands in the middle of its band, so a chain of boxes of different heights runs straight", () => {
    const laid = laidOut({
      ...WORK,
      nodes: WORK.nodes.map((node) =>
        node.id === "relay" ? { ...node, height: 70 } : node,
      ),
    });
    const middle = (id: string) => at(laid, id).y + at(laid, id).height / 2;
    expect([middle("relay"), laid.edges[6]!.points.length]).toEqual([
      middle("phone"),
      2,
    ]);
  });

  test("with lanes, every edge leaves the border of its box and arrives on the border of the other, and words stand clear of every box", () => {
    const laid = laidOut(WORK);
    expect(
      WORK.edges
        .filter(
          (edge, index) =>
            !onBorder(laid.edges[index]!.points[0]!, at(laid, edge.from)) ||
            !onBorder(laid.edges[index]!.points.at(-1)!, at(laid, edge.to)),
        )
        .map((edge) => `${edge.from} to ${edge.to}`),
    ).toEqual([]);
    const words = WORK.edges.flatMap((edge, index) =>
      laid.edges[index]!.label === null
        ? []
        : [
            {
              x: laid.edges[index]!.label!.x - edge.label.width / 2,
              y: laid.edges[index]!.label!.y - 9,
              width: edge.label.width,
              height: 18,
            },
          ],
    );
    expect(
      words.flatMap((box) =>
        laid.nodes.filter((node) => overlap(node, box)).map((node) => node.id),
      ),
    ).toEqual([]);
  });

  test("no edge runs through a box, across or down, with lanes, a cycle and edges between lanes", () => {
    expect([
      through(laidOut(LANED)),
      through(laidOut({ ...LANED, direction: "down" })),
    ]).toEqual([[], []]);
  });

  test("an edge's words stand clear of every box, and an edge without words has none", () => {
    const laid = laidOut(LANED);
    const words = laid.edges.flatMap((edge) =>
      edge.label === null ? [] : [edge.label],
    );
    expect(words.length).toBe(1);
    expect(
      laid.nodes
        .filter((node) =>
          overlap(node, {
            x: words[0]!.x - 45,
            y: words[0]!.y - 9,
            width: 90,
            height: 18,
          }),
        )
        .map((node) => node.id),
    ).toEqual([]);
  });

  test("down with lanes, a lane's name wider than its boxes gets a column as wide as the name, so no name runs into another lane", () => {
    const given: ToLay = {
      ...LANED,
      direction: "down",
      lanes: LANED.lanes.map((lane) =>
        lane.name === "Birch" ? { ...lane, width: 300 } : lane,
      ),
    };
    const laid = laidOut(given);
    const names = namesOf(given, laid);
    expect([
      bandsOver(laid),
      laid.bands.flatMap((band, index) =>
        laid.bands
          .filter((other) => other !== band && overlap(names[index]!, other))
          .map((other) => `${band.name}'s name over ${other.name}`),
      ),
    ]).toEqual([[], []]);
  });

  test("an edge's words stand on its own line, nearer to it than to any other, across and down, when edges from one box run side by side to several lanes", () => {
    const given: ToLay = {
      direction: "across",
      nodes: [
        ["mail", "Inbox"],
        ["team", "Labels"],
        ["billing", "Labels"],
        ["trip", "Labels"],
        ["file", "Rules"],
      ].map(([id, lane]) => ({ id: id!, ...BOX, lane: lane! })),
      edges: [
        ["mail", "team", 40],
        ["mail", "billing", 52],
        ["mail", "trip", 36],
        ["team", "file", 0],
        ["billing", "file", 0],
      ].map(([from, to, width]) => ({
        from: from as string,
        to: to as string,
        label: width === 0 ? NO_LABEL : { width: width as number, height: 18 },
      })),
      lanes: ["Inbox", "Labels", "Rules"].map((name) => ({
        name,
        width: 50,
        height: 18,
      })),
    };
    const away = (point: Point, from: Point, to: Point): number =>
      Math.min(
        ...along(from, to).map((on) =>
          Math.hypot(on.x - point.x, on.y - point.y),
        ),
      );
    const nearest = (laid: Laid, point: Point): number =>
      laid.edges
        .map((edge, index) => ({
          index,
          by: Math.min(
            ...edge.points
              .slice(1)
              .map((to, step) => away(point, edge.points[step]!, to)),
          ),
        }))
        .sort((one, other) => one.by - other.by)[0]!.index;
    const astray = (laid: Laid): readonly string[] =>
      laid.edges.flatMap((edge, index) =>
        edge.label === null || nearest(laid, edge.label) === index
          ? []
          : [
              `the words of edge ${index} stand on edge ${nearest(laid, edge.label)}`,
            ],
      );
    expect(
      [
        given,
        { ...given, direction: "down" as const },
        WORK,
        { ...WORK, direction: "down" as const },
      ].map((one) => astray(laidOut(one))),
    ).toEqual([[], [], [], []]);
  });

  test("without lanes, every edge runs square around the cards, each from its own point on its card's side to its own point on the other's, its words clear of every card, word and other line, across and down, a goal many edges reach and fans out and in included", () => {
    expect(
      [GOAL, FANS].flatMap((given) =>
        (["across", "down"] as const).map((direction) =>
          flaws({ ...given, direction }, laidOut({ ...given, direction })),
        ),
      ),
    ).toEqual([[], [], [], []]);
  });

  test("without lanes, edges cross each other only where the shape forces it: the goal's shape crosses once, since a card fed by two cards while one of them also runs past it on both sides cannot be drawn left to right without one crossing, and fans out and in cross nowhere", () => {
    expect(
      [GOAL, FANS].flatMap((given) =>
        (["across", "down"] as const).map((direction) =>
          crossings(laidOut({ ...given, direction })),
        ),
      ),
    ).toEqual([1, 1, 0, 0]);
  });

  test("a graph with no lanes is drawn at least as cleanly as the same graph given lanes, so a Tendy never needs lanes to get clean arrows", () => {
    const bare = laidOut(GOAL);
    const laned = laidOut(GOAL_IN_LANES);
    expect(flaws(GOAL, bare)).toEqual([]);
    expect(crossings(bare)).toBeLessThanOrEqual(crossings(laned));
  });

  test("two cards each joined to the same two cards, all of one height, cross once and never run along one stretch of line, across, down and in a lane", () => {
    const square = plain(
      ["a", "b", "c", "d"],
      [
        ["a", "c"],
        ["a", "d"],
        ["b", "c"],
        ["b", "d"],
      ],
      "across",
    );
    const laned: ToLay = {
      ...square,
      nodes: square.nodes.map((node) => ({ ...node, lane: "Alder" })),
      lanes: [{ name: "Alder", width: 60, height: 18 }],
    };
    expect(
      [
        square,
        { ...square, direction: "down" as const },
        laned,
        { ...laned, direction: "down" as const },
      ].map((given) => {
        const laid = laidOut(given);
        return [
          sharedStretches(laid),
          crossings(laid),
          through(laid),
          squeezed(given, laid),
        ];
      }),
    ).toEqual([
      [0, 1, [], []],
      [0, 1, [], []],
      [0, 1, [], []],
      [0, 1, [], []],
    ]);
  });

  test("a ring of edges between cards of one height, each card feeding the next one over, shares no stretch of line, however many cards ring round, with lanes and without, across and down, and no end moves near another or past a corner", () => {
    expect(
      [2, 3, 4].flatMap((size) =>
        [false, true].flatMap((laned) =>
          (["across", "down"] as const).map((direction) => {
            const given = { ...ring(size, laned, 48), direction };
            const laid = laidOut(given);
            return [sharedStretches(laid), squeezed(given, laid)];
          }),
        ),
      ),
    ).toEqual(Array.from({ length: 12 }, () => [0, []]));
  });

  test("where a ring's ends share a crowded side, moving one apart keeps it clear of the next end and inside the side", () => {
    const given = ring(2, true, 48);
    const extra = (prefix: string): readonly string[] =>
      Array.from({ length: 10 }, (_, index) => `${prefix}${index}`);
    const crowded: ToLay = {
      ...given,
      nodes: [
        ...given.nodes,
        ...[...extra("v"), ...extra("u")].map((id) => ({
          id,
          width: 150,
          height: 48,
          lane: "Lane 2",
        })),
      ],
      edges: [
        ...[...given.edges].reverse(),
        ...extra("u").map((id) => ({ from: "s0", to: id, label: NO_LABEL })),
        ...extra("v").map((id) => ({ from: id, to: "t0", label: NO_LABEL })),
      ],
      lanes: [...given.lanes, { name: "Lane 2", width: 60, height: 18 }],
    };
    const laid = laidOut(crowded);
    expect([sharedStretches(laid), squeezed(crowded, laid)]).toEqual([0, []]);
  });

  test("where many edges turn in one gap, an edge's words stand clear of every card and other words, even when every place beside its line has other lines under it, across, down and in lanes", () => {
    const given: ToLay = {
      direction: "across",
      nodes: ["s0", "s1", "s2", "t0", "t1", "t2"].map((id) => ({
        id,
        width: 150,
        height: 92,
        lane: null,
      })),
      edges: [
        ["s0", "t1"],
        ["s1", "t2"],
        ["s2", "t0"],
        ["s0", "t2"],
        ["s1", "t0"],
        ["s2", "t1"],
      ].map(([from, to], index) => ({
        from: from!,
        to: to!,
        label: index === 0 ? { width: 112, height: 32 } : NO_LABEL,
      })),
      lanes: [],
    };
    const laned: ToLay = {
      ...given,
      nodes: given.nodes.map((node) => ({ ...node, lane: "Alder" })),
      lanes: [{ name: "Alder", width: 60, height: 18 }],
    };
    expect(
      [
        given,
        { ...given, direction: "down" as const },
        laned,
        { ...laned, direction: "down" as const },
      ].map((one) => wordsAstray(one, laidOut(one))),
    ).toEqual([[], [], [], []]);
  });

  test("going down, an edge's words wider than the cards stay inside the drawing, so none is cut off at its edge", () => {
    const given: ToLay = {
      ...plain(["a", "b"], [["a", "b"]], "down"),
      edges: [{ from: "a", to: "b", label: { width: 260, height: 32 } }],
    };
    expect([
      wordsAstray(given, laidOut(given)),
      wordsAstray(
        { ...given, direction: "across" },
        laidOut({ ...given, direction: "across" }),
      ),
    ]).toEqual([[], []]);
  });

  test("a card many edges reach keeps a gap of a readable width before it, so the graph still fits across, and its edges still run through no card and share no stretch", () => {
    const feeders = Array.from({ length: 39 }, (_, index) => `f${index}`);
    const laid = laidOut(
      plain(
        [...feeders, "hub"],
        feeders.map((id) => [id, "hub"] as const),
        "across",
      ),
    );
    expect(
      at(laid, "hub").x - (at(laid, "f0").x + BOX.width),
    ).toBeLessThanOrEqual(200);
    expect([through(laid), sharedStretches(laid)]).toEqual([[], 0]);
  });

  test("forty boxes and eighty edges lay out with no edge through a box and no box over another", () => {
    const ids = Array.from({ length: 40 }, (_, index) => `n${index}`);
    const joins = Array.from(
      { length: 80 },
      (_, index) => [`n${index % 40}`, `n${(index * 7 + 3) % 40}`] as const,
    ).filter(([from, to]) => from !== to);
    const laid = laidOut(plain(ids, joins, "across"));
    expect(
      laid.nodes.flatMap((node, index) =>
        laid.nodes
          .slice(index + 1)
          .filter((other) => overlap(node, other))
          .map((other) => `${node.id} over ${other.id}`),
      ),
    ).toEqual([]);
    expect(through(laid)).toEqual([]);
  });
  test("ids every object already has, as __proto__, constructor, toString and hasOwnProperty, lay out like any other, across, down and in lanes, leave Object.prototype as it was, and a graph laid out after them is right", () => {
    const ids = ["__proto__", "constructor", "toString", "hasOwnProperty"];
    const joins = [
      ["__proto__", "constructor"],
      ["constructor", "toString"],
      ["toString", "hasOwnProperty"],
    ] as const;
    const before = Object.getOwnPropertyNames(Object.prototype).sort();
    const laned: ToLay = {
      ...plain(ids, joins, "across"),
      nodes: ids.map((id, at) => ({
        id,
        ...BOX,
        lane: at < 2 ? "Alder" : "Birch",
      })),
      lanes: ["Alder", "Birch"].map((name) => ({
        name,
        width: 60,
        height: 18,
      })),
    };
    const laid = [
      laidOut(plain(ids, joins, "across")),
      laidOut(plain(ids, joins, "down")),
      laidOut(laned),
      laidOut({ ...laned, direction: "down" }),
    ];
    expect(
      laid.map((one) => [
        one.nodes.map((node) => node.id),
        through(one),
        one.edges.every((edge) => edge.points.length >= 2),
      ]),
    ).toEqual(laid.map(() => [ids, [], true]));
    expect([
      Object.getOwnPropertyNames(Object.prototype).sort(),
      Object.keys(Object.prototype),
      Object.keys({}),
    ]).toEqual([before, [], []]);
    const after = laidOut(
      plain(
        ["a", "b", "c"],
        [
          ["a", "b"],
          ["b", "c"],
        ],
        "across",
      ),
    );
    expect([
      at(after, "a").x < at(after, "b").x,
      at(after, "b").x < at(after, "c").x,
      through(after),
    ]).toEqual([true, true, []]);
  });
  test("in one column, a graph with no lanes stands one box under another in the order its nodes are given, and draws no edges, since each is said in words on the box it reaches", () => {
    const given: ToLay = {
      ...plain(
        ["moss", "thistle", "rowan", "willow", "linden"],
        [
          ["moss", "thistle"],
          ["rowan", "thistle"],
          ["moss", "willow"],
          ["moss", "linden"],
        ],
        "down",
      ),
      edges: [
        ["moss", "thistle"],
        ["rowan", "thistle"],
        ["moss", "willow"],
        ["moss", "linden"],
      ].map(([from, to]) => ({
        from: from!,
        to: to!,
        label: { width: 60, height: 18 },
      })),
    };
    const laid = columned(given);
    expect([laid.bands, laid.edges]).toEqual([[], []]);
    expect(laid.width).toBeLessThan(2 * BOX.width);
    expect(
      [...laid.nodes]
        .sort((one, other) => one.y - other.y)
        .map((node) => node.id),
    ).toEqual(["moss", "thistle", "rowan", "willow", "linden"]);
    expect(new Set(laid.nodes.map((node) => node.x)).size).toBe(1);
  });
});
