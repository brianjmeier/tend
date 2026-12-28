import { useState, useSyncExternalStore } from "react";

import { PressButton, usePressShape } from "../kit/press-button";
import type { Appearances, Face } from "../settings/appearance";
import { GlyphPress } from "../kit/glyph-press";
import { cx } from "../kit/icons";

const OTHER: Readonly<Record<Face, Face>> = { light: "dark", dark: "light" };

const WORD: Readonly<Record<Face, string>> = { light: "Light", dark: "Dark" };

const GLYPH = { light: "sun", dark: "moon" } as const;

const useTurned = (face: Face): boolean => {
  const [first] = useState(face);
  const [turned, setTurned] = useState(false);
  if (!turned && face !== first) setTurned(true);
  return turned;
};

export function ThemePress({
  appearance,
  onRefused,
}: {
  readonly appearance: Appearances;
  readonly onRefused: (why: string) => void;
}) {
  const face = useSyncExternalStore(appearance.watch, appearance.face);
  const shape = usePressShape();
  const turned = useTurned(face);
  const other = OTHER[face];
  const choose = () =>
    void appearance.choose(other).then((why) => {
      if (why !== null) onRefused(why);
    });
  return (
    <span className={cx("contents", turned && "[&_svg]:turns-in")}>
      {shape === "glyph" ? (
        <GlyphPress
          mark={null}
          glyph={GLYPH[other]}
          words={WORD[other]}
          keys={null}
          look="cell"
          current={false}
          disabled={false}
          onPress={choose}
        />
      ) : (
        <PressButton
          look="ghost"
          glyph={GLYPH[other]}
          word={WORD[other]}
          onPress={choose}
        />
      )}
    </span>
  );
}
