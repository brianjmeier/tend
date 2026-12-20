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
// Where the two leaves meet in the peeking pose.
const FORK = { x: 540 / 1056, y: 254 / 704 };
// The quiet cell is 240 × 256. Split it through the short stem so the
// original leaves can travel independently of the seated body.
const ROOT = { x: 138 / 240, y: 85 / 256 };
const CROWN = "0 31%, 54% 31%, 61% 33%, 69% 36%, 100% 36%";
const TUCKED = 0.7;
// Crop the lit right leaf from the peek and place its base at the stem.
function StemLeaf({ transform }: { readonly transform: string }) {
  return (
    <g transform={transform}>
      <svg
        viewBox="544 96 280 184"
        y="-4.56"
        width="12"
        height="6"
        preserveAspectRatio="none"
      >
        <image
          href={PEEK}
          width="1056"
          height="704"
          style={{
            clipPath:
              "polygon(555px 96px, 824px 96px, 824px 280px, 620px 280px, 599px 248px, 566px 246px, 544px 236px, 555px 191px)",
          }}
        />
      </svg>
    </g>
  );
}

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
  // Leave just the leaves over the top edge. In a full-height chat, fit
  // them in the remaining headroom without moving the fork sideways.
  const held = Math.min(1, Math.max(0, to.top - ceiling) / (height * FORK.y));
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
    {
      transform: at(
        left + width * FORK.x * (1 - held),
        to.top - box.top - height * FORK.y * held,
        scale * held,
      ),
    },
  ];
  return { bubble, mascot };
};

const BEHIND: Keyframe[] = [
  { visibility: "visible", zIndex: 2 },
  { visibility: "visible", zIndex: 2, offset: 0.5 },
  { visibility: "visible", zIndex: 0, offset: 0.5 },
  { visibility: "visible", zIndex: 0 },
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
  const leaves = useRef<HTMLSpanElement | null>(null);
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
    const sprout = leaves.current;
    if (reeled === null || riderAt === null || sprout === null)
      return onLanded();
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
    const root = { x: seen.width * ROOT.x, y: seen.height * ROOT.y };
    const landed = {
      x: seen.left - box.left + root.x,
      y: seen.top - box.top + root.y,
    };
    // The opaque bubble hides the middle of the stem. Animate the portion
    // paid out below its lower edge in the same coordinates as the rider.
    const knot = { x: landed.x - seen.width * 0.36, y: shown.bottom - box.top };
    const poses = rappelPoses(
      { knot, landed, above: seen.height * TUCKED, way: 1 },
      STEPS,
      drop,
    );
    riderAt.style.transformOrigin = `${root.x}px ${root.y}px`;
    const arrival: Animation[] = [];
    const ridden = peek.current;
    const peeking = from !== null && from.peek.width > 0 && ridden !== null;
    if (peeking) {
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
      delay: peeking ? rise * 2 : 0,
      fill: "both",
    };
    const riding = riderAt.animate(
      poses.map((pose) => ({
        zIndex: 0,
        transform: `translate(${pose.root.x - root.x}px, ${pose.root.y - root.y}px) rotate(${pose.tilt}deg)`,
      })),
      timing,
    );
    const seenRiding = riderAt.animate(SHOWN, { ...timing, fill: "forwards" });
    // Grow upwards from the rotating head, keeping a small pair of leaves
    // near the root while the larger pair stays on the bubble.
    const hanging = reeled.animate(
      poses.map(({ angle, tilt, length }) => ({
        transform: `rotate(${-degrees(angle) - tilt}deg)`,
        height: `${length}px`,
      })),
      timing,
    );
    arrival.push(riding, seenRiding, hanging);
    let gone = false;
    const done = () => {
      if (gone) return;
      onDown();
      onLanded();
    };
    riding.finished
      .then(() => {
        if (gone) return;
        const release: KeyframeAnimationOptions = {
          duration: reel,
          easing: style.getPropertyValue("--ease-out"),
          fill: "forwards",
        };
        const last = poses.at(-1)!;
        const angle = degrees(last.angle);
        if (peeking)
          arrival.push(
            ridden.animate(
              [{ translate: "0 0" }, { translate: `0 ${FORK.y * 100}%` }],
              { ...release, duration: reel * 0.45 },
            ),
          );
        const retract = reeled.animate(
          [
            { height: `${last.length}px`, transform: `rotate(${-angle}deg)` },
            { height: "0px", transform: "rotate(0deg)" },
          ],
          release,
        );
        arrival.push(
          retract,
          sprout.animate(
            [
              { transform: `rotate(${angle}deg) scale(0.7)`, opacity: 0 },
              { transform: "rotate(-10deg)", opacity: 1, offset: 0.6 },
              { transform: "rotate(0deg)", opacity: 1 },
            ],
            release,
          ),
          riderAt.animate(SQUASH, release),
        );
        return retract.finished;
      })
      .then(done, done);
    return () => {
      gone = true;
      arrival.forEach((each) => each.cancel());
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
        <span
          ref={rider}
          data-rider=""
          className="invisible absolute top-0 left-0 flex"
        >
          <span
            className="flex"
            style={{ clipPath: `polygon(${CROWN}, 100% 100%, 0 100%)` }}
          >
            <Sprite palette={palette} size="garden" pose="quiet" ahead={null} />
          </span>
          <span
            ref={vine}
            data-vine=""
            className="absolute h-0 origin-bottom-left"
            style={{
              left: `${ROOT.x * 100}%`,
              bottom: `${(1 - ROOT.y) * 100}%`,
            }}
          >
            <span className="absolute -top-[1.25px] -bottom-[0.5px] w-[2.5px] -translate-x-1/2 rounded-full bg-linear-to-r from-vine via-leaf to-vine" />
            {/* Scale both branches with the exposed stem, keeping their
                joins 7 and 13 pixels up the shaft at full extension. */}
            <svg
              data-shoots=""
              viewBox="-13 -24 26 24"
              preserveAspectRatio="xMidYMax meet"
              className="absolute bottom-0 h-full max-h-[24px] w-[26px] -translate-x-1/2"
            >
              <StemLeaf transform="translate(0 -7) rotate(-24)" />
              <StemLeaf transform="translate(0 -13) scale(-0.92 0.92) rotate(-25)" />
            </svg>
            <span
              ref={leaves}
              data-sprout=""
              className="absolute top-0 left-0 flex opacity-0"
              style={{
                translate: `-${ROOT.x * 100}% -${ROOT.y * 100}%`,
                transformOrigin: `${ROOT.x * 100}% ${ROOT.y * 100}%`,
                clipPath: `polygon(${CROWN}, 100% 0, 0 0)`,
              }}
            >
              <Sprite
                palette={palette}
                size="garden"
                pose="quiet"
                ahead={null}
              />
            </span>
          </span>
        </span>
      ) : null}
    </span>
  );
}
