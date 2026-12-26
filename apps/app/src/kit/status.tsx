import { cx } from "./icons";
import { CAUTION_MARK, WAITS } from "./waits";

export type StatusTone = "fine" | "waits" | "warn" | "off";

const DOTS: Readonly<Record<StatusTone, string>> = {
  fine: "rounded-full bg-accent",
  waits: `rounded-full ${WAITS.dot}`,
  warn: CAUTION_MARK,
  off: "rounded-full bg-line-strong",
};

const WORDS: Readonly<Record<StatusTone, string>> = {
  fine: "text-muted",
  waits: "text-ink",
  warn: "text-amber",
  off: "text-muted",
};

export function Status({
  tone,
  words,
}: {
  readonly tone: StatusTone;
  readonly words: string;
}) {
  return (
    <span
      data-status=""
      data-tone={tone}
      className={cx(
        "inline-flex min-w-0 items-start gap-1.5 text-meta",
        WORDS[tone],
      )}
    >
      <span
        aria-hidden="true"
        className={cx(
          "mt-[calc(0.5lh-3.5px)] size-[7px] flex-none",
          DOTS[tone],
        )}
      />
      <span className="min-w-0 [overflow-wrap:anywhere]">{words}</span>
    </span>
  );
}
