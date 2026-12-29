import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { sheetMotionOf } from "../../../browser-window";
import { TalkPage } from "../../../../../../packages/kit/src/parts/talkpage/talkpage";
import { tendyAsks } from "../../../../../../packages/view/src/asks";
import {
  shownNameOf,
  type Tendy,
} from "../../../../../../packages/view/src/index";
import { GlyphPress } from "../../../kit/glyph-press";
import { cx, Icon } from "../../../kit/icons";
import { ModalLayer, ModalPanel } from "../../../kit/modal-layer";
import { Facts, FOCUS_RING } from "../../../kit/primitives";
import { useCover } from "../../../kit/use-overlay-focus";
import { useTalksHeld, useUnsent } from "../../../talks/held";
import { NoticeOver } from "../../../talks/notice-over";
import { besideOf, Pages } from "../../../talks/pages";
import { LineInPlaceOf, LineOnFace } from "../../../phone/line-word";
import { slidingInMark } from "../../../talks/flight";
import { TalkCount } from "../../../talks/talk-count";
import { TalkFace } from "../../../talks/talk-face";
import { saidNew } from "../../../talks/talks";
import { NoticePlace, NoticesElsewhere } from "../../../notice-place";
import { ArrivingTendy } from "../../arriving";
import {
  stateWordsOf,
  wholeStateOf,
} from "../../../../../../packages/view/src/fill";
import { NOT_HERE, tendyIn, Unread, useLive, type Live } from "../../live";
import { DRAG_EDGE, draggedTo, useSwipe } from "../../../screen/swipe";
import { useSeats } from "../../seats";
import { drawn } from "../drawing";
import { useShellRoom } from "../shell/shell";

const CONVERSATIONS = "Conversations";

const FIELD = "[data-composer] textarea";

const NOTHING_SAID = "Nothing on it yet.";

const standingIn = (tendy: Tendy): string =>
  tendy.standing.kind === "set"
    ? tendy.standing.line
    : tendy.line || NOTHING_SAID;

function FacePress({
  live,
  tendy,
}: {
  readonly live: Live;
  readonly tendy: Tendy;
}) {
  const { open, looked } = useTalksHeld();
  const unsent = useUnsent(tendy.id);
  const writing = useRef(false);
  const fresh = saidNew(looked, tendy);
  const held = unsent.words.trim() !== "" || unsent.files > 0;
  const name = shownNameOf(live.data, tendy);
  const asks = tendyAsks(live.data, tendy.id, live.now).length;
  return (
    <button
      type="button"
      data-face={tendy.id}
      aria-label={[name, fresh ? "new" : null, held ? "unsent message" : null]
        .filter((one) => one !== null)
        .join(", ")}
      title={name}
      className={cx(
        "relative flex size-11 flex-none cursor-pointer items-center justify-center rounded-card border-0 bg-transparent text-ink active:bg-hover",
        FOCUS_RING,
      )}
      onPointerDown={(event) => {
        writing.current =
          event.currentTarget.ownerDocument.activeElement?.matches(FIELD) ===
          true;
      }}
      onMouseDown={(event) => {
        if (writing.current) event.preventDefault();
      }}
      onClick={() => open(tendy.id, writing.current)}
    >
      <span className="relative flex">
        <TalkFace live={live} tendy={tendy.id} size="mark" />
        <TalkCount
          count={asks}
          least={0}
          className="absolute -top-0.5 -right-3"
        />
        {fresh ? (
          <span
            aria-hidden="true"
            data-face-new=""
            className="absolute right-[-6px] bottom-0 size-2.5 rounded-full bg-accent ring-2 ring-chrome"
          />
        ) : null}
        {held ? (
          <span
            aria-hidden="true"
            data-face-unsent=""
            className="absolute -bottom-1 -left-2 flex text-muted [&_[data-glyph]]:size-3!"
          >
            <Icon name="pencil" size={11} />
          </span>
        ) : null}
      </span>
    </button>
  );
}

function FaceHere({
  live,
  tendy,
}: {
  readonly live: Live;
  readonly tendy: Tendy;
}) {
  const name = shownNameOf(live.data, tendy);
  return (
    <div
      data-face={tendy.id}
      aria-current="page"
      className="flex min-w-34 flex-1 items-center gap-1 py-1"
    >
      <span className="relative flex flex-none">
        <TalkFace live={live} tendy={tendy.id} size="asker" />
        <LineOnFace />
      </span>
      <span className="flex min-w-0 flex-col">
        <h2
          data-preview=""
          className="m-0 truncate text-ui font-semibold leading-tight text-ink"
        >
          {name}
        </h2>
        <LineInPlaceOf word={stateWordsOf(live.data, tendy, live.now).word} />
      </span>
    </div>
  );
}

function Faces({
  live,
  tendy,
}: {
  readonly live: Live;
  readonly tendy: Tendy;
}) {
  const { faces, leave } = useTalksHeld();
  const { talkHead } = useShellRoom();
  const others = faces.flatMap((one) => {
    const other = one === tendy.id ? null : tendyIn(live.data, one);
    return other === null ? [] : [other];
  });
  const bar = (
    <div
      data-faces=""
      className="flex min-h-12 min-w-0 flex-1 items-center gap-1"
    >
      <GlyphPress
        glyph="chevron_l"
        words={CONVERSATIONS}
        keys={null}
        look="square"
        current={false}
        disabled={false}
        onPress={leave}
      />
      <FaceHere live={live} tendy={tendy} />
      {others.length === 0 ? null : (
        <nav
          aria-label={CONVERSATIONS}
          className="flex min-w-0 shrink-[100] items-center overflow-x-auto overscroll-x-contain pr-2.5 [scrollbar-width:none]"
        >
          {others.map((other) => (
            <FacePress key={other.id} live={live} tendy={other} />
          ))}
        </nav>
      )}
    </div>
  );
  return talkHead === null ? (
    <div className="flex-none border-b border-line px-2">{bar}</div>
  ) : (
    createPortal(bar, talkHead)
  );
}

function BoardLine({
  word,
  tendy,
  onOpen,
}: {
  readonly word: string;
  readonly tendy: Tendy;
  readonly onOpen: () => void;
}) {
  return (
    <button
      type="button"
      data-board-line=""
      aria-label={`${word}: ${standingIn(tendy)}`}
      aria-haspopup="dialog"
      className={cx(
        "flex min-h-12 w-full min-w-0 flex-none cursor-pointer items-center gap-2.5 border-0 border-b border-line bg-paper px-4 py-2 text-left text-ui text-muted active:bg-hover keyboard:hidden",
        FOCUS_RING,
      )}
      onClick={onOpen}
    >
      <span className="flex-none text-accent-text">
        <Icon name="grid" size={18} />
      </span>
      <span
        data-preview=""
        className="line-clamp-2 min-w-0 flex-1 wrap-anywhere"
      >
        <span className="mr-2 font-semibold text-ink">{word}</span>
        {standingIn(tendy)}
      </span>
      <Icon name="chevron_r" size={16} />
    </button>
  );
}

function BoardSheet({
  word,
  live,
  tendy,
  onClose,
  children,
}: {
  readonly word: string;
  readonly live: Live;
  readonly tendy: Tendy;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const cover = useCover("[data-board-close] button", onClose);
  const name = shownNameOf(live.data, tendy);
  return (
    <ModalLayer
      over="window"
      dismiss={onClose}
      {...cover}
      className="fixed inset-0 z-[var(--z-dialog)] flex items-end bg-scrim"
    >
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-label={`${name}’s board`}
        data-board-sheet=""
        className="flex h-[94dvh] max-h-full w-full flex-col pb-0! text-ink floating"
        onClick={(event) => event.stopPropagation()}
      >
        <header
          data-sheet-head=""
          className="flex min-w-0 flex-none items-center gap-3 border-b border-line px-4 pb-2"
        >
          <TalkFace live={live} tendy={tendy.id} size="asker" />
          <span className="flex min-w-0 flex-1 flex-col">
            <h2 className="m-0 text-pane-title font-semibold leading-tight wrap-anywhere">
              {name}
            </h2>
            <span
              data-sheet-says=""
              className="flex max-h-[25vh] min-w-0 flex-wrap gap-x-2 overflow-y-auto text-meta text-muted"
            >
              <Facts words={[word, wholeStateOf(live.data, tendy)]} />
            </span>
          </span>
          <span data-board-close="" className="flex-none">
            <GlyphPress
              glyph="x"
              words={`Close ${word.toLowerCase()}`}
              keys={null}
              look="square"
              current={false}
              disabled={false}
              onPress={onClose}
            />
          </span>
        </header>
        <div
          data-base-ui-swipe-ignore=""
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-paper [&_[data-listener-switch]]:ml-0! [&_[data-garden-strip]]:mx-4! [&_[data-head-face]]:hidden! [&_[data-head-tendy]]:hidden [&_[data-head-identity]_h1]:hidden [&_[data-head-trail]]:hidden!"
        >
          {children}
        </div>
      </ModalPanel>
    </ModalLayer>
  );
}

export const DrawnTalkPage = drawn(TalkPage, ({ props }) => {
  const live = useLive();
  const { faces, open, leave, list, writes, board, boardOf, showBoard } =
    useTalksHeld();
  const { beside } = useSeats();
  const { talk, drawn: drawnBeside } = beside;
  const here = live.here;
  const surface = useRef<HTMLDivElement | null>(null);
  const page = useRef<HTMLDivElement | null>(null);
  const tendy = tendyIn(live.data, here);
  const row = faces.includes(here) ? faces : [here];
  const { dragged, turning } = useSwipe(tendy === null ? null : page, leave, {
    can: (to) => besideOf(row, here, to) !== null,
    turn: (to) => {
      const next = besideOf(row, here, to);
      if (next !== null) open(next, false);
    },
  });
  const [slidingIn, setSlidingIn] = useState(() => writes === here);
  useLayoutEffect(() => {
    const element = page.current;
    if (!slidingIn) return;
    if (element === null || typeof element.animate !== "function")
      return setSlidingIn(false);
    let current = true;
    const landed = (): void => {
      if (current) setSlidingIn(false);
    };
    const sliding = element.animate(
      [{ transform: "translateX(100%)" }, { transform: "none" }],
      sheetMotionOf(element),
    );
    sliding.finished.then(landed, landed);
    return () => {
      current = false;
      sliding.cancel();
    };
  }, []);
  const under = dragged.kind !== "still" || slidingIn;
  const write = useCallback((): void => {
    surface.current
      ?.querySelector<HTMLElement>(`[data-page-of="${here}"] ${FIELD}`)
      ?.focus({ preventScroll: true });
  }, [here]);
  useLayoutEffect(() => {
    if (writes === here) write();
  }, [writes, here, write]);
  useLayoutEffect(
    () => drawnBeside(here, { open: write, fold: null }, null),
    [drawnBeside, here, write],
  );
  const notices = useRef<HTMLDivElement | null>(null);
  const arriving = useContext(ArrivingTendy);
  useEffect(() => {
    if (arriving?.tendy === here) arriving.landed();
  }, [arriving, here]);
  if (tendy === null) return <Unread missing={NOT_HERE} />;
  const shut = (): void => showBoard(null);
  return (
    <div
      ref={surface}
      data-talk-page={here}
      className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col"
    >
      <Faces live={live} tendy={tendy} />
      <NoticePlace
        stands="beside a message box"
        className="max-h-[30%] flex-none"
        at={notices}
      />
      {under ? (
        <div
          data-list-under=""
          inert
          className="absolute inset-0 flex flex-col bg-paper"
        >
          {list()}
        </div>
      ) : null}
      <div
        ref={page}
        data-goes-back=""
        data-dragged-off={dragged.kind === "off" ? "" : undefined}
        {...slidingInMark(slidingIn)}
        className={cx(
          "relative flex min-h-0 min-w-0 flex-1 flex-col bg-paper transition-transform duration-(--duration-sheet) ease-(--ease-drawer) motion-reduce:transition-none",
          under && DRAG_EDGE,
        )}
        style={draggedTo(dragged)}
      >
        <Pages
          faces={row}
          here={here}
          turning={turning}
          page={(one) => {
            const of = tendyIn(live.data, one);
            return of === null ? null : (
              <>
                <BoardLine
                  word={props.name}
                  tendy={of}
                  onOpen={() => showBoard(one)}
                />
                {talk === null ? null : (
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden touch:[container-type:size]">
                    <NoticesElsewhere when above={notices}>
                      {talk(one, {
                        asks: "left to the garden",
                        transcript: "shown",
                      })}
                    </NoticesElsewhere>
                  </div>
                )}
              </>
            );
          }}
        />
      </div>
      {boardOf === here ? (
        <BoardSheet word={props.name} live={live} tendy={tendy} onClose={shut}>
          {board(here)}
          <NoticeOver />
        </BoardSheet>
      ) : null}
    </div>
  );
});
