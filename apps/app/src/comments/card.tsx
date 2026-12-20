import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  commentWhere,
  sameCard,
  WHOLE,
  type CardAbout,
  type CommentAbout,
  type On,
  type TendyId,
  type Thread,
} from "../../../../packages/protocol/src/index";
import { useOffered } from "../kit/offered";
import type { CardSeat } from "../descriptions/card";
import { useCanvasSeat } from "../descriptions/selection";
import { useScroll } from "../transcript/scroll";
import type { Draft } from "./book";
import { useCommenting } from "./context";
import { Composer, DraftShown, holdsSendLine, SendLine } from "./composer";
import { Dotted, marksOf, THREAD_ROOM_PX, useCommented } from "./dots";
import { placeIn, WORDS_CHANGED, type Where } from "./element";
import { ResolvedShownContext } from "./numbered";
import { onLine, ResolvedFold, ThreadShown } from "./thread";

const CARD_SPOT = "card";

const spotOf = (where: Where): string =>
  where.kind === "element" ? where.selector : CARD_SPOT;

const changedOf = (where: Where): string | null =>
  where.kind === "whole" && where.changed ? WORDS_CHANGED : null;

export function CardComments({
  tendy,
  of,
  name,
  writing,
  card,
  cardElement,
  onClose,
}: {
  readonly tendy: TendyId;
  readonly of: CardAbout;
  readonly name: string;
  readonly writing: On | null;
  readonly card: CardSeat;
  readonly cardElement: () => HTMLElement | null;
  readonly onClose: () => void;
}) {
  const { drafting, threads } = useCommenting();
  const comments = useOffered().commentPages;
  const seat = useCanvasSeat();
  const scroll = useScroll();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [boxed, setBoxed] = useState<string | null>(null);
  const [tops, setTops] = useState<ReadonlyMap<string, number>>(new Map());
  const holder = useRef<HTMLDivElement>(null);
  const on = editing?.about.on ?? writing ?? WHOLE;
  const about: CommentAbout = { ...of, on };
  const whereOf = (one: On): Where => placeIn(cardElement(), one);
  const beside = whereOf(on);
  const composing =
    comments && about.kind !== "page" && (writing !== null || editing !== null);
  const unsentKey = JSON.stringify([tendy, about]);
  const close = (): void => {
    setEditing(null);
    onClose();
  };
  const composer = useRef<ReactNode>(null);
  composer.current = composing ? (
    <Composer
      key={editing?.id ?? unsentKey}
      heading={`On ${commentWhere(about, name)}`}
      spot={unsentKey}
      editing={editing}
      unsent={{ key: unsentKey, tendy, about, number: null }}
      onCommit={(words) => {
        if (editing === null) drafting.add(tendy, about, words);
        if (editing !== null) drafting.reword(editing.id, words);
        close();
      }}
      onClose={close}
    />
  ) : null;
  const leftOpen = useRef(composing && editing === null);
  leftOpen.current = composing && editing === null;
  const leftKey = useRef(unsentKey);
  leftKey.current = unsentKey;
  useEffect(() => {
    if (!card.selected && leftOpen.current)
      drafting.keepAsDraft(leftKey.current);
  }, [card.selected]);
  const standIn = card.standIn;
  const washed = composing && beside.kind === "element" ? beside.element : null;
  useEffect(() => {
    if (!composing) return;
    standIn({
      drawn: composer.current,
      bar: "with",
      beside: washed instanceof HTMLElement ? washed : null,
      close: () => {
        if (editing === null) drafting.keepAsDraft(unsentKey);
        close();
      },
    });
    return () => standIn(null);
  }, [composing, editing, standIn, unsentKey, washed]);
  useLayoutEffect(() => {
    if (washed === null) return;
    washed.setAttribute("data-comment-wash", "");
    return () => washed.removeAttribute("data-comment-wash");
  }, [washed]);
  const onCard = comments && about.kind !== "page";
  const mine = onCard
    ? threads.filter(
        (thread) => thread.tendy === tendy && sameCard(thread.about, of),
      )
    : [];
  const drafts = onCard
    ? drafting.book.drafts.filter(
        (draft) => draft.tendy === tendy && sameCard(draft.about, of),
      )
    : [];
  const resolved = useContext(ResolvedShownContext);
  const open = mine.filter((thread) => thread.resolved === null || resolved);
  const whereFor = new Map<Thread | Draft, Where>(
    [...open, ...drafts].map((one) => [one, whereOf(one.about.on)]),
  );
  const placed = [...whereFor.values()];
  const spotFor = (one: Thread | Draft): string => spotOf(whereFor.get(one)!);
  const spots = [...new Set(placed.map(spotOf))];
  useLayoutEffect(() => {
    const at = cardElement();
    const next = new Map(
      placed.flatMap((where) =>
        where.kind === "element" &&
        where.element instanceof HTMLElement &&
        at !== null
          ? [[where.selector, scroll.box(where.element, at).y] as const]
          : [],
      ),
    );
    if (JSON.stringify([...next]) !== JSON.stringify([...tops])) setTops(next);
  });
  useEffect(() => {
    if (boxed !== null && !spots.includes(boxed)) setBoxed(null);
  }, [boxed, spots.join("\n")]);
  useCommented(JSON.stringify([tendy, of]), name, mine, (thread) => {
    const spot = spotOf(
      whereOf(mine.find((one) => one.id === thread)?.about.on ?? WHOLE),
    );
    const dot = holder.current?.querySelector<HTMLElement>(
      `[data-comment-dot="${CSS.escape(spot)}"]`,
    );
    if (dot !== null && dot !== undefined)
      seat?.bringBeside(dot, THREAD_ROOM_PX);
    setBoxed(spot);
  });
  if (!onCard) return null;
  if ((seat === null ? mine : open).length + drafts.length === 0) return null;
  const edit = (draft: Draft): void => {
    if (!card.selected) card.pick(null);
    setEditing(draft);
  };
  const shownOf = (
    threadsHere: readonly Thread[],
    draftsHere: readonly Draft[],
  ) => (
    <>
      {threadsHere.map((thread) => (
        <ThreadShown
          key={thread.id}
          thread={thread}
          named={null}
          headed={true}
          changed={changedOf(whereFor.get(thread)!)}
        />
      ))}
      {draftsHere.map((draft) => (
        <DraftShown key={draft.id} draft={draft} onEdit={() => edit(draft)} />
      ))}
    </>
  );
  if (seat !== null)
    return (
      <div ref={holder} data-card-comments="">
        {spots.map((spot) => {
          const threadsHere = open.filter((thread) => spotFor(thread) === spot);
          const draftsHere = drafts.filter((draft) => spotFor(draft) === spot);
          const top = tops.get(spot);
          const first =
            [
              ...threadsHere.map((one) => one.about),
              ...draftsHere.map((one) => one.about),
            ][0] ?? about;
          return (
            <div
              key={spot}
              data-comment-on={spot}
              className="absolute right-1.5 top-1.5 z-[1]"
              style={top === undefined ? undefined : { top }}
            >
              <Dotted
                spot={spot}
                place="relative"
                bar={card.bar}
                where={commentWhere(
                  spot === CARD_SPOT ? { ...of, on: WHOLE } : first,
                  name,
                )}
                marks={marksOf(threadsHere, draftsHere)}
                threads={threadsHere}
                open={boxed === spot}
                onToggle={() => setBoxed(boxed === spot ? null : spot)}
                onClose={() => setBoxed(null)}
              >
                {shownOf(threadsHere, draftsHere)}
              </Dotted>
            </div>
          );
        })}
      </div>
    );
  return (
    <div
      ref={holder}
      data-card-comments=""
      className="flex min-w-0 flex-col gap-2"
    >
      {shownOf(open, drafts)}
      <ResolvedFold
        threads={mine.filter((thread) => thread.resolved !== null)}
        lineOf={onLine}
      />
      {holdsSendLine(drafting.book.drafts, tendy, (one) =>
        sameCard(one, of),
      ) ? (
        <SendLine tendy={tendy} />
      ) : null}
    </div>
  );
}
