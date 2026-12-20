import { cx, Icon } from "../kit/icons";
import type { Notice } from "../kit/refusal";

export function Note({ notice }: { readonly notice: Notice | null }) {
  if (notice === null) return null;
  if (notice.tone === "error")
    return (
      <p
        role="alert"
        className="m-0 whitespace-pre-wrap break-words pb-1 text-meta text-red"
      >
        {notice.words}
      </p>
    );
  return (
    <p
      role="status"
      className="m-0 flex items-center gap-[6px] break-words pb-1 text-meta text-muted"
    >
      <span className="text-faint">
        <Icon name="clock" size={14} />
      </span>
      {notice.words}
    </p>
  );
}

const sentenceOf = (words: string): string =>
  `${words.charAt(0).toUpperCase()}${words.slice(1)}${/[.!?]$/.test(words) ? "" : "."}`;

const LEAD =
  "m-0 flex min-h-[44px] items-center break-words py-2 text-meta row-inset";

export type LeadTone = "error" | "info" | "quiet";

export function LeadLine({
  words,
  tone,
}: {
  readonly words: string;
  readonly tone: LeadTone;
}) {
  if (tone === "error")
    return (
      <p role="alert" className={cx(LEAD, "whitespace-pre-wrap text-red")}>
        {sentenceOf(words)}
      </p>
    );
  return (
    <p role="status" className={cx(LEAD, "gap-[6px] text-muted")}>
      {tone === "info" ? (
        <span className="text-faint">
          <Icon name="clock" size={14} />
        </span>
      ) : null}
      {words}
    </p>
  );
}
