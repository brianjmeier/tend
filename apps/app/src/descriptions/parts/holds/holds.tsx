import { useId, useState } from "react";

import { Holds } from "../../../../../../packages/kit/src/parts/holds/holds";
import type {
  HeldView,
  HoldingView,
  ListenerLine,
} from "../../../../../../packages/view/src/index";
import { cx, Icon } from "../../../kit/icons";
import { FOCUS_RING } from "../../../kit/primitives";
import { RoleChip } from "../../../kit/role-chip";
import { holdsIn, Reading } from "../../live";
import { drawn } from "../drawing";

const NOT_HERE = { words: "The garden in view is not here." };

const PARTS = " · ";

const counted = (count: number, one: string): string =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

function Held({ held }: { readonly held: HeldView }) {
  if (held.kind === "only")
    return (
      <p className="m-0 text-meta text-muted [overflow-wrap:anywhere]">
        {held.words}
      </p>
    );
  return (
    <ul className="m-0 list-none p-0">
      {held.toolkits.map((toolkit) => (
        <li
          key={toolkit.key}
          className="flex min-w-0 flex-wrap items-baseline gap-x-2 py-0.5"
        >
          <span className="text-ui font-medium text-ink">{toolkit.name}</span>
          <span className="min-w-0 text-meta text-muted [overflow-wrap:anywhere]">
            {toolkit.why}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Listener({ line }: { readonly line: ListenerLine }) {
  return (
    <li className="py-0.5">
      <p className="m-0 text-ui text-ink [overflow-wrap:anywhere]">
        <span className="font-medium">{line.name}</span> {line.says}
      </p>
      {line.failed === null ? null : (
        <p
          className={cx(
            "m-0 text-meta [overflow-wrap:anywhere]",
            line.trouble ? "text-waits-text" : "text-muted",
          )}
        >
          {line.failed}
        </p>
      )}
    </li>
  );
}

function Holding({ holding }: { readonly holding: HoldingView }) {
  return (
    <li className="flex min-w-0 flex-col gap-1 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h4 className="m-0 min-w-0 text-row-title font-medium text-ink [overflow-wrap:anywhere]">
          {holding.name}
        </h4>
        <RoleChip role={holding.role} palette={holding.palette} />
      </div>
      <Held held={holding.held} />
      {holding.stopped === null ? null : (
        <p className="m-0 text-meta text-muted [overflow-wrap:anywhere]">
          {holding.stopped}
        </p>
      )}
      {holding.listeners.length === 0 ? null : (
        <ul className="m-0 list-none p-0">
          {holding.listeners.map((line) => (
            <Listener key={line.key} line={line} />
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
          <Holding key={holding.tendy} holding={holding} />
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
