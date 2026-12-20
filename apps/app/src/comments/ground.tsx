import { useContext, useLayoutEffect, useRef, useState } from "react";

import {
  aboutOnWords,
  sameCard,
  WHOLE,
  type BoardPoint,
  type TendyId,
  type Thread,
} from "../../../../packages/protocol/src/index";
import { useCanvasSeat } from "../descriptions/selection";
import { isReply, type Draft } from "./book";
import { Composer, DraftShown } from "./composer";
import { useCommenting } from "./context";
import { DOT_SEEN_PX, Dotted, marksOf } from "./dots";
import { ResolvedShownContext } from "./numbered";
import { ThreadShown } from "./thread";

const spotOf = (at: BoardPoint): string => `board:${at.x},${at.y}`;

export function GroundComments({
  tendy,
  threads,
  drafts,
  placing,
  onClose,
}: {
  readonly tendy: TendyId;
  readonly threads: readonly Thread[];
  readonly drafts: readonly Draft[];
  readonly placing: BoardPoint | null;
  readonly onClose: () => void;
}) {
  const { drafting } = useCommenting();
  useLayoutEffect(() => {
    for (const [spot, saved] of drafting.book.unsent) {
      if (
        saved.tendy === tendy &&
        saved.about.kind === "board" &&
        !isReply(spot) &&
        (placing === null || !sameCard(saved.about, placing))
      )
        drafting.keepAsDraft(spot);
    }
  }, [tendy, drafting.book.unsent, placing]);
  const seat = useCanvasSeat();
  const resolved = useContext(ResolvedShownContext);
  const [opened, open] = useState<string | null>(null);
  const [editing, edit] = useState<Draft | null>(null);
  const newPin = useRef<HTMLDivElement>(null);
  const shown = threads.filter(
    (one) => one.about.kind === "board" && (one.resolved === null || resolved),
  );
  const points = new Map<string, BoardPoint>();
  for (const { about } of [...shown, ...drafts]) {
    if (about.kind === "board") points.set(spotOf(about), about);
  }
  if (placing !== null) points.set(spotOf(placing), placing);
  useLayoutEffect(() => {
    if (placing !== null && newPin.current !== null)
      seat?.bring(newPin.current);
  }, [placing]);
  const close = (): void => {
    open(null);
    edit(null);
    onClose();
  };
  return [...points].map(([spot, at]) => {
    const here = shown.filter((one) => sameCard(one.about, at));
    const kept = drafts.filter((one) => sameCard(one.about, at));
    const about = { ...at, on: WHOLE };
    const key = JSON.stringify([tendy, about]);
    const adding = placing !== null && sameCard(at, placing);
    const changing =
      editing !== null && kept.some((one) => one.id === editing.id);
    const writing = adding || changing;
    const where = aboutOnWords(about);
    return (
      <div
        key={spot}
        data-ground-pin=""
        ref={adding ? newPin : null}
        className="absolute z-[1] size-6"
        style={{ left: at.x, top: at.y - DOT_SEEN_PX }}
      >
        <Dotted
          spot={spot}
          place="relative origin-bottom-left"
          bar={null}
          where={where}
          marks={writing ? [] : marksOf(here, kept)}
          threads={writing ? [] : here}
          open={adding || opened === spot}
          onToggle={() => {
            if (adding) drafting.keepAsDraft(key);
            if (opened === spot || adding) return close();
            open(spot);
          }}
          onClose={() => {
            if (adding) drafting.keepAsDraft(key);
            close();
          }}
        >
          {writing ? (
            <Composer
              heading={`On ${where}`}
              spot={spot}
              editing={editing}
              unsent={{ key, tendy, about, number: null }}
              onClose={close}
              onCommit={(body) => {
                if (editing === null) drafting.add(tendy, about, body);
                else drafting.reword(editing.id, body);
                close();
              }}
            />
          ) : (
            <>
              {here.map((thread) => (
                <ThreadShown
                  key={thread.id}
                  thread={thread}
                  named={null}
                  headed={false}
                  changed={null}
                />
              ))}
              {kept.map((draft) => (
                <DraftShown
                  key={draft.id}
                  draft={draft}
                  onEdit={() => edit(draft)}
                />
              ))}
            </>
          )}
        </Dotted>
      </div>
    );
  });
}
