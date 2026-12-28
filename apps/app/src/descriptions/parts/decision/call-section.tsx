import type { FocusEvent, ReactNode } from "react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import { Card } from "../../card";
import { AskContent, hasContent } from "../../../asks/ask-content";
import type { Acts, AskView } from "../../../../../../packages/view/src/index";
import { callMarks } from "../../../asks/call-parts";
import type { CallKeys } from "../../../asks/call-row";
import { Sprite } from "../../../face/sprite";
import { cx } from "../../../kit/icons";
import { RoleChip } from "../../../kit/role-chip";
import { AskWhy } from "../../../asks/why";
import { DrawnLive } from "../../../transcript/markdown";
import { WaitsMark } from "../need/need";

export function CallHolder({
  ask,
  name,
  children,
}: {
  readonly ask: AskView;
  readonly name: string;
  readonly children: ReactNode;
}) {
  return (
    <Card
      tendy={TendyId.spelled(ask.who.id)}
      about={{ kind: "ask", ask: ask.ask }}
      name={name}
      proposals={[]}
      erases={null}
      as="div"
      look="flex min-w-0 flex-col rounded-card"
      marks={{}}
    >
      {children}
    </Card>
  );
}

export function CallHeader({
  view,
  own,
  waits,
  when,
}: {
  readonly view: AskView;
  readonly own: boolean;
  readonly waits: string | null;
  readonly when: string | null;
}) {
  const { who } = view;
  const mark = waits === null ? null : <WaitsMark words={waits} />;
  const since = when === null ? null : <span className="min-w-0">{when}</span>;
  if (own)
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-meta text-muted">
        {mark}
        {since}
      </div>
    );
  return (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-meta text-muted">
        <Sprite
          palette={who.palette}
          size="asker"
          pose="attentive"
          ahead={null}
        />
        <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">
          {who.name}
        </span>
        <RoleChip role={who.role} palette={who.palette} />
        {since}
      </div>
      {mark}
    </>
  );
}

type SectionKeys = CallKeys & {
  readonly onFocus: (event: FocusEvent<HTMLElement>) => void;
};

export function CallSection({
  view,
  name,
  header,
  why,
  act,
  stop,
  ring,
  keys,
  children,
}: {
  readonly view: AskView;
  readonly name: string;
  readonly header: ReactNode;
  readonly why: string | null;
  readonly act?: Acts;
  readonly stop: boolean;
  readonly ring: string;
  readonly keys: SectionKeys;
  readonly children: ReactNode;
}) {
  return (
    <section
      {...keys}
      {...callMarks(view)}
      aria-label={name}
      data-stop={stop ? "" : undefined}
      data-need={stop ? "" : undefined}
      data-need-from={view.who.id}
      tabIndex={-1}
      className={cx("flex w-full min-w-0 flex-col gap-3", ring)}
    >
      {header}
      {act !== undefined && hasContent(view) ? (
        <AskContent view={view} why={why} act={act} />
      ) : (
        <>
          <h3 className="m-0 text-page-heading font-semibold text-ink [overflow-wrap:anywhere]">
            <DrawnLive text={view.title} drawn={view.wordsDrawn} />
          </h3>
          {why === null ? null : (
            <AskWhy
              why={why}
              drawn={view.wordsDrawn}
              className="max-w-[72ch] whitespace-pre-wrap text-ui text-muted [overflow-wrap:anywhere]"
            />
          )}
        </>
      )}
      {children}
    </section>
  );
}
