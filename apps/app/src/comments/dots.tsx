import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import type { Thread, ThreadId } from "../../../../packages/protocol/src/index";
import { cx, Icon } from "../kit/icons";
import type { Size } from "../kit/measure";
import { Tip } from "../kit/tip";
import {
  useCanvasCamera,
  useCanvasScale,
  useCanvasSeat,
} from "../descriptions/selection";
import { readKept, writeKept } from "../composer/stash";
import type { Place } from "../shell/tabs";
import {
  useScroll,
  useSizeOf,
  type Box,
  type Scroll,
} from "../transcript/scroll";
import { focusKept } from "../kit/use-overlay-focus";
import type { Draft } from "./book";
import { NumbersContext } from "./numbered";
import {
  BoardCommentsContext,
  BoxedContext,
  TitledContext,
  type BoardKept,
  type Commented,
} from "./context";
import { onLine } from "./thread";
import { glyphPressClass } from "../kit/glyph-press";
import { WAITS } from "../kit/waits";

export const DOT_SEEN_PX = 24;

export const COMMENTS_SEEN_KEY = "tend.comments.seen";

export const THREAD_ROOM_PX = 332;

const CLOSE_WORDS = "Close the comments";

const readSeen = (stash: Place): ReadonlyMap<string, number> => {
  const kept = readKept(stash);
  return typeof kept === "object" && kept !== null && !Array.isArray(kept)
    ? new Map(
        Object.entries(kept).filter(
          (one): one is [string, number] => typeof one[1] === "number",
        ),
      )
    : new Map();
};

const freshIn = (seen: ReadonlyMap<string, number>, thread: Thread): number => {
  const read = seen.get(thread.id) ?? 0;
  return thread.replies.slice(read).filter((one) => one.from.kind !== "person")
    .length;
};

export const useBoardComments = (
  stash: Place,
): { readonly board: BoardKept; readonly entries: readonly Commented[] } => {
  const [entries, setEntries] = useState<ReadonlyMap<string, Commented>>(
    new Map(),
  );
  const [seen, setSeen] = useState(() => readSeen(stash));
  const [pins, showPins] = useState(true);
  const [inPanel, hold] = useState<string | null>(null);
  const [onBoard, setOnBoard] = useState<ReadonlySet<string>>(new Set());
  const edits = useCallback((draft: string) => {
    setOnBoard((was) => new Set([...was, draft]));
    return () =>
      setOnBoard((was) => new Set([...was].filter((one) => one !== draft)));
  }, []);
  const board = useMemo<BoardKept>(
    () => ({
      enter: (entry) => {
        setEntries((was) => new Map(was).set(entry.key, entry));
        return () =>
          setEntries((was) => {
            const next = new Map(was);
            next.delete(entry.key);
            return next;
          });
      },
      unread: (thread) => freshIn(seen, thread) > 0,
      fresh: (thread) => freshIn(seen, thread),
      saw: (threads) => {
        const fresh = threads.filter(
          (thread) => thread.replies.length !== (seen.get(thread.id) ?? 0),
        );
        if (fresh.length === 0) return;
        const next = new Map([
          ...seen,
          ...fresh.map(
            (thread) => [thread.id as string, thread.replies.length] as const,
          ),
        ]);
        writeKept(stash, Object.fromEntries(next));
        setSeen(next);
      },
      pins,
      showPins,
      inPanel,
      hold,
      onBoard,
      edits,
    }),
    [seen, stash, inPanel, onBoard, edits, pins],
  );
  return { board, entries: [...entries.values()] };
};

export const useCommented = (
  key: string,
  name: string,
  threads: readonly Thread[],
  open: (thread: ThreadId) => void,
): void => {
  const board = useContext(BoardCommentsContext);
  const opener = useRef(open);
  opener.current = open;
  const told = JSON.stringify(threads);
  const enter = board?.enter;
  useLayoutEffect(() => {
    if (enter === undefined || threads.length === 0) return;
    return enter({
      key,
      name,
      threads,
      open: (thread) => opener.current(thread),
    });
  }, [enter, key, name, told]);
};

const PANEL =
  "flex min-h-0 flex-col overflow-y-auto border border-line bg-paper floating-quiet shadow-card";

const SHEET_LOOK =
  "pointer-events-auto absolute inset-x-0 bottom-0 flex max-h-[75%] keyboard:max-h-full flex-col";

function CloseRow({
  title,
  onClose,
}: {
  readonly title: string;
  readonly onClose: () => void;
}) {
  return (
    <div
      data-dot-head=""
      className="sticky top-0 z-[1] flex flex-none items-center gap-2 bg-paper py-1"
    >
      <span className="min-w-0 flex-1 text-meta font-medium text-muted [overflow-wrap:anywhere]">
        {title}
      </span>
      <Tip detail={null} keys={null} text={CLOSE_WORDS}>
        <button
          type="button"
          aria-label={CLOSE_WORDS}
          className={glyphPressClass("row")}
          onClick={onClose}
        >
          <Icon name="x" size={14} />
        </button>
      </Tip>
    </div>
  );
}

export function Dimmed({ onTap }: { readonly onTap: (() => void) | null }) {
  return (
    <div
      data-scrim=""
      aria-hidden="true"
      className="pointer-events-auto absolute inset-0 dims-in bg-scrim"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onTap?.();
      }}
    />
  );
}

const useClosedOutside = (
  own: HTMLElement | null,
  also: HTMLElement | null,
  onClose: () => void,
): void => {
  const closing = useRef(onClose);
  closing.current = onClose;
  useEffect(() => {
    if (own === null) return;
    const pressed = (event: MouseEvent): void => {
      if (
        !(event.target instanceof Node) ||
        own.contains(event.target) ||
        also?.contains(event.target) === true
      )
        return;
      closing.current();
    };
    window.addEventListener("click", pressed, true);
    return () => window.removeEventListener("click", pressed, true);
  }, [own, also]);
};

const escaped =
  (onClose: () => void) =>
  (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

const boxFrom = (scroll: Scroll, words: HTMLElement, dot: HTMLElement): Box => {
  const card = dot.closest<HTMLElement>("[data-card]") ?? document.body;
  const block = scroll.box(words, card);
  const from = scroll.box(dot, card);
  return { ...block, x: block.x - from.x, y: block.y - from.y };
};

function DotThread({
  dot,
  bar,
  title,
  titled,
  name,
  threads,
  onClose,
  children,
}: {
  readonly dot: HTMLElement;
  readonly bar: Size | null;
  readonly title: string | null;
  readonly titled: ThreadId | null;
  readonly name: string;
  readonly threads: readonly Thread[];
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  useCanvasCamera();
  const seat = useCanvasSeat();
  const board = useContext(BoardCommentsContext);
  const scroll = useScroll();
  const [own, setOwn] = useState<HTMLDivElement | null>(null);
  const [held, setHeld] = useState<HTMLDivElement | null>(null);
  const size = {
    width: useSizeOf(own, scroll.size).width,
    height: useSizeOf(held, scroll.size).height,
  };
  const close = (): void => {
    onClose();
    focusKept(dot);
  };
  const wordsOn = dot.closest<HTMLElement>("[data-block]");
  const style =
    seat === null || seat.sheet !== null
      ? null
      : seat.besideOf(
          dot,
          { left: 0, top: DOT_SEEN_PX },
          DOT_SEEN_PX,
          size,
          bar,
          wordsOn === null ? null : boxFrom(scroll, wordsOn, dot),
        );
  const drawn =
    seat !== null &&
    (seat.sheet !== null || (style !== null && seat.layer !== null));
  const read = JSON.stringify(
    threads.map((thread) => [thread.id, thread.replies.length]),
  );
  const saw = board?.saw;
  useEffect(() => {
    if (drawn) saw?.(threads);
  }, [read, saw, drawn]);
  useEffect(() => {
    if (own !== null && !own.contains(document.activeElement)) focusKept(own);
  }, [own]);
  useClosedOutside(own, dot, onClose);
  const sheeted = seat !== null && seat.sheet !== null && size.height > 0;
  useLayoutEffect(() => {
    if (sheeted) seat.bringAbove(dot, size.height);
  }, [sheeted]);
  if (seat === null) return null;
  const panel = (
    <div
      ref={setOwn}
      data-dot-thread=""
      role="dialog"
      aria-label={name}
      tabIndex={-1}
      className={cx(PANEL, "w-80 max-w-full rounded-card px-2 outline-none")}
      onKeyDown={escaped(close)}
    >
      <div
        ref={setHeld}
        data-dot-held=""
        className={cx(
          "flex flex-none flex-col",
          seat.sheet !== null && "pb-[var(--safe-area-inset-bottom)]",
        )}
      >
        {title === null ? null : <CloseRow title={title} onClose={close} />}
        <BoxedContext.Provider value={true}>
          <TitledContext.Provider value={titled}>
            {children}
          </TitledContext.Provider>
        </BoxedContext.Provider>
      </div>
    </div>
  );
  if (seat.sheet !== null)
    return createPortal(
      <>
        <Dimmed onTap={close} />
        <div
          className={cx(
            SHEET_LOOK,
            "[&>[data-dot-thread]]:w-full [&>[data-dot-thread]]:rounded-b-none",
          )}
        >
          {panel}
        </div>
      </>,
      seat.sheet,
    );
  if (style === null || seat.layer === null) return null;
  return createPortal(
    <div className="pointer-events-auto absolute flex flex-col" style={style}>
      {panel}
    </div>,
    seat.layer,
  );
}

export type Mark = {
  readonly id: string;
  readonly state: "draft" | "sent" | "resolved";
  readonly replies: number;
};

export const marksOf = (
  threads: readonly Thread[],
  drafts: readonly Draft[],
): readonly Mark[] => [
  ...threads.map((thread): Mark => ({
    id: thread.id,
    state: thread.resolved === null ? "sent" : "resolved",
    replies: thread.replies.length,
  })),
  ...drafts.map((draft): Mark => ({
    id: draft.id,
    state: "draft",
    replies: 0,
  })),
];

const NEW_MARK: Mark = { id: "new", state: "draft", replies: 0 };

const PIN_LOOK: Readonly<Record<Mark["state"], string>> = {
  draft: "border border-solid border-accent bg-paper text-accent",
  sent: "border border-solid border-accent bg-accent text-accent-foreground",
  resolved: "border border-solid border-line-strong bg-paper text-muted",
};

const PIN_PRESS = cx(
  "absolute top-0 right-[calc(var(--pin-step)*var(--pin-index))] flex size-6 cursor-pointer items-center justify-center rounded-full outline-none touch:size-11",
  "group",
);

const PIN_SEEN = cx(
  "pointer-events-none flex size-6 items-center justify-center rounded-full rounded-bl-[3px] font-mono text-fact shadow-card",
  "group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-focus",
  "group-aria-expanded:outline-2 group-aria-expanded:outline-offset-2 group-aria-expanded:outline-focus",
  "group-aria-[current=true]:outline-2 group-aria-[current=true]:outline-offset-2 group-aria-[current=true]:outline-focus",
);

const factsOf = (mark: Mark, unread: boolean): string =>
  [
    mark.state,
    ...(mark.replies === 0
      ? []
      : [mark.replies === 1 ? "1 reply" : `${mark.replies} replies`]),
    ...(unread ? ["a reply not yet read"] : []),
  ].join(" · ");

export function Dotted({
  spot,
  place,
  bar,
  where,
  marks,
  threads,
  open,
  onToggle,
  onClose,
  children,
}: {
  readonly spot: string;
  readonly place: string;
  readonly bar: Size | null;
  readonly where: string;
  readonly marks: readonly Mark[];
  readonly threads: readonly Thread[];
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const board = useContext(BoardCommentsContext);
  const numbers = useContext(NumbersContext);
  const seat = useCanvasSeat();
  useCanvasScale();
  const grow = 1 / Math.min(1, seat === null ? 1 : seat.scale);
  const [dot, setDot] = useState<HTMLButtonElement | null>(null);
  const unreadOf = (mark: Mark): boolean =>
    board !== null &&
    threads.some((thread) => thread.id === mark.id && board.unread(thread));
  const shown = marks.length === 0 ? [NEW_MARK] : marks;
  const numberOf = (mark: Mark): number | undefined =>
    mark === NEW_MARK ? numbers.size + 1 : numbers.get(mark.id);
  const on = `on ${where}`;
  const alone =
    marks.length === 1
      ? (threads.find((thread) => thread.id === marks[0]!.id) ?? null)
      : null;
  const title = alone === null ? `On ${where}` : onLine(alone);
  if (board !== null && !board.pins && !open) return null;
  return (
    <>
      <div
        data-comment-pins={spot}
        className={cx(
          "flex size-6 flex-none [--pin-step:22px] touch:size-11 touch:[--pin-step:44px]",
          place,
        )}
        style={{ transform: `scale(${grow})` }}
      >
        {shown.map((mark, index) => {
          const number = numberOf(mark);
          const unread = unreadOf(mark);
          const words =
            mark === NEW_MARK
              ? `New comment ${on}`
              : `Comment ${number ?? ""} (${factsOf(mark, unread)}) ${on}`;
          return (
            <Tip detail={null} keys={null} key={mark.id} text={words}>
              <button
                ref={index === 0 ? setDot : undefined}
                type="button"
                data-comment-pin={mark.id}
                data-state={mark.state}
                data-comment-dot={index === 0 ? spot : undefined}
                data-unread={
                  index === 0 && shown.some(unreadOf) ? "" : undefined
                }
                aria-expanded={open || board?.inPanel === mark.id}
                aria-current={board?.inPanel === mark.id ? "true" : undefined}
                aria-label={words}
                className={PIN_PRESS}
                style={{ "--pin-index": index } as CSSProperties}
                onClick={(event) => {
                  event.stopPropagation();
                  if (
                    board !== null &&
                    board.listed &&
                    mark.state !== "draft"
                  ) {
                    board.hold(mark.id);
                    seat?.bring(event.currentTarget);
                    return;
                  }
                  if (!open && dot !== null) seat?.bring(dot);
                  onToggle();
                }}
              >
                <span className={cx(PIN_SEEN, PIN_LOOK[mark.state])}>
                  {mark.state === "resolved" ? (
                    <Icon name="check" size={12} />
                  ) : (
                    number
                  )}
                </span>
                {unread ? (
                  <span
                    className={cx(
                      "pointer-events-none absolute top-[calc(50%-14px)] right-[calc(50%-14px)] size-2.5 rounded-full ring-2 ring-card",
                      WAITS.dot,
                    )}
                  />
                ) : null}
              </button>
            </Tip>
          );
        })}
      </div>
      {open && dot !== null ? (
        <DotThread
          dot={dot}
          bar={bar}
          title={marks.length === 0 ? null : title}
          titled={alone?.id ?? null}
          name={`Comments ${on}`}
          threads={threads}
          onClose={onClose}
        >
          {children}
        </DotThread>
      ) : null}
    </>
  );
}
