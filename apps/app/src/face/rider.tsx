import type { Ref } from "react";

import type { Palette } from "../../../../packages/view/src/index";
import { drawnSize, Sprite } from "./sprite";
import { PEEK } from "../spawn/spawn";
import { degrees, type Pose } from "./rappel";

// The quiet cell is 240 × 256. Split it through the short stem so the
// original leaves can travel independently of the seated body.
export const ROOT = { x: 138 / 240, y: 85 / 256 };
export const SPRITE = drawnSize("garden");
const CROWN = "0 31%, 54% 31%, 61% 33%, 69% 36%, 100% 36%";
const SHOOTS_PX = 24;
// The stem runs on into the leaves above it and the head below it.
const STEM_ABOVE = 3;
const STEM_BELOW = 0.5;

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

export function Rider({
  ref,
  palette,
  changesTo,
}: {
  readonly ref: Ref<HTMLSpanElement>;
  readonly palette: Palette;
  readonly changesTo: Palette | null;
}) {
  return (
    <span ref={ref} data-rider="" className="invisible absolute z-0 flex">
      <span
        className="relative flex"
        style={{ clipPath: `polygon(${CROWN}, 100% 100%, 0 100%)` }}
      >
        <Sprite palette={palette} size="garden" pose="quiet" ahead={null} />
        {changesTo === null ? null : (
          <span data-changes="" className="absolute inset-0 flex opacity-0">
            <Sprite
              palette={changesTo}
              size="garden"
              pose="quiet"
              ahead={null}
            />
          </span>
        )}
      </span>
      <span
        data-vine=""
        className="absolute w-0 origin-bottom-left"
        style={{ left: `${ROOT.x * 100}%`, bottom: `${(1 - ROOT.y) * 100}%` }}
      >
        <span
          data-stem=""
          className="absolute w-[2.5px] origin-bottom -translate-x-1/2 rounded-full bg-linear-to-r from-vine via-leaf to-vine"
          style={{ top: -STEM_ABOVE, bottom: -STEM_BELOW }}
        />
        {/* Scale both branches with the exposed stem, keeping their
            joins 7 and 13 pixels up the shaft at full extension. */}
        <svg
          data-shoots=""
          viewBox="-13 -24 26 24"
          className="absolute bottom-0 h-[24px] w-[26px] origin-bottom -translate-x-1/2"
        >
          <StemLeaf transform="translate(0 -7) rotate(-24)" />
          <StemLeaf transform="translate(0 -13) scale(-0.92 0.92) rotate(-25)" />
        </svg>
        <span
          data-sprout=""
          className="absolute top-0 left-0 flex opacity-0"
          style={{
            translate: `-${ROOT.x * 100}% -${ROOT.y * 100}%`,
            transformOrigin: `${ROOT.x * 100}% ${ROOT.y * 100}%`,
            clipPath: `polygon(${CROWN}, 100% 0, 0 0)`,
          }}
        >
          <Sprite
            palette={changesTo ?? palette}
            size="garden"
            pose="quiet"
            ahead={null}
          />
        </span>
      </span>
    </span>
  );
}

export type Motion = {
  readonly on: Element;
  readonly frames: Keyframe[];
};

type Parts = Readonly<
  Record<"vine" | "stem" | "shoots" | "sprout", Element>
> & { readonly rider: HTMLElement };

export type Roped = {
  readonly parts: Parts;
  readonly rope: number;
};

/**
 * Lays the rider where it ends, so it rests on the pixels a layout gives it,
 * and draws the vine once at its longest. Every move is then a transform.
 */
export const roped = (
  rider: HTMLElement,
  rope: number,
  ends: Pose,
  size: { readonly width: number; readonly height: number },
): Roped | null => {
  const vine = rider.querySelector<HTMLElement>("[data-vine]");
  const stem = rider.querySelector("[data-stem]");
  const shoots = rider.querySelector("[data-shoots]");
  const sprout = rider.querySelector("[data-sprout]");
  if (vine === null || stem === null || shoots === null || sprout === null)
    return null;
  const root = { x: size.width * ROOT.x, y: size.height * ROOT.y };
  vine.style.height = `${rope}px`;
  rider.style.left = `${ends.root.x - root.x}px`;
  rider.style.top = `${ends.root.y - root.y}px`;
  rider.style.transformOrigin = `${root.x}px ${root.y}px`;
  return { parts: { rider, vine, stem, shoots, sprout }, rope };
};

const stemAt = (length: number, rope: number): string => {
  const joins = STEM_ABOVE + STEM_BELOW;
  return `scaleY(${(length + joins) / (rope + joins)})`;
};

const shootsAt = (length: number): string =>
  `scale(${Math.min(1, length / SHOOTS_PX)})`;

export const ridingDown = (
  { parts, rope }: Roped,
  poses: readonly Pose[],
): readonly Motion[] => [
  {
    on: parts.rider,
    frames: poses.map(({ root, tilt }) => ({
      transform: `translate(${root.x - poses.at(-1)!.root.x}px, ${root.y - poses.at(-1)!.root.y}px) rotate(${tilt}deg)`,
    })),
  },
  {
    on: parts.vine,
    frames: poses.map(({ angle, tilt }) => ({
      transform: `rotate(${-degrees(angle) - tilt}deg)`,
    })),
  },
  {
    on: parts.stem,
    frames: poses.map(({ length }) => ({
      transform: stemAt(length, rope),
    })),
  },
  {
    on: parts.shoots,
    frames: poses.map(({ length }) => ({ transform: shootsAt(length) })),
  },
];

const SQUASH: Keyframe[] = [
  { scale: "1 1", transformOrigin: "50% 100%" },
  { scale: "1.1 0.88", transformOrigin: "50% 100%", offset: 0.28 },
  { scale: "0.96 1.05", transformOrigin: "50% 100%", offset: 0.62 },
  { scale: "1 1", transformOrigin: "50% 100%" },
];

const OPENS_BY = 0.6;

export const reelingIn = (
  { parts, rope }: Roped,
  last: Pose,
): readonly Motion[] => {
  const angle = degrees(last.angle);
  const { length } = last;
  const lowered = (share: number): string =>
    `translateY(${rope - length * (1 - share)}px)`;
  return [
    {
      on: parts.vine,
      frames: [
        { transform: `rotate(${-angle}deg)` },
        { transform: "rotate(0deg)" },
      ],
    },
    {
      on: parts.stem,
      frames: [
        { transform: stemAt(length, rope) },
        { transform: stemAt(0, rope) },
      ],
    },
    {
      on: parts.shoots,
      frames: [
        { transform: shootsAt(length) },
        {
          transform: shootsAt(length),
          offset: Math.max(0, 1 - SHOOTS_PX / Math.max(length, 1)),
        },
        { transform: "scale(0)" },
      ],
    },
    {
      on: parts.sprout,
      frames: [
        {
          transform: `${lowered(0)} rotate(${angle}deg) scale(0.7)`,
          opacity: 0,
        },
        {
          transform: `${lowered(OPENS_BY)} rotate(-10deg) scale(1)`,
          opacity: 1,
          offset: OPENS_BY,
        },
        { transform: `${lowered(1)} rotate(0deg) scale(1)`, opacity: 1 },
      ],
    },
    { on: parts.rider, frames: SQUASH },
  ];
};
