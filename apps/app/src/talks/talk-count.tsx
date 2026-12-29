import { COUNT_VOICE } from "../kit/count-voice";
import { cx } from "../kit/icons";
import { WAITS } from "../kit/waits";

export function TalkCount({
  count,
  least,
  className = "",
}: {
  readonly count: number;
  readonly least: 0 | 1;
  readonly className?: string;
}) {
  if (count === 0) return null;
  if (count <= least)
    return (
      <span
        data-talk-count=""
        aria-hidden="true"
        className={cx("size-2.5 flex-none rounded-full", WAITS.dot, className)}
      />
    );
  return (
    <span
      data-talk-count=""
      className={cx(
        COUNT_VOICE.loud,
        "min-w-5 flex-none text-center",
        className,
      )}
    >
      {count}
    </span>
  );
}
