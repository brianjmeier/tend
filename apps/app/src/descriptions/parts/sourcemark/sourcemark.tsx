import { Press } from "../../../../../../packages/kit/src/parts/press/press";
import { SourceMark } from "../../../../../../packages/kit/src/parts/sourcemark/sourcemark";
import { SET_HERE, SourceChip, type Mark } from "../../../kit/source-mark";
import { drawn } from "../drawing";
import { PressButton } from "../../../kit/press-button";

export const describedMark = (words: string): Mark => ({
  words,
  tone: words.toLowerCase() === SET_HERE ? "accent" : "plain",
});

export const DrawnSourceMark = drawn(SourceMark, ({ props, kept }) => (
  <span className="inline-flex min-w-0 max-w-full items-center gap-2.5">
    <SourceChip mark={describedMark(props.from)} />
    {kept(props.children, Press)
      .slice(0, 1)
      .map((back) => (
        <PressButton
          key="back"
          look="ghost"
          glyph={back.props.glyph}
          tells={back.press("does")}
        />
      ))}
  </span>
));
