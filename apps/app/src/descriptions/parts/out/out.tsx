import { Out } from "../../../../../../packages/kit/src/parts/out/out";
import {
  gardenPathOf,
  type GardenLine,
} from "../../../../../../packages/view/src/fill";
import { printedFor } from "../../../shell/keys";
import { Reading, stepInto, type Live } from "../../live";
import { drawn } from "../drawing";
import { GlyphPress } from "../../../kit/glyph-press";

const NOT_HERE = { words: "The garden in view is not here." };

const OUT_KEY = printedFor("out", "none");

const aroundIn = (
  live: Live,
): { readonly around: GardenLine | null } | null => {
  const path = gardenPathOf(live.data, live.here);
  return path.length === 0 ? null : { around: path.at(-2) ?? null };
};

export function OutPress({
  word,
  live,
}: {
  readonly word: string;
  readonly live: Live;
}) {
  const around = aroundIn(live)?.around ?? null;
  if (around === null) return null;
  return (
    <GlyphPress
      glyph="chevron_l"
      words={word}
      keys={OUT_KEY}
      look="square"
      current={false}
      disabled={false}
      onPress={() => void stepInto(live, around)}
    />
  );
}

export const DrawnOut = drawn(Out, ({ props }) => (
  <Reading find={aroundIn} missing={NOT_HERE}>
    {(_, live) => <OutPress word={props.word} live={live} />}
  </Reading>
));
