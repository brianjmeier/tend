import {
  memo,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";

import {
  Diagram,
  diagramOf,
  type DiagramEdge,
  type DiagramEntityNode,
  type DiagramGroup,
  type DiagramModel,
  type DiagramNode,
  type DiagramPin,
  type DiagramTendyNode,
  type DiagramWorkNode,
} from "../../../../../../packages/kit/src/parts/diagram/diagram";
import type {
  ChangeKind,
  DiagramKind,
  EdgeStyle,
  EntityField,
} from "../../../../../../packages/kit/src/parts/diagram/shared";
import { Edge } from "../../../../../../packages/kit/src/parts/edge/edge";
import { Entity } from "../../../../../../packages/kit/src/parts/entity/entity";
import { Group } from "../../../../../../packages/kit/src/parts/group/group";
import { Look } from "../../../../../../packages/kit/src/parts/look/look";
import { Node } from "../../../../../../packages/kit/src/parts/node/node";
import { Pin } from "../../../../../../packages/kit/src/parts/pin/pin";
import { TendyNode } from "../../../../../../packages/kit/src/parts/tendynode/tendynode";
import { cx } from "../../../kit/icons";
import { useScroll } from "../../../transcript/scroll";
import { Card } from "../../card";
import { Trouble } from "../../could-not-draw";
import { useLive } from "../../live";
import { BadgeChip } from "../badge/badge";
import { CHIP, TONE_LOOK } from "../badge/chip";
import { CAUTION_MARK, WAITS } from "../../../kit/waits";
import { drawn, useFrameLook, type FrameLook } from "../drawing";
import { useEndedNames, type EndedName } from "../graph/graph";
import { DrawingRoom, useDrawingRoom } from "../graph/room";
import {
  layDiagram,
  shapeDiagram,
  type LaidDiagram,
  type LaidGroup,
  type Point,
  type Size,
} from "../graph/layout";
import { grownOf, Grows } from "../plot/plot";
import { PressButton, type Acting } from "../../../kit/press-button";
import { Linked } from "../../../transcript/markdown";

const NONE: Size = { width: 0, height: 0 };

type Looks = ReadonlyMap<string, Acting>;

function LookPress({
  title,
  look,
}: {
  readonly title: string;
  readonly look: Acting | undefined;
}) {
  return look === undefined ? null : (
    <PressButton
      look="ghost"
      glyph="read"
      aria-label={`Look at ${title}`}
      tells={look}
    />
  );
}

type Measured = {
  readonly nodes: readonly Size[];
  readonly groups: readonly Size[];
  readonly edges: readonly Size[];
  readonly pinNotes: readonly Size[];
};

const sameSizes = (a: readonly Size[], b: readonly Size[]): boolean =>
  a.length === b.length &&
  a.every(
    (one, at) =>
      Math.abs(one.width - b[at]!.width) < 1 &&
      Math.abs(one.height - b[at]!.height) < 1,
  );

const sameMeasured = (a: Measured, b: Measured): boolean =>
  sameSizes(a.nodes, b.nodes) &&
  sameSizes(a.groups, b.groups) &&
  sameSizes(a.edges, b.edges) &&
  sameSizes(a.pinNotes, b.pinNotes);

export const CHANGE_BADGE: Readonly<
  Record<ChangeKind, { readonly words: string; readonly look: string } | null>
> = {
  same: null,
  added: { words: "New", look: TONE_LOOK.good },
  removed: { words: "Gone", look: TONE_LOOK.warn },
  changed: { words: "Changed", look: "bg-changed/10 text-changed" },
};

const PIN_LOOK: typeof TONE_LOOK = { ...TONE_LOOK, waits: WAITS.count };

const ROOM: FrameLook = {
  framed: "rounded-card border border-line bg-paper/50 p-1",
  flat: "",
};

export const CHANGE_SURFACE: Readonly<Record<ChangeKind, string>> = {
  same: "border-line-strong bg-paper",
  added: "border-line-strong bg-paper ring-1 ring-inset ring-green/30",
  removed: "border-line bg-paper-deep opacity-75",
  changed: "border-line-strong bg-paper ring-1 ring-inset ring-changed/35",
};

const GROUP_SURFACE: Readonly<Record<ChangeKind, string>> = {
  same: "border-line bg-paper-deep/55",
  added: "border-green/40 bg-paper-deep/65",
  removed: "border-line bg-paper-deep/40 opacity-75",
  changed: "border-changed/45 bg-paper-deep/65",
};

export const EDGE_TONE: Readonly<Record<ChangeKind, string>> = {
  same: "text-muted",
  added: "text-green",
  removed: "text-amber",
  changed: "text-changed",
};

const edgeLit = (focused: string | null, edge: DiagramEdge): boolean =>
  focused === null ||
  focused === edge.from ||
  focused === edge.to ||
  focused === `${edge.from}->${edge.to}`;

const EDGE_WIDTH: Readonly<Record<EdgeStyle, number>> = {
  solid: 1.5,
  dashed: 1.5,
  thick: 2.5,
  both: 1.5,
};

const roundedPathOf = (points: readonly Point[]): string => {
  if (points.length === 0) return "";
  if (points.length <= 2)
    return points
      .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`)
      .join(" ");
  const radius = 8;
  const parts: string[] = [`M ${points[0]!.x} ${points[0]!.y}`];
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1]!;
    const cur = points[i]!;
    const next = points[i + 1]!;
    const d1 = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    const d2 = Math.hypot(next.x - cur.x, next.y - cur.y);
    const r = Math.min(radius, d1 / 2, d2 / 2);
    if (r < 1) {
      parts.push(`L ${cur.x} ${cur.y}`);
    } else {
      const sx = cur.x - ((cur.x - prev.x) / d1) * r;
      const sy = cur.y - ((cur.y - prev.y) / d1) * r;
      const ex = cur.x + ((next.x - cur.x) / d2) * r;
      const ey = cur.y + ((next.y - cur.y) / d2) * r;
      parts.push(`L ${sx} ${sy} Q ${cur.x} ${cur.y} ${ex} ${ey}`);
    }
  }
  const last = points.at(-1)!;
  parts.push(`L ${last.x} ${last.y}`);
  return parts.join(" ");
};

const edgeLabelText = (edge: DiagramEdge): string => {
  if (edge.label === "" && edge.cardinality === "") return "";
  if (edge.label === "") return edge.cardinality;
  if (edge.cardinality === "") return edge.label;
  return `${edge.label} · ${edge.cardinality}`;
};

export function DiagramCard({
  named,
  look,
  marks,
  children,
}: {
  readonly named: string;
  readonly look: string;
  readonly marks: ComponentProps<typeof Card>["marks"];
  readonly children: ReactNode;
}) {
  const live = useLive();
  return (
    <Card
      tendy={live.here}
      about={{ kind: "part", name: named }}
      name={named}
      proposals={[]}
      erases={null}
      as="div"
      look={look}
      marks={marks}
    >
      {children}
    </Card>
  );
}

function WorkBox({
  name,
  node,
  look,
}: {
  readonly name: string;
  readonly node: DiagramWorkNode;
  readonly look: Acting | undefined;
}) {
  const change = CHANGE_BADGE[node.change];
  return (
    <DiagramCard
      named={`${node.title} (${node.id}) in ${name}`}
      look={cx(
        "flex w-max min-w-36 max-w-56 flex-col items-start gap-1 rounded-card border px-2.5 py-2",
        CHANGE_SURFACE[node.change],
      )}
      marks={{ "data-diagram-node": node.id }}
    >
      <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-1.5">
        <h4
          className={cx(
            "m-0 text-row-title font-semibold text-ink [overflow-wrap:anywhere]",
            node.change === "removed" && "line-through",
          )}
        >
          {node.title}
        </h4>
        {change === null ? null : (
          <span className={cx(CHIP, change.look)}>{change.words}</span>
        )}
      </div>
      <LookPress title={node.title} look={look} />
      {node.state === null ? null : (
        <span data-state="" data-tone={node.state.tone}>
          <BadgeChip words={node.state.words} tone={node.state.tone} />
        </span>
      )}
      {node.lines.length === 0 ? null : (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {node.lines.map((line, idx) => (
            <li
              key={idx}
              className="m-0 text-meta text-muted [overflow-wrap:anywhere]"
            >
              <Linked text={line} />
            </li>
          ))}
        </ul>
      )}
    </DiagramCard>
  );
}

export const CHANGE_MARK: Readonly<
  Record<
    ChangeKind,
    {
      readonly mark: string;
      readonly says: string;
      readonly look: string;
      readonly ink: string;
    }
  >
> = {
  same: { mark: "", says: "", look: "", ink: "text-ink" },
  added: { mark: "+", says: "New", look: "bg-green-wash", ink: "text-green" },
  removed: {
    mark: "−",
    says: "Gone",
    look: "bg-amber-wash",
    ink: "text-amber",
  },
  changed: {
    mark: "~",
    says: "Changed",
    look: "bg-changed/10",
    ink: "text-changed",
  },
};

export function ChangeMark({ change }: { readonly change: ChangeKind }) {
  const { mark, says } = CHANGE_MARK[change];
  return (
    <>
      <span aria-hidden="true">{mark}</span>
      {says === "" ? null : <span className="sr-only">{says}: </span>}
    </>
  );
}

export function DrawingHead({
  name,
  beside,
}: {
  readonly name: string;
  readonly beside: ReactNode;
}) {
  return (
    <div
      data-spans=""
      className="flex flex-wrap items-baseline justify-between gap-2"
    >
      <h3 className="m-0 text-pane-title font-semibold text-ink [overflow-wrap:anywhere]">
        {name}
      </h3>
      {beside}
    </div>
  );
}

export function PinNote({ pin }: { readonly pin: DiagramPin }) {
  return (
    <>
      <span
        className={cx(
          "inline-flex shrink-0 rounded-chip px-1.5 py-px font-mono text-fact font-semibold",
          PIN_LOOK[pin.tone],
        )}
      >
        {pin.mark}
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <Linked text={pin.note} />
      </span>
    </>
  );
}

export function EntityFieldRow({
  field,
  marked,
  points,
}: {
  readonly field: EntityField;
  readonly marked: boolean;
  readonly points: readonly string[];
}) {
  const { look, ink } = CHANGE_MARK[field.change];
  const gone = field.change === "removed" && "line-through";
  return (
    <div
      data-field-change={field.change}
      className={cx(
        "flex min-w-0 items-baseline justify-between gap-2 px-2.5 py-0.5 font-mono text-fact",
        look,
        ink,
      )}
    >
      <dt className="flex min-w-0 items-baseline font-medium">
        {marked ? (
          <span className="w-3.5 flex-none font-semibold">
            <ChangeMark change={field.change} />
          </span>
        ) : null}
        <span className="min-w-0 [overflow-wrap:anywhere]">
          <span className={cx(gone)}>{field.name}</span>
          {field.key === "" ? null : (
            <span className="ml-1.5 rounded-chip bg-paper-deep px-1 py-px text-[10px] font-semibold text-muted">
              {field.key}
            </span>
          )}
        </span>
      </dt>
      {field.type === "" && points.length === 0 ? null : (
        <dd
          className={cx(
            "m-0 text-right [overflow-wrap:anywhere]",
            field.change === "same" && "text-muted",
            gone,
          )}
        >
          {field.type}
          {points.map((to, at) => (
            <span key={`${to}-${at}`} className="block">{`→ ${to}`}</span>
          ))}
        </dd>
      )}
    </div>
  );
}

function EntityBox({
  name,
  node,
  look,
}: {
  readonly name: string;
  readonly node: DiagramEntityNode;
  readonly look: Acting | undefined;
}) {
  const change = CHANGE_BADGE[node.change];
  return (
    <DiagramCard
      named={`${node.title} (${node.id}) in ${name}`}
      look={cx(
        "flex w-max min-w-44 max-w-64 flex-col rounded-card border",
        CHANGE_SURFACE[node.change],
      )}
      marks={{ "data-diagram-entity": node.id }}
    >
      <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-1.5 border-b border-line px-2.5 py-1.5">
        <h4
          className={cx(
            "m-0 font-mono text-row-title font-semibold text-ink [overflow-wrap:anywhere]",
            node.change === "removed" && "line-through",
          )}
        >
          {node.title}
        </h4>
        <div className="flex items-center gap-1">
          {node.state === null ? null : (
            <BadgeChip words={node.state.words} tone={node.state.tone} />
          )}
          {change === null ? null : (
            <span className={cx(CHIP, change.look)}>{change.words}</span>
          )}
        </div>
      </div>
      <dl className="m-0 flex flex-col divide-y divide-line/60 py-1">
        {node.fields.map((field, idx) => (
          <EntityFieldRow
            key={idx}
            field={field}
            marked={node.fields.some((one) => one.change !== "same")}
            points={[]}
          />
        ))}
      </dl>
      {look === undefined ? null : (
        <div className="border-t border-line px-2.5 py-1.5">
          <LookPress title={node.title} look={look} />
        </div>
      )}
    </DiagramCard>
  );
}

function TendyBox({
  node,
  ended,
}: {
  readonly node: DiagramTendyNode;
  readonly ended: EndedName;
}) {
  const live = useLive();
  const grown = grownOf(live, node.id);
  return (
    <div className="w-56" data-diagram-tendy={node.id}>
      {grown !== null ? (
        <>
          <Grows
            grown={grown}
            live={live}
            ties={null}
            as="card"
            column={null}
          />
          {node.line === "" ? null : (
            <p className="m-0 px-1 pt-1.5 text-meta font-medium text-ink [overflow-wrap:anywhere]">
              {node.line}
            </p>
          )}
        </>
      ) : (
        <div className="flex flex-col items-start gap-1 rounded-card border border-line bg-paper-deep px-2.5 py-2">
          <h4 className="m-0 text-row-title font-semibold text-muted [overflow-wrap:anywhere]">
            {ended(node.id)}
          </h4>
          <BadgeChip words="ended" tone="plain" />
        </div>
      )}
    </div>
  );
}

function GroupBox({
  name,
  group,
  box,
  measureLabel,
}: {
  readonly name: string;
  readonly group: DiagramGroup;
  readonly box: LaidGroup;
  readonly measureLabel: (el: HTMLDivElement | null) => void;
}) {
  const change = CHANGE_BADGE[group.change];
  return (
    <div
      data-diagram-group={group.id}
      className={cx(
        "absolute rounded-card border",
        GROUP_SURFACE[group.change],
      )}
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
    >
      <div
        ref={measureLabel}
        className="absolute flex w-max max-w-52 items-center gap-1.5"
        style={{ left: box.label.x - box.x, top: box.label.y - box.y }}
      >
        <DiagramCard
          named={`${group.title} (${group.id}) in ${name}`}
          look="flex items-center gap-1.5 rounded-press px-1 py-0.5"
          marks={{}}
        >
          <span className="text-group text-muted [overflow-wrap:anywhere]">
            {group.title}
          </span>
          {change === null ? null : (
            <span className={cx(CHIP, change.look)}>{change.words}</span>
          )}
        </DiagramCard>
      </div>
    </div>
  );
}

function EdgeLines({
  model,
  laid,
  focused,
}: {
  readonly model: DiagramModel;
  readonly laid: LaidDiagram;
  readonly focused: string | null;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const arrowEnd = `diag-arrow-${uid}`;
  const arrowStart = `diag-arrow-start-${uid}`;
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute left-0 top-0 overflow-visible"
      width={laid.width}
      height={laid.height}
    >
      <defs>
        <marker
          id={arrowEnd}
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
        </marker>
        <marker
          id={arrowStart}
          viewBox="0 0 10 10"
          refX="1"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M 10 0 L 0 5 L 10 10 z" fill="currentColor" />
        </marker>
      </defs>
      {model.edges.map((edge, index) => {
        const routed = laid.edges[index];
        if (routed === undefined || routed.points.length < 2) return null;
        const lit = edgeLit(focused, edge);
        const dashed = edge.style === "dashed" || edge.change === "removed";
        return (
          <path
            key={`${edge.from}-${edge.to}-${index}`}
            data-diagram-edge={`${edge.from}->${edge.to}`}
            d={roundedPathOf(routed.points)}
            fill="none"
            stroke="currentColor"
            strokeWidth={EDGE_WIDTH[edge.style]}
            strokeDasharray={dashed ? "5 4" : undefined}
            strokeLinejoin="round"
            markerEnd={`url(#${arrowEnd})`}
            markerStart={
              edge.style === "both" ? `url(#${arrowStart})` : undefined
            }
            className={cx(
              EDGE_TONE[edge.change],
              "transition-opacity",
              !lit && "opacity-20",
            )}
          />
        );
      })}
      {laid.pins.map((pin, index) => {
        if (pin.callout === null) return null;
        const [a, b] = pin.callout.leader;
        return (
          <line
            key={`pin-leader-${index}`}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke="currentColor"
            strokeWidth="1"
            className="text-line-strong"
          />
        );
      })}
    </svg>
  );
}

function PinCallout({
  name,
  pin,
  box,
  onHover,
}: {
  readonly name: string;
  readonly pin: DiagramPin;
  readonly box: Point;
  readonly onHover: (id: string | null) => void;
}) {
  return (
    <div
      data-diagram-pin={pin.mark}
      onMouseEnter={() => onHover(pin.target)}
      onMouseLeave={() => onHover(null)}
      className="absolute"
      style={{ left: box.x, top: box.y }}
    >
      <DiagramCard
        named={`Annotation ${pin.mark} on ${pin.target} in ${name}`}
        look="flex max-w-52 items-start gap-1.5 rounded-card border border-line bg-card px-2 py-1.5 shadow-card"
        marks={{}}
      >
        <span
          className={cx(
            "inline-flex shrink-0 items-center justify-center rounded-chip px-1.5 py-px font-mono text-fact font-semibold",
            PIN_LOOK[pin.tone],
          )}
        >
          {pin.mark}
        </span>
        <p className="m-0 text-meta text-ink [overflow-wrap:anywhere]">
          <Linked text={pin.note} />
        </p>
      </DiagramCard>
    </div>
  );
}

function NodeBody({
  name,
  node,
  ended,
  look,
}: {
  readonly name: string;
  readonly node: DiagramNode;
  readonly ended: EndedName;
  readonly look: Acting | undefined;
}) {
  if (node.kind === "node")
    return <WorkBox name={name} node={node} look={look} />;
  if (node.kind === "entity")
    return <EntityBox name={name} node={node} look={look} />;
  return <TendyBox node={node} ended={ended} />;
}

const NodeCard = memo(function NodeCard({
  name,
  node,
  ended,
  look,
  dimmed,
  onHover,
}: {
  readonly name: string;
  readonly node: DiagramNode;
  readonly ended: EndedName;
  readonly look: Acting | undefined;
  readonly dimmed: boolean;
  readonly onHover: (id: string | null) => void;
}) {
  return (
    <div
      onMouseEnter={() => onHover(node.id)}
      onMouseLeave={() => onHover(null)}
      className={cx("transition-opacity", dimmed && "opacity-35")}
    >
      <NodeBody name={name} node={node} ended={ended} look={look} />
    </div>
  );
});

const measuredOr = (size: Size | undefined, fallback: Size): Size =>
  size !== undefined && size.width > 0 && size.height > 0 ? size : fallback;

export function DiagramCanvas({
  name,
  kind,
  model,
  looks,
  beside,
}: {
  readonly name: string;
  readonly kind: DiagramKind;
  readonly model: DiagramModel;
  readonly looks: Looks;
  readonly beside: ReactNode;
}) {
  const ended = useEndedNames(useLive(), model.nodes);
  const scroll = useScroll();
  const room = useDrawingRoom();
  const nodeRefs = useRef(new Map<number, HTMLDivElement | null>());
  const groupLabelRefs = useRef(new Map<number, HTMLDivElement | null>());
  const edgeLabelRefs = useRef(new Map<number, HTMLSpanElement | null>());
  const pinNoteRefs = useRef(new Map<number, HTMLDivElement | null>());
  const [measured, setMeasured] = useState<Measured>({
    nodes: [],
    groups: [],
    edges: [],
    pinNotes: [],
  });
  const [focused, setFocused] = useState<string | null>(null);

  useLayoutEffect(() => {
    const sizeOf = (el: HTMLElement | null | undefined): Size =>
      el === null || el === undefined ? NONE : scroll.place(el);
    const read = (): void => {
      const next: Measured = {
        nodes: model.nodes.map((_, i) => sizeOf(nodeRefs.current.get(i))),
        groups: model.groups.map((_, i) =>
          sizeOf(groupLabelRefs.current.get(i)),
        ),
        edges: model.edges.map((_, i) => sizeOf(edgeLabelRefs.current.get(i))),
        pinNotes: model.pins.map((_, i) => sizeOf(pinNoteRefs.current.get(i))),
      };
      setMeasured((was) => (sameMeasured(was, next) ? was : next));
    };
    read();
    const elements = [
      ...nodeRefs.current.values(),
      ...groupLabelRefs.current.values(),
      ...edgeLabelRefs.current.values(),
      ...pinNoteRefs.current.values(),
    ].filter((el): el is HTMLElement => el !== null && el !== undefined);
    const stops = elements.map((el) => scroll.resized(el, read));
    return () => stops.forEach((stop) => stop());
  }, [model, scroll]);

  const shaped = useMemo(
    () =>
      shapeDiagram({
        kind,
        nodes: model.nodes.map((node, i) => ({
          id: node.id,
          group: node.group,
          ...measuredOr(measured.nodes[i], { width: 164, height: 64 }),
        })),
        groups: model.groups.map((group, i) => ({
          id: group.id,
          title: group.title,
          parent: group.parent,
          depth: group.depth,
          label: measuredOr(measured.groups[i], {
            width: Math.max(72, group.title.length * 8),
            height: 20,
          }),
        })),
        edges: model.edges.map((edge, i) => {
          const text = edgeLabelText(edge);
          return {
            from: edge.from,
            to: edge.to,
            label:
              text === ""
                ? NONE
                : measuredOr(measured.edges[i], {
                    width: Math.max(48, text.length * 7 + 12),
                    height: 20,
                  }),
          };
        }),
        pins: model.pins.map((pin, i) => ({
          target: pin.target,
          note: measuredOr(measured.pinNotes[i], { width: 196, height: 48 }),
        })),
      }),
    [kind, model, measured],
  );

  const laid = useMemo(
    () => layDiagram(shaped, room.size.width),
    [shaped, room.size.width],
  );

  const connectedTo = useMemo(() => {
    if (focused === null) return null;
    const set = new Set<string>([focused]);
    model.edges.forEach((edge) => {
      if (edgeLit(focused, edge)) {
        set.add(edge.from);
        set.add(edge.to);
      }
    });
    return set;
  }, [focused, model.edges]);

  const footerPins = laid.pins
    .map((placed, index) => ({ placed, pin: model.pins[index]! }))
    .filter(({ placed }) => placed.callout === null);

  return (
    <section
      data-diagram={kind}
      data-wide={room.kind === "page" ? undefined : ""}
      className="flex w-full min-w-0 flex-col gap-2.5"
    >
      <DrawingHead name={name} beside={beside} />
      <DrawingRoom
        name={name}
        look={useFrameLook(ROOM)}
        room={room}
        marks={{ "data-diagram-room": "", "data-direction": laid.direction }}
        drawing={laid}
        scale={laid.scale}
      >
        {model.groups.map((group, index) => {
          const placed = laid.groups[index];
          if (placed === undefined) return null;
          return (
            <GroupBox
              key={group.id}
              name={name}
              group={group}
              box={placed}
              measureLabel={(el) => void groupLabelRefs.current.set(index, el)}
            />
          );
        })}
        <EdgeLines model={model} laid={laid} focused={focused} />
        {model.edges.map((edge, index) => {
          const text = edgeLabelText(edge);
          const labelBox = laid.edges[index]?.label;
          if (text === "" || labelBox === null || labelBox === undefined)
            return null;
          const lit = edgeLit(focused, edge);
          return (
            <span
              key={`label-${edge.from}-${edge.to}-${index}`}
              ref={(el) => void edgeLabelRefs.current.set(index, el)}
              onMouseEnter={() => setFocused(`${edge.from}->${edge.to}`)}
              onMouseLeave={() => setFocused(null)}
              className={cx(
                "absolute w-max max-w-36 rounded-chip border border-line/70 bg-paper px-1.5 py-px text-center text-fact text-muted transition-opacity",
                !lit && "opacity-25",
              )}
              style={{ left: labelBox.x, top: labelBox.y }}
            >
              {text}
            </span>
          );
        })}
        {model.nodes.map((node, index) => {
          const box = laid.nodes[index];
          if (box === undefined) return null;
          const dimmed = connectedTo !== null && !connectedTo.has(node.id);
          return (
            <div
              key={node.id}
              ref={(el) => void nodeRefs.current.set(index, el)}
              className="absolute"
              style={{ left: box.x, top: box.y }}
            >
              <NodeCard
                name={name}
                node={node}
                ended={ended}
                look={looks.get(node.id)}
                dimmed={dimmed}
                onHover={setFocused}
              />
            </div>
          );
        })}
        {model.pins.map((pin, index) => {
          const placed = laid.pins[index];
          if (placed === undefined) return null;
          if (placed.callout !== null) {
            return (
              <div
                key={`pin-${index}`}
                ref={(el) => void pinNoteRefs.current.set(index, el)}
              >
                <PinCallout
                  name={name}
                  pin={pin}
                  box={placed.callout.box}
                  onHover={setFocused}
                />
              </div>
            );
          }
          return (
            <span
              key={`pin-badge-${index}`}
              data-diagram-pin-badge={pin.mark}
              onMouseEnter={() => setFocused(pin.target)}
              onMouseLeave={() => setFocused(null)}
              className={cx(
                "absolute -translate-x-1/2 -translate-y-1/2 rounded-chip px-1.5 py-px font-mono text-fact font-semibold ring-2 ring-paper",
                PIN_LOOK[pin.tone],
              )}
              style={{ left: placed.anchor.x, top: placed.anchor.y }}
            >
              {pin.mark}
            </span>
          );
        })}
      </DrawingRoom>
      {footerPins.length === 0 ? null : (
        <ol
          data-diagram-pins=""
          className="m-0 flex list-none flex-col gap-1.5 p-0"
        >
          {footerPins.map(({ pin }, index) => (
            <li
              key={index}
              onMouseEnter={() => setFocused(pin.target)}
              onMouseLeave={() => setFocused(null)}
              className="flex min-w-0 items-baseline gap-2 rounded-press border border-line bg-paper px-2.5 py-1.5 text-meta text-ink"
            >
              <PinNote pin={pin} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const TREE_BOX: Record<ChangeKind, string> = {
  same: "border-line-strong bg-paper",
  added: "border-green bg-green-wash",
  changed: "border-changed bg-changed/10",
  removed: "border-line-strong bg-paper-deep",
};

const treeOf = ({ nodes, edges, pins, looks, groups }: DiagramModel) => {
  if (
    nodes.length < 3 ||
    nodes.length > 6 ||
    edges.length !== nodes.length - 1 ||
    looks.length ||
    groups.length
  )
    return null;
  const boxes = new Map<string, DiagramWorkNode>();
  for (const node of nodes) {
    if (node.kind !== "node" || node.lines.length || node.state !== null)
      return null;
    boxes.set(node.id, node);
  }
  if (
    !nodes.some((node) => node.kind === "node" && node.change !== "same") ||
    edges.some(
      (edge) =>
        edge.change !== "same" ||
        edge.style !== "solid" ||
        edge.cardinality !== "" ||
        !edge.label,
    ) ||
    pins.some(
      (pin) =>
        pin.tone !== "warn" ||
        pin.mark !== "!" ||
        !boxes.has(pin.target) ||
        /https?:/i.test(pin.note),
    )
  )
    return null;
  const [root, ...others] = [...boxes.values()].filter(
    (node) => !edges.some((edge) => edge.to === node.id),
  );
  if (!root || others.length) return null;
  const reached = new Set([root.id]);
  for (const id of reached)
    for (const edge of edges) if (edge.from === id) reached.add(edge.to);
  if (reached.size !== boxes.size) return null;
  const title = (id: string) => boxes.get(id)!.title;
  const words = [
    ...edges.map(
      (edge) => `${title(edge.from)} ${edge.label} ${title(edge.to)}.`,
    ),
    ...[...boxes.values()].flatMap(({ title, change }) =>
      change === "same" ? [] : [`${CHANGE_BADGE[change]!.words}: ${title}.`],
    ),
    ...pins.map(
      (pin) =>
        `Risk at ${title(pin.target)}: ${pin.note}${/[.!?]$/.test(pin.note) ? "" : "."}`,
    ),
  ].join(" ");
  return { root, boxes, edges, pins, words };
};

function DiagramTree({
  name,
  tree,
}: {
  readonly name: string;
  readonly tree: NonNullable<ReturnType<typeof treeOf>>;
}) {
  const { root, boxes, edges, pins, words } = tree;
  const branch = (node: DiagramWorkNode): ReactNode => {
    const next = edges.filter((edge) => edge.from === node.id);
    const badge = CHANGE_BADGE[node.change];
    return (
      <>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <span
            className={cx(
              "inline-flex min-w-0 items-center gap-2 rounded-press border px-2.5 py-1",
              TREE_BOX[node.change],
            )}
          >
            <span
              className={cx(
                "min-w-0 text-row-title font-semibold text-ink",
                node.change === "removed" && "line-through",
              )}
            >
              {node.title}
            </span>
            {badge && (
              <span
                className={cx(
                  "text-meta font-semibold",
                  node.change === "removed"
                    ? "text-ink"
                    : EDGE_TONE[node.change],
                )}
              >
                {badge.words}
              </span>
            )}
          </span>
          {pins
            .filter((pin) => pin.target === node.id)
            .map((pin, i) => (
              <span
                key={i}
                className="inline-flex min-w-0 items-center gap-1.5 text-meta font-medium text-amber"
              >
                <span className={cx("size-1.5 flex-none", CAUTION_MARK)} />
                {pin.note}
              </span>
            ))}
        </div>
        {next.map(({ to, label }, i) => {
          const child = boxes.get(to)!;
          if (next.length === 1)
            return (
              <div key={to}>
                <div className="flex items-center gap-2 pl-4 text-meta text-muted">
                  <svg
                    width="10"
                    height="24"
                    viewBox="0 0 10 24"
                    className={cx(
                      "flex-none",
                      child.change === "added" && "text-green",
                    )}
                  >
                    <path
                      d="M5 0V20M1 15.5L5 21L9 15.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  </svg>
                  {label}
                </div>
                {branch(child)}
              </div>
            );
          return (
            <div key={to} className="relative pl-11">
              <span className="relative block min-h-6 pt-1 text-meta text-muted before:absolute before:inset-y-0 before:-left-6 before:w-[1.5px] before:bg-muted">
                {label}
              </span>
              <div className="relative">
                <svg
                  width="24"
                  height="22"
                  viewBox="0 0 24 22"
                  className="absolute top-0 -left-7 text-muted"
                >
                  <path
                    d="M5 0V10Q5 16 11 16H21M16.5 12L22 16L16.5 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </svg>
                {branch(child)}
              </div>
              {i < next.length - 1 && (
                <span className="absolute inset-y-0 left-5 w-[1.5px] bg-muted" />
              )}
            </div>
          );
        })}
      </>
    );
  };
  return (
    <section
      data-diagram="flow"
      className="flex w-full min-w-0 flex-col gap-2.5 [overflow-wrap:anywhere]"
    >
      <h3 className="m-0 text-pane-title font-semibold text-ink">{name}</h3>
      <div role="img" aria-label={words}>
        {branch(root)}
      </div>
    </section>
  );
}

export const DrawnDiagram = drawn(Diagram, ({ props, kept }) => {
  const key = JSON.stringify([props.kind, props.children]);
  const parsed = useMemo(() => diagramOf(props.children), [key]);
  if (parsed.kind === "wrong")
    return (
      <Trouble
        words={`${props.name} could not draw: ${parsed.reasons.join("; ")}`}
      />
    );
  const tree = props.kind === "flow" ? treeOf(parsed.value) : null;
  if (tree !== null) return <DiagramTree name={props.name} tree={tree} />;
  const looks: Looks = new Map(
    kept(props.children, Look).map((one) => [
      one.props.target,
      one.press("does"),
    ]),
  );
  return (
    <DiagramCanvas
      name={props.name}
      kind={props.kind}
      model={parsed.value}
      looks={looks}
      beside={null}
    />
  );
});

export const DrawnNode = drawn(Node, () => null);
export const DrawnEntity = drawn(Entity, () => null);
export const DrawnTendyNode = drawn(TendyNode, () => null);
export const DrawnGroup = drawn(Group, () => null);
export const DrawnEdge = drawn(Edge, () => null);
export const DrawnPin = drawn(Pin, () => null);
export const DrawnLook = drawn(Look, () => null);
