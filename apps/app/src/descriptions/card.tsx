import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import {
  commentWhere,
  RegionId,
  WHOLE,
  type CardAbout,
  type Erased,
  type On,
  type PlacedCard,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { ProposalView } from "../../../../packages/view/src/index";
import { LOOK_SHOWS } from "../asks/keys";
import { CardComments } from "../comments/card";
import { Dimmed } from "../comments/dots";
import { onIn, selectedOn } from "../comments/element";
import { cx, Icon, type IconName } from "../kit/icons";
import { useOffered } from "../kit/offered";
import { capture } from "../kit/pointer";
import { Loader } from "../kit/loader";
import {
  ARROW_WAYS,
  arrowStep,
  CARRY_SLOP,
  FOCUS_RING,
} from "../kit/primitives";
import { Tip } from "../kit/tip";
import { COMMENT_KEY, isEditable, ownerOf, ownsLetters } from "../shell/keys";
import type { Size } from "../kit/measure";
import { useScroll, useSizeOf } from "../transcript/scroll";
import { SelectionPress } from "../transcript/quote";
import { BoardCommentsContext } from "../comments/context";
import { useWords } from "../transcript/markdown";
import { useLive } from "./live";
import {
  CARD_WORDS_SELECT,
  cardKeyOf,
  onCardWords,
  SELECTED_RING,
  selectsWords,
  StandingContext,
  useCanvasCamera,
  useCanvasSeat,
  useSelection,
  wordsSelectedIn,
  type CanvasSeat,
  type InFlow,
  type Selected,
} from "./selection";

export type How = "pointer" | "keyboard" | "press";

export type Commenter = (how: How, on: On) => void;

export type StandIn =
  | { readonly drawn: ReactNode; readonly bar: "instead" }
  | {
      readonly drawn: ReactNode;
      readonly bar: "with";
      readonly beside: HTMLElement | null;
      readonly close: () => void;
    };

type CardKeys = (event: KeyboardEvent<HTMLElement>) => void;

export type CardSeat = {
  readonly keys: RefObject<CardKeys | null>;
  readonly selected: boolean;
  readonly inner: On | null;
  readonly pick: (inner: On | null) => void;
  readonly claim: (commenter: Commenter | null) => void;
  readonly standIn: (instead: StandIn | null) => void;
  readonly bar: Size | null;
  readonly offerWords: (words: string | null) => void;
};

const CardContext = createContext<CardSeat | null>(null);

export const useCard = (): CardSeat => {
  const seat = useContext(CardContext);
  if (seat === null)
    throw new Error(
      "A drawing is commented on through the card that holds it.",
    );
  return seat;
};

export const useCardSelected = (): boolean =>
  useContext(CardContext)?.selected ?? false;

export const useCardSeat = (): CardSeat | null => useContext(CardContext);

export const InOneCard = createContext<string | null>(null);

export const useOneCardTitle = (): string | null => useContext(InOneCard);

export const useCardKeys = (keys: {
  readonly ref: RefObject<HTMLElement | null>;
  readonly onKeyDown: CardKeys;
}) => {
  const seat = useCardSeat();
  const card = useOneCardTitle() === null ? seat : null;
  const { commenting, picked } = useSelection();
  const selected =
    card !== null && card.selected && card.inner === null && !commenting;
  useLayoutEffect(() => {
    const root = keys.ref.current;
    if (root === null || card === null) return;
    const focused = root.ownerDocument.activeElement;
    if (selected && !root.contains(focused))
      root.focus({ preventScroll: true });
    if (!selected && focused instanceof HTMLElement && root.contains(focused))
      focused.blur();
  }, [selected]);
  useLayoutEffect(() => {
    if (!selected || keys.ref.current === null) return;
    card.keys.current = keys.onKeyDown;
    return () => {
      card.keys.current = null;
    };
  }, [selected, keys.onKeyDown]);
  const onFocus = (event: FocusEvent<HTMLElement>) => {
    if (
      seat !== null &&
      !seat.selected &&
      !commenting &&
      picked.length < 2 &&
      event.target.matches(":focus-visible")
    )
      seat.pick(null);
  };
  return {
    ref: keys.ref,
    onFocus,
    onKeyDown: card === null || selected ? keys.onKeyDown : undefined,
  };
};

export const useCommentClaim = (seat: CardSeat, commenter: Commenter): void => {
  const held = useRef(commenter);
  held.current = commenter;
  useLayoutEffect(() => {
    seat.claim((how, on) => held.current(how, on));
    return () => seat.claim(null);
  }, [seat.claim]);
};

const PRESSES =
  "button, a, input, textarea, select, label, summary, iframe, video, [contenteditable], [role=button]";

const landsInside = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  target.closest(
    "[data-comment-target], [data-spot-layer], [data-composer], [data-card-bar], [data-comment-pins], [data-dot-thread], [data-spot-box], [data-spot-pin], [data-quote-press]",
  ) !== null;

export type CardShape = {
  readonly tendy: TendyId;
  readonly about: CardAbout;
  readonly name: string;
  readonly proposals: readonly ProposalView[];
  readonly erases: Erased | null;
  readonly as: "section" | "article" | "div";
  readonly look: string;
  readonly marks: Readonly<Record<`data-${string}` | `aria-${string}`, string>>;
  readonly children: ReactNode;
};

const CHANGES: Readonly<
  Record<ProposalView["change"], (name: string) => string>
> = { add: (name) => `adds "${name}"`, remove: (name) => `removes "${name}"` };

export const changeWords = (proposal: ProposalView, name: string): string =>
  CHANGES[proposal.change](name);

export const regionErased = (
  region: string,
  kind: "drawn" | "region",
): Erased | null => {
  const parsed = RegionId.parse(region);
  return parsed.kind === "id" ? { kind, region: parsed.id } : null;
};

const erasesNow = (shape: CardShape, arranges: boolean): Erased | null =>
  arranges && shape.proposals.length === 0 ? shape.erases : null;

type Point = { readonly x: number; readonly y: number };

const placedCardOf = (erases: Erased): PlacedCard =>
  erases.kind === "note"
    ? { kind: "note", name: erases.name }
    : { kind: "region", region: erases.region };

const placesNow = (
  shape: CardShape,
  arranges: boolean,
  seat: CanvasSeat | null,
): PlacedCard | null => {
  const erases = erasesNow(shape, arranges);
  return erases === null || seat === null ? null : placedCardOf(erases);
};

const STILL_BAR: Point = { x: 0, y: 0 };

const AS_THE_COLUMN_PUTS_IT: InFlow = { lowered: 0, aside: 0 };

const standingStyle = (
  placed: Point | null,
  carried: { readonly from: Point; readonly at: Point } | null,
  { lowered, aside }: InFlow,
): CSSProperties => {
  if (placed !== null)
    return carried === null
      ? { left: placed.x, top: placed.y }
      : { left: carried.at.x, top: carried.at.y };
  const stood = {
    marginTop: lowered === 0 ? undefined : lowered,
    left: aside === 0 ? undefined : aside,
  };
  return carried === null
    ? stood
    : {
        ...stood,
        transform: `translate(${carried.at.x - carried.from.x}px, ${carried.at.y - carried.from.y}px)`,
      };
};

const wholeAt = (at: Point): Point => ({
  x: Math.round(at.x),
  y: Math.round(at.y),
});

export const regionAbout = (region: string, name: string): CardAbout => {
  const parsed = RegionId.parse(region);
  return parsed.kind === "id"
    ? { kind: "region", region: parsed.id }
    : { kind: "part", name };
};

const pressedOn = (target: EventTarget, card: HTMLElement): boolean => {
  const press = target instanceof Element ? target.closest(PRESSES) : null;
  return press !== null && press !== card && card.contains(press);
};

const BAR_PRESS_PX = 28;

const BAR_STEP_PX = 2;

const BAR_FRAME_PX = 6;

const BAR_LIFT_PX = 16;

const BAR_INSIDE_PX = 6;

const barSizeOf = (presses: number): Size => ({
  width: presses * BAR_PRESS_PX + (presses - 1) * BAR_STEP_PX + BAR_FRAME_PX,
  height: BAR_PRESS_PX + BAR_FRAME_PX,
});

function BarPress({
  glyph,
  words,
  keys,
  going,
  off,
  onPress,
}: {
  readonly glyph: IconName;
  readonly words: string;
  readonly keys: string | null;
  readonly going: boolean;
  readonly off: boolean;
  readonly onPress: (how: How) => void;
}) {
  return (
    <Tip detail={null} text={words} keys={keys}>
      <button
        type="button"
        aria-label={words}
        aria-busy={going || undefined}
        disabled={off}
        className={cx(
          "flex size-7 cursor-pointer items-center justify-center rounded-press text-ink hover:bg-hover disabled:cursor-default touch:size-11",
          FOCUS_RING,
        )}
        onClick={(event) =>
          onPress(event.detail === 0 ? "keyboard" : "pointer")
        }
      >
        {going ? <Loader /> : <Icon name={glyph} size={14} />}
      </button>
    </Tip>
  );
}

const notCopied = (name: string, why: unknown): string => {
  const reason = why instanceof Error ? why.message : String(why);
  return `The words of ${name} were not copied: ${reason.endsWith(".") ? reason : `${reason}.`}`;
};

function CopyWords({
  name,
  words,
}: {
  readonly name: string;
  readonly words: string;
}) {
  const { copy, notice } = useWords();
  const copied = (): void =>
    void copy(words).then(
      () => notice({ words: `Copied the words of ${name}`, tone: "info" }),
      (why: unknown) => notice({ words: notCopied(name, why), tone: "error" }),
    );
  return (
    <BarPress
      keys={null}
      glyph="copy"
      going={false}
      off={false}
      words={`Copy the words of ${name}`}
      onPress={copied}
    />
  );
}

function Erase({
  shape,
  card,
  erases,
  onRefused,
}: {
  readonly shape: CardShape;
  readonly card: HTMLElement | null;
  readonly erases: Erased;
  readonly onRefused: (words: string | null) => void;
}) {
  const live = useLive();
  const [going, setGoing] = useState(false);
  const erased = (): void => {
    onRefused(null);
    setGoing(true);
    void Promise.resolve(
      live.act({ kind: "erase", tendy: shape.tendy, card: erases }),
    )
      .then(() => card?.blur())
      .catch((why: unknown) =>
        onRefused(why instanceof Error ? why.message : String(why)),
      )
      .finally(() => setGoing(false));
  };
  return (
    <BarPress
      keys={null}
      glyph="trash"
      words={`Delete "${shape.name}"`}
      going={going}
      off={going}
      onPress={erased}
    />
  );
}

type Carried = {
  readonly pointer: number;
  readonly from: Point;
  readonly at: Point;
  readonly moved: boolean;
};

type Placing = {
  readonly places: PlacedCard;
  readonly standing: Point | null;
  readonly keyed: boolean;
  readonly carry: (
    carried: { readonly from: Point; readonly at: Point } | null,
  ) => void;
  readonly send: (at: Point | null, keyed: boolean) => void;
  readonly carried: Point;
};

function Move({
  shape,
  card,
  seat,
  placing,
  onRefused,
}: {
  readonly shape: CardShape;
  readonly card: HTMLElement | null;
  readonly seat: CanvasSeat;
  readonly placing: Placing;
  readonly onRefused: (words: string | null) => void;
}) {
  const live = useLive();
  const carried = useRef<Carried | null>(null);
  const standing = (): Point | null =>
    placing.standing ?? (card === null ? null : seat.at(card));
  const sent = (at: Point, keyed: boolean): void => {
    onRefused(null);
    seat.stay();
    placing.send(at, keyed);
    void Promise.resolve(
      live.act({
        kind: "place",
        tendy: shape.tendy,
        place: { card: placing.places, ...at },
      }),
    ).catch((why: unknown) => {
      placing.send(null, false);
      onRefused(why instanceof Error ? why.message : String(why));
    });
  };
  const reached = (
    held: Carried,
    event: PointerEvent<HTMLButtonElement>,
  ): Point =>
    wholeAt({
      x: held.at.x + (event.clientX - held.from.x) / seat.scale,
      y: held.at.y + (event.clientY - held.from.y) / seat.scale,
    });
  const pressed = (event: PointerEvent<HTMLButtonElement>): void => {
    const at = standing();
    if (event.button !== 0 || at === null) return;
    capture(event.currentTarget, event.pointerId);
    carried.current = {
      pointer: event.pointerId,
      from: { x: event.clientX, y: event.clientY },
      at,
      moved: false,
    };
  };
  const moved = (event: PointerEvent<HTMLButtonElement>): void => {
    const held = carried.current;
    if (held === null || held.pointer !== event.pointerId) return;
    if (
      !held.moved &&
      Math.hypot(event.clientX - held.from.x, event.clientY - held.from.y) <
        CARRY_SLOP
    )
      return;
    if (!held.moved) seat.stay();
    carried.current = { ...held, moved: true };
    placing.carry({ from: held.at, at: reached(held, event) });
  };
  const released = (event: PointerEvent<HTMLButtonElement>): void => {
    const held = carried.current;
    if (held === null || held.pointer !== event.pointerId) return;
    carried.current = null;
    placing.carry(null);
    if (held.moved) sent(reached(held, event), false);
  };
  const keyed = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const way = ARROW_WAYS[event.key];
    const at = standing();
    if (way === undefined || at === null) return;
    event.preventDefault();
    event.stopPropagation();
    const step = arrowStep(event.shiftKey);
    sent(wholeAt({ x: at.x + way.x * step, y: at.y + way.y * step }), true);
  };
  const words = `Move "${shape.name}"`;
  return (
    <Tip detail={null} keys={null} text={words}>
      <button
        type="button"
        aria-label={words}
        autoFocus={placing.keyed}
        className={cx(
          "flex size-7 cursor-grab touch-none items-center justify-center rounded-press text-ink hover:bg-hover active:cursor-grabbing touch:size-11",
          FOCUS_RING,
        )}
        onPointerDown={pressed}
        onPointerMove={moved}
        onPointerUp={released}
        onPointerCancel={released}
        onKeyDown={keyed}
      >
        <Icon name="grip" size={14} />
      </button>
    </Tip>
  );
}

function Bar({
  shape,
  commentWords,
  card,
  seat,
  commentable,
  commenting,
  words,
  instead,
  size,
  placing,
  onOwn,
  onComment,
}: {
  readonly shape: CardShape;
  readonly commentWords: string;
  readonly card: HTMLElement | null;
  readonly seat: CanvasSeat | null;
  readonly commentable: boolean;
  readonly commenting: boolean;
  readonly words: string | null;
  readonly instead: StandIn | null;
  readonly size: Size;
  readonly placing: Placing | null;
  readonly onOwn: (own: HTMLDivElement | null) => void;
  readonly onComment: (how: How) => void;
}) {
  useCanvasCamera();
  const arranges = useOffered().arrangeBoards;
  const [refused, setRefused] = useState<string | null>(null);
  const scroll = useScroll();
  const [composing, setComposing] = useState<HTMLDivElement | null>(null);
  const composed = useSizeOf(composing, scroll.size);
  const erasing = erasesNow(shape, arranges);
  const barAt =
    seat === null || card === null
      ? null
      : seat.barOf(card, size, placing?.carried ?? STILL_BAR);
  const beside =
    instead !== null && instead.bar === "with" ? instead.beside : null;
  const composerAt =
    seat === null || card === null
      ? null
      : seat.composerOf(card, size, composed, beside);
  const floating =
    instead !== null && instead.bar === "with" ? instead.drawn : null;
  const roomAbove =
    seat === null && card !== null ? scroll.roomAbove(card) : null;
  const flipped = roomAbove !== null && roomAbove < BAR_LIFT_PX;
  const barTop = flipped ? BAR_INSIDE_PX : -BAR_LIFT_PX;
  const besideBox =
    seat === null && card !== null && beside !== null
      ? scroll.box(beside, card)
      : null;
  const besideTop =
    besideBox === null
      ? null
      : Math.max(
          besideBox.y + besideBox.height + BAR_STEP_PX,
          barTop + size.height + BAR_STEP_PX,
        );
  const placedFloating = (): ReactNode => {
    if (besideTop !== null) return null;
    if (floating === null || seat === null) return floating;
    if (barAt === null || composerAt === null) return null;
    return (
      <div
        ref={setComposing}
        data-composer-at=""
        className="absolute w-80"
        style={{
          left: composerAt.left - Number(barAt.left),
          top: composerAt.top - Number(barAt.top),
          maxWidth: composerAt.maxWidth,
        }}
      >
        {floating}
      </div>
    );
  };
  const toolbar = commenting ? null : (
    <div
      role="toolbar"
      aria-label={`What you can do with ${shape.name}`}
      className="flex items-center gap-0.5 rounded-press border border-line bg-paper p-0.5 floating-quiet shadow-card"
    >
      {commentable ? (
        <BarPress
          glyph="comment"
          going={false}
          off={false}
          words={commentWords}
          keys={COMMENT_KEY}
          onPress={onComment}
        />
      ) : null}
      {words === null ? null : <CopyWords name={shape.name} words={words} />}
      {placing === null || seat === null ? null : (
        <Move
          shape={shape}
          card={card}
          seat={seat}
          placing={placing}
          onRefused={setRefused}
        />
      )}
      {erasing === null ? null : (
        <Erase
          shape={shape}
          card={card}
          erases={erasing}
          onRefused={setRefused}
        />
      )}
    </div>
  );
  const drawn = (
    <div
      ref={onOwn}
      data-card-bar={commenting ? undefined : ""}
      className="flex max-w-[320px] flex-col items-end gap-1"
    >
      {instead !== null && instead.bar === "instead" ? instead.drawn : toolbar}
      {placedFloating()}
      {refused === null ? null : (
        <p
          role="alert"
          className="m-0 rounded-press border border-line bg-paper px-2 py-1 text-meta text-red floating-quiet shadow-card"
        >
          {refused}
        </p>
      )}
    </div>
  );
  if (
    seat !== null &&
    seat.strip !== null &&
    instead !== null &&
    instead.bar === "instead"
  )
    return createPortal(instead.drawn, seat.strip);
  if (
    instead === null &&
    (commenting ||
      (!commentable && erasing === null && placing === null && words === null))
  )
    return null;
  if (seat === null)
    return (
      <>
        <div
          data-bar-inside={flipped ? "" : undefined}
          className="absolute right-2 z-[2]"
          style={{ top: barTop }}
        >
          {drawn}
        </div>
        {besideTop === null ? null : (
          <div
            data-composer-at=""
            className="absolute right-2 z-[2] w-80 max-w-[calc(100%-16px)]"
            style={{ top: besideTop }}
          >
            {floating}
          </div>
        )}
      </>
    );
  if (barAt === null || seat.layer === null) return null;
  return createPortal(
    <>
      {seat.sheet !== null && instead !== null && instead.bar === "with" ? (
        <Dimmed onTap={instead.close} />
      ) : null}
      <div className="pointer-events-auto absolute" style={barAt}>
        {drawn}
      </div>
    </>,
    seat.layer,
  );
}

const commentWordsOf = (shape: CardShape, inner: On | null): string =>
  inner === null
    ? `Comment on ${shape.name}`
    : `Comment on ${commentWhere({ ...shape.about, on: inner }, shape.name)}`;

function Selectable({ shape }: { readonly shape: CardShape }) {
  const { selected, picked, select, toggle, drop, known, adds, commenting } =
    useSelection();
  const seat = useCanvasSeat();
  const key = cardKeyOf(shape.tendy, shape.about);
  const mine = selected !== null && selected.card === key;
  const ringed = picked.some((one) => one.card === key) && !commenting;
  const inner = mine ? selected.inner : null;
  const pickOf = (next: On | null): Selected => ({
    card: key,
    tendy: shape.tendy,
    about: shape.about,
    inner: next,
  });
  useEffect(() => known(pickOf(null)), [key, known]);
  const element = useRef<HTMLElement | null>(null);
  const fromWordsPress = useRef(false);
  const board = useContext(BoardCommentsContext);
  const [range, setRange] = useState<Range | null>(null);
  const [claimed, setClaimed] = useState<Commenter | null>(null);
  const offered = useOffered();
  const commentable =
    offered.commentPages && (shape.about.kind !== "page" || claimed !== null);
  const [writing, setWriting] = useState<On | null>(null);
  const [instead, setInstead] = useState<StandIn | null>(null);
  const [words, setWords] = useState<string | null>(null);
  const scroll = useScroll();
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  const barSize = useSizeOf(bar, scroll.size);
  useEffect(() => {
    if (!mine) setWriting(null);
  }, [mine]);
  const held = useRef(ringed);
  held.current = picked.some((one) => one.card === key);
  const seated = useRef(seat);
  seated.current = seat;
  useEffect(
    () => () => {
      if (!held.current) return;
      drop(key);
      if (
        document.activeElement === null ||
        document.activeElement === document.body
      )
        seated.current?.land();
    },
    [drop, key],
  );
  const startComment = (how: How, on: On): void => {
    board?.showPins(true);
    if (range !== null) {
      setRange(null);
      element.current?.ownerDocument.getSelection()?.removeAllRanges();
    }
    if (claimed !== null) return claimed(how, on);
    setWriting(on);
  };
  const comment = (how: How): void => {
    if (element.current !== null) seat?.bring(element.current);
    startComment(how, inner ?? WHOLE);
  };
  const claim = useCallback(
    (commenter: Commenter | null): void => setClaimed(() => commenter),
    [],
  );
  const keys = useRef<CardKeys | null>(null);
  const given: CardSeat = {
    keys,
    selected: mine,
    inner,
    pick: (next) => select(pickOf(next)),
    claim,
    standIn: setInstead,
    bar: bar === null ? null : barSize,
    offerWords: setWords,
  };
  const places = placesNow(shape, offered.arrangeBoards, seat);
  const keptAt =
    places === null || seat === null ? null : seat.placeOf(shape.tendy, places);
  const [carried, setCarried] = useState<{
    readonly from: Point;
    readonly at: Point;
  } | null>(null);
  const [sent, setSent] = useState<{
    readonly at: Point;
    readonly keyed: boolean;
  } | null>(null);
  useEffect(() => setSent(null), [keptAt?.x, keptAt?.y]);
  const standsAt = sent?.at ?? keptAt;
  const { stands, moved } = useContext(StandingContext);
  const drawnAs = element.current;
  const yielded = drawnAs === null ? undefined : stands.placed.get(drawnAs);
  const standsHere =
    standsAt !== null &&
    yielded !== undefined &&
    yielded.wanted.x === standsAt.x &&
    yielded.wanted.y === standsAt.y
      ? yielded.at
      : standsAt;
  const placing: Placing | null =
    places === null
      ? null
      : {
          places,
          standing: standsHere,
          keyed: sent?.keyed ?? false,
          carry: setCarried,
          send: (at, keyed) => setSent(at === null ? null : { at, keyed }),
          carried:
            carried === null || standsAt !== null
              ? { x: 0, y: 0 }
              : {
                  x: carried.at.x - carried.from.x,
                  y: carried.at.y - carried.from.y,
                },
        };
  const presses = [
    commentable,
    words !== null,
    places !== null,
    erasesNow(shape, offered.arrangeBoards) !== null,
  ].filter((one) => one).length;
  const selecting = (card: HTMLElement): void => {
    select(pickOf(null));
    if (presses > 0) seat?.roomFor(card, barSizeOf(presses));
  };
  const inWords = (card: HTMLElement): void => {
    const on = selectedOn(card);
    if (on === null) return setRange(null);
    setRange(card.ownerDocument.getSelection()!.getRangeAt(0).cloneRange());
    if (!mine || JSON.stringify(on) !== JSON.stringify(inner))
      select(pickOf(on));
  };
  const wordsHeld = useRef(inWords);
  wordsHeld.current = inWords;
  useEffect(() => {
    const changed = (): void => {
      const card = element.current;
      if (card === null || fromWordsPress.current) return;
      if (ownsLetters(document.activeElement) || !wordsSelectedIn(card))
        return setRange(null);
      wordsHeld.current(card);
    };
    document.addEventListener("selectionchange", changed);
    return () => document.removeEventListener("selectionchange", changed);
  }, []);
  const pressed = (event: MouseEvent<HTMLElement>): void => {
    const fromWords = fromWordsPress.current;
    fromWordsPress.current = false;
    if (fromWords && wordsSelectedIn(event.currentTarget) && !commenting)
      return inWords(event.currentTarget);
    if (commenting && seat !== null) return pressedToComment(event);
    if (pressedOn(event.target, event.currentTarget)) return;
    if (adds(event)) return toggle(pickOf(null));
    if (!mine) return selecting(event.currentTarget);
    if (inner !== null) select(pickOf(null));
  };
  const commentPressed = (event: MouseEvent<HTMLElement>): void => {
    const target =
      event.target instanceof Node
        ? onIn(event.currentTarget, event.target, "")
        : WHOLE;
    const on = selectedOn(event.currentTarget) ?? target;
    select(pickOf(on.kind === "element" ? on : null));
    startComment("press", on);
  };
  const pressedToComment = (event: MouseEvent<HTMLElement>): void => {
    if (
      !commentable ||
      landsInside(event.target) ||
      pressedOn(event.target, event.currentTarget)
    )
      return;
    commentPressed(event);
  };
  const turnedOn = useRef(commenting);
  useEffect(() => {
    const was = turnedOn.current;
    turnedOn.current = commenting;
    if (!commenting || was || !held.current || !commentable) return;
    startComment("keyboard", inner ?? WHOLE);
  }, [commenting]);
  const pressCommented = (event: MouseEvent<HTMLElement>): void => {
    if (
      !commenting ||
      seat === null ||
      !commentable ||
      claimed !== null ||
      landsInside(event.target) ||
      !pressedOn(event.target, event.currentTarget)
    )
      return linked(event);
    event.preventDefault();
    event.stopPropagation();
    commentPressed(event);
  };
  const linked = (event: MouseEvent<HTMLElement>): void => {
    if (
      mine ||
      !(event.target instanceof Element) ||
      event.target.closest("a[href]") === null ||
      event.target.closest(`[${LOOK_SHOWS}]`) !== null
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    selecting(event.currentTarget);
  };
  const keyed = (event: KeyboardEvent<HTMLElement>): void => {
    if (!mine || event.defaultPrevented || event.nativeEvent.isComposing)
      return;
    if (event.target === event.currentTarget) keys.current?.(event);
    if (
      event.defaultPrevented ||
      !commentable ||
      event.key.toLowerCase() !== COMMENT_KEY.toLowerCase() ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      isEditable(event.target) ||
      ownerOf(event.target) !== "page"
    )
      return;
    event.preventDefault();
    comment("keyboard");
  };
  const pane =
    range === null || element.current === null
      ? null
      : element.current.closest<HTMLElement>("[data-conversation]");
  const quoting =
    range !== null &&
    pane !== null &&
    mine &&
    inner !== null &&
    commentable &&
    !commenting &&
    instead === null;
  const placedOn = standsAt === null || seat === null ? null : seat.placed;
  const wanted = placedOn === null ? null : standsAt;
  useLayoutEffect(moved, [moved, wanted?.x, wanted?.y]);
  const Tag = shape.as;
  const drawnCard = (
    <CardContext.Provider value={given}>
      <Tag
        ref={(node: HTMLElement | null) => {
          element.current = node;
        }}
        data-card={shape.name}
        data-card-key={key}
        data-selected={ringed ? "" : undefined}
        data-placed={placedOn === null ? undefined : ""}
        data-place-x={wanted?.x}
        data-place-y={wanted?.y}
        tabIndex={0}
        className={cx(
          shape.look,
          "rounded-card",
          placedOn === null ? "relative" : "absolute",
          CARD_WORDS_SELECT,
          FOCUS_RING,
          ringed && !quoting && SELECTED_RING,
          quoting && "[&_[data-comment-wash]]:bg-transparent",
        )}
        style={standingStyle(
          placedOn === null ? null : standsHere,
          carried,
          (drawnAs === null ? undefined : stands.flowing.get(drawnAs)) ??
            AS_THE_COLUMN_PUTS_IT,
        )}
        {...shape.marks}
        onFocus={(event) => {
          if (
            event.target !== event.currentTarget ||
            !event.currentTarget.matches(":focus-visible")
          )
            return;
          if (!picked.some((one) => one.card === key)) select(pickOf(null));
          seat?.bring(event.currentTarget);
        }}
        onClickCapture={pressCommented}
        onPointerDown={(event) => {
          fromWordsPress.current =
            selectsWords(event.pointerType) && onCardWords(event.target);
        }}
        onClick={pressed}
        onKeyDown={keyed}
      >
        {shape.children}
        <CardComments
          tendy={shape.tendy}
          of={shape.about}
          name={shape.name}
          writing={writing}
          card={given}
          cardElement={() => element.current}
          onClose={() => {
            setWriting(null);
            element.current?.focus({ preventScroll: true });
          }}
        />
        {quoting ? (
          <SelectionPress
            over={range}
            pane={pane}
            onComment={() => startComment("press", inner)}
          />
        ) : null}
        {mine ? (
          <Bar
            shape={shape}
            commentWords={commentWordsOf(shape, inner)}
            card={element.current}
            seat={seat}
            commentable={commentable}
            commenting={commenting}
            words={words}
            instead={instead}
            size={barSize}
            placing={placing}
            onOwn={setBar}
            onComment={comment}
          />
        ) : null}
      </Tag>
    </CardContext.Provider>
  );
  return placedOn === null ? drawnCard : createPortal(drawnCard, placedOn);
}

function Held({ shape }: { readonly shape: CardShape }) {
  const Tag = shape.as;
  return (
    <Tag className={shape.look} {...shape.marks}>
      {shape.children}
    </Tag>
  );
}

export function Card(shape: CardShape) {
  const outer = useContext(CardContext);
  return outer === null ? <Selectable shape={shape} /> : <Held shape={shape} />;
}
