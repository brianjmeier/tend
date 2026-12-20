import { Path } from "../../../../../../packages/kit/src/parts/path/path";
import type { GardenLine } from "../../../../../../packages/view/src/fill";
import { cx, Icon } from "../../../kit/icons";
import { FOCUS_RING } from "../../../kit/primitives";
import {
  ancestorsIn,
  NOT_HERE,
  Reading,
  stepInto,
  type Live,
} from "../../live";
import { drawn } from "../drawing";

const STEP = cx(
  "inline-flex min-w-0 cursor-pointer items-center gap-0.5 rounded-press border-0 bg-transparent px-1 text-left text-ui leading-7 text-muted hover:bg-hover hover:text-ink touch:min-h-11 [overflow-wrap:anywhere]",
  FOCUS_RING,
);

export function Steps({
  name,
  live,
  around,
}: {
  readonly name: string;
  readonly around: readonly GardenLine[];
  readonly live: Live;
}) {
  if (around.length === 0) return null;
  return (
    <nav aria-label={name} className="flex min-w-0 flex-wrap items-center">
      {around.map((line) => (
        <button
          key={line.id}
          type="button"
          className={STEP}
          onClick={() => void stepInto(live, line)}
        >
          {line.name}
          <Icon name="chevron_r" size={14} />
        </button>
      ))}
    </nav>
  );
}

export const DrawnPath = drawn(Path, ({ props }) => (
  <Reading find={ancestorsIn} missing={NOT_HERE}>
    {(around, live) => <Steps around={around} name={props.name} live={live} />}
  </Reading>
));
