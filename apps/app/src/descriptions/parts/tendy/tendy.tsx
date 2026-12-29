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
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";

import type { TendyId } from "../../../../../../packages/protocol/src/index";
import { ageOf } from "../../../../../../packages/view/src/age";
import {
  stateWordsOf,
  wholeStateOf,
} from "../../../../../../packages/view/src/fill";
import {
  shownNameOf,
  type Tendy,
} from "../../../../../../packages/view/src/index";
import { faceIn } from "../../../../../../packages/view/src/calls";
import { printedFor } from "../../../shell/keys";
import { Sprite } from "../../../face/sprite";
import { INSET_PX } from "../../../kit/inset";
import { cx, Icon } from "../../../kit/icons";
import type { Size } from "../../../kit/measure";
import { capture } from "../../../kit/pointer";
import { useTouched } from "../../../screen/on-screen";
import { Facts, FOCUS_RING } from "../../../kit/primitives";
import { Tip, TipGroup } from "../../../kit/tip";
import { NoticePlace, NoticesElsewhere } from "../../../notice-place";
import { PaneIdentity } from "../../../shell/pane-id";
import { readKept, writeKept, type Stashes } from "../../../composer/stash";
import { escStops } from "../../../conversation/stop";
import { LinkedLive } from "../../../transcript/markdown";
import { useScroll } from "../../../transcript/scroll";
import {
  NOT_HERE,
  standingIn,
  tendyIn,
  Unread,
  useLive,
  waitsOnYou,
  whoIn,
} from "../../live";
import { MakeRoom, useSeats } from "../../seats";
import { useWindowPorts } from "../../window";
import { useKeeping } from "../keeping";
import { useShellRoom } from "../shell/shell";
import {
  aboveSmallest,
  bubbleKey,
  bubbleStyleOf,
  CLOSED,
  coversPane,
  draggedTo,
  GAP_PX,
  grippedAt,
  keptBubbleOf,
  modeOf,
  noRoomBeside,
  noticeAbove,
  pulledHeightOf,
  readingOf,
  settledAt,
  shownIn,
  stepOf,
  type Grip,
  type Gripped,
  type Kept,
  type Mode,
} from "./sizes";
import { GlyphPress } from "../../../kit/glyph-press";
import { ArrivingTendy } from "../../arriving";
import { StandsHere } from "../../../start/opening-view";
import { TendyArrival } from "./rappelling";
import { WAITS } from "../../../kit/waits";

type Dragging = {
  readonly grip: Grip;
  readonly x: number;
  readonly y: number;
  readonly was: Kept;
  readonly gripped: Gripped;
};

const GRIPS: Readonly<Record<Grip, string>> = {
  corner: "absolute top-0 left-0 z-[1] size-3 cursor-nwse-resize touch-none",
  top: "absolute inset-x-3 top-0 h-2.5 cursor-ns-resize touch-none",
  side: "absolute inset-y-3 left-0 w-1.5 cursor-ew-resize touch-none",
};

const GRIPS_IN: Readonly<Record<Mode, readonly Grip[]>> = {
  side: ["corner", "top", "side"],
  split: ["top"],
  turns: [],
};

const EASED_FRAME =
  "motion-safe:transition-[inset,gap,max-height,opacity] motion-safe:duration-(--duration-glide) motion-safe:ease-(--ease-out)";

export type Bubble = {
  readonly unkept: boolean;
  readonly keptIn: (pane: Size) => Kept;
  readonly settledIn: (pane: Size) => Kept;
  readonly show: (kept: Kept) => void;
  readonly keep: (kept: Kept) => void;
};

export const openBubble = (stashes: Stashes, tendy: TendyId): void => {
  const place = stashes(bubbleKey(tendy));
  writeKept(place, readingOf(keptBubbleOf(readKept(place)) ?? CLOSED));
};

export const useBubble = (
  key: string,
  firstIn: (pane: Size) => Kept,
): Bubble => {
  const { stashes } = useWindowPorts();
  const place = useMemo(() => stashes(key), [stashes, key]);
  const [held, setHeld] = useState<Kept | null>(() =>
    keptBubbleOf(readKept(place)),
  );
  const [shown, setShown] = useState<Kept | null>(null);
  useKeeping(place, held);
  const keep = useCallback((next: Kept): void => {
    setShown(null);
    setHeld(next);
  }, []);
  const settledIn = useCallback(
    (pane: Size): Kept => held ?? firstIn(pane),
    [held, firstIn],
  );
  const keptIn = useCallback(
    (pane: Size): Kept => shown ?? settledIn(pane),
    [shown, settledIn],
  );
  const unkept = held === null;
  return useMemo(
    () => ({ unkept, keptIn, settledIn, show: setShown, keep }),
    [unkept, keptIn, settledIn, keep],
  );
};

function BubbleTitle({
  tendy,
  name,
  at,
}: {
  readonly tendy: Tendy;
  readonly name: string;
  readonly at: "the bar" | "the chat";
}) {
  const live = useLive();
  const [expanded, setExpanded] = useState(false);
  const toggle = () => setExpanded((open) => !open);
  const details = standingIn(live, tendy.id);
  const update = tendy.standing;
  const sameAge =
    update.kind === "set" &&
    stateWordsOf(live.data, tendy, live.now).age.includes(
      ageOf(update.at, live.now),
    );
  const standing = sameAge ? update.line : (details?.standing ?? "");
  const line = at === "the bar" ? "" : standing;
  const unfolds =
    at === "the chat" && (line !== "" || tendy.state.kind === "waits");
  const title = (
    <>
      <span
        data-bubble-name=""
        className="block min-w-0 truncate text-row-title font-semibold text-ink"
      >
        {name}
      </span>
      {details === null ? null : (
        <span
          data-standing=""
          className={cx(
            "flex min-w-0 items-center gap-x-2 text-meta text-muted",
            expanded ? "flex-wrap" : "has-[[data-live-word]]:flex-wrap",
          )}
        >
          {line === "" ? null : (
            <span
              data-stands=""
              className={cx(
                "peer min-w-0 wrap-anywhere",
                expanded
                  ? "max-h-[25vh] basis-full overflow-y-auto"
                  : "not-has-[[data-live-word]]:truncate has-[[data-live-word]]:basis-full has-[[data-live-word]]:max-h-11 has-[[data-live-word]]:overflow-y-auto",
              )}
            >
              <LinkedLive text={line} />
            </span>
          )}
          <span
            data-state-words=""
            className={cx(
              "min-w-0 wrap-anywhere",
              line !== "" && "shrink-0 text-faint",
              expanded
                ? "flex max-h-[25vh] flex-wrap gap-x-2 overflow-y-auto"
                : "truncate [&>span+span]:ml-1",
              line !== "" &&
                !expanded &&
                "max-w-1/2 peer-has-[[data-live-word]]:max-w-[calc(100%-20px)]",
            )}
          >
            <Facts
              words={
                expanded
                  ? [wholeStateOf(live.data, tendy), ...details.state.slice(1)]
                  : details.state
              }
            />
          </span>
          {unfolds ? (
            <button
              type="button"
              aria-label={`${name}'s update`}
              aria-expanded={expanded}
              onClick={toggle}
              className={cx(
                "inline-flex flex-none cursor-pointer items-center justify-center rounded-chip border-0 bg-transparent p-0 text-muted",
                FOCUS_RING,
              )}
            >
              <Icon name={expanded ? "chevron_u" : "chevron_d"} size={12} />
            </button>
          ) : null}
        </span>
      )}
    </>
  );
  const layout = "flex min-w-0 flex-1 flex-col";
  if (!unfolds) return <div className={layout}>{title}</div>;
  return (
    <div
      className={cx(
        layout,
        "min-h-8 cursor-pointer justify-center rounded-press text-left hover:bg-hover touch:min-h-11",
      )}
      onClick={(event) => {
        const at = event.target;
        if (
          at instanceof Element &&
          event.currentTarget.contains(at) &&
          at.closest("button, a") === null
        )
          toggle();
      }}
    >
      {title}
    </div>
  );
}

export const Corner = memo(function Corner({
  tendy,
  pane,
  bubble: { keptIn, settledIn, show, keep },
}: {
  readonly tendy: TendyId;
  readonly pane: Size;
  readonly bubble: Bubble;
}) {
  const kept = keptIn(pane);
  const settled = settledIn(pane);
  const live = useLive();
  const { beside } = useSeats();
  const { granted, stops } = useWindowPorts();
  const scroll = useScroll();
  const { talk, drawn: drawnBeside } = beside;
  const paneId = useContext(PaneIdentity);
  const latest = useRef(kept);
  latest.current = kept;
  const press = useRef<HTMLButtonElement | null>(null);
  const drawnBubble = useRef<HTMLDivElement | null>(null);
  const veil = useRef<HTMLSpanElement | null>(null);
  const wantsField = useRef(false);
  const wantsPress = useRef(false);
  const dragging = useRef<Dragging | null>(null);
  const open = kept.open;
  const mobile = useTouched();
  const talks = talk !== null;
  const fold = useCallback(() => {
    wantsPress.current = true;
    keep({ ...latest.current, open: false });
  }, [keep]);
  useLayoutEffect(() => {
    if (open || !wantsPress.current) return;
    wantsPress.current = false;
    press.current?.focus({ preventScroll: true });
  }, [open]);
  const makeRoom = useCallback(() => {
    if (!aboveSmallest(latest.current)) keep(readingOf(latest.current));
  }, [keep]);
  const focusMessage = useCallback(() => {
    drawnBubble.current
      ?.querySelector<HTMLElement>("[data-composer] textarea")
      ?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    if (!talks) return;
    const opening = (): void => {
      if (open) return focusMessage();
      wantsField.current = true;
      keep({ ...latest.current, open: true });
    };
    return drawnBeside(
      tendy,
      { open: opening, fold: open ? fold : null },
      paneId,
    );
  }, [drawnBeside, tendy, open, talks, keep, fold, paneId, focusMessage]);
  useLayoutEffect(() => {
    if (!open || !wantsField.current) return;
    wantsField.current = false;
    focusMessage();
  }, [open, focusMessage]);
  const pressing = useSyncExternalStore(stops.watch, () => stops.now(tendy));
  const escapeStops = escStops(
    granted.offered.stopTurns,
    live.data,
    tendy,
    pressing,
  );
  const planted = tendyIn(live.data, tendy);
  const who = whoIn(live.data, tendy);
  const shared = useContext(ArrivingTendy);
  const arriving = shared !== null && shared.tendy === tendy ? shared : null;
  const fullTurn = coversPane(settled, pane) && noRoomBeside(pane);
  const fullPhone = fullTurn && mobile;
  const { talkHead } = useShellRoom();
  const headInBar = fullPhone && talkHead !== null;
  const dragged = kept !== settled;
  const pulled = fullPhone && dragged;
  const grips = GRIPS_IN[modeOf(pane)];
  useLayoutEffect(() => {
    const held = dragging.current;
    if (held === null || grips.includes(held.grip)) return;
    dragging.current = null;
    keep(held.was);
  }, [grips, keep]);
  const [touchedDown, setTouchedDown] = useState(false);
  const hanging = arriving !== null && !fullPhone && !touchedDown;
  const down = useCallback(() => setTouchedDown(true), []);
  useEffect(() => {
    if (arriving !== null && (!kept.open || fullPhone) && pane.width > 0)
      arriving.landed();
  }, [arriving, kept.open, fullPhone, pane.width]);
  if (talk === null) return null;
  if (planted === null || who === null)
    return (
      <div
        data-tendy-corner=""
        className="pointer-events-none absolute inset-0 z-[2]"
      >
        <div className="absolute" style={{ right: INSET_PX, bottom: INSET_PX }}>
          <Unread missing={NOT_HERE} />
        </div>
      </div>
    );
  const toggle = (): void => {
    if (kept.open) return fold();
    wantsField.current = true;
    keep({ ...kept, open: true });
  };
  const escaped = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (
      event.key !== "Escape" ||
      event.defaultPrevented ||
      !event.currentTarget.contains(event.target as Node)
    )
      return;
    event.preventDefault();
    fold();
  };
  const draggedBy = (
    held: Dragging,
    event: ReactPointerEvent<HTMLElement>,
  ): Kept =>
    draggedTo(
      held.gripped,
      pane,
      { x: event.clientX - held.x, y: event.clientY - held.y },
      held.grip,
    );
  const letGo = (): void => {
    const held = dragging.current;
    dragging.current = null;
    if (held !== null) keep(held.was);
  };
  const grippedOf = (from: Kept): Gripped => {
    const shown = drawnBubble.current;
    if (shown === null) return { from, least: 0 };
    const transcript = shown.querySelector<HTMLElement>("[role=log]");
    return grippedAt(
      from,
      pane,
      scroll.size(shown).height,
      transcript === null ? 0 : scroll.size(transcript).height,
    );
  };
  const gripped = (grip: Grip) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>): void => {
      if (event.button !== 0) return;
      event.preventDefault();
      capture(event.currentTarget, event.pointerId);
      dragging.current = {
        grip,
        x: event.clientX,
        y: event.clientY,
        was: latest.current,
        gripped: grippedOf(latest.current),
      };
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>): void => {
      const held = dragging.current;
      if (held === null) return;
      if (event.buttons === 0) return letGo();
      show(draggedBy(held, event));
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>): void => {
      const held = dragging.current;
      dragging.current = null;
      if (held !== null) keep(settledAt(draggedBy(held, event), pane));
    },
    onPointerCancel: letGo,
    onLostPointerCapture: (event: ReactPointerEvent<HTMLElement>): void => {
      if (event.target === event.currentTarget) letGo();
    },
  });
  const step = stepOf(settled, pane);
  const noticesAbove = noticeAbove(kept, pane);
  const named = shownNameOf(live.data, planted);
  const foldKeys = escapeStops ? null : printedFor("out", "none");
  const words = kept.open
    ? `Fold ${named}'s bubble`
    : `Say something to ${named}`;
  const keys = kept.open ? foldKeys : printedFor("talk", "none");
  return (
    <div
      data-tendy-corner=""
      data-phone-talk={fullPhone ? "" : undefined}
      className="pointer-events-none absolute inset-0 z-[2]"
    >
      {hanging && arriving?.from !== null ? (
        <span
          ref={veil}
          data-veil=""
          aria-hidden="true"
          className="absolute inset-0 bg-paper"
        />
      ) : null}
      <div
        className={cx(
          "absolute flex flex-col items-end justify-end touch:[container-type:size]",
          EASED_FRAME,
          fullTurn && "keyboard:inset-0! keyboard:gap-0!",
          fullPhone && "inset-0! gap-0!",
        )}
        style={{
          top: INSET_PX,
          right: INSET_PX,
          bottom: INSET_PX,
          left: INSET_PX,
          gap: GAP_PX,
        }}
      >
        {noticesAbove ? (
          <NoticePlace
            stands="beside a message box"
            className="min-h-0 max-w-full flex-1 justify-end *:max-h-44"
            style={{
              width: bubbleStyleOf(kept, pane).width,
              marginBottom: -GAP_PX,
            }}
          />
        ) : null}
        {kept.open ? (
          <div
            ref={drawnBubble}
            data-bubble=""
            role="dialog"
            aria-modal="false"
            aria-label={`Talking to ${named}`}
            style={
              pulled
                ? { height: pulledHeightOf(kept, pane) }
                : bubbleStyleOf(kept, pane)
            }
            className={cx(
              "pointer-events-auto relative z-[1] flex max-h-full min-w-0 flex-col overflow-hidden rounded-card border border-line bg-surface shadow-pop select-text",
              fullPhone &&
                "w-full! max-h-full! rounded-none border-0 shadow-none",
              fullPhone && !pulled && "h-full!",
              fullTurn &&
                "keyboard:w-full! keyboard:max-h-full! keyboard:rounded-none keyboard:border-0 keyboard:shadow-none",
              fullTurn && !dragged && "keyboard:h-full!",
            )}
            onKeyDown={escaped}
          >
            {headInBar ? (
              createPortal(
                <>
                  <BubbleTitle tendy={planted} name={named} at="the bar" />
                  <GlyphPress
                    glyph={step.grows ? "grow" : "shrink"}
                    words={step.words}
                    keys={null}
                    look="square"
                    current={false}
                    disabled={false}
                    onPress={() => keep(step.to)}
                  />
                  <GlyphPress
                    glyph="fold"
                    words={`Fold ${named}'s bubble`}
                    keys={foldKeys}
                    look="square"
                    current={false}
                    disabled={false}
                    onPress={fold}
                  />
                </>,
                talkHead,
              )
            ) : (
              <div
                className="flex min-w-0 flex-none items-center gap-1 border-b border-line pt-3 pr-2 pb-2 pl-5 touch:pr-1 touch:pl-4"
                onKeyDown={(event) => {
                  if (
                    event.key.toUpperCase() !== printedFor("talk", "none") ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey ||
                    event.defaultPrevented ||
                    event.nativeEvent.isComposing
                  )
                    return;
                  event.preventDefault();
                  focusMessage();
                }}
              >
                <BubbleTitle tendy={planted} name={named} at="the chat" />
                <TipGroup>
                  <GlyphPress
                    glyph={step.grows ? "grow" : "shrink"}
                    words={step.words}
                    keys={null}
                    look="quiet"
                    current={false}
                    disabled={false}
                    onPress={() => keep(step.to)}
                  />
                  <GlyphPress
                    glyph="fold"
                    words={`Fold ${named}'s bubble`}
                    keys={foldKeys}
                    look="quiet"
                    current={false}
                    disabled={false}
                    onPress={fold}
                  />
                </TipGroup>
              </div>
            )}
            <div
              className={cx(
                "flex min-h-0 flex-1 flex-col overflow-hidden",
                aboveSmallest(kept) && "touch:[container-type:size]",
              )}
            >
              <MakeRoom.Provider value={makeRoom}>
                <NoticesElsewhere when={noticesAbove} above={null}>
                  {talk(tendy, shownIn(kept, settled, pane))}
                </NoticesElsewhere>
              </MakeRoom.Provider>
            </div>
            {grips.map((grip) => (
              <span
                key={grip}
                data-grip={grip}
                aria-hidden="true"
                className={GRIPS[grip]}
                {...gripped(grip)}
              >
                {grip === "top" ? (
                  <span
                    data-grab-bar=""
                    aria-hidden="true"
                    className="absolute top-1 left-1/2 h-1 w-8 -translate-x-1/2 rounded-full bg-line-strong"
                  />
                ) : null}
              </span>
            ))}
          </div>
        ) : null}
        <div
          data-tendy-press-row=""
          inert={fullPhone}
          aria-hidden={fullPhone ? true : undefined}
          className={cx(
            "flex flex-none justify-end",
            EASED_FRAME,
            fullPhone ? "max-h-0 overflow-hidden opacity-0" : "max-h-14",
          )}
        >
          <Tip detail={null} text={words} keys={keys}>
            <button
              ref={press}
              type="button"
              data-tendy-press=""
              aria-label={words}
              aria-expanded={kept.open}
              className={cx(
                "pointer-events-auto relative flex size-14 flex-none cursor-pointer items-center justify-center rounded-press border-0 bg-transparent p-0 press-feedback",
                fullTurn && "keyboard:hidden",
                FOCUS_RING,
              )}
              onClick={toggle}
            >
              <StandsHere
                palette={who.palette}
                here={!fullPhone && pane.width > 0}
                hidden={hanging && arriving.kind === "rappel"}
              >
                <Sprite
                  palette={who.palette}
                  size="garden"
                  pose={faceIn(live.data, planted).pose}
                  ahead={null}
                />
              </StandsHere>
              {arriving !== null && kept.open && !fullPhone ? (
                <TendyArrival
                  palette={who.palette}
                  arriving={arriving}
                  bubble={drawnBubble}
                  veil={veil}
                  onDown={down}
                />
              ) : null}
              {waitsOnYou(live, tendy) ? (
                <span
                  data-waits-dot=""
                  aria-hidden="true"
                  className={cx(
                    "absolute top-0.5 right-0.5 size-2.5 rounded-full ring-2 ring-surface transition-opacity duration-(--duration-fade) peer-data-held:opacity-0",
                    WAITS.dot,
                  )}
                />
              ) : null}
            </button>
          </Tip>
        </div>
      </div>
    </div>
  );
});
