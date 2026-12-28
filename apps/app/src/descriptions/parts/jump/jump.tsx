import { Jump } from "../../../../../../packages/kit/src/parts/jump/jump";
import { useOnPhone, useTouched } from "../../../screen/on-screen";
import { printedFor } from "../../../shell/keys";
import { useLive } from "../../live";
import { drawn } from "../drawing";
import { GlyphPress } from "../../../kit/glyph-press";

const FIND = "Find";

export const DrawnJump = drawn(Jump, ({ props }) => {
  const mobile = useTouched();
  const onPhone = useOnPhone();
  const live = useLive();
  return (
    <GlyphPress
      mark={null}
      glyph="search"
      words={onPhone ? FIND : props.word}
      keys={mobile ? null : printedFor("palette", "⌘")}
      look="square"
      current={false}
      disabled={false}
      onPress={() => void live.act({ kind: "jump", tendy: live.here })}
    />
  );
});
