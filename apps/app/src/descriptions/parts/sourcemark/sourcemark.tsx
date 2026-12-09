import { Press } from "../../../../../../packages/kit/src/parts/press/press"
import { SourceMark } from "../../../../../../packages/kit/src/parts/sourcemark/sourcemark"
import { Marked } from "../../../kit/source-mark"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

export const DrawnSourceMark = drawn(SourceMark, ({ props, kept }) => (
  <Marked mark={{ words: props.from, tone: "plain" }}>
    {kept(props.children, Press)
      .slice(0, 1)
      .map((back) => (
        <PressButton key="back" look="ghost" glyph={back.props.glyph} tells={back.press("does")} />
      ))}
  </Marked>
))
