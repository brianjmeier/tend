import { Meter } from "../../../../../../packages/kit/src/parts/meter/meter";
import { drawn } from "../drawing";

export function MeterBar({
  words,
  done,
  of,
}: {
  readonly words: string;
  readonly done: number;
  readonly of: number;
}) {
  const shown = Math.min(done, of);
  return (
    <div className="flex min-w-0 items-center gap-2 text-meta text-muted tabular-nums">
      <span
        role="progressbar"
        aria-label={words}
        aria-valuemin={0}
        aria-valuemax={of}
        aria-valuenow={shown}
        className="h-1 w-14 flex-none overflow-hidden rounded-full bg-line"
      >
        <span
          className="block h-full rounded-full bg-green"
          style={{ width: `${(shown / of) * 100}%` }}
        />
      </span>
      <span className="min-w-0">{words}</span>
    </div>
  );
}

export const DrawnMeter = drawn(Meter, ({ props }) => (
  <MeterBar words={props.words} done={props.done} of={props.of} />
));
