import { createContext, useContext } from "react";
import { createPortal } from "react-dom";

import { Comments } from "../../../../../../packages/kit/src/parts/comments/comments";
import type { Thread } from "../../../../../../packages/protocol/src/index";
import type { Draft } from "../../../comments/book";
import type { BoardComments, Commented } from "../../../comments/context";
import { Dimmed } from "../../../comments/dots";
import {
  CommentBar,
  CommentPanel,
  useHeldBack,
  type Layout,
} from "../../../comments/panel";
import { useLive } from "../../live";
import { drawn } from "../drawing";

type CommentSeat = {
  readonly board: BoardComments;
  readonly drafts: readonly Draft[];
  readonly threads: readonly Thread[];
  readonly entries: readonly Commented[];
  readonly launcher: HTMLElement | null;
  readonly width: number;
  readonly sheet: HTMLElement | null;
  readonly layout: Layout | null;
  readonly showResolved: boolean;
  readonly onShowResolved: (on: boolean) => void;
  readonly onBring: (key: string) => void;
  readonly onList: (open: boolean) => void;
};

export const CommentsHere = createContext<CommentSeat | null>(null);

export const DrawnComments = drawn(Comments, ({ props }) => {
  const seat = useContext(CommentsHere);
  const { data, here } = useLive();
  const held = useHeldBack();
  if (seat === null) return null;
  const {
    board,
    drafts,
    threads,
    entries,
    launcher,
    width,
    sheet,
    layout,
    showResolved,
    onShowResolved,
    onBring,
    onList,
  } = seat;
  if (layout === null) {
    if (launcher === null) return null;
    const fresh = threads.reduce(
      (total, thread) => total + board.fresh(thread),
      0,
    );
    return createPortal(
      <CommentBar
        width={width}
        board={board}
        tendy={here}
        drafts={drafts}
        held={held}
        fresh={fresh}
        onList={() => onList(true)}
      />,
      launcher,
    );
  }
  const close = (): void => onList(false);
  const panel = (
    <CommentPanel
      side={props.side}
      layout={layout}
      board={board}
      data={data}
      tendy={here}
      drafts={drafts}
      threads={threads}
      entries={entries}
      held={held}
      showResolved={showResolved}
      onShowResolved={onShowResolved}
      onBring={onBring}
      onClose={close}
    />
  );
  if (layout === "dock") return panel;
  if (sheet === null) return null;
  return createPortal(
    <>
      <Dimmed onTap={close} />
      {panel}
    </>,
    sheet,
  );
});
