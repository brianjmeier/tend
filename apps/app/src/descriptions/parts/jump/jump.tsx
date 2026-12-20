import { Jump } from "../../../../../../packages/kit/src/parts/jump/jump";
import { KeyHint } from "../../../shell/key-hint";
import { NO_LIVE_DATA, Reading } from "../../live";
import { drawn } from "../drawing";
import { GlyphPress } from "../../../kit/glyph-press";
import { PressButton, usePressShape } from "../press/press";

const NOTHING = { words: NO_LIVE_DATA };

export const DrawnJump = drawn(Jump, ({ props }) => {
  const shape = usePressShape();
  return (
    <Reading find={(live) => live} missing={NOTHING}>
      {(live) =>
        shape === "glyph" ? (
          <GlyphPress
            glyph="search"
            words={props.word}
            keys={null}
            look="square"
            current={false}
            disabled={false}
            onPress={() => void live.act({ kind: "jump", tendy: live.here })}
          />
        ) : (
          <PressButton
            look="row"
            glyph="search"
            word={props.word}
            onPress={() => void live.act({ kind: "jump", tendy: live.here })}
          >
            <span className="ml-auto flex">
              <KeyHint command="palette" mods="⌘" />
            </span>
          </PressButton>
        )
      }
    </Reading>
  );
});
