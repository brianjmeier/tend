import type { AskView } from "../../../../packages/view/src/index";
import { plainWordsOf } from "../../../../packages/view/src/plain";
import { cx, Icon } from "../kit/icons";
import { FOCUS_RING } from "../kit/primitives";
import { WAITS } from "../kit/waits";

const VERB = { answer: "Answer", open: "Open" } as const;

/** A phone's one line for what this Tendy asks: the question rises on its own sheet, never over the talk. */
export function AskLine({
  asks,
  answers,
  onOpen,
}: {
  readonly asks: readonly AskView[];
  readonly answers: (ask: AskView) => boolean;
  readonly onOpen: (ask: AskView) => void;
}) {
  const [first] = asks;
  if (first === undefined) return null;
  const among = asks.length > 1 ? `1 of ${asks.length}` : null;
  const verb = answers(first) ? VERB.answer : VERB.open;
  const title = plainWordsOf(first.title);
  return (
    <button
      type="button"
      data-ask-line=""
      aria-label={[`${verb}: ${title}`, among]
        .filter((one) => one !== null)
        .join(", ")}
      aria-haspopup="dialog"
      className={cx(
        "flex min-h-12 w-full min-w-0 cursor-pointer items-center gap-2.5 border-0 border-t border-line bg-surface px-4 py-1.5 text-left text-ui text-ink active:bg-hover",
        FOCUS_RING,
      )}
      onClick={() => onOpen(first)}
    >
      <span
        aria-hidden="true"
        className={cx("size-2.5 flex-none rounded-full", WAITS.dot)}
      />
      <span
        data-preview=""
        className="line-clamp-2 min-w-0 flex-1 font-medium wrap-anywhere"
      >
        {title}
      </span>
      {among === null ? null : (
        <span className="flex-none text-meta text-muted tabular-nums">
          {among}
        </span>
      )}
      <span className="flex flex-none text-muted">
        <Icon name="chevron_r" size={16} />
      </span>
    </button>
  );
}
