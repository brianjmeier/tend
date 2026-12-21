import type { CSSProperties } from "react";

import type { Palette } from "../../../../packages/view/src/index";
import { cx, Icon, type IconName } from "./icons";
import { imageSetOf } from "./loader";
import { NAV_GLYPH } from "./primitives";

export type Look = "waits" | "working" | "stuck" | "resting";

const SAGE = [
  new URL("./assets/worn-sage@1x.png", import.meta.url).href,
  new URL("./assets/worn-sage@2x.png", import.meta.url).href,
  new URL("./assets/worn-sage@3x.png", import.meta.url).href,
] as const;

const WORN: Readonly<
  Record<Palette, { readonly sheets: readonly string[]; readonly look: string }>
> = {
  "role-1": { sheets: SAGE, look: "" },
  "role-2": {
    sheets: [
      new URL("./assets/worn-lavender@1x.png", import.meta.url).href,
      new URL("./assets/worn-lavender@2x.png", import.meta.url).href,
      new URL("./assets/worn-lavender@3x.png", import.meta.url).href,
    ],
    look: "",
  },
  "role-3": {
    sheets: [
      new URL("./assets/worn-ochre@1x.png", import.meta.url).href,
      new URL("./assets/worn-ochre@2x.png", import.meta.url).href,
      new URL("./assets/worn-ochre@3x.png", import.meta.url).href,
    ],
    look: "",
  },
  "role-4": {
    sheets: [
      new URL("./assets/worn-rose@1x.png", import.meta.url).href,
      new URL("./assets/worn-rose@2x.png", import.meta.url).href,
      new URL("./assets/worn-rose@3x.png", import.meta.url).href,
    ],
    look: "",
  },
  "role-5": {
    sheets: [
      new URL("./assets/worn-teal@1x.png", import.meta.url).href,
      new URL("./assets/worn-teal@2x.png", import.meta.url).href,
      new URL("./assets/worn-teal@3x.png", import.meta.url).href,
    ],
    look: "",
  },
  "role-6": {
    sheets: [
      new URL("./assets/worn-indigo@1x.png", import.meta.url).href,
      new URL("./assets/worn-indigo@2x.png", import.meta.url).href,
      new URL("./assets/worn-indigo@3x.png", import.meta.url).href,
    ],
    look: "",
  },
  home: {
    sheets: [
      new URL("./assets/worn-blue@1x.png", import.meta.url).href,
      new URL("./assets/worn-blue@2x.png", import.meta.url).href,
      new URL("./assets/worn-blue@3x.png", import.meta.url).href,
    ],
    look: "",
  },
  unlisted: { sheets: SAGE, look: "grayscale" },
};

export const LEAF_INK: Readonly<Record<Palette, string>> = {
  "role-1": "text-role-1-mark",
  "role-2": "text-role-2-mark",
  "role-3": "text-role-3-mark",
  "role-4": "text-role-4-mark",
  "role-5": "text-role-5-mark",
  "role-6": "text-role-6-scarf",
  home: "text-home-mark",
  unlisted: "text-faint",
};

export type LeafProps = {
  readonly glyph: "sprout" | IconName;
  readonly current: boolean;
  readonly look: Look;
  readonly palette: Palette;
  readonly ink: string;
};

export function Leaf({ glyph, current, look, palette, ink }: LeafProps) {
  const swaying = current && glyph === "sprout" && look === "working";
  return (
    <span
      aria-hidden="true"
      data-leaf={glyph}
      data-look={look}
      data-palette={palette}
      data-swaying={swaying ? "" : undefined}
      className={cx("leaf", ink)}
    >
      {glyph === "sprout" ? (
        <span
          data-part="sprout"
          className={WORN[palette].look}
          style={
            { "--sheet": imageSetOf(WORN[palette].sheets) } as CSSProperties
          }
        />
      ) : (
        <span data-part="house">
          <Icon name={glyph} size={NAV_GLYPH} />
        </span>
      )}
    </span>
  );
}
