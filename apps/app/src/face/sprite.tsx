import type { Palette, Pose } from "../../../../packages/view/src/index";
import { POSES, SHEET } from "./sprite-poses";

export type SpriteSize =
  "small" | "holder" | "mini" | "mark" | "asker" | "garden" | "seated" | "big";

const SCALE: Readonly<Record<SpriteSize, number>> = {
  small: 0.375,
  holder: 0.46875,
  mini: 0.5,
  mark: 0.625,
  asker: 0.6875,
  garden: 0.875,
  seated: 1.03125,
  big: 1.5,
};

const WORN = "block bg-no-repeat";

export const SHEETS: Readonly<
  Record<Palette, { readonly sheet: string; readonly look: string }>
> = {
  "role-1": {
    sheet: new URL("./assets/tendy-sage-dense.webp", import.meta.url).href,
    look: WORN,
  },
  "role-2": {
    sheet: new URL("./assets/tendy-lavender-dense.webp", import.meta.url).href,
    look: WORN,
  },
  "role-3": {
    sheet: new URL("./assets/tendy-ochre-dense.webp", import.meta.url).href,
    look: WORN,
  },
  "role-4": {
    sheet: new URL("./assets/tendy-rose-dense.webp", import.meta.url).href,
    look: WORN,
  },
  "role-5": {
    sheet: new URL("./assets/tendy-teal-dense.webp", import.meta.url).href,
    look: WORN,
  },
  "role-6": {
    sheet: new URL("./assets/tendy-indigo-dense.webp", import.meta.url).href,
    look: WORN,
  },
  home: {
    sheet: new URL("./assets/tendy-blue-dense.webp", import.meta.url).href,
    look: WORN,
  },
  unlisted: {
    sheet: new URL("./assets/tendy-sage-dense.webp", import.meta.url).href,
    look: `${WORN} grayscale opacity-40`,
  },
};

/** How big a Tendy of that size is drawn, in points. */
export const drawnSize = (
  size: SpriteSize,
): { readonly width: number; readonly height: number } => ({
  width: SHEET.cellWidth * SCALE[size],
  height: SHEET.cellHeight * SCALE[size],
});

export const placeOf = (cell: number): string =>
  `${-(cell % SHEET.columns) * SHEET.cellWidth}px ${-Math.floor(cell / SHEET.columns) * SHEET.cellHeight}px`;

type Played = { readonly keyframes: string; readonly cycle: number };

export const playedAs = (
  name: string,
  cells: readonly number[],
  durationsMs: readonly number[],
  holds: boolean,
): Played => {
  const starts: number[] = [];
  const cycle = durationsMs.reduce((at, duration) => {
    starts.push(at);
    return at + duration;
  }, 0);
  const steps = cells.map(
    (cell, frame) =>
      `${((starts[frame]! / cycle) * 100).toFixed(4)}% { background-position: ${placeOf(cell)}; }`,
  );
  const held = holds
    ? [`100% { background-position: ${placeOf(cells.at(-1)!)}; }`]
    : [];
  return {
    keyframes: `@keyframes ${name} { ${[...steps, ...held].join(" ")} }`,
    cycle,
  };
};

const POSE_NAMES = Object.keys(POSES) as readonly Pose[];

const PLAYED = POSE_NAMES.map((pose) => ({
  pose,
  ...playedAs(
    `tendy-${pose}`,
    POSES[pose].cells,
    POSES[pose].durationsMs,
    POSES[pose].playback === "once",
  ),
}));

export const POSE_SHEET = [
  ...PLAYED.map(({ keyframes }) => keyframes),
  ...PLAYED.map(
    ({ pose, cycle }) =>
      `[data-plays="${pose}"] { animation: tendy-${pose} ${cycle}ms step-end ${POSES[pose].playback === "once" ? "1 forwards" : "infinite"}; }`,
  ),
  `@media (prefers-reduced-motion: reduce) { [data-plays] { animation: none; } }`,
].join("\n");

export function Sprite({
  palette,
  size,
  pose,
  ahead,
}: {
  readonly palette: Palette;
  readonly size: SpriteSize;
  readonly pose: Pose;
  readonly ahead: number | null;
}) {
  const plays = ahead !== null;
  const scale = SCALE[size];
  return (
    <span
      aria-hidden="true"
      data-sprite={palette}
      data-pose={pose}
      className="inline-block flex-none overflow-hidden"
      style={drawnSize(size)}
    >
      <span
        data-plays={plays ? pose : undefined}
        className={SHEETS[palette].look}
        style={{
          width: SHEET.cellWidth,
          height: SHEET.cellHeight,
          transform: `scale(${scale})`,
          transformOrigin: "0 0",
          backgroundImage: `url("${SHEETS[palette].sheet}")`,
          backgroundSize: `${SHEET.columns * SHEET.cellWidth}px ${SHEET.rows * SHEET.cellHeight}px`,
          backgroundPosition: placeOf(POSES[pose].cells[POSES[pose].still]!),
          animationDelay: plays ? `${-ahead}ms` : undefined,
        }}
      />
      {plays ? (
        <style href="tendy-poses" precedence="default">
          {POSE_SHEET}
        </style>
      ) : null}
    </span>
  );
}
