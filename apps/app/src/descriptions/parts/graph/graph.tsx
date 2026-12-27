import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  Graph,
  graphOf,
  type Drawn,
  type Edge,
  type Node,
  type TendyNode,
  type WorkNode,
} from "../../../../../../packages/kit/src/parts/graph/graph";
import { WebPress } from "../../../kit/list-row";
import { useScroll } from "../../../transcript/scroll";
import { Card } from "../../card";
import { Trouble } from "../../could-not-draw";
import { useLive, type Live } from "../../live";
import { usePresses } from "../../presses";
import { BadgeChip } from "../badge/badge";
import { drawn } from "../drawing";
import { grownOf, Grows } from "../plot/plot";
import { fitted, shaped } from "./fit";
import { DrawingRoom, useDrawingRoom } from "./room";
import {
  columned,
  laidOut,
  type Laid,
  type Point,
  type Size,
  type ToLay,
} from "./layout";

const NONE: Size = { width: 0, height: 0 };

type Measured = {
  readonly nodes: readonly Size[];
  readonly words: readonly Size[];
  readonly lanes: readonly Size[];
};

const lanesIn = (nodes: readonly Node[]): readonly string[] => [
  ...new Set(nodes.flatMap((node) => (node.lane === null ? [] : [node.lane]))),
];

const GONE = "A Tendy no longer here";

export type EndedName = (id: string) => string;

const titleOf = (live: Live, ended: EndedName, node: Node): string =>
  node.kind === "work"
    ? node.title
    : (grownOf(live, node.id)?.who.name ?? ended(node.id));

const afterWords = (
  live: Live,
  ended: EndedName,
  from: Node,
  edge: Edge,
): string =>
  edge.words === ""
    ? `After ${titleOf(live, ended, from)}`
    : `After ${titleOf(live, ended, from)}, ${edge.words}`;

const saidAbove = (
  live: Live,
  ended: EndedName,
  from: Node,
  edge: Edge,
): string =>
  edge.reached === null
    ? afterWords(live, ended, from, edge)
    : `${edge.reached} ${titleOf(live, ended, from)}`;

type Drawing = "lines" | "words";

const pathOf = (points: readonly Point[]): string =>
  points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");

const toLay = (graph: Drawn, measured: Measured): Omit<ToLay, "direction"> => ({
  nodes: graph.nodes.map((node, index) => ({
    id: node.id,
    lane: node.lane,
    ...(measured.nodes[index] ?? NONE),
  })),
  edges: graph.edges.map((edge, index) => ({
    from: edge.from,
    to: edge.to,
    label: edge.words === "" ? NONE : (measured.words[index] ?? NONE),
  })),
  lanes: lanesIn(graph.nodes).map((name, index) => ({
    name,
    ...(measured.lanes[index] ?? NONE),
  })),
});

const placedAt = (
  point: Point,
): { readonly left: number; readonly top: number } => ({
  left: point.x,
  top: point.y,
});

type Shown<N extends Node> = {
  readonly name: string;
  readonly node: N;
  readonly before: readonly string[];
  readonly ended: EndedName;
};

function Before({ before }: { readonly before: readonly string[] }) {
  return before.map((said, at) => (
    <span key={at} data-after="" className="sr-only">
      {said}
    </span>
  ));
}

type Kept = { readonly id: string; readonly name: string };

export const useEndedNames = (
  live: Live,
  nodes: readonly { readonly kind: string; readonly id: string }[],
): EndedName => {
  const asking = useRef(usePresses().ask);
  const [kept, setKept] = useState<readonly Kept[]>([]);
  const asks = nodes.some(
    (node) => node.kind === "tendy" && grownOf(live, node.id) === null,
  );
  useEffect(() => {
    if (!asks) return;
    let mounted = true;
    void asking.current({ kind: "readArchive" }).then((answer) => {
      if (mounted && answer.kind === "read")
        setKept(answer.lines.map((line) => ({ id: line.id, name: line.name })));
    });
    return () => {
      mounted = false;
    };
  }, [asks]);
  return useCallback(
    (id) => kept.find((line) => line.id === id)?.name ?? GONE,
    [kept],
  );
};

function TendyShown({ node, before, ended }: Shown<TendyNode>) {
  const live = useLive();
  const grown = grownOf(live, node.id);
  if (grown !== null)
    return (
      <div className="w-56">
        <Grows
          grown={grown}
          live={live}
          ties={null}
          as="card"
          needs="lines"
          column={null}
        />
        {node.line === null ? null : (
          <p
            data-step=""
            className="m-0 px-1 pt-1.5 text-meta font-medium text-ink [overflow-wrap:anywhere]"
          >
            {node.line}
          </p>
        )}
        <Before before={before} />
      </div>
    );
  return (
    <div className="flex w-max min-w-32 max-w-48 flex-col items-start gap-1 rounded-card border border-line bg-paper-deep px-2.5 py-2">
      <h4 className="m-0 text-row-title font-semibold text-muted [overflow-wrap:anywhere]">
        {ended(node.id)}
      </h4>
      <span data-state="" data-tone="plain">
        <BadgeChip words="ended" tone="plain" />
      </span>
      <Before before={before} />
    </div>
  );
}

function WorkShown({ name, node, before }: Shown<WorkNode>) {
  const live = useLive();
  const named = `${node.title} (${node.id}) in ${name}`;
  return (
    <Card
      tendy={live.here}
      about={{ kind: "part", name: named }}
      name={named}
      proposals={[]}
      erases={null}
      as="div"
      look="flex w-max min-w-32 max-w-48 flex-col items-start gap-1 rounded-card border border-line-strong bg-paper px-2.5 py-2"
      marks={{}}
    >
      <h4 className="m-0 text-row-title font-semibold text-ink [overflow-wrap:anywhere]">
        {node.address === null ? (
          node.title
        ) : (
          <WebPress
            web={node.address}
            look="-ml-2 text-left font-semibold"
            title={node.title}
          />
        )}
      </h4>
      {node.state === null ? null : (
        <span data-state="" data-tone={node.state.tone}>
          <BadgeChip words={node.state.words} tone={node.state.tone} />
        </span>
      )}
      {node.line === "" ? null : (
        <p className="m-0 text-meta text-muted [overflow-wrap:anywhere]">
          {node.line}
        </p>
      )}
      <Before before={before} />
    </Card>
  );
}

function NodeShown({
  graph,
  name,
  node,
  at,
  ended,
  drawing,
  measure,
}: {
  readonly graph: Drawn;
  readonly name: string;
  readonly node: Node;
  readonly at: Point;
  readonly ended: EndedName;
  readonly drawing: Drawing;
  readonly measure: (element: HTMLDivElement | null) => void;
}) {
  const live = useLive();
  const reaching = graph.edges
    .filter((edge) => edge.to === node.id)
    .map((edge) => ({
      edge,
      from: graph.nodes.find((one) => one.id === edge.from)!,
    }));
  const before =
    drawing === "lines"
      ? reaching.map(({ edge, from }) => afterWords(live, ended, from, edge))
      : [];
  const said =
    drawing === "words"
      ? reaching.map(({ edge, from }) => saidAbove(live, ended, from, edge))
      : [];
  return (
    <div
      ref={measure}
      data-node={node.id}
      data-kind={node.kind}
      className="absolute"
      style={placedAt(at)}
    >
      {said.map((line, index) => (
        <p
          key={index}
          data-said=""
          className="m-0 max-w-56 pb-1 text-meta text-muted [overflow-wrap:anywhere]"
        >
          {line}
        </p>
      ))}
      {node.kind === "work" ? (
        <WorkShown name={name} node={node} before={before} ended={ended} />
      ) : (
        <TendyShown name={name} node={node} before={before} ended={ended} />
      )}
      {node.lane === null ? null : (
        <span data-lane-said="" className="sr-only">
          In {node.lane}
        </span>
      )}
    </div>
  );
}

function Lines({
  graph,
  laid,
}: {
  readonly graph: Drawn;
  readonly laid: Laid;
}) {
  const arrow = `graph-arrow-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute left-0 top-0 overflow-visible text-muted"
      width={laid.width}
      height={laid.height}
    >
      <defs>
        <marker
          id={arrow}
          viewBox="0 0 10 10"
          refX="10"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
        </marker>
      </defs>
      {graph.edges.map((edge, index) => (
        <path
          key={`${edge.from} ${edge.to} ${index}`}
          data-edge={`${edge.from} to ${edge.to}`}
          d={pathOf(laid.edges[index]?.points ?? [])}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          markerEnd={`url(#${arrow})`}
        />
      ))}
    </svg>
  );
}

const sameSizes = (one: readonly Size[], other: readonly Size[]): boolean =>
  one.length === other.length &&
  one.every(
    (size, at) =>
      size.width === other[at]!.width && size.height === other[at]!.height,
  );

const sameMeasure = (one: Measured, other: Measured): boolean =>
  sameSizes(one.nodes, other.nodes) &&
  sameSizes(one.words, other.words) &&
  sameSizes(one.lanes, other.lanes);

export function GraphShown({
  name,
  head,
  graph,
}: {
  readonly name: string;
  readonly head: ReactNode;
  readonly graph: Drawn;
}) {
  const ended = useEndedNames(useLive(), graph.nodes);
  const scroll = useScroll();
  const room = useDrawingRoom();
  const nodes = useRef(new Map<number, HTMLDivElement | null>());
  const words = useRef(new Map<number, HTMLSpanElement | null>());
  const lanes = useRef(new Map<number, HTMLParagraphElement | null>());
  const [measured, setMeasured] = useState<Measured>({
    nodes: [],
    words: [],
    lanes: [],
  });
  useLayoutEffect(() => {
    const sizeOf = (element: HTMLElement | null | undefined): Size =>
      element === null || element === undefined ? NONE : scroll.place(element);
    const read = (): void => {
      const now: Measured = {
        nodes: graph.nodes.map((_, index) => sizeOf(nodes.current.get(index))),
        words: graph.edges.map((_, index) => sizeOf(words.current.get(index))),
        lanes: lanesIn(graph.nodes).map((_, index) =>
          sizeOf(lanes.current.get(index)),
        ),
      };
      setMeasured((was) => (sameMeasure(was, now) ? was : now));
    };
    read();
    const watched = [
      ...nodes.current.values(),
      ...words.current.values(),
      ...lanes.current.values(),
    ].flatMap((element) =>
      element === null || element === undefined ? [] : [element],
    );
    const stops = watched.map((element) => scroll.resized(element, read));
    return () => stops.forEach((stop) => stop());
  }, [graph, scroll]);
  // Fresh readings can change the words without changing any box or connection.
  const geometry = toLay(graph, measured);
  const key = JSON.stringify(geometry);
  const { across, down, column } = useMemo(() => {
    const vertical: ToLay = { ...geometry, direction: "down" };
    return {
      across: laidOut({ ...geometry, direction: "across" }),
      down: laidOut(vertical),
      column: columned(vertical),
    };
  }, [key]);
  const fit =
    room.kind === "page"
      ? fitted(room.size.width, across, down, column)
      : shaped(room.size, across, down);
  const laid = { across, down, column }[fit.direction];
  const drawing: Drawing = fit.direction === "column" ? "words" : "lines";
  return (
    <section
      data-graph=""
      data-wide={room.kind === "page" ? undefined : ""}
      className="flex w-full min-w-0 flex-col gap-3"
    >
      {head}
      <DrawingRoom
        name={name}
        look=""
        room={room}
        marks={{ "data-graph-room": "", "data-direction": fit.direction }}
        drawing={laid}
        scale={fit.scale}
      >
        {laid.bands.map((band, index) => (
          <div
            key={index}
            data-band={band.name}
            className="absolute rounded-card bg-paper-deep/60"
            style={{
              ...placedAt(band),
              width: band.width,
              height: band.height,
            }}
          >
            <p
              ref={(element) => void lanes.current.set(index, element)}
              className="absolute m-0 w-max max-w-32 text-meta font-semibold text-muted [overflow-wrap:anywhere]"
              style={placedAt({
                x: band.label.x - band.x,
                y: band.label.y - band.y,
              })}
            >
              {band.name}
            </p>
          </div>
        ))}
        {drawing === "words" ? null : <Lines graph={graph} laid={laid} />}
        {graph.edges.map((edge, index) =>
          edge.words === "" || drawing === "words" ? null : (
            <span
              key={`${edge.from} ${edge.to} ${index}`}
              ref={(element) => void words.current.set(index, element)}
              className="absolute w-max max-w-28 -translate-x-1/2 -translate-y-1/2 rounded-chip bg-paper px-1 text-center text-fact text-muted"
              style={placedAt(laid.edges[index]?.label ?? { x: 0, y: 0 })}
            >
              {edge.words}
            </span>
          ),
        )}
        {graph.nodes.map((node, index) => (
          <NodeShown
            key={index}
            graph={graph}
            name={name}
            node={node}
            at={laid.nodes[index] ?? { x: 0, y: 0 }}
            ended={ended}
            drawing={drawing}
            measure={(element) => void nodes.current.set(index, element)}
          />
        ))}
      </DrawingRoom>
    </section>
  );
}

export const DrawnGraph = drawn(Graph, ({ props }) => {
  const key = JSON.stringify([props.nodes, props.edges]);
  const graph = useMemo(() => graphOf(props.nodes, props.edges), [key]);
  if (graph.kind === "wrong")
    return (
      <Trouble
        words={`${props.name} could not draw: ${graph.reasons.join("; ")}`}
      />
    );
  return (
    <GraphShown
      name={props.name}
      head={
        <h3 className="m-0 text-pane-title font-semibold text-ink">
          {props.name}
        </h3>
      }
      graph={graph.value}
    />
  );
});
