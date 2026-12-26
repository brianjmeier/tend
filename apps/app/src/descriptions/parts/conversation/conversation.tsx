import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  CARDS,
  HeardHolds,
  HoldsContext,
  type Holds,
} from "../../canvas-holds";
import { cardsOn, OutlinedContext } from "../../outlined";

import { placedIn } from "../../../../../../packages/kit/src/index";
import { COMMENTS_ON_OLDER_BOARDS } from "../../../shipped/garden";
import { Comments } from "../../../../../../packages/kit/src/parts/comments/comments";
import { Conversation } from "../../../../../../packages/kit/src/parts/conversation/conversation";
import {
  countOfCalls,
  samePlaced,
  tallyOfCall,
  type BoardPoint,
  type CallId,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import type { Board } from "../../../../../../packages/view/src/index";
import { cx, Icon } from "../../../kit/icons";
import type { Size } from "../../../kit/measure";
import { MenuPress, type MenuItem } from "../../../kit/menu";
import { useOffered } from "../../../kit/offered";
import { useTouched } from "../../../screen/on-screen";
import { FOCUS_RING, pressClass } from "../../../kit/primitives";
import { Tip, TipGroup } from "../../../kit/tip";
import { CardsContext, type CardsBeside } from "../../../transcript/cards";
import {
  useScroll,
  useSizeOf,
  type Box,
  type Scroll,
} from "../../../transcript/scroll";
import { isEditable, ownerOf } from "../../../shell/keys";
import { useWindowPorts } from "../../window";
import { boxInFrame } from "../../../comments/frame-words";
import { askIn, boardIn, helpersOf, tendyIn, useLive } from "../../live";
import { Corner, useBubble, type Bubble } from "../tendy/tendy";
import {
  aboveSmallest,
  besideOf,
  bubbleKey,
  coversPane,
  firstBubbleIn,
  noRoomBeside,
  smallerOf,
  smallestOf,
} from "../tendy/sizes";
import { NOTHING_DRAWN } from "../../region-kinds/regions";
import { useDrawingNamer, type DrawingNamer } from "../../drawing-name";
import { drawn, Nothing } from "../drawing";
import { useKeeping } from "../keeping";
import { EmptyPlace } from "../empty/empty";
import {
  CanvasCameraContext,
  CanvasScaleContext,
  CanvasSeatContext,
  cardKeyOf,
  RING_OUT_PX,
  STANDING_AS_WANTED,
  StandingContext,
  useSelection,
  type CanvasSeat,
  type Stands,
  type Standing,
} from "../../selection";
import { sameStands, standsOf, type Sized } from "./stand";
import { GroundComments } from "../../../comments/ground";
import { CommentsHere } from "../comments/comments";
import { DOCK_WIDTH, type Layout } from "../../../comments/panel";
import {
  NumbersContext,
  numbersOf,
  ResolvedShownContext,
} from "../../../comments/numbered";
import { useCommenting } from "../../../comments/context";
import { BoardCommentsContext } from "../../../comments/context";
import { COMMENTS_SEEN_KEY, useBoardComments } from "../../../comments/dots";
import {
  freeBeside,
  MARGIN_PX,
  placeBeside,
  placeClear,
} from "../../../comments/pins";
import {
  askWords,
  barBeside,
  broughtIn,
  readDownTo,
  clearOf,
  crowdedBy,
  compassOf,
  compassWords,
  inView,
  keptStill,
  marksIn,
  NO_BOX,
  onScreen,
  openPartOf,
  readableFloor,
  ringAround,
  slidClear,
  useSeenAfter,
  useSeenMarks,
  useShown,
  whollyOut,
  type Card,
  type Edge,
  type Pointer,
  liftForBar,
} from "./seen";
import type { BoardView } from "../../../../../../packages/protocol/src/index";
import { DRAWN_ASK } from "../../asked-about";
import { usePresses } from "../../presses";
import { askView } from "../../shows";
import {
  CANVAS_IN_PX,
  reachOf,
  type Reach,
  zoomed,
  cameraKey,
  cameraOf,
  cameraTransformOf,
  centreOf,
  firstCamera,
  keptOf,
  percentOf,
  readCamera,
  columnOf,
  showsAny,
  scaledAbout,
  zoomStepOf,
  type Camera,
  type Kept,
  type Point,
  type ZoomStep,
  type ZoomWay,
} from "./camera";
import { useBoardGestures } from "./gestures";
import { glyphPressClass } from "../../../kit/glyph-press";
import { WAITS } from "../../../kit/waits";

const LEAST_TALL = 420;

const LEAST_TALL_TOUCH = 120;

const DOT_PX = 18;

const PHONE_DOCK_PX = 88;

const NOTHING_MEASURED: Size = { width: 0, height: 0 };

const NOT_MOVED: Point = { x: 0, y: 0 };

const BOARD_CARD = "[data-card-key]";

const HOLDS_CARDS = `${BOARD_CARD}, [data-drawing-room]`;

const boardCardsIn = (board: HTMLElement): readonly HTMLElement[] =>
  [...board.querySelectorAll<HTMLElement>(BOARD_CARD)].filter((card) => {
    const holder = card.parentElement?.closest(HOLDS_CARDS);
    return holder === null || holder === undefined || !board.contains(holder);
  });

const movesCards = (records: readonly MutationRecord[]): boolean =>
  records.some((record) =>
    [...record.addedNodes, ...record.removedNodes].some(
      (node) =>
        node instanceof Element &&
        (node.matches(BOARD_CARD) || node.querySelector(BOARD_CARD) !== null),
    ),
  );

const measuredOf = (
  scroll: Scroll,
  card: HTMLElement,
  within: HTMLElement,
): Sized => {
  const { placeX, placeY } = card.dataset;
  if (placeX === undefined || placeY === undefined)
    return {
      card,
      kind: "flowing",
      box: scroll.inFlow(card, within),
      lowered: parseFloat(card.style.marginTop) || 0,
    };
  const { width, height } = scroll.box(card, within);
  return {
    card,
    kind: "placed",
    wanted: { x: Number(placeX), y: Number(placeY) },
    size: { width, height },
  };
};

const sameSize = (one: Size, other: Size): boolean =>
  one.width === other.width && one.height === other.height;

type Viewed = {
  readonly pane: Size;
  readonly extent: Reach;
  readonly kept: Kept | null;
  readonly moved: Camera | null;
};

type Measured = {
  readonly cards: readonly Card[];
  readonly asks: readonly Card[];
  readonly covered: Box;
  readonly foot: readonly Box[];
  readonly head: readonly Box[];
  readonly selected: Box | null;
};

const NOTHING_MEASURED_YET: Measured = {
  cards: [],
  asks: [],
  covered: NO_BOX,
  foot: [],
  head: [],
  selected: null,
};

type Beside = (pane: Size) => number;

const NOTHING_REACHED: Reach = { ...NO_BOX, parts: [] };

const roomOf = (pane: Size, beside: Beside): Size => ({
  ...pane,
  width: pane.width - beside(pane),
});

const fitOf = (extent: Reach, pane: Size, beside: Beside): Camera =>
  firstCamera(extent, roomOf(pane, beside));

const shownBy = (
  { kept, moved, extent, pane }: Viewed,
  beside: Beside,
): Camera => {
  if (moved !== null) return moved;
  const fit = fitOf(extent, pane, beside);
  const camera = kept === null ? null : cameraOf(kept, pane, fit);
  return camera !== null && showsAny(camera, extent, pane) ? camera : fit;
};

const movedTo = (was: Viewed, camera: Camera, beside: Beside): Viewed => ({
  ...was,
  kept: keptOf(camera, was.pane, fitOf(was.extent, was.pane, beside)),
  moved: camera,
});

// The first read finds the column with no width yet, so the view it gives is nobody's to keep.
const laidOut = (extent: Reach): boolean =>
  extent.parts.some((part) => part.width > 0);

const resized = (
  was: Viewed,
  pane: Size,
  extent: Reach,
  shift: Point,
  beside: Beside,
): Viewed => {
  const still = (shift.x === 0 && shift.y === 0) || sameSize(was.pane, pane);
  if (still && sameSize(was.pane, pane) && sameReach(was.extent, extent))
    return was;
  if (still)
    return {
      ...was,
      pane,
      extent,
      moved: sameSize(was.pane, pane) ? was.moved : null,
    };
  if (was.kept === null || was.pane.width === 0 || !laidOut(was.extent))
    return { ...was, pane, extent, moved: null };
  const shown = shownBy(was, beside);
  const camera = {
    scale: shown.scale,
    x: shown.x - shift.x,
    y: shown.y - shift.y,
  };
  if (!showsAny(camera, extent, pane))
    return { ...was, pane, extent, kept: null, moved: null };
  return {
    ...was,
    pane,
    extent,
    kept: keptOf(camera, pane, fitOf(extent, pane, beside)),
    moved: camera,
  };
};

const sameBox = (one: Box, other: Box): boolean =>
  one.x === other.x &&
  one.y === other.y &&
  one.width === other.width &&
  one.height === other.height;

const sameBoxList = (one: readonly Box[], other: readonly Box[]): boolean => {
  if (one === other) return true;
  if (one.length !== other.length) return false;
  for (let i = 0; i < one.length; i += 1) {
    if (!sameBox(one[i]!, other[i]!)) return false;
  }
  return true;
};

const sameReach = (one: Reach, other: Reach): boolean =>
  sameBox(one, other) && sameBoxList(one.parts, other.parts);

const sameCardList = (
  one: readonly Card[],
  other: readonly Card[],
): boolean => {
  if (one === other) return true;
  if (one.length !== other.length) return false;
  for (let i = 0; i < one.length; i += 1) {
    if (
      one[i]!.region !== other[i]!.region ||
      !sameBox(one[i]!.box, other[i]!.box)
    )
      return false;
  }
  return true;
};

const sameMeasured = (one: Measured, other: Measured): boolean =>
  one === other ||
  (sameCardList(one.cards, other.cards) &&
    sameCardList(one.asks, other.asks) &&
    sameBox(one.covered, other.covered) &&
    sameBoxList(one.foot, other.foot) &&
    sameBoxList(one.head, other.head) &&
    (one.selected === other.selected ||
      (one.selected !== null &&
        other.selected !== null &&
        sameBox(one.selected, other.selected))));

const EMPTY_MARKS: ReadonlyMap<string, string> = new Map();

const EDGE_PX = 12;

const BESIDE: Readonly<Record<Edge, string>> = {
  up: "translateX(calc(-150% - 4px))",
  down: "translateX(calc(-150% - 4px))",
  right: "translateY(calc(-150% - 4px))",
  left: "translateY(calc(-150% - 4px))",
};

const BAR_GAP_PX = 4;

const BESIDE_PX = 4;

const backOf = (length: number, beside: boolean): number =>
  beside ? length * 1.5 + BESIDE_PX : length / 2;

const CHIP_BOX: Readonly<
  Record<Edge, (open: Box, size: Size, beside: boolean) => Box>
> = {
  up: (open, size, beside) => ({
    x: open.x + open.width / 2 - backOf(size.width, beside),
    y: open.y + EDGE_PX,
    ...size,
  }),
  right: (open, size, beside) => ({
    x: open.x + open.width - EDGE_PX - size.width,
    y: open.y + open.height / 2 - backOf(size.height, beside),
    ...size,
  }),
  down: (open, size, beside) => ({
    x: open.x + open.width / 2 - backOf(size.width, beside),
    y: open.y + open.height - EDGE_PX - size.height,
    ...size,
  }),
  left: (open, size, beside) => ({
    x: open.x + EDGE_PX,
    y: open.y + open.height / 2 - backOf(size.height, beside),
    ...size,
  }),
};

type Pair = "alone" | "lead" | "beside";

const across = (edge: Edge): boolean => edge === "up" || edge === "down";

const pairBox = (edge: Edge, open: Box, size: Size): Box => {
  const first = CHIP_BOX[edge](open, size, true);
  return across(edge)
    ? { ...first, width: size.width * 2 + BESIDE_PX }
    : { ...first, height: size.height * 2 + BESIDE_PX };
};

const chipStyle = (
  edge: Edge,
  open: Box,
  pane: Size,
  size: Size,
  pair: Pair,
  covers: readonly Box[],
): CSSProperties => {
  const slid = slidClear(
    pair === "alone"
      ? CHIP_BOX[edge](open, size, false)
      : pairBox(edge, open, size),
    edge,
    covers,
    open,
    BAR_GAP_PX,
  );
  if (slid !== null) {
    const shift =
      pair === "lead"
        ? (across(edge) ? size.width : size.height) + BESIDE_PX
        : 0;
    return across(edge)
      ? { left: slid.x + shift, top: slid.y }
      : { left: slid.x, top: slid.y + shift };
  }
  const placed = PLACED[edge](open, pane);
  return pair === "beside" ? { ...placed, transform: BESIDE[edge] } : placed;
};

const PLACED: Readonly<Record<Edge, (open: Box, pane: Size) => CSSProperties>> =
  {
    up: (open) => ({
      left: open.x + open.width / 2,
      top: open.y + EDGE_PX,
      transform: "translateX(-50%)",
    }),
    right: (open, pane) => ({
      right: pane.width - open.x - open.width + EDGE_PX,
      top: open.y + open.height / 2,
      transform: "translateY(-50%)",
    }),
    down: (open, pane) => ({
      left: open.x + open.width / 2,
      bottom: pane.height - open.y - open.height + EDGE_PX,
      transform: "translateX(-50%)",
    }),
    left: (open) => ({
      left: open.x + EDGE_PX,
      top: open.y + open.height / 2,
      transform: "translateY(-50%)",
    }),
  };

const panelLayoutOf = (frame: Size, beside: Beside): Layout => {
  const room = { ...frame, width: frame.width - DOCK_WIDTH };
  return noRoomBeside(room) || room.width - beside(room) < 360
    ? "sheet"
    : "dock";
};

const nameOn = (
  board: Board | null,
  region: string,
  nameOf: DrawingNamer,
): string | null => {
  const shown =
    board === null
      ? undefined
      : board.regions.find((one) => one.region.id === region);
  if (shown === undefined || shown.view === null) return null;
  const { view } = shown;
  if (view.shape === "drawing")
    return nameOf(shown.region.title, view.view.drawing);
  if (view.shape === "canvas" && view.view.drawn !== null)
    return nameOf(shown.region.title, view.view.drawn.drawing);
  return null;
};

const cardIn = (world: HTMLElement, region: string): HTMLElement | null =>
  cardsOn(world).find((card) => card.region === region)?.element ?? null;

type Target = {
  readonly region: string;
  readonly element: HTMLElement;
  readonly box: Box;
};

type Brought = Extract<
  BoardView,
  { readonly kind: "bring" | "note" | "element" }
>;

const unfolded = (element: HTMLElement): HTMLElement => {
  const fold = element.closest<HTMLDetailsElement>("details:not([open])");
  if (fold === null) return element;
  fold.open = true;
  return unfolded(element);
};

const elementIn = (
  card: HTMLElement,
  element: string,
  world: HTMLElement,
  scroll: Scroll,
): Box | null => {
  const frame = card.querySelector("iframe");
  const inner = frame?.contentDocument?.getElementById(element) ?? null;
  return frame === null || inner === null
    ? null
    : boxInFrame(frame, unfolded(inner), world, scroll);
};

const cardTarget = (
  world: HTMLElement,
  region: string,
  measured: Measured,
): Target | null => {
  const card = measured.cards.find((one) => one.region === region);
  const element = cardIn(world, region);
  return card === undefined || element === null
    ? null
    : { region, element, box: card.box };
};

const targetIn = (
  world: HTMLElement,
  view: Brought,
  measured: Measured,
  scroll: Scroll,
): Target | null => {
  if (view.kind === "note") {
    const element = world.querySelector<HTMLElement>(
      `[data-note="${CSS.escape(view.note)}"]`,
    );
    const region = element?.dataset.card;
    return element === null || region === undefined
      ? null
      : { region, element, box: scroll.box(element, world) };
  }
  const card = cardTarget(world, view.region, measured);
  if (card === null || view.kind === "bring") return card;
  const box = elementIn(card.element, view.element, world, scroll);
  return box === null ? null : { ...card, box };
};

const drawnAskIn = (
  world: HTMLElement,
  ask: string,
  scroll: Scroll,
  scale: number,
  open: Box,
): Target | null => {
  const element = world.querySelector<HTMLElement>(
    `[${DRAWN_ASK}="${CSS.escape(ask)}"]`,
  );
  const note = element?.closest<HTMLElement>("[data-note]") ?? null;
  const region = note?.dataset.card;
  if (element === null || note === null || region === undefined) return null;
  return {
    region,
    element,
    box: readDownTo(
      scroll.box(note, world),
      scroll.box(element, world),
      scale,
      open,
    ),
  };
};

type Aimed = {
  readonly pointer: Pointer;
  readonly words: string;
  readonly look: string;
  readonly pair: Pair;
};

function Chip({
  aimed,
  open,
  pane,
  covers,
  onGo,
}: {
  readonly aimed: Aimed;
  readonly open: Box;
  readonly pane: Size;
  readonly covers: readonly Box[];
  readonly onGo: (box: Box) => void;
}) {
  const scroll = useScroll();
  const [chip, setChip] = useState<HTMLButtonElement | null>(null);
  const size = useSizeOf(chip, scroll.size);
  const { pointer, words, look, pair } = aimed;
  return (
    <Tip detail={null} keys={null} text={words}>
      <button
        ref={setChip}
        type="button"
        data-compass={pointer.edge}
        aria-label={words}
        className={cx(
          "absolute z-[1] flex cursor-pointer items-center gap-1 rounded-press border border-line bg-paper px-1.5 py-1 text-meta floating-quiet shadow-card touch:min-h-11 touch:min-w-11 touch:justify-center touch:rounded-full",
          look,
          FOCUS_RING,
        )}
        style={chipStyle(pointer.edge, open, pane, size, pair, covers)}
        onClick={() => onGo(pointer.nearest.box)}
      >
        <Icon name={pointer.edge} size={14} />
        {pointer.count > 1 ? (
          <span className="tabular-nums">{pointer.count}</span>
        ) : null}
      </button>
    </Tip>
  );
}

function Compass({
  changed,
  asked,
  askerOf,
  open,
  pane,
  covers,
  onGo,
}: {
  readonly changed: readonly Pointer[];
  readonly asked: readonly Pointer[];
  readonly askerOf: (ask: string) => string;
  readonly open: Box;
  readonly pane: Size;
  readonly covers: readonly Box[];
  readonly onGo: (box: Box) => void;
}) {
  const aimed: readonly Aimed[] = [
    ...asked.map((pointer): Aimed => ({
      pointer,
      words: askWords(pointer, askerOf(pointer.nearest.region)),
      look: WAITS.glyph,
      pair: changed.some((one) => one.edge === pointer.edge)
        ? "beside"
        : "alone",
    })),
    ...changed.map((pointer): Aimed => ({
      pointer,
      words: compassWords(pointer),
      look: "text-accent",
      pair: asked.some((one) => one.edge === pointer.edge) ? "lead" : "alone",
    })),
  ];
  return aimed.map((one) => (
    <Chip
      key={`${one.look} ${one.pointer.edge}`}
      aimed={one}
      open={open}
      pane={pane}
      covers={covers}
      onGo={onGo}
    />
  ));
}

const Bare = memo(function Bare({
  held,
  placedRef,
}: {
  readonly held: ReactNode;
  readonly placedRef: { readonly current: HTMLDivElement | null };
}) {
  const drawnOn = useRef<HTMLDivElement | null>(null);
  const [bare, setBare] = useState(false);
  useLayoutEffect(() => {
    const element = drawnOn.current;
    if (element === null) return;
    const placed = placedRef.current;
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

const ZOOM_GLYPH = { in: "plus", out: "minus" } as const;

const ZOOM_END = { in: "largest", out: "smallest" } as const;

const FIT_WORDS = "Fit the widest card across the canvas, from the top";
const ZOOM_WORDED_PX = 440;
const ZOOM_STEP_MIN_PX = 360;

export const zoomWords = (way: ZoomWay, step: ZoomStep): string =>
  step.kind === "to"
    ? `Zoom ${way} to ${step.percent} %`
    : `Zoom ${way} no further: ${step.percent} % is the ${ZOOM_END[way]} size a press reaches`;

const ZoomPress = memo(
  function ZoomPress({
    way,
    step,
    onView,
  }: {
    readonly way: ZoomWay;
    readonly step: ZoomStep;
    readonly onView: (view: BoardView) => void;
  }) {
    const words = zoomWords(way, step);
    return (
      <Tip detail={null} keys={null} text={words}>
        <button
          type="button"
          aria-label={words}
          aria-disabled={step.kind === "end"}
          className={glyphPressClass("row")}
          onClick={() => {
            if (step.kind === "to")
              onView({ kind: "zoom", percent: step.percent });
          }}
        >
          <span className={cx(step.kind === "end" && "opacity-40")}>
            <Icon name={ZOOM_GLYPH[way]} size={14} />
          </span>
        </button>
      </Tip>
    );
  },
  (prev, next) =>
    prev.way === next.way &&
    prev.onView === next.onView &&
    prev.step.kind === next.step.kind &&
    prev.step.percent === next.step.percent,
);

const FitPress = memo(function FitPress({
  compact,
  onView,
}: {
  readonly compact: boolean;
  readonly onView: (view: BoardView) => void;
}) {
  return (
    <Tip detail={null} keys={null} text={FIT_WORDS}>
      {compact ? (
        <button
          type="button"
          aria-label={FIT_WORDS}
          className={glyphPressClass("row")}
          onClick={() => onView({ kind: "fit" })}
        >
          <Icon name="fit" size={14} />
        </button>
      ) : (
        <button
          type="button"
          aria-label={FIT_WORDS}
          className={pressClass("ghost")}
          onClick={() => onView({ kind: "fit" })}
        >
          <Icon name="fit" size={14} />
          Fit
        </button>
      )}
    </Tip>
  );
});

const ResetZoomPress = memo(function ResetZoomPress({
  percent,
  onView,
}: {
  readonly percent: number;
  readonly onView: (view: BoardView) => void;
}) {
  return (
    <Tip detail={null} keys={null} text="Back to 100 %">
      <button
        type="button"
        aria-label="Back to 100 %"
        className={cx(pressClass("ghost"), "flex-none tabular-nums")}
        onClick={() => onView({ kind: "zoom", percent: 100 })}
      >
        {`${percent} %`}
      </button>
    </Tip>
  );
});

export const COMMENT_MODE_WORDS = "Comment mode (N)";

function CommentMode({
  on,
  onTurn,
}: {
  readonly on: boolean;
  readonly onTurn: (on: boolean) => void;
}) {
  return (
    <Tip detail={null} keys={null} text={COMMENT_MODE_WORDS}>
      <button
        type="button"
        aria-label={COMMENT_MODE_WORDS}
        aria-pressed={on}
        className={glyphPressClass("row")}
        onClick={() => onTurn(!on)}
      >
        <Icon name="comment" size={14} />
      </button>
    </Tip>
  );
}

type ZoomActions = {
  readonly camera: Camera;
  readonly onView: (view: BoardView) => void;
};

function TouchZoom({
  camera,
  onView,
  mode,
  width,
}: ZoomActions & { readonly mode: ReactNode; readonly width: number }) {
  const stepItem = (way: ZoomWay): MenuItem => {
    const step = zoomStepOf(camera, way);
    const move = () => {
      if (step.kind === "to") onView({ kind: "zoom", percent: step.percent });
    };
    return {
      kind: "verb",
      label: zoomWords(way, step),
      icon: ZOOM_GLYPH[way],
      enabled: step.kind === "to",
      keys: null,
      onSelect: move,
    };
  };
  const reset: MenuItem = {
    kind: "glyph",
    label: "Back to 100 %",
    icon: "retry",
    onSelect: () => onView({ kind: "zoom", percent: 100 }),
  };
  const fit: MenuItem = {
    kind: "glyph",
    label: "Fit to board",
    icon: "fit",
    onSelect: () => onView({ kind: "fit" }),
  };
  const percent = percentOf(camera);
  return (
    <div
      data-zoom=""
      className={cx(
        "absolute bottom-[19px] left-4 z-[1] flex items-center border border-line bg-surface p-0.5 floating-quiet shadow-card",
        width < 300
          ? "max-w-[calc(100%-96px)] flex-wrap rounded-card"
          : "rounded-full",
      )}
    >
      <MenuPress
        label={`Board zoom, ${percent} %`}
        menuLabel="Board zoom"
        width={218}
        items={[stepItem("in"), stepItem("out"), reset, fit]}
        describedBy={null}
        className={cx(
          "inline-flex min-h-11 min-w-11 cursor-pointer justify-center items-center gap-2 rounded-full border-0 bg-transparent text-meta font-medium text-ink tabular-nums active:bg-turn",
          width < 300 ? "px-1" : "px-3",
          FOCUS_RING,
        )}
      >
        {width < 360 ? null : <Icon name="fit" size={18} />}
        {percent}%
      </MenuPress>
      {mode === null ? null : (
        <>
          {width >= 300 ? <span className="h-5 w-px bg-line" /> : null}
          {mode}
        </>
      )}
    </div>
  );
}

const Zoom = memo(
  function Zoom({
    camera,
    onView,
    pane,
    mode,
    compact,
  }: ZoomActions & {
    readonly pane: Size;
    readonly mode: ReactNode;
    readonly compact: boolean;
  }) {
    const mobile = useTouched();
    if (mobile || compact)
      return (
        <TouchZoom
          camera={camera}
          onView={onView}
          mode={mode}
          width={pane.width}
        />
      );
    const showSteps = pane.width === 0 || pane.width >= ZOOM_STEP_MIN_PX;
    const percent = percentOf(camera);
    return (
      <div
        data-zoom=""
        className="absolute bottom-3 left-canvas-in z-[1] flex max-w-[max(144px,calc(100%-106px))] items-center gap-0.5 rounded-full border border-line bg-surface px-2 py-1 floating-quiet shadow-card"
      >
        <TipGroup>
          {showSteps ? (
            <ZoomPress
              way="out"
              step={zoomStepOf(camera, "out")}
              onView={onView}
            />
          ) : null}
          <ResetZoomPress percent={percent} onView={onView} />
          {showSteps ? (
            <ZoomPress
              way="in"
              step={zoomStepOf(camera, "in")}
              onView={onView}
            />
          ) : null}
          <FitPress compact={pane.width < ZOOM_WORDED_PX} onView={onView} />
          {mode}
        </TipGroup>
      </div>
    );
  },
  (prev, next) =>
    percentOf(prev.camera) === percentOf(next.camera) &&
    prev.onView === next.onView &&
    prev.pane.width === next.pane.width &&
    prev.pane.height === next.pane.height &&
    prev.mode === next.mode &&
    prev.compact === next.compact,
);

type BoardParts = {
  readonly tendy: TendyId;
  readonly held: ReactNode;
  readonly panePart: ReactNode;
};

function Canvas({
  tendy,
  held,
  panePart,
  bubble,
}: BoardParts & { readonly bubble: Bubble }) {
  const talk = (size: Size): number => besideOf(bubble.keptIn(size), size);
  const scroll = useScroll();
  const live = useLive();
  const offered = useOffered();
  const mobile = useTouched();
  const named = useDrawingNamer();
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [listed, setListed] = useState(false);
  const full = useSizeOf(listed ? frame : null, scroll.size);
  const [placing, placePin] = useState<BoardPoint | null>(null);
  const ground = useRef<HTMLDivElement | null>(null);
  const world = useRef<HTMLDivElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const placedRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [placedReady, setPlacedReady] = useState(false);
  const hasPlaced = (tendyIn(live.data, tendy)?.board.places.length ?? 0) > 0;
  useLayoutEffect(() => {
    if (hasPlaced && placedRef.current !== null && !placedReady)
      setPlacedReady(true);
  }, [hasPlaced, placedReady]);
  const { stashes, stored, visibility, shows } = useWindowPorts();
  const place = useMemo(() => stashes(cameraKey(tendy)), [stashes, tendy]);
  const [viewed, setViewed] = useState<Viewed>(() => ({
    pane: NOTHING_MEASURED,
    extent: NOTHING_REACHED,
    kept: readCamera(place),
    moved: null,
  }));
  const { pane, extent, kept } = viewed;
  useKeeping(place, kept);
  const [room, setRoom] = useState<number | null>(null);
  const [holds, setHolds] = useState<Holds>("no card");
  const [stands, setStands] = useState<Stands>(STANDING_AS_WANTED);
  const restand = useRef<() => void>(() => {});
  const moved = useCallback(() => restand.current(), []);
  const standing = useMemo<Standing>(
    () => ({ stands, moved }),
    [stands, moved],
  );
  const heard = useContext(HeardHolds);
  const docked = mobile && !bubble.keptIn(pane).open;
  const visible = docked
    ? { ...pane, height: Math.max(0, pane.height - PHONE_DOCK_PX) }
    : pane;
  const saved = shownBy(viewed, talk);
  const camera =
    docked &&
    viewed.moved === null &&
    visible.height > 0 &&
    extent.height > 0 &&
    !showsAny(saved, extent, visible)
      ? fitOf(extent, pane, talk)
      : saved;
  const now = useRef({
    camera,
    extent,
    pane,
    open: NO_BOX,
    seen: NO_BOX,
    cards: [] as readonly Card[],
    talk,
  });
  const cameraOnly = useRef(false);
  const moveTo = useCallback((next: Camera): void => {
    const cur = now.current.camera;
    if (next.x !== cur.x || next.y !== cur.y || next.scale !== cur.scale)
      cameraOnly.current = true;
    setViewed((was) => movedTo(was, next, now.current.talk));
  }, []);
  useLayoutEffect(() => {
    const element = ground.current;
    const content = world.current;
    if (element === null || content === null) return;
    const stood = {
      at: scroll.box(element, element.ownerDocument.documentElement),
    };
    const around = element.parentElement;
    const kept = [element, content, ...(around === null ? [] : [around])];
    const watched = new Set<HTMLElement>(kept);
    const read = (): void => {
      const cards = boardCardsIn(content);
      [...watched]
        .filter((one) => !kept.includes(one) && !cards.includes(one))
        .forEach((gone) => {
          sizes.unwatch(gone);
          watched.delete(gone);
        });
      cards
        .filter((card) => !watched.has(card))
        .forEach((card) => {
          sizes.watch(card);
          watched.add(card);
        });
      const next = standsOf(
        cards.map((card) => measuredOf(scroll, card, content)),
      );
      setStands((was) => (sameStands(was, next) ? was : next));
      const size = scroll.size(element);
      const measured = reachOf(
        scroll.place(content),
        [
          ...content.querySelectorAll<HTMLElement>(
            "[data-wide], [data-placed]",
          ),
        ].map((wide) => scroll.box(wide, content)),
      );
      const at = scroll.box(element, element.ownerDocument.documentElement);
      const shift = mobile
        ? NOT_MOVED
        : { x: at.x - stood.at.x, y: at.y - stood.at.y };
      stood.at = at;
      setViewed((was) => resized(was, size, measured, shift, now.current.talk));
    };
    const sizes = scroll.sizes(read);
    kept.forEach((one) => sizes.watch(one));
    read();
    restand.current = read;
    const moves = new MutationObserver(read);
    const reordered = new MutationObserver((records) => {
      if (movesCards(records)) read();
    });
    reordered.observe(content, { childList: true, subtree: true });
    const placedOn = content.querySelector("[data-placed-layer]");
    if (placedOn !== null)
      moves.observe(placedOn, {
        subtree: true,
        childList: true,
        attributeFilter: ["style"],
      });
    const stops = [
      scroll.under(element, setRoom),
      () => moves.disconnect(),
      () => reordered.disconnect(),
      () => sizes.stop(),
      () => {
        restand.current = () => {};
      },
    ];
    return () => stops.forEach((stop) => stop());
  }, [scroll, mobile]);
  useLayoutEffect(() => {
    const content = world.current;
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
  const {
    select,
    selected: selectedCard,
    commenting,
    comment,
  } = useSelection();
  const turned = useRef(commenting);
  turned.current = commenting;
  const mayComment = offered.commentPages;
  useEffect(() => {
    if (!mayComment) return;
    const keyed = (event: KeyboardEvent): void => {
      if (
        event.key.toLowerCase() !== "n" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.defaultPrevented ||
        isEditable(event.target) ||
        ownerOf(event.target) !== "page"
      )
        return;
      event.preventDefault();
      comment(!turned.current);
    };
    window.addEventListener("keydown", keyed);
    return () => window.removeEventListener("keydown", keyed);
  }, [comment, mayComment]);
  const liveRef = useRef(live);
  liveRef.current = live;
  const hasDrawn = live.data.drawn.some((one) => one.by === tendy);
  const marks = useMemo(() => {
    if (!hasDrawn) return EMPTY_MARKS;
    const board = boardIn(liveRef.current, offered);
    return marksIn(
      liveRef.current.data,
      tendy,
      new Set(
        board === null ? [] : board.regions.map((shown) => shown.region.id),
      ),
    );
  }, [hasDrawn, live.data.drawn, live.data.pages, tendy, offered]);
  const { unseen, see } = useSeenMarks(stored, tendy, marks);
  const shown = useShown(visibility);
  const [measured, setMeasured] = useState<Measured>(NOTHING_MEASURED_YET);
  const lastCards = useRef<readonly Card[]>([]);
  const lastPlaced = useRef("");
  const latest = useRef<Measured>(NOTHING_MEASURED_YET);
  const lastStrip = useRef<number | null>(null);
  const [asked, setAsked] = useState<HTMLElement | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const [stripTall, setStripTall] = useState(0);
  const covering = coversPane(bubble.settledIn(pane), pane);
  const phone = noRoomBeside(pane);
  const layoutSig = useRef<readonly unknown[]>([]);
  const nextSig: readonly unknown[] = [
    held,
    placedReady,
    pane,
    extent,
    covering,
    docked,
    phone,
    mobile,
    scroll,
    live.data,
    commenting,
    listed,
    asked,
    stripTall,
    selectedCard,
    bubble,
    holds,
  ];
  if (
    layoutSig.current.length !== nextSig.length ||
    nextSig.some((v, i) => v !== layoutSig.current[i])
  ) {
    cameraOnly.current = false;
    layoutSig.current = nextSig;
  }
  useLayoutEffect(() => {
    if (cameraOnly.current) {
      cameraOnly.current = false;
      return;
    }
    const element = ground.current;
    const content = world.current;
    if (element === null || content === null) return;
    const onCards = cardsOn(content);
    const cards = onCards.map((card) => ({
      region: card.region,
      box: scroll.box(card.element, content),
    }));
    const flowing = cards.filter(
      (_card, index) =>
        onCards[index]!.element.closest(
          "[data-placed], [data-drawing-room]",
        ) === null,
    );
    const asks = [
      ...content.querySelectorAll<HTMLElement>("[data-call]"),
    ].flatMap((ask) => {
      const card = ask.closest<HTMLElement>("[data-card]");
      return ask.dataset.call === undefined || card === null
        ? []
        : [{ region: ask.dataset.call, box: scroll.box(card, content) }];
    });
    const before = lastCards.current;
    lastCards.current = flowing;
    const placedNow = cards
      .filter((card) => !flowing.includes(card))
      .map((card) => card.region)
      .join("\u0000");
    const placedBefore = lastPlaced.current;
    lastPlaced.current = placedNow;
    setViewed((was) => {
      if (was.pane.width === 0 || placedNow !== placedBefore) return was;
      const shown = shownBy(was, now.current.talk);
      const still = keptStill(
        before,
        flowing,
        shown,
        was.pane,
        mobile ? latest.current.covered : null,
      );
      if (still.x === shown.x && still.y === shown.y) return was;
      return movedTo(was, still, now.current.talk);
    });
    const cover = element.querySelector<HTMLElement>(
      "[data-bubble], [data-board-dock]",
    );
    const foot = [
      ...element.querySelectorAll<HTMLElement>(
        "[data-zoom], [data-tendy-press]",
      ),
    ].map((one) => scroll.box(one, element));
    const head = [
      ...element.querySelectorAll<HTMLElement>("[data-aim-strip]"),
    ].map((one) => scroll.box(one, element));
    const measuredPane = now.current.pane;
    if (measuredPane.width > 0) {
      const tall = noRoomBeside(measuredPane)
        ? head.reduce((sum, one) => sum + one.height, 0)
        : 0;
      const before = lastStrip.current;
      lastStrip.current = tall;
      const grew = tall - (before ?? 0);
      if (grew > 0)
        setViewed((was) =>
          before === null && (was.moved !== null || was.kept !== null)
            ? was
            : movedTo(
                was,
                {
                  ...shownBy(was, now.current.talk),
                  y: shownBy(was, now.current.talk).y + grew,
                },
                now.current.talk,
              ),
        );
    }
    const selected = content.querySelector<HTMLElement>("[data-selected]");
    const next: Measured = {
      cards,
      asks,
      covered: cover === null ? NO_BOX : scroll.box(cover, element),
      foot,
      head,
      selected: selected === null ? null : scroll.box(selected, content),
    };
    latest.current = next;
    setMeasured((was) => (sameMeasured(was, next) ? was : next));
  });
  const [lit, setLit] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const outlinedKey = JSON.stringify(
    [...new Set([...unseen, lit, focused])]
      .filter((region) => region !== null)
      .sort(),
  );
  const outlined = useMemo(
    () => new Set<string>(JSON.parse(outlinedKey)),
    [outlinedKey],
  );
  const changed = useMemo(
    () => measured.cards.filter((card) => unseen.has(card.region)),
    [measured.cards, unseen],
  );
  const opening = fitOf(extent, pane, talk).scale;
  const openIn = (seen: Box): Box => {
    const free = clearOf(seen, measured.foot, []);
    return phone
      ? clearOf(free, [], measured.head)
      : clearOf(free, measured.head, []);
  };
  const seen = openPartOf(pane, measured.covered);
  const free = clearOf(seen, measured.foot, []);
  const open = openIn(seen);
  // The clip, unread timer and directional arrows must agree on what is visible.
  const aboveTools = free.y + free.height;
  const boardHeight =
    measured.asks.length > 0 &&
    free.height > 0 &&
    aboveTools < seen.y + seen.height
      ? aboveTools
      : undefined;
  const boardPane =
    boardHeight === undefined ? pane : { ...pane, height: boardHeight };
  const looked =
    shown === "shown" && !covering && changed.length > 0
      ? changed
          .filter((card) =>
            inView(
              onScreen(card.box, camera),
              boardPane,
              measured.covered,
              camera.scale,
              opening,
            ),
          )
          .map((card) => [card.region, marks.get(card.region) ?? ""] as const)
      : [];
  useSeenAfter(looked, see);
  now.current = {
    camera,
    extent,
    pane,
    open: covering ? { x: 0, y: 0, ...pane } : open,
    seen,
    cards: measured.cards,
    talk,
  };
  useLayoutEffect(() => {
    const content = world.current;
    if (!docked || content === null) return;
    const field = content.ownerDocument.activeElement;
    if (
      !(field instanceof HTMLElement) ||
      !content.contains(field) ||
      !isEditable(field)
    )
      return;
    const lifted = broughtIn(scroll.box(field, content), camera, {
      x: 0,
      y: 0,
      ...visible,
    });
    if (lifted !== camera) setViewed((was) => ({ ...was, moved: lifted }));
  }, [docked, pane.height]);
  const focusOn = (element: HTMLElement, region: string): void => {
    setFocused(region);
    element.addEventListener(
      "blur",
      () => setFocused((was) => (was === region ? null : was)),
      { once: true },
    );
  };
  const goTo = ({ region, element, box }: Target, from: Camera): void => {
    element.tabIndex = -1;
    element.focus({ preventScroll: true });
    moveTo(broughtIn(box, from, open));
    focusOn(element, region);
  };
  const goToAsk = (ask: CallId, from: Camera): void => {
    const found = measured.asks.find((one) => one.region === ask);
    const element =
      world.current === null
        ? null
        : (world.current.querySelector<HTMLElement>(`[data-call="${ask}"]`) ??
          world.current.querySelector<HTMLElement>("[data-asks]"));
    const card =
      element === null ? null : element.closest<HTMLElement>("[data-card]");
    if (element === null) return;
    const asker = live.data.asks.find((one) => one.id === ask)?.from;
    if (!commenting && asker !== undefined) {
      const about = { kind: "ask", ask } as const;
      const key = cardKeyOf(asker, about);
      if (card?.dataset.cardKey === key)
        select({ card: key, tendy: asker, about, inner: null });
    }
    const lands = element.querySelector<HTMLElement>("[data-need]") ?? element;
    lands.tabIndex = -1;
    lands.focus({ preventScroll: true });
    const box =
      found?.box ??
      (card === null || world.current === null
        ? null
        : scroll.box(card, world.current));
    if (box !== null) moveTo(broughtIn(box, from, open));
    if (card?.dataset.card !== undefined) focusOn(element, card.dataset.card);
  };
  const going = useRef({ goTo, goToAsk });
  going.current = { goTo, goToAsk };
  const beside = useMemo<CardsBeside>(
    () => ({
      nameOf: (region) =>
        measured.cards.some((card) => card.region === region)
          ? nameOn(boardIn(liveRef.current, offered), region, named)
          : null,
      light: setLit,
      go: (region) => {
        const target =
          world.current === null
            ? null
            : cardTarget(world.current, region, measured);
        if (target !== null) going.current.goTo(target, now.current.camera);
      },
      goAsk: (ask) => going.current.goToAsk(ask, now.current.camera),
    }),
    [measured, offered, named],
  );
  const wished = useSyncExternalStore(shows.watch, () => shows.wanted(tendy));
  useLayoutEffect(() => {
    if (
      wished === null ||
      pane.width === 0 ||
      !sameMeasured(measured, latest.current)
    )
      return;
    if (wished.kind === "zoom" || wished.kind === "fit") {
      shows.drop(tendy);
      return moveTo(
        wished.kind === "fit"
          ? fitOf(extent, pane, talk)
          : scaledAbout(camera, zoomed(wished.percent / 100), {
              x: open.x,
              y: open.y,
            }),
      );
    }
    const from =
      camera.scale < readableFloor(opening)
        ? scaledAbout(camera, opening, centreOf(pane))
        : camera;
    const target =
      world.current === null
        ? null
        : wished.kind === "ask"
          ? drawnAskIn(world.current, wished.ask, scroll, from.scale, open)
          : targetIn(world.current, wished, measured, scroll);
    if (wished.kind === "ask" && target === null) {
      if (askIn(live, wished.ask) === null) return shows.drop(tendy);
      if (covering) return bubble.keep({ ...bubble.keptIn(pane), open: false });
      if (!measured.asks.some((one) => one.region === wished.ask)) {
        if (!world.current?.querySelector("[data-asks], [data-call]"))
          shows.drop(tendy);
        return;
      }
      shows.drop(tendy);
      return goToAsk(wished.ask, from);
    }
    if (target === null) return;
    const smaller = smallerOf(bubble.keptIn(pane), pane);
    if (
      smaller !== null &&
      (covering ||
        crowdedBy(
          target.box,
          from.scale,
          open,
          openIn(openPartOf(pane, NO_BOX)),
        ))
    )
      return bubble.keep(smaller);
    shows.drop(tendy);
    goTo(target, from);
  }, [wished, measured, covering, pane.width]);
  const { ask } = usePresses();
  const view = useCallback(
    (asked: BoardView): void => askView(shows, ask, { tendy, view: asked }),
    [shows, ask, tendy],
  );
  const [launcher, setLauncher] = useState<HTMLDivElement | null>(null);
  const [strip, setStrip] = useState<HTMLDivElement | null>(null);
  const commentsSeen = useMemo(() => stashes(COMMENTS_SEEN_KEY), [stashes]);
  const comments = useBoardComments(commentsSeen);
  useLayoutEffect(() => {
    if (strip === null) return;
    const read = (): void => setStripTall(scroll.box(strip, strip).height);
    read();
    return scroll.resized(strip, read);
  }, [strip, scroll]);
  const barAt = (card: HTMLElement, bar: Size, moved: Point): Box | null => {
    if (covering || world.current === null) return null;
    const current = now.current;
    const box = scroll.box(card, world.current);
    const shown = onScreen(
      { ...box, x: box.x + moved.x, y: box.y + moved.y },
      current.camera,
    );
    if (whollyOut(shown, current.seen)) return null;
    const placed = barBeside(
      ringAround(shown, current.camera.scale),
      bar,
      current.open,
      current.cards.map((one) => onScreen(one.box, current.camera)),
      BAR_GAP_PX,
    );
    return { x: placed.left, y: placed.top, ...bar };
  };
  const brought = useRef<{
    readonly asked: HTMLElement | null;
    readonly top: number;
  }>({ asked: null, top: 0 });
  const composingOnly =
    bubble.keptIn(pane).open && !aboveSmallest(bubble.keptIn(pane));
  useLayoutEffect(() => {
    if (asked === null || covering || world.current === null) return;
    const placed = scroll.box(asked, world.current);
    const shown = onScreen(placed, camera);
    if (
      phone &&
      composingOnly &&
      open.height < LEAST_TALL_TOUCH &&
      sameMeasured(measured, latest.current)
    ) {
      bubble.keep({ ...bubble.keptIn(pane), open: false });
      return;
    }
    makeRoom(shown);
    const next = broughtIn(placed, camera, open);
    const moves = next.x !== camera.x || next.y !== camera.y;
    const lineCameOver =
      brought.current.asked === asked &&
      brought.current.top !== open.y &&
      shown.y < open.y;
    if (
      !moves ||
      (shown.height > open.height && !whollyOut(shown, open) && !lineCameOver)
    )
      return;
    brought.current = { asked, top: open.y };
    moveTo(next);
  }, [
    asked,
    composingOnly,
    open.y,
    open.height,
    camera.x,
    camera.y,
    camera.scale,
  ]);
  const makeRoom = (needed: Size): void => {
    if (
      phone &&
      aboveSmallest(bubble.keptIn(pane)) &&
      !covering &&
      needed.height > open.height - 2 * MARGIN_PX
    )
      bubble.keep(smallestOf(bubble.keptIn(pane), pane));
  };
  const makeRoomRef = useRef(makeRoom);
  makeRoomRef.current = makeRoom;
  const seatRoom = roomOf(pane, talk);
  const seat = useMemo<CanvasSeat>(
    () => ({
      get layer() {
        return layerRef.current;
      },
      room: seatRoom,
      get placed() {
        return placedRef.current;
      },
      placeOf: (owner, card) => {
        const kept = tendyIn(liveRef.current.data, owner)?.board.places.find(
          (one) => samePlaced(one.card, card),
        );
        return kept === undefined ? null : { x: kept.x, y: kept.y };
      },
      at: (card) => {
        const box =
          world.current === null ? NO_BOX : scroll.box(card, world.current);
        return { x: box.x, y: box.y };
      },
      strip: phone && !covering ? strip : null,
      get sheet() {
        return phone ? sheetRef.current : null;
      },
      get scale() {
        return now.current.camera.scale;
      },
      barOf: (card, bar, moved) => {
        const placed = barAt(card, bar, moved);
        return placed === null ? null : { left: placed.x, top: placed.y };
      },
      besideOf: (drawing, at, pin, box, bar, about) => {
        if (covering || world.current === null) return null;
        const { camera: currentCamera, open: currentOpen } = now.current;
        const card = drawing.closest<HTMLElement>("[data-card]") ?? drawing;
        const shown = onScreen(
          scroll.box(drawing, world.current),
          currentCamera,
        );
        const seenPin = pin * currentCamera.scale;
        const anchor = {
          left: shown.x + at.left * currentCamera.scale - currentOpen.x,
          top: shown.y + at.top * currentCamera.scale - currentOpen.y,
        };
        if (
          whollyOut(
            {
              x: currentOpen.x + anchor.left,
              y: currentOpen.y + anchor.top - seenPin,
              width: seenPin,
              height: seenPin,
            },
            currentOpen,
          )
        )
          return null;
        const barred = bar === null ? null : barAt(card, bar, NOT_MOVED);
        const kept =
          barred === null
            ? []
            : [
                {
                  ...barred,
                  x: barred.x - currentOpen.x,
                  y: barred.y - currentOpen.y,
                },
              ];
        const words =
          about === null
            ? null
            : {
                x: shown.x + about.x * currentCamera.scale - currentOpen.x,
                y: shown.y + about.y * currentCamera.scale - currentOpen.y,
                width: about.width * currentCamera.scale,
                height: about.height * currentCamera.scale,
              };
        const tallest = Math.max(0, currentOpen.height - 2 * MARGIN_PX);
        const maxWidth = Math.max(0, currentOpen.width - 2 * MARGIN_PX);
        const sized = {
          width: box.width,
          height: Math.min(box.height, tallest),
        };
        const free = freeBeside(
          anchor,
          seenPin,
          sized,
          currentOpen,
          kept,
          words,
        );
        if (free !== null || barred === null) {
          const placed =
            free ??
            placeBeside(anchor, seenPin, sized, currentOpen, kept, words);
          return {
            left: currentOpen.x + placed.left,
            top: currentOpen.y + placed.top,
            maxWidth,
            maxHeight: tallest,
          };
        }
        const rowFoot = Math.max(0, barred.y + barred.height - currentOpen.y);
        const pinFoot = Math.max(rowFoot, anchor.top);
        const bands = [
          { top: rowFoot, height: anchor.top - seenPin - rowFoot },
          { top: pinFoot, height: currentOpen.height - pinFoot },
        ];
        const band = bands.reduce((most, one) =>
          one.height > most.height ? one : most,
        );
        const lower = Math.max(0, band.height - 2 * MARGIN_PX);
        const placed = placeBeside(
          { left: anchor.left, top: anchor.top - band.top },
          seenPin,
          { width: box.width, height: Math.min(box.height, lower) },
          { width: currentOpen.width, height: Math.max(0, band.height) },
          [],
          null,
        );
        return {
          left: currentOpen.x + placed.left,
          top: currentOpen.y + band.top + placed.top,
          maxWidth,
          maxHeight: lower,
        };
      },
      composerOf: (card, bar, composer, beside) => {
        const barred = barAt(card, bar, NOT_MOVED);
        if (barred === null || world.current === null) return null;
        const { camera: currentCamera, open: currentOpen } = now.current;
        const shown = onScreen(scroll.box(card, world.current), currentCamera);
        const under =
          beside === null
            ? null
            : onScreen(scroll.box(beside, world.current), currentCamera);
        const from = under === null ? shown.y : under.y + under.height;
        const maxWidth = Math.max(0, currentOpen.width - 2 * MARGIN_PX);
        const placed = placeClear(
          { ...shown, x: shown.x - currentOpen.x, y: shown.y - currentOpen.y },
          {
            ...barred,
            x: barred.x - currentOpen.x,
            y: barred.y - currentOpen.y,
          },
          {
            width: Math.min(composer.width, maxWidth),
            height: composer.height,
          },
          currentOpen,
          from - currentOpen.y,
        );
        return {
          left: currentOpen.x + placed.left,
          top: currentOpen.y + placed.top,
          maxWidth,
        };
      },
      bring: (card, keep) => {
        const content = world.current;
        if (content === null) return;
        const { camera, open } = now.current;
        const next = broughtIn(
          scroll.box(card, content),
          camera,
          open,
          keep && scroll.box(keep, content),
        );
        if (keep === undefined || next !== camera) moveTo(next);
      },
      roomFor: (card, bar) => {
        if (covering || world.current === null) return;
        const {
          camera: currentCamera,
          open: currentOpen,
          cards: currentCards,
        } = now.current;
        const box = scroll.box(card, world.current);
        const ring = {
          x: box.x - RING_OUT_PX,
          y: box.y - RING_OUT_PX,
          width: box.width + 2 * RING_OUT_PX,
          height: box.height + 2 * RING_OUT_PX,
        };
        const held =
          ring.width * currentCamera.scale <= currentOpen.width &&
          ring.height * currentCamera.scale <= currentOpen.height;
        const shown = held
          ? broughtIn(ring, currentCamera, currentOpen)
          : currentCamera;
        const lift = liftForBar(
          ringAround(onScreen(box, shown), shown.scale),
          bar,
          currentOpen,
          currentCards.map((one) => onScreen(one.box, shown)),
          BAR_GAP_PX,
        );
        if (shown !== currentCamera || lift > 0)
          moveTo({ ...shown, y: shown.y + lift });
      },
      zoomDrawing: (drawing, size) => {
        const {
          extent: currentExtent,
          pane: currentPane,
          open: currentOpen,
          talk: currentTalk,
        } = now.current;
        if (size === "fit")
          return moveTo(fitOf(currentExtent, currentPane, currentTalk));
        if (world.current === null) return;
        const box = scroll.box(drawing, world.current);
        const scale = zoomed(size);
        moveTo({
          x:
            currentOpen.x +
            currentOpen.width / 2 -
            (box.x + box.width / 2) * scale,
          y: currentOpen.y + EDGE_PX - box.y * scale,
          scale,
        });
      },
      bringBeside: (element, right) => {
        if (world.current === null) return;
        const { camera: currentCamera, open: currentOpen } = now.current;
        const box = scroll.box(element, world.current);
        moveTo(
          broughtIn(
            { ...box, width: box.width + right / currentCamera.scale },
            currentCamera,
            currentOpen,
          ),
        );
      },
      bringAbove: (element, below) => {
        const { camera: currentCamera, open: currentOpen } = now.current;
        if (world.current !== null)
          moveTo(
            broughtIn(scroll.box(element, world.current), currentCamera, {
              ...currentOpen,
              height: Math.max(0, currentOpen.height - below),
            }),
          );
      },
      makeRoom: (needed) => makeRoomRef.current(needed),
      ask: (drawing) => {
        if (phone) setAsked(drawing);
        return () => setAsked(null);
      },
      land: () => ground.current?.focus({ preventScroll: true }),
      stay: () =>
        setViewed((was) =>
          movedTo(was, shownBy(was, now.current.talk), now.current.talk),
        ),
    }),
    [
      seatRoom.width,
      seatRoom.height,
      placedReady,
      scroll,
      phone,
      covering,
      strip,
      moveTo,
    ],
  );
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
  const panelLayout: Layout | null =
    !listed || covering ? null : panelLayoutOf(full, talk);
  const showPins = comments.board.showPins;
  const { handlers, boxed } = useBoardGestures({
    ground,
    world,
    now,
    moveTo,
    pin:
      commenting && mayComment
        ? (point) => {
            showPins(true);
            placePin({ kind: "board", ...point });
          }
        : null,
  });
  useEffect(() => {
    if (commenting) showPins(true);
  }, [commenting, showPins]);
  const barred =
    !covering &&
    panelLayout === null &&
    (commenting || boardDrafts.length > 0 || boardThreads.length > 0);
  const listing = panelLayout !== null;
  const boardKept = comments.board;
  const commentsShown = useMemo(
    () => ({ ...boardKept, listed: listing }),
    [boardKept, listing],
  );
  const hold = boardKept.hold;
  useEffect(() => {
    if (!listing) hold(null);
  }, [listing, hold]);
  const pinOf = (key: string): HTMLElement | null =>
    world.current?.querySelector<HTMLElement>(
      `[data-comment-pin="${CSS.escape(key)}"]`,
    ) ?? null;
  const bringPin = useCallback(
    (key: string): void => {
      const pin = pinOf(key);
      if (pin !== null) seat.bring(pin);
    },
    [seat],
  );
  const mode = useMemo(
    () =>
      !mayComment && !barred ? null : (
        <>
          {mayComment ? <CommentMode on={commenting} onTurn={comment} /> : null}
          {barred ? <div ref={setLauncher} className="contents" /> : null}
        </>
      ),
    [mayComment, barred, commenting, comment],
  );
  const closePin = useCallback(() => placePin(null), []);
  const dots = DOT_PX * camera.scale;
  const column = columnOf(pane, talk(pane));
  const leastTall = phone ? LEAST_TALL_TOUCH : LEAST_TALL;
  const hasCompass =
    !covering && (changed.length > 0 || measured.asks.length > 0);
  const commentsHereValue = useMemo(
    () => ({
      board: commentsShown,
      drafts: boardDrafts,
      threads: boardThreads,
      entries: comments.entries,
      launcher: barred ? launcher : null,
      width: pane.width,
      get sheet() {
        return sheetRef.current;
      },
      layout: panelLayout,
      showResolved,
      onShowResolved: setShowResolved,
      onBring: bringPin,
      onList: setListed,
    }),
    [
      commentsShown,
      boardDrafts,
      boardThreads,
      comments.entries,
      barred,
      launcher,
      pane.width,
      panelLayout,
      showResolved,
      bringPin,
    ],
  );
  const cameraView = useMemo(
    () => ({ camera, open, seen, cards: measured.cards }),
    [
      camera,
      open.x,
      open.y,
      open.width,
      open.height,
      seen.x,
      seen.y,
      seen.width,
      seen.height,
      measured.cards,
    ],
  );
  const canvas = (
    <div
      ref={ground}
      data-conversation=""
      data-commenting={commenting ? "" : undefined}
      tabIndex={-1}
      style={{
        height: room === null ? undefined : Math.max(leastTall, room),
        backgroundSize: `${dots}px ${dots}px`,
        backgroundPosition: `${camera.x}px ${camera.y}px`,
      }}
      className={cx(
        "relative min-w-0 flex-none touch-none overflow-clip outline-none has-[[data-placed]]:bg-[radial-gradient(var(--color-line)_1px,transparent_1px)] touch:bg-none select-none",
        commenting && "cursor-crosshair [&_[data-card]]:cursor-crosshair",
        room === null &&
          "h-[min(calc(var(--screen-height,100dvh)-220px),880px)]",
      )}
      {...handlers}
    >
      <div
        className="pointer-events-none absolute inset-0 overflow-clip"
        style={{ height: boardHeight }}
      >
        <div
          ref={world}
          data-board-column=""
          style={{ transform: cameraTransformOf(camera), width: column }}
          className="pointer-events-auto absolute top-0 left-0 flex origin-top-left flex-col gap-3 will-change-transform [&>:where(:not([data-placed-layer]))>*]:max-w-reading [&>*>[data-wants]:has([data-columns])]:max-w-6xl [&>*>[data-tendies-more]]:order-1 [&>*>*:has([data-wide])]:max-w-none"
        >
          <HoldsContext.Provider value={holds}>
            <OutlinedContext.Provider value={outlined}>
              <CanvasSeatContext.Provider value={seat}>
                <CanvasScaleContext.Provider value={camera.scale}>
                  <CanvasCameraContext.Provider value={cameraView}>
                    <BoardCommentsContext.Provider value={commentsShown}>
                      <ResolvedShownContext.Provider value={showResolved}>
                        <NumbersContext.Provider value={numbers}>
                          <StandingContext.Provider value={standing}>
                            <Bare held={held} placedRef={placedRef} />
                          </StandingContext.Provider>
                          {mayComment && boardKept.pins ? (
                            <GroundComments
                              tendy={tendy}
                              drafts={boardDrafts}
                              threads={boardThreads}
                              placing={placing}
                              onClose={closePin}
                            />
                          ) : null}
                        </NumbersContext.Provider>
                      </ResolvedShownContext.Provider>
                    </BoardCommentsContext.Provider>
                  </CanvasCameraContext.Provider>
                </CanvasScaleContext.Provider>
              </CanvasSeatContext.Provider>
            </OutlinedContext.Provider>
          </HoldsContext.Provider>
          <div
            ref={placedRef}
            data-placed-layer=""
            className="absolute inset-x-0 top-0"
          />
        </div>
      </div>
      <div
        ref={layerRef}
        data-canvas-layer=""
        className="pointer-events-none absolute inset-0 z-[1]"
      />
      {covering || !phone ? null : (
        <div
          ref={setStrip}
          data-aim-strip=""
          data-canvas-send={asked === null ? undefined : ""}
          className="pointer-events-none absolute z-[1] flex max-w-reading flex-col gap-1 [&>*]:pointer-events-auto"
          style={{
            left: free.x + CANVAS_IN_PX,
            top: free.y + EDGE_PX,
            width: Math.max(0, free.width - 2 * CANVAS_IN_PX),
          }}
        />
      )}
      {docked ? (
        <div
          data-board-dock=""
          aria-hidden="true"
          style={{ height: PHONE_DOCK_PX }}
          className="absolute inset-x-0 bottom-0 z-[1] border-t border-line bg-paper"
        />
      ) : null}
      {covering ? null : (
        <Zoom
          camera={camera}
          onView={view}
          pane={pane}
          mode={mode}
          compact={barred && pane.width < ZOOM_WORDED_PX}
        />
      )}
      {hasCompass ? (
        <Compass
          changed={compassOf(
            changed,
            () => 1,
            camera,
            boardPane,
            measured.covered,
            open,
          )}
          asked={compassOf(
            measured.asks,
            (ask) =>
              countOfCalls(
                live.data.asks
                  .filter((one) => one.id === ask.region)
                  .map(tallyOfCall),
              ),
            camera,
            boardPane,
            measured.covered,
            open,
          )}
          askerOf={(ask) => askIn(live, ask)?.who.name ?? ""}
          open={open}
          pane={pane}
          covers={[
            ...(measured.selected === null
              ? []
              : [
                  ringAround(onScreen(measured.selected, camera), camera.scale),
                ]),
            ...measured.cards.map((card) => onScreen(card.box, camera)),
          ]}
          onGo={(box) => moveTo(broughtIn(box, camera, open))}
        />
      ) : null}
      <CardsContext.Provider value={covering ? null : beside}>
        <Corner tendy={tendy} pane={pane} bubble={bubble} />
      </CardsContext.Provider>
      {boxed === null ? null : <PickingBox box={boxed} />}
      <div
        ref={sheetRef}
        data-canvas-sheet=""
        className="pointer-events-none absolute inset-0 z-[3]"
      />
    </div>
  );
  return (
    <div
      ref={setFrame}
      data-comment-board=""
      className="grid min-w-0 flex-none grid-cols-[minmax(0,1fr)_auto] has-[[data-comment-panel=dock][data-comment-side=left]]:grid-cols-[auto_minmax(0,1fr)]"
    >
      {canvas}
      <CommentsHere.Provider value={commentsHereValue}>
        {panePart}
      </CommentsHere.Provider>
    </div>
  );
}

function Laid(parts: BoardParts) {
  const bubble = useBubble(bubbleKey(parts.tendy), firstBubbleIn);
  return <Canvas {...parts} bubble={bubble} />;
}

export const DrawnConversation = drawn(
  Conversation,
  ({ props, held, kept }) => {
    const live = useLive();
    const cards = props.children.filter(
      (child) => placedIn(child)?.part !== Comments.name,
    );
    const pane =
      kept(props.children, Comments)[0] ??
      kept([COMMENTS_ON_OLDER_BOARDS], Comments)[0];
    return (
      <Laid
        key={live.here}
        tendy={live.here}
        held={held(cards) ?? <Nothing />}
        panePart={pane?.drawn}
      />
    );
  },
);

function PickingBox({ box }: { readonly box: Box }) {
  return (
    <div
      data-picking-box=""
      className="pointer-events-none absolute z-[2] rounded-press border border-ink bg-ink/5"
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
    />
  );
}
