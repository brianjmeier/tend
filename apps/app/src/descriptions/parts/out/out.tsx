import { Out } from "../../../../../../packages/kit/src/parts/out/out";
import type { GardenLine } from "../../../../../../packages/view/src/fill";
import { printedFor } from "../../../shell/keys";
import {
  ancestorsIn,
  NOT_HERE,
  Reading,
  stepInto,
  type Live,
} from "../../live";
import { drawn } from "../drawing";
import { GlyphPress } from "../../../kit/glyph-press";

const OUT_KEY = printedFor("out", "none");

export function OutPress({
  word,
  live,
  ancestors,
}: {
  readonly word: string;
  readonly ancestors: readonly GardenLine[];
  readonly live: Live;
}) {
  const around = ancestors.at(-1);
  if (around === undefined) return null;
  return (
    <GlyphPress
      mark={null}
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
  <Reading find={ancestorsIn} missing={NOT_HERE}>
    {(around, live) => (
      <OutPress ancestors={around} word={props.word} live={live} />
    )}
  </Reading>
));
