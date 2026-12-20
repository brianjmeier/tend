import { useLayoutEffect, useRef, type RefObject } from "react";

import type { Palette } from "../../../../../../packages/view/src/index";
import { millisecondsOf } from "../../../browser-window";
import { Sprite } from "../../../face/sprite";
import type { Arriving, StartedFrom } from "../../arriving";
import { PEEK } from "../../../spawn/spawn";
import { degrees, rappelPoses } from "./rappel";

const STEPS = 48;
const PEEK_SHARE = 0.34;
const PEEK_SMALLEST = 88;
const PEEK_INSET = 0.01;
const PEEK_CLEARANCE = 6;
const PEEK_GRIP = 0.16;
const PEEK_DUCK = 0.78;
const HAND = { x: 21 / 120, y: 40 / 128 };
const TUCKED = 0.7;
const VINE_WIDTH = 22;
const LEAVES = `url("data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='22' height='56'><path d='M11 12Q3 12 1 22Q9 21 11 12ZM11 40Q19 40 21 50Q13 49 11 40Z'/></svg>")}")`;
const SQUASH: Keyframe[] = [
  { scale: "1 1", transformOrigin: "50% 100%" },
  { scale: "1.1 0.88", transformOrigin: "50% 100%", offset: 0.28 },
  { scale: "0.96 1.05", transformOrigin: "50% 100%", offset: 0.62 },
  { scale: "1 1", transformOrigin: "50% 100%" },
];

const grownFrom = (
  from: DOMRectReadOnly,
  to: DOMRect,
  round: string,
): [Keyframe, Keyframe] => [
  {
    translate: `${from.left + from.width - to.right}px ${from.top - to.top}px`,
    clipPath: `inset(0 0 ${Math.max(0, to.height - from.height)}px ${Math.max(0, to.width - from.width)}px round ${round})`,
  },
  { translate: "0 0", clipPath: `inset(0 0 0 0 round ${round})` },
];

const riseTogether = (
  from: StartedFrom,
  to: DOMRect,
  box: DOMRect,
  ceiling: number,
  round: string,
  style: CSSStyleDeclaration,
) => {
  const { peek } = from;
  const width = Math.min(
    peek.width,
    Math.max(PEEK_SMALLEST, to.width * PEEK_SHARE),
  );
  const scale = width / peek.width;
  const height = peek.height * scale;
  // Leave headroom above the rim until Tendy ducks. Clip the same distance
  // off the bottom so the chat stays anchored above its final button.
  const room = Math.max(
    0,
    ceiling + PEEK_CLEARANCE + height * (1 - PEEK_GRIP) - to.top,
  );
  const drawer = style.getPropertyValue("--ease-drawer");
  const duck = style.getPropertyValue("--ease-in-out");
  const [start, end] = grownFrom(from.card, to, round);
  const bubble = [
    { ...start, easing: drawer },
    {
      translate: `0 ${room}px`,
      clipPath: `inset(0 0 ${room}px 0 round ${round})`,
      offset: 0.5,
      easing: duck,
    },
    end,
  ];
  const left = to.right - to.width * PEEK_INSET - width - box.left;
  const top = to.top - height * (1 - PEEK_GRIP) - box.top;
  const at = (x: number, y: number, size: number): string =>
    `translate(${x}px, ${y}px) scale(${size})`;
  const mascot = [
    {
      transform: at(
        peek.left - box.left,
        Math.max(ceiling, peek.top) - box.top,
        1,
      ),
      easing: drawer,
    },
    { transform: at(left, top + room, scale), offset: 0.5, easing: duck },
    { transform: at(left, top + height * PEEK_DUCK, scale) },
  ];
  return { bubble, mascot };
};

const BEHIND: Keyframe[] = [
  { visibility: "visible", zIndex: 2 },
  { visibility: "visible", zIndex: 2, offset: 0.5 },
  { visibility: "visible", zIndex: 0, offset: 0.5 },
  { visibility: "hidden", zIndex: 0 },
];

const LIFTED: Keyframe[] = [{ opacity: 1 }, { opacity: 0 }];

const SHOWN: Keyframe[] = [
  { visibility: "visible" },
  { visibility: "visible" },
];

const arriveBriefly = (
  from: StartedFrom | null,
  over: HTMLElement,
  sprite: HTMLElement,
  veil: HTMLElement | null,
  peek: HTMLElement | null,
  onLanded: () => void,
) => {
  const style = getComputedStyle(over);
  const duration = millisecondsOf(style.getPropertyValue("--duration-arrival"));
  if (!(duration > 0)) return onLanded();
  const fade = { duration, easing: style.getPropertyValue("--ease-out") };
  const appearing = [{ opacity: 0 }, { opacity: 1 }];
  const playing = [sprite.animate(appearing, fade)];
  if (from === null) playing.push(over.animate(appearing, fade));
  else {
    playing.push(
      over.animate(
        grownFrom(from.card, over.getBoundingClientRect(), style.borderRadius),
        { duration, easing: style.getPropertyValue("--ease-drawer") },
      ),
    );
    if (veil !== null)
      playing.push(veil.animate(LIFTED, { ...fade, fill: "forwards" }));
    if (peek !== null) {
      const box = peek.getBoundingClientRect();
      const translate = `${from.peek.left - box.left}px ${from.peek.top - box.top}px`;
      playing.push(
        peek.animate(
          LIFTED.map((frame) => ({
            ...frame,
            translate,
            visibility: "visible",
          })),
          { ...fade, duration: duration * 0.65 },
        ),
      );
    }
  }
  let gone = false;
  const done = () => {
    if (!gone) onLanded();
  };
  Promise.all(playing.map((animation) => animation.finished)).then(done, done);
  return () => {
    gone = true;
    playing.forEach((animation) => animation.cancel());
  };
};

export function TendyArrival({
  palette,
  arriving,
  bubble,
  veil,
  onDown,
}: {
  readonly palette: Palette;
  readonly arriving: Arriving;
  readonly bubble: RefObject<HTMLDivElement | null>;
  readonly veil: RefObject<HTMLSpanElement | null>;
  readonly onDown: () => void;
}) {
  const { from, kind, landed: onLanded } = arriving;
  const anchor = useRef<HTMLSpanElement | null>(null);
  const vine = useRef<HTMLSpanElement | null>(null);
  const rider = useRef<HTMLSpanElement | null>(null);
  const peek = useRef<HTMLImageElement | null>(null);
  useLayoutEffect(() => {
    // This child's layout effect runs before the parent button's ref is attached.
    const at = anchor.current?.parentElement ?? null;
    const over = bubble.current;
    if (at === null || over === null) return onLanded();
    const sprite = at.querySelector<HTMLElement>("[data-sprite]");
    if (sprite === null) return onLanded();
    if (kind === "brief")
      return arriveBriefly(
        from,
        over,
        sprite,
        veil.current,
        peek.current,
        onLanded,
      );
    const reeled = vine.current;
    const riderAt = rider.current;
    if (reeled === null || riderAt === null) return onLanded();
    const style = getComputedStyle(at);
    const rise = millisecondsOf(style.getPropertyValue("--duration-rise"));
    const drop = millisecondsOf(style.getPropertyValue("--duration-rappel"));
    const reel = millisecondsOf(style.getPropertyValue("--duration-reel"));
    if (!(drop > 0)) {
      onDown();
      return onLanded();
    }
    const box = at.getBoundingClientRect();
    const seen = sprite.getBoundingClientRect();
    const shown = over.getBoundingClientRect();
    const grip = { x: seen.width * HAND.x, y: seen.height * HAND.y };
    const landed = {
      x: seen.left - box.left + grip.x,
      y: seen.top - box.top + grip.y,
    };
    const knot = { x: landed.x, y: shown.bottom - box.top };
    const poses = rappelPoses(
      { knot, landed, above: seen.height * TUCKED, way: 1 },
      STEPS,
      drop,
    );
    riderAt.style.transformOrigin = `${grip.x}px ${grip.y}px`;
    const arrival: Animation[] = [];
    const ridden = peek.current;
    if (from !== null && from.peek.width > 0 && ridden !== null) {
      const round = getComputedStyle(over).borderRadius;
      const path = (to: DOMRect, press: DOMRect) =>
        riseTogether(
          from,
          to,
          press,
          veil.current?.getBoundingClientRect().top ?? 0,
          round,
          style,
        );
      const frames = path(shown, box);
      const growing = over.animate(frames.bubble, { duration: rise * 2 });
      const carried = ridden.animate(frames.mascot, {
        duration: rise * 2,
        fill: "forwards",
      });
      arrival.push(
        growing,
        carried,
        ridden.animate(BEHIND, { duration: rise * 2, fill: "forwards" }),
      );
      if (veil.current !== null)
        arrival.push(
          veil.current.animate(LIFTED, {
            duration: rise,
            fill: "forwards",
            easing: style.getPropertyValue("--ease-out"),
          }),
        );
      const aimed = new ResizeObserver(() => {
        const press = at.getBoundingClientRect();
        const right = press.right + (shown.right - box.right);
        const bottom = press.top + (shown.bottom - box.top);
        const next = path(
          new DOMRect(
            right - over.offsetWidth,
            bottom - over.offsetHeight,
            over.offsetWidth,
            over.offsetHeight,
          ),
          press,
        );
        if (growing.effect instanceof KeyframeEffect)
          growing.effect.setKeyframes(next.bubble);
        if (carried.effect instanceof KeyframeEffect)
          carried.effect.setKeyframes(next.mascot);
      });
      aimed.observe(over);
      carried.finished.then(
        () => aimed.disconnect(),
        () => aimed.disconnect(),
      );
    }
    const timing: KeyframeAnimationOptions = {
      duration: drop,
      delay: from === null ? 0 : rise * 1.5,
      fill: "both",
    };
    const riding = riderAt.animate(
      poses.map((pose) => ({
        transform: `translate(${pose.hand.x - grip.x}px, ${pose.hand.y - grip.y}px) rotate(${pose.tilt}deg)`,
      })),
      timing,
    );
    const seenRiding = riderAt.animate(SHOWN, { ...timing, fill: "forwards" });
    const hanging = reeled.animate(
      poses.map((pose) => ({
        transform: `translate(${knot.x - VINE_WIDTH / 2}px, ${knot.y}px) rotate(${-degrees(pose.angle)}deg)`,
        height: `${pose.length}px`,
      })),
      timing,
    );
    const ended = poses.at(-1)!.length;
    let gone = false;
    Promise.all([riding.finished, hanging.finished])
      .then(() => {
        if (gone) return;
        onDown();
        seenRiding.cancel();
        sprite.animate(SQUASH, {
          duration: reel,
          easing: style.getPropertyValue("--ease-out"),
        });
        return reeled.animate([{ height: `${ended}px` }, { height: "0px" }], {
          duration: reel,
          easing: style.getPropertyValue("--ease-in-out"),
          fill: "forwards",
        }).finished;
      })
      .then(() => {
        if (!gone) onLanded();
      })
      .catch(() => {
        if (!gone) onLanded();
      });
    return () => {
      gone = true;
      arrival.forEach((each) => each.cancel());
      riding.cancel();
      seenRiding.cancel();
      hanging.cancel();
    };
  }, [kind, bubble, veil, from, onDown, onLanded]);
  return (
    <span
      ref={anchor}
      aria-hidden="true"
      data-rappelling={kind === "rappel" ? "" : undefined}
      className="pointer-events-none absolute top-0 left-0"
    >
      {from === null ? null : (
        <img
          ref={peek}
          data-peek=""
          src={PEEK}
          alt=""
          draggable={false}
          className="invisible absolute top-0 left-0 block max-w-none select-none"
          style={{ width: from.peek.width, transformOrigin: "0 0" }}
        />
      )}
      {kind === "rappel" ? (
        <>
          <span
            ref={vine}
            data-vine=""
            className="absolute top-0 left-0 block h-0 overflow-hidden"
            style={{
              width: VINE_WIDTH,
              transformOrigin: `${VINE_WIDTH / 2}px 0`,
            }}
          >
            <span className="absolute inset-y-0 left-1/2 w-[4.5px] -translate-x-1/2 rounded-full bg-vine" />
            <span
              className="absolute inset-0 bg-leaf"
              style={{
                maskImage: LEAVES,
                maskRepeat: "repeat-y",
                maskSize: `${VINE_WIDTH}px 56px`,
              }}
            />
          </span>
          <span
            ref={rider}
            data-rider=""
            className="invisible absolute top-0 left-0 block"
          >
            <Sprite palette={palette} size="garden" pose="quiet" ahead={null} />
          </span>
        </>
      ) : null}
    </span>
  );
}
