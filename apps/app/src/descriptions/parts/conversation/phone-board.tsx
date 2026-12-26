import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";

import type {
  BoardView,
  TendyId,
} from "../../../../../../packages/protocol/src/index";
import { BoardCommentsContext } from "../../../comments/context";
import { COMMENTS_SEEN_KEY, useBoardComments } from "../../../comments/dots";
import {
  NumbersContext,
  ResolvedShownContext,
} from "../../../comments/numbered";
import { readKept, writeKept } from "../../../composer/stash";
import { useOffered } from "../../../kit/offered";
import type { Place } from "../../../shell/tabs";
import { useScroll, useSizeOf, type Scroll } from "../../../transcript/scroll";
import { DRAWN_ASK } from "../../asked-about";
import { HoldsContext, OnBoard } from "../../canvas-holds";
import { InWordsOf } from "../../../transcript/live-words";
import { LinkedLive } from "../../../transcript/markdown";
import { askIn, tendyIn, useLive } from "../../live";
import { cardsOn, OutlinedContext } from "../../outlined";
import { useWindowPorts } from "../../window";
import { CommentsHere } from "../comments/comments";
import {
  Bare,
  cardIn,
  unfolded,
  useCommentsOn,
  useHoldsOf,
  useMarksOn,
  type BoardParts,
} from "./board-parts";
import { useSeenAfter, useSeenMarks, useShown } from "./seen";

const placeKey = (tendy: TendyId): string => `tend.board.place.${tendy}`;

const PAGE = "[data-board-page]";

const pageOf = (board: HTMLElement): HTMLElement =>
  board.closest<HTMLElement>(PAGE) ?? board;

const readPlace = (place: Place): number | null => {
  const kept = readKept(place);
  return typeof kept === "number" && Number.isFinite(kept) ? kept : null;
};

const MOVED_BY_HAND = ["pointerdown", "touchstart", "wheel", "keydown"];

/** Goes back to the place kept, again and again while the drawings take their room, until it is reached or the person moves. */
const useKeptPlace = (
  board: { readonly current: HTMLElement | null },
  place: Place,
  scroll: Scroll,
): (() => void) => {
  const stay = useRef(() => {});
  useLayoutEffect(() => {
    if (board.current === null) return;
    const page = pageOf(board.current);
    let at = readPlace(place);
    let goesTo = at;
    const back = (): void => {
      if (goesTo !== null) scroll.move(page, goesTo);
    };
    const stays = (): void => void (goesTo = null);
    const moved = (): void => {
      const now = scroll.position(page);
      if (goesTo !== null && now < goesTo - 1) return;
      stays();
      at = now;
    };
    stay.current = stays;
    back();
    const grown = scroll.resized(board.current, back);
    page.addEventListener("scroll", moved, { passive: true });
    for (const one of MOVED_BY_HAND)
      page.addEventListener(one, stays, { passive: true });
    return () => {
      grown();
      page.removeEventListener("scroll", moved);
      for (const one of MOVED_BY_HAND) page.removeEventListener(one, stays);
      if (at !== null) writeKept(place, at);
    };
  }, [place, scroll]);
  return useCallback(() => stay.current(), []);
};

type Sought = { readonly element: HTMLElement; readonly region: string | null };

const regionOf = (element: HTMLElement): string | null =>
  element.closest<HTMLElement>("[data-card]")?.dataset.card ?? null;

const soughtOn = (
  board: HTMLElement,
  view: Exclude<BoardView, { readonly kind: "zoom" | "fit" }>,
): Sought | null => {
  const found = (query: string): Sought | null => {
    const element = board.querySelector<HTMLElement>(query);
    return element === null ? null : { element, region: regionOf(element) };
  };
  if (view.kind === "ask")
    return (
      found(`[${DRAWN_ASK}="${CSS.escape(view.ask)}"]`) ??
      found(`[data-call="${CSS.escape(view.ask)}"]`)
    );
  if (view.kind === "note")
    return found(`[data-note="${CSS.escape(view.note)}"]`);
  const card = cardIn(board, view.region);
  if (card === null) return null;
  if (view.kind === "element") {
    const inner =
      card
        .querySelector("iframe")
        ?.contentDocument?.getElementById(view.element) ?? null;
    if (inner !== null) unfolded(inner);
  }
  return { element: card, region: view.region };
};

function Stands({ tendy }: { readonly tendy: TendyId }) {
  const live = useLive();
  const stands = tendyIn(live.data, tendy)?.standing;
  if (stands?.kind !== "set") return null;
  return (
    <p data-board-standing="" className="m-0 text-ui text-ink wrap-anywhere">
      <InWordsOf garden={tendy}>
        <LinkedLive text={stands.line} />
      </InWordsOf>
    </p>
  );
}

/** A phone's board: its cards one under another, each as wide as the screen. It scrolls with its head and never zooms. */
export function PhoneBoard({ tendy, held, panePart }: BoardParts) {
  const live = useLive();
  const scroll = useScroll();
  const offered = useOffered();
  const { stashes, stored, visibility, shows } = useWindowPorts();
  const board = useRef<HTMLDivElement | null>(null);
  const holds = useHoldsOf(board);
  const place = useMemo(() => stashes(placeKey(tendy)), [stashes, tendy]);
  const stay = useKeptPlace(board, place, scroll);

  const [focused, setFocused] = useState<string | null>(null);
  const wished = useSyncExternalStore(shows.watch, () => shows.wanted(tendy));
  const asked =
    wished?.kind === "ask" && askIn(live, wished.ask) === null
      ? "gone"
      : "here";
  useLayoutEffect(() => {
    const cards = board.current;
    if (wished === null || cards === null) return;
    if (wished.kind === "zoom" || wished.kind === "fit" || asked === "gone")
      return shows.drop(tendy);
    const brought = (): boolean => {
      const sought = soughtOn(cards, wished);
      if (sought === null) return false;
      shows.drop(tendy);
      stay();
      const { element, region } = sought;
      element.tabIndex = -1;
      element.focus({ preventScroll: true });
      scroll.reveal(element, "jump");
      setFocused(region);
      element.addEventListener("blur", () => setFocused(null), { once: true });
      return true;
    };
    if (brought()) return;
    const drawing = new MutationObserver(() => {
      if (brought()) drawing.disconnect();
    });
    drawing.observe(cards, { childList: true, subtree: true });
    return () => drawing.disconnect();
  }, [wished, asked, shows, tendy, scroll, stay]);

  const marks = useMarksOn(tendy);
  const { unseen, see } = useSeenMarks(stored, tendy, marks);
  const unseenKey = JSON.stringify([...unseen].sort());
  const [inView, setInView] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const cards = board.current;
    if (cards === null) return;
    const changed = new Map(
      cardsOn(cards)
        .filter((card) => unseen.has(card.region))
        .map((card) => [card.element as Element, card.region] as const),
    );
    if (changed.size === 0) return;
    return scroll.nearView(pageOf(cards), [...changed.keys()], 0, (entries) =>
      setInView((was) => {
        const now = new Set(was);
        for (const { element, shown } of entries) {
          const region = changed.get(element);
          if (region === undefined) continue;
          if (shown) now.add(region);
          else now.delete(region);
        }
        return now;
      }),
    );
  }, [unseenKey, holds, scroll]);
  const shown = useShown(visibility);
  useSeenAfter(
    shown === "shown"
      ? [...unseen]
          .filter((region) => inView.has(region))
          .map((region) => [region, marks.get(region) ?? ""] as const)
      : [],
    see,
  );
  const outlined = useMemo(
    () => new Set([...unseen, ...(focused === null ? [] : [focused])]),
    [unseenKey, focused],
  );

  const { boardDrafts, boardThreads, numbers } = useCommentsOn(tendy);
  const commentsSeen = useMemo(() => stashes(COMMENTS_SEEN_KEY), [stashes]);
  const comments = useBoardComments(commentsSeen);
  const [listed, setListed] = useState(false);
  const [showResolved, setShowResolved] = useState(false);
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const { width } = useSizeOf(board.current, scroll.size);
  useLayoutEffect(() => {
    if (board.current !== null) setPanel(pageOf(board.current).parentElement);
  }, []);
  const commented =
    offered.commentPages && boardDrafts.length + boardThreads.length > 0;
  const { board: kept, entries } = comments;
  const commentsShown = useMemo(() => ({ ...kept, listed }), [kept, listed]);
  const bringPin = useCallback(
    (key: string): void => {
      const pin = board.current?.querySelector<HTMLElement>(
        `[data-comment-pin="${CSS.escape(key)}"]`,
      );
      if (pin) scroll.reveal(pin, "nearest");
    },
    [scroll],
  );
  const commentsHere = useMemo(
    () => ({
      board: commentsShown,
      drafts: boardDrafts,
      threads: boardThreads,
      entries,
      launcher: commented ? bar : null,
      width,
      sheet,
      layout: listed ? ("sheet" as const) : null,
      showResolved,
      onShowResolved: setShowResolved,
      onBring: bringPin,
      onList: setListed,
    }),
    [
      commentsShown,
      boardDrafts,
      boardThreads,
      entries,
      commented,
      bar,
      width,
      sheet,
      listed,
      showResolved,
      bringPin,
    ],
  );

  return (
    <div
      data-conversation=""
      data-comment-board=""
      className="flex min-w-0 flex-none flex-col"
    >
      <div
        ref={board}
        data-board-column=""
        className="flex min-w-0 flex-col gap-3 px-4 pt-3 pb-[max(var(--safe-area-inset-bottom,0px),24px)] [&_[data-card]]:min-w-0! [&>*>[data-tendies-more]]:order-1"
      >
        <Stands tendy={tendy} />
        <OnBoard.Provider value={true}>
          <HoldsContext.Provider value={holds}>
            <OutlinedContext.Provider value={outlined}>
              <BoardCommentsContext.Provider value={commentsShown}>
                <ResolvedShownContext.Provider value={showResolved}>
                  <NumbersContext.Provider value={numbers}>
                    <Bare held={held} placedRef={null} />
                  </NumbersContext.Provider>
                </ResolvedShownContext.Provider>
              </BoardCommentsContext.Provider>
            </OutlinedContext.Provider>
          </HoldsContext.Provider>
        </OnBoard.Provider>
      </div>
      {panel === null
        ? null
        : createPortal(
            <>
              {commented ? (
                <div
                  ref={setBar}
                  data-board-foot=""
                  className="flex flex-none justify-end border-t border-line bg-paper px-3 pb-[var(--safe-area-inset-bottom,0px)] [&_[aria-hidden].w-px]:hidden"
                />
              ) : null}
              <div
                ref={setSheet}
                className="pointer-events-none absolute inset-0 z-[3]"
              />
            </>,
            panel,
          )}
      <CommentsHere.Provider value={commentsHere}>
        {panePart}
      </CommentsHere.Provider>
    </div>
  );
}
