import { useMemo, useState } from "react";

import {
  Chart,
  chartOf,
  type Charted,
} from "../../../../../../packages/kit/src/parts/chart/chart";
import { useScroll, useSizeOf } from "../../../transcript/scroll";
import { Card } from "../../card";
import { Trouble } from "../../could-not-draw";
import { useLive } from "../../live";
import { drawn } from "../drawing";

const UNMEASURED = 640;

const HIGH = 240;

const LEFT = 44;

const RIGHT = 8;

const TOP = 12;

const BOTTOM = 26;

const PLOT_HIGH = HIGH - TOP - BOTTOM;

const BOTTOM_LABEL_ROOM = 64;

const SERIES_LOOK = [
  "stroke-green fill-green",
  "stroke-board-accent fill-board-accent",
  "stroke-amber fill-amber",
  "stroke-home-mark fill-home-mark",
] as const;

const NAME = "m-0 text-pane-title font-semibold text-ink";

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export type Scale = {
  readonly low: number;
  readonly high: number;
  readonly ticks: readonly number[];
};

const stepFor = (span: number): number => {
  const rough = span / 4;
  const size = 10 ** Math.floor(Math.log10(rough));
  const scaled = rough / size;
  return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10) * size;
};

export const scaleOf = (values: readonly number[]): Scale => {
  const least = Math.min(0, ...values);
  const most = Math.max(0, ...values);
  const step = stepFor(most > least ? most - least : 1);
  const low = Math.floor(least / step) * step;
  const high = Math.max(Math.ceil(most / step) * step, low + step);
  const ticks = Array.from(
    { length: Math.round((high - low) / step) + 1 },
    (_, at) => Number((low + at * step).toPrecision(12)),
  );
  return { low, high, ticks };
};

const yOf = (scale: Scale, value: number): number =>
  TOP +
  PLOT_HIGH -
  ((value - scale.low) / (scale.high - scale.low)) * PLOT_HIGH;

type Shown = {
  readonly charted: Charted;
  readonly scale: Scale;
  readonly said: readonly (readonly string[])[];
};

type Plot = Shown & { readonly wide: number; readonly band: number };

const shownOf = (charted: Charted): Shown => ({
  charted,
  scale: scaleOf(charted.series.flatMap((series) => series.values)),
  said: charted.series.map((series) =>
    series.values.map(
      (value, at) =>
        `${charted.labels[at]} · ${series.name}: ${number.format(value)}`,
    ),
  ),
});

const plotOf = (shown: Shown, wide: number): Plot => ({
  ...shown,
  wide,
  band: (wide - LEFT - RIGHT) / shown.charted.labels.length,
});

const xOf = (plot: Plot, at: number): number => LEFT + plot.band * (at + 0.5);

function Axes({ plot }: { readonly plot: Plot }) {
  const { charted, scale } = plot;
  const every = Math.ceil(
    charted.labels.length /
      Math.max(
        2,
        Math.floor((plot.band * charted.labels.length) / BOTTOM_LABEL_ROOM),
      ),
  );
  return (
    <g fontSize={11} className="fill-muted">
      {scale.ticks.map((tick) => (
        <g key={tick}>
          <line
            x1={LEFT}
            x2={plot.wide - RIGHT}
            y1={yOf(scale, tick)}
            y2={yOf(scale, tick)}
            className={tick === 0 ? "stroke-line-strong" : "stroke-line"}
            strokeWidth={1}
          />
          <text
            x={LEFT - 6}
            y={yOf(scale, tick)}
            textAnchor="end"
            dominantBaseline="middle"
          >
            {number.format(tick)}
          </text>
        </g>
      ))}
      {charted.labels.map((label, at) =>
        at % every === 0 ? (
          <text key={at} x={xOf(plot, at)} y={HIGH - 8} textAnchor="middle">
            {label}
          </text>
        ) : null,
      )}
    </g>
  );
}

function Lines({ plot }: { readonly plot: Plot }) {
  const { charted, scale } = plot;
  return charted.series.map((series, which) => {
    const points = series.values.map((value, at) => ({
      x: xOf(plot, at),
      y: yOf(scale, value),
    }));
    return (
      <g
        key={series.name}
        data-series={series.name}
        className={SERIES_LOOK[which]}
      >
        <polyline
          points={points.map((point) => `${point.x},${point.y}`).join(" ")}
          fill="none"
          strokeWidth={2}
        />
        {points.map((point, at) => (
          <rect
            key={at}
            x={point.x - 3}
            y={point.y - 3}
            width={6}
            height={6}
            strokeWidth={0}
          >
            <title>{plot.said[which]![at]}</title>
          </rect>
        ))}
      </g>
    );
  });
}

function Bars({ plot }: { readonly plot: Plot }) {
  const { charted, scale } = plot;
  const wide = (plot.band * 0.8) / charted.series.length;
  const base = yOf(scale, Math.max(scale.low, Math.min(0, scale.high)));
  return charted.series.map((series, which) => (
    <g
      key={series.name}
      data-series={series.name}
      className={SERIES_LOOK[which]}
    >
      {series.values.map((value, at) => {
        const top = yOf(scale, value);
        return (
          <rect
            key={at}
            x={xOf(plot, at) - plot.band * 0.4 + which * wide}
            y={Math.min(top, base)}
            width={Math.max(wide - 1, 1)}
            height={Math.abs(base - top)}
            strokeWidth={0}
          >
            <title>{plot.said[which]![at]}</title>
          </rect>
        );
      })}
    </g>
  ));
}

function Key({ charted }: { readonly charted: Charted }) {
  if (charted.series.length < 2) return null;
  return (
    <ul
      aria-hidden="true"
      className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-meta text-muted"
    >
      {charted.series.map((series, which) => (
        <li key={series.name} className="flex items-center gap-1.5">
          <svg viewBox="0 0 10 10" className={`size-2.5 ${SERIES_LOOK[which]}`}>
            <rect width={10} height={10} strokeWidth={0} />
          </svg>
          {series.name}
        </li>
      ))}
    </ul>
  );
}

export const DrawnChart = drawn(Chart, ({ props }) => {
  const live = useLive();
  const [room, setRoom] = useState<HTMLDivElement | null>(null);
  const measured = useSizeOf(room, useScroll().size).width;
  const read = useMemo(() => {
    const charted = chartOf(props.columns, props.rows);
    return charted.kind === "read"
      ? { kind: "read" as const, shown: shownOf(charted.value) }
      : charted;
  }, [props.columns, props.rows]);
  if (read.kind === "wrong")
    return (
      <Trouble
        words={`${props.name} could not draw: ${read.reasons.join("; ")}`}
      />
    );
  const { charted } = read.shown;
  const plot = plotOf(read.shown, measured > 0 ? measured : UNMEASURED);
  return (
    <Card
      tendy={live.here}
      about={{ kind: "part", name: props.name }}
      name={props.name}
      proposals={[]}
      erases={null}
      as="section"
      look="flex w-full min-w-0 flex-col gap-1.5 rounded-card"
      marks={{ "data-chart": props.kind }}
    >
      <h3 className={NAME}>{props.name}</h3>
      <p className="m-0 text-meta text-muted">
        {props.up} by {charted.across}
      </p>
      <div ref={setRoom} className="w-full min-w-0">
        <svg
          width={plot.wide}
          height={HIGH}
          viewBox={`0 0 ${plot.wide} ${HIGH}`}
          role="img"
          aria-label={`${props.name}, ${props.up}: ${plot.said.flat().join("; ")}`}
          className="block max-w-full overflow-visible"
        >
          <Axes plot={plot} />
          {props.kind === "line" ? <Lines plot={plot} /> : <Bars plot={plot} />}
        </svg>
      </div>
      <Key charted={charted} />
    </Card>
  );
});
