import { Jump } from "../../../../../../packages/kit/src/parts/jump/jump";
import { useTouched } from "../../../screen/on-screen";
import { printedFor } from "../../../shell/keys";
import { useLive } from "../../live";
import { drawn } from "../drawing";
import { GlyphPress } from "../../../kit/glyph-press";

export const DrawnJump = drawn(Jump, ({ props }) => {
  const mobile = useTouched();
  const live = useLive();
  return (
    <GlyphPress
      glyph="search"
      words={props.word}
      keys={mobile ? null : printedFor("palette", "⌘")}
      look="square"
      current={false}
      disabled={false}
      onPress={() => void live.act({ kind: "jump", tendy: live.here })}
    />
  );
});
