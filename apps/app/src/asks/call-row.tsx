import type { KeyboardEvent, ReactNode, Ref } from "react";

import { askerWords } from "../../../../packages/view/src/asks";
import type { AskView } from "../../../../packages/view/src/index";
import { callMarks } from "./call-parts";
import { Sprite } from "../face/sprite";
import { cx } from "../kit/icons";
import { FACT } from "../kit/list-row";
import { FOCUS_RING } from "../kit/primitives";
import { RoleChip } from "../kit/role-chip";
import { LiveText } from "../transcript/live-words";
import { NO_TENDY_REFS } from "../transcript/tendy-refs";

export type CallKeys = {
  readonly ref: Ref<HTMLElement>;
  readonly onKeyDown: ((event: KeyboardEvent<HTMLElement>) => void) | undefined;
};

export function CallWords({
  words,
  part,
}: {
  readonly words: string;
  readonly part: "title" | "why";
}) {
  return (
    <LiveText
      garden={null}
      text={words}
      keyPrefix={part}
      tendies={NO_TENDY_REFS}
    />
  );
}

export function CallRow({
  view,
  why,
  framed,
  stop,
  keys,
  children,
}: {
  readonly view: AskView;
  readonly why: string | null;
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
      aria-label={`${askerWords(who.name, view.wants.kind)}: ${view.title}`}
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
        <p className="m-0 mt-1 text-ui font-semibold text-ink [overflow-wrap:anywhere]">
          <CallWords words={view.title} part="title" />
        </p>
        {why === null ? null : (
          <p
            data-ask-why=""
            className="m-0 mt-1 max-w-[72ch] whitespace-pre-wrap text-ui text-muted [overflow-wrap:anywhere]"
          >
            <CallWords words={why} part="why" />
          </p>
        )}
        <div className="mt-2 flex min-w-0 flex-col gap-2 empty:hidden">
          {children}
        </div>
      </div>
    </article>
  );
}
