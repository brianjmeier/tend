import {
  memo,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import type { TendyId } from "../../../../../../packages/protocol/src/index";
import { useCommenting } from "../../../comments/context";
import { numbersOf } from "../../../comments/numbered";
import { useOffered } from "../../../kit/offered";
import { CARDS, HeardHolds, type Holds } from "../../canvas-holds";
import { boardIn, helpersOf, useLive } from "../../live";
import { cardsOn } from "../../outlined";
import { NOTHING_DRAWN } from "../../region-kinds/regions";
import { EmptyPlace } from "../empty/empty";
import { marksIn } from "./seen";

export type BoardParts = {
  readonly tendy: TendyId;
  readonly held: ReactNode;
  readonly panePart: ReactNode;
};

const EMPTY_MARKS: ReadonlyMap<string, string> = new Map();

export const cardIn = (
  world: HTMLElement,
  region: string,
): HTMLElement | null =>
  cardsOn(world).find((card) => card.region === region)?.element ?? null;

export const unfolded = (element: HTMLElement): HTMLElement => {
  const fold = element.closest<HTMLDetailsElement>("details:not([open])");
  if (fold === null) return element;
  fold.open = true;
  return unfolded(element);
};

export const Bare = memo(function Bare({
  held,
  placedRef,
}: {
  readonly held: ReactNode;
  readonly placedRef: { readonly current: HTMLDivElement | null } | null;
}) {
  const drawnOn = useRef<HTMLDivElement | null>(null);
  const [bare, setBare] = useState(false);
  useLayoutEffect(() => {
    const element = drawnOn.current;
    if (element === null) return;
    const placed = placedRef?.current ?? null;
    const read = (): void =>
      setBare(
        element.childElementCount === 0 &&
          (placed === null || placed.childElementCount === 0),
      );
    read();
    const watching = new MutationObserver(read);
    watching.observe(element, { childList: true });
    if (placed !== null) watching.observe(placed, { childList: true });
    return () => watching.disconnect();
  }, [placedRef]);
  return (
    <>
      <div ref={drawnOn} className="contents">
        {held}
      </div>
      {bare ? <EmptyPlace title={NOTHING_DRAWN} says={null} /> : null}
    </>
  );
});

/** Whether a card stands on the board now, told to whoever drew it. */
export const useHoldsOf = (board: RefObject<HTMLElement | null>): Holds => {
  const heard = useContext(HeardHolds);
  const [holds, setHolds] = useState<Holds>("no card");
  useLayoutEffect(() => {
    const content = board.current;
    if (content === null) return;
    const read = (): void => {
      const now = content.querySelector(CARDS) === null ? "no card" : "a card";
      setHolds(now);
      heard(now);
    };
    read();
    const watching = new MutationObserver(read);
    watching.observe(content, { childList: true, subtree: true });
    return () => watching.disconnect();
  }, [heard]);
  return holds;
};

/** When each card a Tendy drew was last drawn, to tell what changed since the person looked. */
export const useMarksOn = (tendy: TendyId): ReadonlyMap<string, string> => {
  const live = useLive();
  const offered = useOffered();
  const latest = useRef(live);
  latest.current = live;
  const hasDrawn = live.data.drawn.some((one) => one.by === tendy);
  return useMemo(() => {
    if (!hasDrawn) return EMPTY_MARKS;
    const board = boardIn(latest.current, offered);
    return marksIn(
      latest.current.data,
      tendy,
      new Set(
        board === null ? [] : board.regions.map((shown) => shown.region.id),
      ),
    );
  }, [hasDrawn, live.data.drawn, live.data.pages, tendy, offered]);
};

export const useCommentsOn = (tendy: TendyId) => {
  const live = useLive();
  const { drafting, threads } = useCommenting();
  const mine = [tendy, ...helpersOf(live.data, tendy)];
  const mineKey = mine.join("\u0000");
  const boardDrafts = useMemo(
    () => drafting.book.drafts.filter((draft) => mine.includes(draft.tendy)),
    [drafting.book.drafts, mineKey],
  );
  const boardThreads = useMemo(
    () => threads.filter((thread) => mine.includes(thread.tendy)),
    [threads, mineKey],
  );
  const numbers = useMemo(
    () => numbersOf(boardDrafts, boardThreads),
    [boardDrafts, boardThreads],
  );
  return { boardDrafts, boardThreads, numbers };
};
