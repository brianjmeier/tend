import { useId, useState } from "react";

import { Holds } from "../../../../../../packages/kit/src/parts/holds/holds";
import type { HoldingView } from "../../../../../../packages/view/src/index";
import { cx, Icon } from "../../../kit/icons";
import { FOCUS_RING } from "../../../kit/primitives";
import { RoleChip } from "../../../kit/role-chip";
import { NOT_HERE, holdsIn, Reading } from "../../live";
import { drawn } from "../drawing";

const PARTS = " · ";

const counted = (count: number, one: string): string =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

export function Holding({
  holding,
  layout,
}: {
  readonly layout: "region" | "card";
  readonly holding: HoldingView;
}) {
  const region = layout === "region";
  const { held } = holding;
  const note = cx(
    "m-0 text-meta text-muted",
    !region && "[overflow-wrap:anywhere]",
  );
  const trouble = region ? "text-amber" : "text-waits-text";
  return (
    <li
      className={cx(
        "flex min-w-0 flex-col gap-1 py-2",
        region && "border-t border-line",
      )}
    >
      <div
        className={cx(
          "flex min-w-0 items-center gap-2",
          region ? "h-6" : "flex-wrap",
        )}
      >
        <h4 className="m-0 min-w-0 text-row-title font-medium text-ink [overflow-wrap:anywhere]">
          {holding.name}
        </h4>
        <RoleChip role={holding.role} palette={holding.palette} />
      </div>
      {held.kind === "only" ? (
        <p className={note}>{held.words}</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {held.toolkits.map((toolkit) => (
            <li
              key={toolkit.key}
              className="flex min-w-0 flex-wrap items-baseline gap-x-2 py-0.5"
            >
              <span className="text-ui font-medium text-ink">
                {toolkit.name}
              </span>
              <span className="min-w-0 text-meta text-muted [overflow-wrap:anywhere]">
                {toolkit.why}
              </span>
            </li>
          ))}
        </ul>
      )}
      {holding.stopped === null ? null : (
        <p className={note}>{holding.stopped}</p>
      )}
      {holding.listeners.length === 0 ? null : (
        <ul className="m-0 list-none p-0">
          {holding.listeners.map((line) => (
            <li key={line.key} className="py-0.5">
              <p
                data-listener={region ? "" : undefined}
                className="m-0 text-ui text-ink [overflow-wrap:anywhere]"
              >
                <span className="font-medium">{line.name}</span> {line.says}
              </p>
              {line.failed === null ? null : (
                <p
                  data-failed={
                    region ? (line.trouble ? "trouble" : "past") : undefined
                  }
                  className={cx(
                    "m-0 text-meta [overflow-wrap:anywhere]",
                    line.trouble ? trouble : "text-muted",
                  )}
                >
                  {line.failed}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

const worthSaying = (holding: HoldingView): boolean =>
  holding.held.kind === "each" || holding.listeners.length > 0;

const whoWords = (tendies: readonly HoldingView[]): string =>
  tendies.length <= 2
    ? tendies.map((one) => one.name).join(", ")
    : `${tendies.length} Tendies`;

function Fold({
  tendies,
  open,
  controls,
  onToggle,
}: {
  readonly tendies: readonly HoldingView[];
  readonly open: boolean;
  readonly controls: string;
  readonly onToggle: () => void;
}) {
  const listeners = tendies.flatMap((one) => one.listeners);
  const failed = listeners.filter((line) => line.trouble).length;
  const said = [
    whoWords(tendies),
    ...(listeners.length === 0 ? [] : [counted(listeners.length, "listener")]),
  ].join(PARTS);
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      className={cx(
        "flex min-h-8 hover:text-ink touch:min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-end gap-1.5 rounded-press border-0 bg-transparent p-0 text-right text-meta text-muted",
        FOCUS_RING,
      )}
    >
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {said}
        {failed === 0 ? null : (
          <span data-holds-failed="" className="font-medium text-waits-text">
            {PARTS}
            {failed} failed
          </span>
        )}
      </span>
      <Icon name={open ? "chevron_u" : "chevron_d"} size={16} />
    </button>
  );
}

function Shown({
  name,
  tendies,
}: {
  readonly name: string;
  readonly tendies: readonly HoldingView[];
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  if (tendies.length === 0) return null;
  return (
    <section
      aria-labelledby={`${id}-name`}
      className="flex min-w-0 flex-col gap-1 self-stretch rounded-card border border-line bg-card px-4 py-1.5"
    >
      <div className="flex min-w-0 items-center gap-3">
        <h3
          id={`${id}-name`}
          className="m-0 text-row-title font-semibold text-ink"
        >
          {name}
        </h3>
        <Fold
          tendies={tendies}
          open={open}
          controls={`${id}-held`}
          onToggle={() => setOpen(!open)}
        />
      </div>
      <ul
        id={`${id}-held`}
        data-holds-list=""
        hidden={!open}
        className="m-0 list-none divide-y divide-line border-t border-line p-0"
      >
        {tendies.map((holding) => (
          <Holding layout="card" key={holding.tendy} holding={holding} />
        ))}
      </ul>
    </section>
  );
}

export const DrawnHolds = drawn(Holds, ({ props }) => (
  <Reading find={holdsIn} missing={NOT_HERE}>
    {(holds) => (
      <Shown name={props.name} tendies={holds.tendies.filter(worthSaying)} />
    )}
  </Reading>
));
