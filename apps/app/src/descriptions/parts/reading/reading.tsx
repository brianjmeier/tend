import { Reading } from "../../../../../../packages/kit/src/parts/reading/reading";
import { drawn } from "../drawing";
import { Linked } from "../../../transcript/markdown";

const WIDE = 120;

const HIGH = 28;

const pointsOf = (trend: readonly number[]): string => {
  const most = Math.max(...trend, 1);
  return trend
    .map(
      (value, at) =>
        `${(at / (trend.length - 1)) * (WIDE - 4) + 2},${HIGH - 2 - (value / most) * (HIGH - 6)}`,
    )
    .join(" ");
};

export const DrawnReading = drawn(Reading, ({ props }) => (
  <div
    role="group"
    aria-label={props.name}
    className="flex min-w-0 flex-col gap-0.5 rounded-card border border-line bg-card px-4 py-3.5"
  >
    <p className="m-0 text-meta font-semibold text-muted">{props.name}</p>
    <p className="m-0 text-figure font-semibold tabular-nums text-ink">
      {props.value}
    </p>
    {props.trend.length > 1 ? (
      <svg
        viewBox={`0 0 ${WIDE} ${HIGH}`}
        preserveAspectRatio="none"
        aria-hidden="true"
        className="my-1 h-7 w-full fill-none stroke-green"
      >
        <polyline
          points={pointsOf(props.trend)}
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    ) : null}
    <p className="m-0 mt-auto text-meta text-muted">
      <Linked text={props.note} />
    </p>
  </div>
));
