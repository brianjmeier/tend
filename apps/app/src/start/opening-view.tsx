import {
  createContext,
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
import { reelingIn, Rider, ridingDown, roped, SPRITE } from "../face/rider";
import { Sprite } from "../face/sprite";
import { cx } from "../kit/icons";
import {
  REVEAL_MS,
  type Corner,
  type Opening,
  type Screen,
  type Shown,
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
export function WindowShows({ kind }: { readonly kind: "stopped" | "garden" }) {
  useJoined(useCallback((opening) => opening.shows({ kind }), [kind]));
  return null;
}

/** What the window waits for: read out at once, seen only when it takes long. */
export function WindowWaits({
  words,
  children,
}: {
  readonly words: string;
  readonly children: ReactNode;
}) {
  const opening = useContext(Opens);
  const over = useSyncExternalStore(
    opening?.watch ?? NEVER,
    () => opening === null || opening.now().kind === "over",
  );
  const screen = useMemo<Screen>(() => ({ kind: "waiting", words }), [words]);
  useJoined(useCallback((opens) => opens.shows(screen), [screen]));
  return over ? (
    children
  ) : (
    <p role="status" className="sr-only">
      {words}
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
  const { tendy, cover, corner } = shown;
  const rider = useRef<HTMLSpanElement | null>(null);
  const landsAt = corner !== null && cover.kind === "lifts" ? cover.at : null;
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
      duration: REVEAL_MS,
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

function Cover({ cover }: { readonly cover: Open["cover"] }) {
  const at = useRef<HTMLSpanElement | null>(null);
  const lifts = cover.kind === "lifts" ? cover.at : null;
  useLayoutEffect(() => {
    if (lifts === null) return;
    const on = at.current!;
    const lifting = played(
      on,
      FADES_OUT,
      {
        duration: REVEAL_MS,
        easing: getComputedStyle(on).getPropertyValue("--ease-out"),
        fill: "both",
      },
      lifts,
    );
    return () => lifting.cancel();
  }, [lifts]);
  return cover.kind === "off" ? null : (
    <span
      ref={at}
      data-cover=""
      className="pointer-events-auto absolute inset-0 bg-paper"
    />
  );
}

function Words({ words }: { readonly words: string | null }) {
  const last = useRef(words);
  if (words !== null) last.current = words;
  return (
    <p
      data-words=""
      className={cx(
        "absolute inset-x-0 top-1/2 m-0 -translate-y-1/2 px-20 text-center text-row-title text-balance text-muted transition-opacity duration-(--duration-fade) ease-(--ease-out)",
        words === null ? "opacity-0" : "opacity-100",
      )}
    >
      {last.current}
    </p>
  );
}

function Drawn({
  opening,
  shown,
}: {
  readonly opening: Opening;
  readonly shown: Open;
}) {
  useEffect(() => {
    const ends = new AbortController();
    const heard = { capture: true, signal: ends.signal };
    window.addEventListener("keydown", opening.hurry, heard);
    window.addEventListener("pointerdown", opening.hurry, heard);
    window.addEventListener("resize", opening.resized, heard);
    return () => ends.abort();
  }, [opening]);
  return (
    <>
      <Cover cover={shown.cover} />
      <Words words={shown.words} />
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
          <Drawn opening={opening} shown={shown} />
        </div>
      )}
    </Opens.Provider>
  );
}
