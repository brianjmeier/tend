import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import type { Palette } from "../../../../packages/view/src/index";
import {
  reelingIn,
  Rider,
  ridingDown,
  ROOT,
  roped,
  SPRITE,
} from "../face/rider";
import { Sprite } from "../face/sprite";
import { cx } from "../kit/icons";
import {
  REVEAL_MS,
  STANDING_REVEAL_MS,
  type Corner,
  type Opening,
  type Screen,
  type Shown,
  type Tendy,
  type Waits,
} from "./opening";

const Opens = createContext<Opening | null>(null);

const NEVER = (): (() => void) => () => {};

const FADES_IN: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];
const FADES_OUT: Keyframe[] = [{ opacity: 1 }, { opacity: 0 }];
const SEEN: Keyframe[] = [{ visibility: "visible" }, { visibility: "visible" }];

const useJoined = (join: ((opening: Opening) => () => void) | null): void => {
  const opening = useContext(Opens);
  useLayoutEffect(
    () => (opening === null || join === null ? undefined : join(opening)),
    [opening, join],
  );
};

/** Tells the opening what the window shows. */
export function WindowShows({ kind }: { readonly kind: "notice" | "garden" }) {
  useJoined(useCallback((opening) => opening.shows({ kind }), [kind]));
  return null;
}

/** What the window waits for: read out at once, said by Tendy when it takes long. */
export function WindowWaits({
  waits,
  children,
}: {
  readonly waits: Waits;
  readonly children: ReactNode;
}) {
  const opening = useContext(Opens);
  const over = useSyncExternalStore(
    opening?.watch ?? NEVER,
    () => opening === null || opening.now().kind !== "opening",
  );
  const screen = useMemo<Screen>(() => ({ kind: "waiting", waits }), [waits]);
  useJoined(useCallback((opens) => opens.shows(screen), [screen]));
  return over ? (
    children
  ) : (
    <p role="status" className="sr-only">
      {waits.words}
    </p>
  );
}

/** A corner a Tendy stands in, where the opening may land it. */
export function StandsHere({
  palette,
  here,
  hidden,
  children,
}: {
  readonly palette: Palette;
  readonly here: boolean;
  readonly hidden: boolean;
  readonly children: ReactNode;
}) {
  const opening = useContext(Opens);
  const at = useRef<HTMLSpanElement | null>(null);
  const corner = useMemo<Corner>(
    () => ({
      palette,
      box: () => at.current!.firstElementChild!.getBoundingClientRect(),
    }),
    [palette],
  );
  const stands = useCallback(
    (opens: Opening) => opens.stands(corner),
    [corner],
  );
  useJoined(here ? stands : null);
  const held = useSyncExternalStore(
    opening?.watch ?? NEVER,
    () => opening?.holds(corner) ?? false,
  );
  return (
    <span
      ref={at}
      data-held={held ? "" : undefined}
      className={cx("peer flex", (hidden || held) && "invisible")}
    >
      {children}
    </span>
  );
}

type Open = Extract<Shown, { readonly kind: "opening" }>;

const played = (
  on: Element,
  frames: Keyframe[],
  timing: KeyframeAnimationOptions,
  startsAt: number,
): Animation => {
  const animation = on.animate(frames, timing);
  animation.startTime = startsAt;
  return animation;
};

function OnTheRope({ shown }: { readonly shown: Open }) {
  const { tendy, corner } = shown;
  const rider = useRef<HTMLSpanElement | null>(null);
  const landsAt =
    corner !== null && tendy.kind === "rope" && shown.cover.kind === "lifts"
      ? tendy.since + tendy.leg.ms
      : null;
  useLayoutEffect(() => {
    if (rider.current === null || tendy.kind !== "rope") return;
    const { leg, since } = tendy;
    const window = rider.current.ownerDocument.documentElement;
    const longest = Math.max(...leg.poses.map((pose) => pose.length));
    const tied = roped(
      rider.current,
      Math.max(longest, window.clientHeight),
      leg.poses.at(-1)!,
      SPRITE,
    );
    if (tied === null) return;
    const timing: KeyframeAnimationOptions = {
      duration: leg.ms,
      iterations: leg.loops ? Infinity : 1,
      fill: "both",
    };
    const playing = [
      ...ridingDown(tied, leg.poses).map(({ on, frames }) =>
        played(on, frames, timing, since),
      ),
      played(rider.current, SEEN, timing, since),
    ];
    if (landsAt !== null) {
      const ease = getComputedStyle(window).getPropertyValue("--ease-out");
      playing.push(
        ...reelingIn(tied, leg.poses.at(-1)!).map(({ on, frames }) =>
          played(
            on,
            frames,
            { duration: REVEAL_MS, easing: ease, fill: "forwards" },
            landsAt,
          ),
        ),
      );
      const changes = rider.current.querySelector("[data-changes]");
      if (changes !== null)
        playing.push(played(changes, FADES_IN, timing, since));
    }
    return () => playing.forEach((animation) => animation.cancel());
  }, [tendy, landsAt]);
  return (
    <Rider
      ref={rider}
      palette={shown.palette}
      changesTo={
        corner === null || corner.palette === shown.palette
          ? null
          : corner.palette
      }
    />
  );
}

function Standing({
  palette,
  box,
  leaves,
}: {
  readonly palette: Palette;
  readonly box: { readonly x: number; readonly y: number };
  readonly leaves: boolean;
}) {
  const at = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const playing = at.current!.animate(leaves ? FADES_OUT : FADES_IN, {
      duration: STANDING_REVEAL_MS,
      fill: "both",
    });
    return () => playing.cancel();
  }, [leaves]);
  return (
    <span
      ref={at}
      data-stands=""
      className="absolute flex"
      style={{ left: box.x, top: box.y }}
    >
      <Sprite palette={palette} size="garden" pose="quiet" ahead={null} />
    </span>
  );
}

type Covers = Open["cover"] | { readonly kind: "shields" };

const SHIELDS: Covers = { kind: "shields" };

// One element throughout: a finger that went down on it stays on it.
function Cover({
  cover,
  duration,
}: {
  readonly cover: Covers;
  readonly duration: number;
}) {
  const at = useRef<HTMLSpanElement | null>(null);
  const lifts = cover.kind === "lifts" ? cover.at : null;
  useLayoutEffect(() => {
    if (lifts === null) return;
    const on = at.current!;
    const lifting = played(
      on,
      FADES_OUT,
      {
        duration,
        easing: getComputedStyle(on).getPropertyValue("--ease-out"),
        fill: "both",
      },
      lifts,
    );
    return () => lifting.cancel();
  }, [lifts, duration]);
  return cover.kind === "off" ? null : (
    <span
      ref={at}
      data-cover={cover.kind}
      className={cx(
        "pointer-events-auto absolute inset-0 bg-paper",
        cover.kind === "shields" && "opacity-0",
      )}
    />
  );
}

const SAYS_ASIDE = 34;
const SAYS_ABOVE = 6;
const SAYS_WIDEST = 224;
const SAYS_FROM_EDGE = 12;
const WORD_MS = 85;

type Said = {
  readonly says: string;
  readonly tendy: Exclude<Tendy, { readonly kind: "away" }>;
};

const besideOf = (
  tendy: Said["tendy"],
): { readonly x: number; readonly y: number } =>
  tendy.kind === "rope"
    ? { x: tendy.leg.knot.x, y: tendy.leg.poses[0]!.root.y }
    : { x: tendy.box.x + SPRITE.width * ROOT.x, y: tendy.box.y };

const settled = (tendy: Tendy): tendy is Said["tendy"] =>
  tendy.kind === "stands" || (tendy.kind === "rope" && tendy.leg.loops);

function Says({ shown }: { readonly shown: Open }) {
  const last = useRef<Said | null>(null);
  const at = useRef<HTMLDivElement | null>(null);
  const says = settled(shown.tendy) ? shown.says : null;
  if (says !== null && settled(shown.tendy))
    last.current = { says, tendy: shown.tendy };
  const said = last.current;
  const beside = said?.tendy ?? null;
  useLayoutEffect(() => {
    if (at.current === null || beside?.kind !== "rope") return;
    const { leg, since } = beside;
    const sways = played(
      at.current,
      leg.poses.map(({ root }) => ({
        transform: `translateX(${root.x - leg.knot.x}px)`,
      })),
      { duration: leg.ms, iterations: Infinity },
      since,
    );
    return () => sways.cancel();
  }, [beside]);
  if (said === null) return null;
  const { x, y } = besideOf(said.tendy);
  const right = x - SAYS_ASIDE;
  return (
    <div
      ref={at}
      className="absolute"
      style={{ right: `calc(100% - ${right}px)`, top: y - SAYS_ABOVE }}
    >
      <div
        key={said.says}
        data-says=""
        data-leaving={says === null ? "" : undefined}
        className="speaks relative w-max origin-[100%_24px]"
        style={{ maxWidth: Math.min(SAYS_WIDEST, right - SAYS_FROM_EDGE) }}
      >
        <span
          className="speech-tail top-[18px] -right-[9px]"
          style={{ clipPath: "polygon(0 0, 100% 50%, 0 100%)" }}
        />
        <p className="m-0 rounded-palette bg-card px-4 py-3 text-row-title text-ink">
          {said.says.split(" ").map((word, nth) => (
            <Fragment key={nth}>
              <span
                className="says-word"
                style={{ animationDelay: `${(nth + 1) * WORD_MS}ms` }}
              >
                {word}
              </span>{" "}
            </Fragment>
          ))}
          <span className="says-dots">
            <i />
            <i />
            <i />
          </span>
        </p>
      </div>
    </div>
  );
}

function Drawn({ shown }: { readonly shown: Open }) {
  return (
    <>
      <Says shown={shown} />
      {shown.tendy.kind === "stands" ? (
        <Standing
          palette={shown.palette}
          box={shown.tendy.box}
          leaves={shown.tendy.leaves}
        />
      ) : (
        <OnTheRope shown={shown} />
      )}
    </>
  );
}

const useHeard = (opening: Opening, over: boolean): void =>
  useEffect(() => {
    if (over) return;
    const ends = new AbortController();
    const heard = { capture: true, signal: ends.signal };
    window.addEventListener("keydown", opening.hurry, heard);
    window.addEventListener("pointerdown", opening.press, heard);
    window.addEventListener("pointerup", opening.lift, heard);
    window.addEventListener("pointercancel", opening.release, heard);
    window.addEventListener("click", opening.release, heard);
    // A window dragged by its strip takes the press with it, and its end too.
    const idles = ({ buttons }: MouseEvent): void => {
      if (buttons === 0) opening.release();
    };
    window.addEventListener("pointermove", idles, heard);
    window.addEventListener("wheel", idles, { ...heard, passive: true });
    window.addEventListener("resize", opening.resized, heard);
    return () => ends.abort();
  }, [opening, over]);

/** Tendy's way in, drawn over every screen the window goes through to open. */
export function OpeningOver({
  opening,
  children,
}: {
  readonly opening: Opening;
  readonly children: ReactNode;
}) {
  const shown = useSyncExternalStore(opening.watch, opening.now);
  const layer = useRef<HTMLDivElement | null>(null);
  useHeard(opening, shown.kind === "over");
  useLayoutEffect(() => {
    const on = layer.current;
    if (on !== null)
      opening.opens(() => ({
        width: on.clientWidth,
        height: on.clientHeight,
      }));
  }, [opening]);
  return (
    <Opens.Provider value={opening}>
      {children}
      {shown.kind === "over" ? null : (
        <div
          ref={layer}
          data-opening=""
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[60] overflow-clip select-none"
        >
          <Cover
            cover={shown.kind === "opening" ? shown.cover : SHIELDS}
            duration={
              shown.kind === "opening" && shown.tendy.kind === "stands"
                ? STANDING_REVEAL_MS
                : REVEAL_MS
            }
          />
          {shown.kind === "opening" ? <Drawn shown={shown} /> : null}
        </div>
      )}
    </Opens.Provider>
  );
}
