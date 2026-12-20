import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import { Icon } from "../kit/icons";
import { Kbd, pressClass } from "../kit/primitives";
import { COMMENT_KEY, ownsLetters } from "../shell/keys";
import { NotesContext } from "./diff";

type Picked = { readonly quote: string; readonly range: Range };

export type Box = {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
};

export type Size = { readonly width: number; readonly height: number };

export type At = { readonly left: number; readonly top: number };

type Placing = (over: Box, own: Size, room: Box) => At;

const GAP = 6;

const EDGE = 8;

const inside = (want: number, own: number, from: number, to: number): number =>
  Math.max(from + EDGE, Math.min(want, to - own - EDGE));

export const roomOf = (pane: Box, view: Size): Box => ({
  left: Math.max(0, pane.left),
  top: Math.max(0, pane.top),
  right: Math.min(view.width, pane.right),
  bottom: Math.min(view.height, pane.bottom),
});

export const pressAt: Placing = (over, own, room) => {
  const above = over.top - own.height - GAP;
  const top = above < room.top + EDGE ? over.bottom + GAP : above;
  return {
    left: inside(over.right + GAP, own.width, room.left, room.right),
    top: inside(top, own.height, room.top, room.bottom),
  };
};

const pickedIn = (log: HTMLElement): Picked | null => {
  const selection = log.ownerDocument.getSelection();
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0)
    return null;
  if (!log.contains(selection.anchorNode) || !log.contains(selection.focusNode))
    return null;
  const quote = selection.toString().trim();
  if (quote === "") return null;
  return { quote, range: selection.getRangeAt(0).cloneRange() };
};

const selectionBox = (range: Range): Box => {
  const box = range.getBoundingClientRect();
  const frame = range.startContainer.ownerDocument?.defaultView?.frameElement;
  if (!(frame instanceof HTMLElement) || frame.offsetWidth === 0) return box;
  const inPage = frame.getBoundingClientRect();
  const scale = inPage.width / frame.offsetWidth;
  return {
    left: inPage.left + box.left * scale,
    right: inPage.left + box.right * scale,
    top: inPage.top + box.top * scale,
    bottom: inPage.top + box.bottom * scale,
  };
};

function Floating({
  over,
  pane,
  children,
}: {
  readonly over: Range;
  readonly pane: HTMLElement;
  readonly children: ReactNode;
}) {
  const own = useRef<HTMLDivElement | null>(null);
  const [at, setAt] = useState<At | null>(null);
  useLayoutEffect(() => {
    const node = own.current;
    const view = node?.ownerDocument.defaultView ?? null;
    if (node === null || view === null) return;
    const measure = (): void => {
      const size = node.getBoundingClientRect();
      const next = pressAt(
        selectionBox(over),
        size,
        roomOf(pane.getBoundingClientRect(), {
          width: view.innerWidth,
          height: view.innerHeight,
        }),
      );
      setAt((was) =>
        was !== null && was.left === next.left && was.top === next.top
          ? was
          : next,
      );
    };
    measure();
    view.addEventListener("resize", measure);
    node.ownerDocument.addEventListener("scroll", measure, true);
    return () => {
      view.removeEventListener("resize", measure);
      node.ownerDocument.removeEventListener("scroll", measure, true);
    };
  }, [over, pane, children]);
  return (
    <div
      ref={own}
      className="fixed z-[var(--z-menu)] rounded-press bg-surface shadow-pop"
      style={at === null ? { left: 0, top: 0, visibility: "hidden" } : at}
    >
      {children}
    </div>
  );
}

export function Quoting({
  log,
}: {
  readonly log: RefObject<HTMLElement | null>;
}) {
  const quote = useContext(NotesContext)?.quote;
  return quote ? <ChatSelection log={log} quote={quote} /> : null;
}

function ChatSelection({
  log,
  quote,
}: {
  readonly log: RefObject<HTMLElement | null>;
  readonly quote: (words: string) => boolean;
}) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const element = log.current;
  useEffect(() => {
    const pane = log.current;
    if (!pane) return;
    const doc = pane.ownerDocument;
    const read = (): void => setPicked(pickedIn(pane));
    doc.addEventListener("selectionchange", read);
    return () => doc.removeEventListener("selectionchange", read);
  }, [log]);
  if (!element || !picked) return null;
  return (
    <QuotePress
      picked={picked}
      pane={element}
      onQuote={quote}
      clear={() => setPicked(null)}
    />
  );
}

function QuotePress({
  picked,
  pane,
  onQuote,
  clear,
}: {
  readonly picked: Picked;
  readonly pane: HTMLElement;
  readonly onQuote: (words: string) => boolean;
  readonly clear: () => void;
}) {
  const comment = (): void => {
    const selection = pane.ownerDocument.getSelection();
    selection?.removeAllRanges();
    if (!onQuote(picked.quote)) {
      selection?.addRange(picked.range);
      return;
    }
    clear();
  };
  useEffect(() => {
    const keyed = (event: KeyboardEvent): void => {
      if (
        event.defaultPrevented ||
        event.key.toLowerCase() !== COMMENT_KEY.toLowerCase()
      )
        return;
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.isComposing ||
        ownsLetters(event.target)
      )
        return;
      event.preventDefault();
      comment();
    };
    const doc = pane.ownerDocument;
    doc.addEventListener("keydown", keyed);
    return () => doc.removeEventListener("keydown", keyed);
  });
  return <SelectionPress over={picked.range} pane={pane} onComment={comment} />;
}

export function SelectionPress({
  over,
  pane,
  onComment,
}: {
  readonly over: Range;
  readonly pane: HTMLElement;
  readonly onComment: () => void;
}) {
  return createPortal(
    <Floating over={over} pane={pane}>
      <button
        type="button"
        aria-label="Comment on the selection"
        aria-keyshortcuts={COMMENT_KEY}
        className={`${pressClass("quiet")} select-none`}
        data-quote-press=""
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.stopPropagation();
          onComment();
        }}
      >
        <Icon name="comment" size={14} />
        Comment
        <Kbd>{COMMENT_KEY}</Kbd>
      </button>
    </Floating>,
    pane.ownerDocument.body,
  );
}
