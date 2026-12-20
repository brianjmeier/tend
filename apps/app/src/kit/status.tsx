import { cx } from "./icons";

export type StatusTone = "fine" | "needs" | "off";

const DOTS: Readonly<Record<StatusTone, string>> = {
  fine: "bg-accent",
  needs: "bg-amber",
  off: "bg-line-strong",
};

const WORDS: Readonly<Record<StatusTone, string>> = {
  fine: "text-muted",
  needs: "text-amber",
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
          "mt-[calc(0.5lh-3.5px)] size-[7px] flex-none rounded-full",
          DOTS[tone],
        )}
      />
      <span className="min-w-0 [overflow-wrap:anywhere]">{words}</span>
    </span>
  );
}
