import { cx } from "./icons";

const BOX = 20;

const CELL = 16;

const FRAMES = 48;

type Blown = "sprout" | "scarf";

const SHEETS: Readonly<Record<Blown, readonly [string, string, string]>> = {
  sprout: [
    new URL("./assets/sprout@1x.png", import.meta.url).href,
    new URL("./assets/sprout@2x.png", import.meta.url).href,
    new URL("./assets/sprout@3x.png", import.meta.url).href,
  ],
  scarf: [
    new URL("./assets/scarf@1x.png", import.meta.url).href,
    new URL("./assets/scarf@2x.png", import.meta.url).href,
    new URL("./assets/scarf@3x.png", import.meta.url).href,
  ],
};

const TURN: Readonly<Record<Blown, string>> = {
  sprout: "motion-safe:animate-sprout-turn",
  scarf: "opacity-0 motion-safe:animate-scarf-turn motion-reduce:hidden",
};

export const imageSetOf = (sheets: readonly string[]): string =>
  `-webkit-image-set(${sheets.map((sheet, at) => `url("${sheet}") ${at + 1}x`).join(", ")})`;

function InTheWind({ blown }: { readonly blown: Blown }) {
  return (
    <span data-blows={blown} className={cx("absolute inset-0", TURN[blown])}>
      <span
        className="block size-full bg-no-repeat motion-safe:blowing"
        style={{
          backgroundImage: imageSetOf(SHEETS[blown]),
          backgroundSize: `${CELL * FRAMES}px ${CELL}px`,
          backgroundPosition: "0 0",
        }}
      />
    </span>
  );
}

export function Loader() {
  return (
    <span
      aria-hidden="true"
      data-loader="sm"
      data-phase="waiting"
      className="inline-flex flex-none items-center justify-center"
      style={{ width: BOX, height: BOX }}
    >
      <span
        className="relative block flex-none motion-reduce:animate-sprout-breathe"
        style={{ width: CELL, height: CELL }}
      >
        <InTheWind blown="sprout" />
        <InTheWind blown="scarf" />
      </span>
    </span>
  );
}
