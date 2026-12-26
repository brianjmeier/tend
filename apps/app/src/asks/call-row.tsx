import type { KeyboardEvent, ReactNode, Ref } from "react";

import { askerWords } from "../../../../packages/view/src/asks";
import { AskContent, hasContent } from "./ask-content";
import type { Acts, AskView } from "../../../../packages/view/src/index";
import { callMarks } from "./call-parts";
import { Sprite } from "../face/sprite";
import { cx } from "../kit/icons";
import { FACT } from "../kit/list-row";
import { FOCUS_RING } from "../kit/primitives";
import { RoleChip } from "../kit/role-chip";
import { DrawnLive } from "../transcript/markdown";
import { linksByName } from "../../../../packages/protocol/src/index";

export type CallKeys = {
  readonly ref: Ref<HTMLElement>;
  readonly onKeyDown: ((event: KeyboardEvent<HTMLElement>) => void) | undefined;
};

export function CallRow({
  view,
  why,
  act,
  framed,
  stop,
  keys,
  children,
}: {
  readonly view: AskView;
  readonly why: string | null;
  readonly act?: Acts;
  readonly framed: boolean;
  readonly stop: boolean;
  readonly keys: CallKeys;
  readonly children: ReactNode;
}) {
  const { who } = view;
  return (
    <article
      {...keys}
      {...callMarks(view)}
      data-stop={stop ? "" : undefined}
      data-need={stop ? "" : undefined}
      data-need-from={who.id}
      tabIndex={0}
      aria-label={`${askerWords(who.name, view.wants.kind)}: ${linksByName(view.title)}`}
      className={cx(
        "grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 touch:grid-cols-[minmax(0,1fr)] touch:[&>[data-sprite]]:hidden",
        framed
          ? "rounded-card border border-line bg-card p-3.5"
          : "rounded-press py-3 first:pt-1 last:pb-1",
        FOCUS_RING,
      )}
    >
      <Sprite palette={who.palette} size="mini" pose="attentive" ahead={null} />
      <div className="min-w-0">
        <div className="flex min-h-[18px] min-w-0 flex-wrap items-center gap-x-2 text-meta text-muted">
          <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">
            {who.name}
          </span>
          <RoleChip role={who.role} palette={who.palette} />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            {who.garden}
          </span>
          <span className={cx(FACT, "flex-none")}>{view.at}</span>
        </div>
        {act !== undefined && hasContent(view) ? (
          <AskContent view={view} why={why} act={act} compact />
        ) : (
          <>
            <p className="m-0 mt-1 text-ui font-semibold text-ink [overflow-wrap:anywhere]">
              <DrawnLive text={view.title} drawn={view.wordsDrawn} />
            </p>
            {why === null ? null : (
              <p
                data-ask-why=""
                className="m-0 mt-1 max-w-[72ch] whitespace-pre-wrap text-ui text-muted [overflow-wrap:anywhere]"
              >
                <DrawnLive text={why} drawn={view.wordsDrawn} />
              </p>
            )}
          </>
        )}
        <div className="mt-2 flex min-w-0 flex-col gap-2 empty:hidden">
          {children}
        </div>
      </div>
    </article>
  );
}
