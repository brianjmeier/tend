import { useId, type ReactNode } from "react";

import { cx, Icon } from "../../../kit/icons";
import { FOCUS_RING, StateDot } from "../../../kit/primitives";
import { useShowsMore } from "../../../kit/shows-more";
import { COUNT_VOICE } from "../../../kit/count-voice";
import { InColumn, LAID_OUT } from "../drawing";

const ROW =
  "grid min-w-0 max-w-full items-start gap-2.5 @min-[420px]/lanes:grid-flow-col @min-[420px]/lanes:auto-cols-[minmax(var(--container-column),1fr)] @min-[420px]/lanes:overflow-x-auto @min-[420px]/lanes:pb-1 shows-more-x phone:grid-flow-row phone:auto-cols-auto phone:overflow-x-visible phone:pb-0";

const LAID = {
  column: "grid min-w-0 items-start gap-2",
  spread: LAID_OUT.cards,
} as const;

export function Lanes({ children }: { readonly children: ReactNode }) {
  const row = useShowsMore<HTMLDivElement>().ref;
  return (
    <div className="@container/lanes min-w-0 max-w-full">
      <div ref={row} data-columns="" data-scroll-x="" className={ROW}>
        {children}
      </div>
    </div>
  );
}

export type Folds = {
  readonly open: boolean;
  readonly turn: () => void;
};

export function Lane({
  name,
  count,
  waits,
  laid,
  folds,
  below,
  children,
}: {
  readonly name: string;
  readonly count: number;
  readonly waits: boolean;
  readonly laid: keyof typeof LAID;
  readonly folds: Folds | null;
  readonly below: ReactNode;
  readonly children: ReactNode;
}) {
  const id = useId();
  const named = (
    <>
      {waits ? (
        <StateDot state="needs" size={8} className="self-center" />
      ) : null}
      <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
      <span className={COUNT_VOICE.quiet}>{count}</span>
    </>
  );
  return (
    <section
      aria-labelledby={id}
      data-group={name}
      data-waits={waits ? "" : undefined}
      className={cx(
        "flex min-w-0 flex-col gap-2 rounded-card border p-2.5",
        waits ? "border-line-strong" : "border-line",
      )}
    >
      <h4
        id={id}
        className={cx(
          "m-0 flex min-w-0 items-baseline gap-2 text-row-title font-semibold text-ink",
        )}
      >
        {folds === null ? (
          named
        ) : (
          <button
            type="button"
            aria-expanded={folds.open}
            className={cx(
              "flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-press border-0 bg-transparent p-0 text-left text-row-title font-semibold text-ink",
              FOCUS_RING,
            )}
            onClick={folds.turn}
          >
            {named}
            <span className="ml-auto">
              <Icon name={folds.open ? "chevron_d" : "chevron_r"} size={16} />
            </span>
          </button>
        )}
      </h4>
      {folds?.open === false ? null : (
        <InColumn>
          <div className={LAID[laid]}>{children}</div>
          {below}
        </InColumn>
      )}
    </section>
  );
}
