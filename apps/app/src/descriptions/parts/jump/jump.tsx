import { Jump } from "../../../../../../packages/kit/src/parts/jump/jump";
import { KeyHint } from "../../../shell/key-hint";
import { useLive } from "../../live";
import { drawn } from "../drawing";
import { GlyphPress } from "../../../kit/glyph-press";
import { PressButton, usePressShape } from "../press/press";

export const DrawnJump = drawn(Jump, ({ props }) => {
  const shape = usePressShape();
  const live = useLive();
  const jump = () => void live.act({ kind: "jump", tendy: live.here });
  return shape === "glyph" ? (
    <GlyphPress
      glyph="search"
      words={props.word}
      keys={null}
      look="square"
      current={false}
      disabled={false}
      onPress={jump}
    />
  ) : (
    <PressButton look="row" glyph="search" word={props.word} onPress={jump}>
      <span className="ml-auto flex">
        <KeyHint command="palette" mods="⌘" />
      </span>
    </PressButton>
  );
});
