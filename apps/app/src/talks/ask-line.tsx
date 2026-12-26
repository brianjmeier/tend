import type { AskView } from "../../../../packages/view/src/index";
import { cx } from "../kit/icons";
import { FOCUS_RING, labelledPress } from "../kit/primitives";
import { TalkCount } from "./talk-count";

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
  return (
    <button
      type="button"
      data-ask-line=""
      className={cx(
        "flex min-h-12 w-full min-w-0 cursor-pointer items-center gap-2.5 border-0 border-t border-line bg-surface px-4 py-1.5 text-left text-ui text-ink active:bg-hover",
        FOCUS_RING,
      )}
      onClick={() => onOpen(first)}
    >
      <TalkCount count={asks.length} least={1} />
      <span
        data-preview=""
        className="line-clamp-2 min-w-0 flex-1 font-medium wrap-anywhere"
      >
        {first.title}
      </span>
      <span
        className={cx(
          labelledPress("quiet"),
          "min-h-9 flex-none px-3.5 font-semibold text-accent-text",
        )}
      >
        {answers(first) ? VERB.answer : VERB.open}
      </span>
    </button>
  );
}
