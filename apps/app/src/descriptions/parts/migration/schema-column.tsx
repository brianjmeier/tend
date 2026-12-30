import type { ReactNode } from "react";

import type {
  DiagramEdge,
  DiagramModel,
  DiagramNode,
} from "../../../../../../packages/kit/src/parts/diagram/diagram";
import { cx } from "../../../kit/icons";
import { Linked } from "../../../transcript/markdown";
import { CHIP } from "../badge/chip";
import {
  CHANGE_BADGE,
  CHANGE_SURFACE,
  DiagramCard,
  EDGE_TONE,
  EntityFieldRow,
  PIN_LOOK,
} from "../diagram/diagram";

const LANE = 9;

const ARM = 10;

const GAP = 12;

const HEAD = 17;

type Boxed = Exclude<DiagramNode, { readonly kind: "tendy" }>;

type Rail = {
  readonly edge: DiagramEdge;
  readonly top: number;
  readonly bottom: number;
  readonly lane: number;
  readonly pointsUp: boolean;
};

type Lane = { readonly to: string; top: number; bottom: number; at: number };

export const railsOf = ({ nodes, edges }: DiagramModel) => {
  const rowOf = new Map(nodes.map((node, at) => [node.id, at]));
  const reached = edges.filter((edge) => edge.from !== edge.to);
  const buses = new Map<string, Lane>();
  for (const edge of reached) {
    const from = rowOf.get(edge.from)!;
    const to = rowOf.get(edge.to)!;
    const bus = buses.get(edge.to) ?? {
      to: edge.to,
      top: to,
      bottom: to,
      at: 0,
    };
    bus.top = Math.min(bus.top, from);
    bus.bottom = Math.max(bus.bottom, from);
    buses.set(edge.to, bus);
  }
  const placed: Lane[] = [];
  for (const bus of [...buses.values()].sort(
    (a, b) => a.bottom - a.top - (b.bottom - b.top),
  )) {
    const taken = placed
      .filter((one) => one.top <= bus.bottom && bus.top <= one.bottom)
      .map((one) => one.at);
    while (taken.includes(bus.at)) bus.at += 1;
    placed.push(bus);
  }
  const lanes = Math.max(0, ...placed.map((one) => one.at + 1));
  const rails = reached.map((edge): Rail => {
    const from = rowOf.get(edge.from)!;
    const to = rowOf.get(edge.to)!;
    return {
      edge,
      top: Math.min(from, to),
      bottom: Math.max(from, to),
      lane: lanes - 1 - buses.get(edge.to)!.at,
      pointsUp: to < from,
    };
  });
  return { rails, lanes };
};

const isDashed = ({ style, change }: DiagramEdge): boolean =>
  style === "dashed" || change === "removed";

function RailLine({ rail }: { readonly rail: Rail }) {
  const { edge, top, bottom, lane, pointsUp } = rail;
  return (
    <div
      aria-hidden="true"
      data-diagram-edge={`${edge.from}->${edge.to}`}
      className={cx(
        "pointer-events-none relative rounded-l-press border-y-[1.5px] border-l-[1.5px] border-r-0 border-current",
        isDashed(edge) && "border-dashed",
        EDGE_TONE[edge.change],
      )}
      style={{
        gridColumn: 1,
        gridRow: `${top + 1} / ${bottom + 1}`,
        marginLeft: lane * LANE,
        marginTop: HEAD,
        marginBottom: -(GAP + HEAD),
      }}
    >
      <span
        className={cx(
          "absolute -right-px size-0 border-y-4 border-r-0 border-l-[6px] border-solid border-y-transparent border-l-current",
          pointsUp ? "-top-[4.75px]" : "-bottom-[4.75px]",
        )}
      />
    </div>
  );
}

const pointsFrom = (
  { nodes, edges }: DiagramModel,
  id: string,
): readonly { readonly label: string; readonly to: string }[] => {
  const titles = new Map(
    nodes.flatMap((node) =>
      node.kind === "tendy" ? [] : [[node.id, node.title] as const],
    ),
  );
  return edges
    .filter((edge) => edge.from === id)
    .map((edge) => ({ label: edge.label, to: titles.get(edge.to) ?? edge.to }));
};

function StackedBox({
  name,
  node,
  model,
}: {
  readonly name: string;
  readonly node: Boxed;
  readonly model: DiagramModel;
}) {
  const change = CHANGE_BADGE[node.change];
  const fields = node.kind === "entity" ? node.fields : [];
  const points = pointsFrom(model, node.id);
  const named = new Set(fields.map((field) => field.name));
  const loose = points.filter((one) => !named.has(one.label));
  const pins = model.pins.filter(
    (pin) => pin.target === node.id || pin.target.startsWith(`${node.id}->`),
  );
  const marked = fields.some((field) => field.change !== "same");
  const kind = node.kind === "entity" ? node.state?.words : node.lines[0];
  return (
    <DiagramCard
      named={`${node.title} (${node.id}) in ${name}`}
      look={cx(
        "flex w-full min-w-0 flex-col rounded-card border",
        CHANGE_SURFACE[node.change],
      )}
      marks={
        node.kind === "entity"
          ? { "data-diagram-entity": node.id }
          : { "data-diagram-node": node.id }
      }
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5">
        <h4
          className={cx(
            "m-0 min-w-0 font-mono text-row-title font-semibold text-ink [overflow-wrap:anywhere]",
            node.change === "removed" && "line-through",
          )}
        >
          {node.title}
        </h4>
        <span className="flex items-center gap-1.5">
          {kind === undefined ? null : (
            <span className="text-meta text-muted">{kind}</span>
          )}
          {change === null ? null : (
            <span className={cx(CHIP, change.look)}>{change.words}</span>
          )}
        </span>
      </div>
      {fields.length + loose.length === 0 ? null : (
        <dl className="m-0 flex flex-col divide-y divide-line/60 border-t border-line py-1">
          {fields.map((field, at) => (
            <EntityFieldRow
              key={at}
              field={field}
              marked={marked}
              points={points
                .filter(
                  (one) => one.label === field.name && one.to !== field.type,
                )
                .map((one) => one.to)}
            />
          ))}
          {loose.map((one, at) => (
            <EntityFieldRow
              key={`loose-${at}`}
              field={{ name: one.label, type: "", key: "", change: "same" }}
              marked={marked}
              points={[one.to]}
            />
          ))}
        </dl>
      )}
      {pins.map((pin, at) => (
        <p
          key={at}
          data-diagram-pin={pin.mark}
          className="m-0 flex min-w-0 items-baseline gap-2 border-t border-line px-2.5 py-1.5 text-meta text-ink"
        >
          <span
            className={cx(
              "flex-none rounded-chip px-1.5 py-px font-mono text-fact font-semibold",
              PIN_LOOK[pin.tone],
            )}
          >
            {pin.mark}
          </span>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <Linked text={pin.note} />
          </span>
        </p>
      ))}
    </DiagramCard>
  );
}

export function SchemaColumn({
  name,
  model,
  beside,
}: {
  readonly name: string;
  readonly model: DiagramModel;
  readonly beside: ReactNode;
}) {
  const { rails, lanes } = railsOf(model);
  const gutter = lanes === 0 ? 0 : (lanes - 1) * LANE + ARM;
  return (
    <section
      data-diagram="erd"
      className="flex w-full min-w-0 flex-col gap-2.5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="m-0 text-pane-title font-semibold text-ink [overflow-wrap:anywhere]">
          {name}
        </h3>
        {beside}
      </div>
      <div
        data-schema-column=""
        className="grid min-w-0"
        style={{
          gridTemplateColumns: `${gutter}px minmax(0, 1fr)`,
          rowGap: GAP,
        }}
      >
        {rails.map((rail, at) => (
          <RailLine key={at} rail={rail} />
        ))}
        {model.nodes.map((node, at) =>
          node.kind === "tendy" ? null : (
            <div
              key={node.id}
              className="min-w-0"
              style={{ gridColumn: 2, gridRow: at + 1 }}
            >
              <StackedBox name={name} node={node} model={model} />
            </div>
          ),
        )}
      </div>
    </section>
  );
}
