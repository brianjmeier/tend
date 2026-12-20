import type { ReactNode } from "react";

import { cx, Icon } from "./icons";
import { FOCUS_RING } from "./primitives";

export type FoldVoice = "heading" | "meta" | "row";

const VOICE: Readonly<Record<FoldVoice, string>> = {
  heading: "w-fit min-h-7 gap-1.5 font-semibold text-ink touch:min-h-11",
  meta: "w-fit -mx-1 gap-1.5 px-1 text-meta text-muted",
  row: "w-full min-h-[42px] gap-2.5 py-[9px] text-row-title font-semibold text-ink row-inset group-open/fold:rounded-b-none group-open/fold:border-b group-open/fold:border-line touch:min-h-11",
};

const chevron = (voice: FoldVoice) => (
  <span className="flex flex-none toggle-motion group-open/fold:rotate-90 motion-reduce:transition-none">
    <Icon name="chevron_r" size={voice === "meta" ? 12 : 14} />
  </span>
);

export function Fold({
  summary,
  voice,
  className,
  marks,
  opens,
  children,
}: {
  readonly summary: ReactNode;
  readonly voice: FoldVoice;
  readonly className: string;
  readonly marks: { readonly [attribute: `data-${string}`]: string };
  readonly opens: boolean;
  readonly children: ReactNode;
}) {
  return (
    <details {...marks} open={opens} className={cx("group/fold", className)}>
      <summary
        className={cx(
          "flex max-w-full cursor-pointer list-none items-center rounded-press [&::-webkit-details-marker]:hidden",
          VOICE[voice],
          FOCUS_RING,
        )}
      >
        {voice === "row" ? (
          <>
            <span className="flex min-w-0 flex-1 items-center gap-2.5">
              {summary}
            </span>
            <span className="flex size-6 flex-none items-center justify-center touch:size-11">
              {chevron(voice)}
            </span>
          </>
        ) : (
          <>
            {chevron(voice)}
            <span className="min-w-0">{summary}</span>
          </>
        )}
      </summary>
      {children}
    </details>
  );
}
