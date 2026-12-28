import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";

import { placedIn } from "../../../../../../packages/kit/src/index";
import { Bar } from "../../../../../../packages/kit/src/parts/bar/bar";
import { Home } from "../../../../../../packages/kit/src/parts/home/home";
import { Jump } from "../../../../../../packages/kit/src/parts/jump/jump";
import { Steps } from "../../../../../../packages/kit/src/parts/steps/steps";
import { Sidebar } from "../../../../../../packages/kit/src/parts/sidebar/sidebar";
import { Wordmark } from "../../../../../../packages/kit/src/parts/wordmark/wordmark";
import { cx } from "../../../kit/icons";
import { useOnPhone, useTouched } from "../../../screen/on-screen";
import { LineWord } from "../../../phone/line-word";
import { focusablesIn, trapTabKey } from "../../../kit/use-overlay-focus";
import { useTimers } from "../../../kit/timers";
import { printedFor, TEND_ACTION } from "../../../shell/keys";
import { DRAGS, ROOM_DOWN, ROOM_START_IN_SIDE } from "../../../window-room";
import { useFrame, type FrameScreen, type Side } from "../../frame-state";
import { HomeDropIn } from "../../home-drop";
import { footOf, useLive } from "../../live";
import { drawn, Nothing } from "../drawing";
import { PressButton, PressShapeContext } from "../../../kit/press-button";
import { useShellRoom } from "../shell/shell";
import { PeekingSteps } from "../steps/steps";
import { DRAG_EDGE, draggedTo, useSwipe } from "../../../screen/swipe";
import { useFindSeat } from "../../../screen/find-seat";
import { GlyphPress } from "../../../kit/glyph-press";
import { NewGardenPress } from "../../../shell/garden-draft";

const HIDE = "Hide";

const SHEET =
  "@max-[720px]/shell:absolute @max-[720px]/shell:-top-[var(--safe-area-inset-top)] @max-[720px]/shell:-bottom-[var(--safe-bottom,var(--safe-area-inset-bottom))] @max-[720px]/shell:-left-[var(--safe-area-inset-left)] @max-[720px]/shell:z-[6] @max-[720px]/shell:w-[min(300px,calc(100%-48px))] @max-[720px]/shell:bg-chrome @max-[720px]/shell:pt-[max(var(--safe-area-inset-top),12px)] @max-[720px]/shell:pb-[max(var(--safe-area-inset-bottom),8px)] @max-[720px]/shell:pl-[max(var(--safe-area-inset-left),var(--spacing-side-in))] @max-[720px]/shell:shadow-pop @max-[720px]/shell:slides-in";

const UNDER_THE_BARS =
  "relative isolate before:pointer-events-none before:absolute before:-top-[var(--safe-area-inset-top)] before:right-0 before:-bottom-[var(--safe-area-inset-bottom)] before:-left-[var(--safe-area-inset-left)] before:-z-[1] before:bg-inherit";

const FINDS =
  "phone:w-full! phone:shadow-none motion-safe:[--sheet-from:100%] motion-reduce:transition-none!";

const FLOATS =
  "peeks absolute inset-y-0 left-0 z-[6] rounded-r-pane bg-chrome shadow-pop";

const HEAD_DOWN: Readonly<Record<FrameScreen, string>> = {
  window: "min-h-window-head",
  touch: ROOM_DOWN,
};

type Laid = "by width" | "floating" | "sheet";

const NAV_AT: Readonly<Record<Laid, string>> = {
  "by width": "@max-[720px]/shell:hidden",
  floating: FLOATS,
  sheet: cx("hidden @max-[720px]/shell:flex", SHEET),
};

const ROOT_AT: Readonly<Record<Laid, string>> = {
  "by width": "",
  floating: "w-1.5",
  sheet: "",
};

const laidOut = (shown: Side, screen: FrameScreen, narrow: boolean): Laid => {
  if (shown === "by width") return "by width";
  return screen === "window" && !narrow ? "floating" : "sheet";
};

const COLLAPSE = "Collapse the sidebar";

const PIN = "Keep the sidebar open";

const PEEK_IN_MS = 120;

const PEEK_OUT_MS = 300;

type Peek = "in" | "out";

type Hold = "free" | "sliding" | "waiting";

type Peeking = {
  readonly peek: Peek;
  readonly arrive: () => void;
  readonly leave: () => void;
  readonly stay: () => void;
  readonly drop: () => void;
  readonly fold: () => void;
  readonly slid: () => void;
  readonly leftEdge: () => void;
  readonly movedOn: (target: EventTarget | null) => void;
};

const onTheEdge = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest("[data-side-edge]") !== null;

const usePeek = (): Peeking => {
  const timers = useTimers();
  const [peek, setPeek] = useState<Peek>("out");
  const pending = useRef<unknown>(null);
  const held = useRef<Hold>("free");
  const stay = (): void => {
    if (pending.current !== null) timers.clearTimeout(pending.current);
    pending.current = null;
  };
  const after = (ms: number, next: Peek): void => {
    stay();
    pending.current = timers.setTimeout(() => {
      pending.current = null;
      setPeek(next);
    }, ms);
  };
  useEffect(() => stay, []);
  return {
    peek,
    arrive: () => {
      if (held.current !== "free") return;
      if (peek === "in") return stay();
      after(PEEK_IN_MS, "in");
    },
    leave: () => (peek === "in" ? after(PEEK_OUT_MS, "out") : stay()),
    stay,
    drop: () => {
      stay();
      setPeek("out");
    },
    fold: () => {
      held.current = "sliding";
    },
    slid: () => {
      if (held.current === "sliding") held.current = "waiting";
    },
    leftEdge: () => {
      held.current = "free";
    },
    movedOn: (target) => {
      if (held.current === "waiting" && !onTheEdge(target))
        held.current = "free";
    },
  };
};

const FOLDED_AT: Readonly<Record<Side, string>> = {
  "by width": "hidden @max-[720px]/shell:flex",
  turned: "@max-[720px]/shell:hidden",
};

const SIDEBAR_KEY = printedFor("sidebar", "⌘");

const isA =
  (name: string) =>
  (child: unknown): boolean =>
    placedIn(child)?.part === name;

const isBar = isA(Bar.name);

const isMark = isA(Wordmark.name);

const isJump = isA(Jump.name);

const isSteps = isA(Steps.name);

const isHome = isA(Home.name);

const inTheColumn = (child: unknown): boolean =>
  !isBar(child) &&
  !isMark(child) &&
  !isJump(child) &&
  !isSteps(child) &&
  !isHome(child);

const goes = (event: MouseEvent<HTMLElement>): boolean => {
  const target = event.target as Element;
  return (
    target.closest(
      "[data-side-hide], [data-update-slot], [data-update-trigger]",
    ) === null && target.closest('button, a, [role="treeitem"]') !== null
  );
};

function TendPress() {
  const live = useLive();
  const tendy = footOf(live);
  if (tendy === null) return null;
  return (
    <GlyphPress
      mark={null}
      glyph="inbox"
      words={TEND_ACTION}
      keys={printedFor("next", "none")}
      look="square"
      current={false}
      disabled={false}
      onPress={() => void live.act({ kind: "next", tendy })}
    />
  );
}

export const DrawnSidebar = drawn(Sidebar, ({ props, held }) => {
  const { side: shown, screen, turnSide, restSide } = useFrame();
  const { unfold, narrow, holdTalkHead } = useShellRoom();
  const mobile = useTouched();
  const foldsToFind = useOnPhone() && narrow;
  const find = useFindSeat();
  const laid = laidOut(shown, screen, narrow);
  const folded = useRef<HTMLDivElement | null>(null);
  const peeking = usePeek();
  const nav = useRef<HTMLElement | null>(null);
  const floating = laid === "floating";
  const peek: Peek = floating ? peeking.peek : "out";
  const movedOn = useRef(peeking.movedOn);
  movedOn.current = peeking.movedOn;
  useEffect(() => {
    const view = nav.current?.ownerDocument;
    if (!floating || view === undefined) return;
    const moved = (event: PointerEvent): void => movedOn.current(event.target);
    view.addEventListener("pointermove", moved, true);
    return () => view.removeEventListener("pointermove", moved, true);
  }, [floating]);
  const sheet = laid === "sheet" && narrow;
  const finding = foldsToFind && sheet;
  const { dragged } = useSwipe(
    finding ? nav : null,
    () => restSide("press"),
    null,
  );
  useEffect(() => {
    const element = nav.current;
    if (!sheet || element === null) return;
    const view = element.ownerDocument;
    (focusablesIn(element)[0] ?? element).focus();
    const keys = (event: globalThis.KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        return restSide("keys");
      }
      if (
        event.target instanceof Element &&
        !element.contains(event.target) &&
        event.target.closest('[aria-modal="true"]') !== null
      )
        return;
      trapTabKey(event, element);
    };
    view.addEventListener("keydown", keys);
    return () => {
      view.removeEventListener("keydown", keys);
      const now = view.activeElement;
      if (now === null || now === view.body || element.contains(now))
        folded.current
          ?.querySelector<HTMLElement>(
            foldsToFind ? "[data-find] button" : "button",
          )
          ?.focus();
    };
  }, [sheet]);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || shown !== "turned" || event.key !== "Escape")
      return;
    event.preventDefault();
    if (floating) return peeking.drop();
    restSide("keys");
    if (!sheet) folded.current?.querySelector("button")?.focus();
  };
  const collapse = (): void => {
    if (laid === "sheet") return restSide("press");
    if (peek === "out") {
      peeking.fold();
      return turnSide("press");
    }
    peeking.drop();
    restSide("press");
  };
  const home = props.children.filter(isHome);
  const jump = props.children.filter(isJump);
  const unfolds = (
    <GlyphPress
      mark={null}
      glyph="tree"
      words={props.name}
      keys={mobile ? null : SIDEBAR_KEY}
      look="square"
      current={false}
      disabled={false}
      onPress={() => turnSide("press")}
    />
  );
  const press =
    mobile && unfold !== null ? (
      <div
        ref={folded}
        data-side-folded=""
        className={cx(
          "flex w-full min-w-0 items-center gap-1",
          FOLDED_AT[shown],
        )}
      >
        {foldsToFind ? null : unfolds}
        <div
          ref={holdTalkHead}
          data-talk-head=""
          className="flex min-w-0 flex-1 items-center gap-1 empty:hidden"
        />
        <div data-mark-slot="" className="min-w-0 flex-1 text-accent-text">
          {held(props.children.filter(isMark))}
        </div>
        {held(props.children.filter(isSteps))}
        <span data-next="" className="contents">
          <TendPress />
        </span>
        <span data-side-line="" className="contents">
          <LineWord />
        </span>
        {foldsToFind ? <NewGardenPress /> : null}
        <span data-find="" className="contents">
          {held(jump)}
        </span>
      </div>
    ) : (
      <div
        ref={folded}
        data-side-folded=""
        className={cx(
          "flex min-w-0 flex-wrap items-center gap-1.5",
          unfold === null && "flex-none p-2",
          FOLDED_AT[shown],
        )}
      >
        {unfolds}
        {unfold === null ? null : (
          <>
            {held(props.children.filter(isSteps))}
            {held(jump)}
          </>
        )}
      </div>
    );
  return (
    <HomeDropIn>
      <div
        data-side={shown}
        className={cx(
          "flex min-h-0 min-w-0 max-w-full flex-none",
          ROOT_AT[laid],
        )}
      >
        {unfold === null
          ? screen === "window"
            ? null
            : press
          : createPortal(press, unfold)}
        {laid === "sheet" ? (
          <div
            data-side-dim=""
            aria-hidden="true"
            className="dims-in fixed inset-0 z-[5] hidden bg-scrim @max-[720px]/shell:block phone:hidden!"
            onClick={() => restSide("press")}
          />
        ) : null}
        {floating ? (
          <div
            data-side-edge=""
            aria-hidden="true"
            className="absolute inset-y-0 left-0 z-[7] w-2"
            onPointerEnter={peeking.arrive}
            onPointerLeave={() => {
              peeking.leftEdge();
              peeking.leave();
            }}
          />
        ) : null}
        <nav
          ref={nav}
          aria-label={props.name}
          data-finding={finding ? "" : undefined}
          data-goes-back={finding ? "" : undefined}
          data-peek={peek}
          className={cx(
            "flex min-h-0 w-[248px] max-w-full flex-none flex-col gap-2 pt-0 pb-2 pl-side-in text-ink",
            NAV_AT[laid],
            mobile ? "gap-4! bg-surface! tablet:w-[272px]" : "gap-3!",
            mobile && laid === "by width" && UNDER_THE_BARS,
            finding && FINDS,
            dragged.kind !== "still" && DRAG_EDGE,
          )}
          style={draggedTo(dragged)}
          onKeyDown={onKeyDown}
          onPointerEnter={peeking.stay}
          onPointerLeave={peeking.leave}
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget) peeking.slid();
          }}
          onTransitionCancel={(event) => {
            if (event.target === event.currentTarget) peeking.slid();
          }}
          onClick={(event) => {
            if (shown === "turned" && !floating && goes(event))
              restSide("press");
          }}
        >
          {foldsToFind ? <div ref={find.hold} className="contents" /> : null}
          <div
            data-side-head=""
            data-tauri-drag-region={DRAGS}
            className={cx(
              "flex min-w-0 flex-none items-center justify-between pr-2",
              foldsToFind && "hidden",
              peek === "in" ? "gap-0" : "gap-2",
              HEAD_DOWN[screen],
              ROOM_START_IN_SIDE,
            )}
          >
            <div className="min-w-0 text-accent-text">
              {held(props.children.filter(isMark))}
            </div>
            {mobile ? (
              <span className="ml-auto">
                <TendPress />
              </span>
            ) : null}
            <div
              data-side-hide=""
              className={cx(
                "flex flex-none items-center",
                peek === "in" ? "gap-1" : "gap-3",
              )}
            >
              {mobile ? (
                <GlyphPress
                  mark={null}
                  glyph="x"
                  words={HIDE}
                  keys={null}
                  look="square"
                  current={false}
                  disabled={false}
                  onPress={() => turnSide("press")}
                />
              ) : null}
              {!mobile && screen === "window" ? (
                <GlyphPress
                  mark={null}
                  glyph="tree"
                  words={peek === "in" ? PIN : COLLAPSE}
                  keys={SIDEBAR_KEY}
                  look="square"
                  current={false}
                  disabled={false}
                  onPress={collapse}
                />
              ) : null}
              {!mobile && screen === "touch" ? (
                <PressButton
                  look="ghost"
                  glyph="tree"
                  word={HIDE}
                  onPress={() => turnSide("press")}
                />
              ) : null}
              {peek === "in" && props.children.some(isSteps) ? (
                <PeekingSteps />
              ) : null}
            </div>
          </div>
          {find.typed ? null : (
            <>
              {home.length === 0 && jump.length === 0 ? null : (
                <div className="flex min-w-0 flex-none items-center gap-1 pr-2">
                  {home.length === 0 ? null : (
                    <div
                      data-side-home=""
                      className="flex min-w-0 flex-1 flex-col"
                    >
                      {held(home)}
                    </div>
                  )}
                  {foldsToFind || jump.length === 0 ? null : (
                    <div data-side-jump="" className="ml-auto flex flex-none">
                      {held(jump)}
                    </div>
                  )}
                </div>
              )}
              <div className="-my-0.5 -ml-0.5 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto py-0.5 pr-2 pl-0.5">
                {held(props.children.filter(inTheColumn)) ?? <Nothing />}
              </div>
              <div
                data-side-foot=""
                className={cx(
                  "mr-2 flex min-w-0 flex-col gap-1 border-t pt-2",
                  "border-line",
                )}
              >
                <PressShapeContext.Provider value={mobile ? "words" : "glyph"}>
                  {held(props.children.filter(isBar))}
                </PressShapeContext.Provider>
              </div>
            </>
          )}
        </nav>
      </div>
    </HomeDropIn>
  );
});
