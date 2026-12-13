import { Press } from "../../../../../../packages/kit/src/parts/press/press"
import { SourceMark } from "../../../../../../packages/kit/src/parts/sourcemark/sourcemark"
import { SourceChip, type Mark } from "../../../kit/source-mark"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const LOOKS: Readonly<Record<"here" | "above", Mark["tone"]>> = { here: "accent", above: "plain" }

export const describedMark = (words: string, tone: "here" | "above"): Mark => ({ words, tone: LOOKS[tone] })

export const DrawnSourceMark = drawn(SourceMark, ({ props, kept }) => (
  <span className="inline-flex min-w-0 max-w-full items-center gap-2.5">
    <SourceChip mark={describedMark(props.from, props.tone)} />
    {kept(props.children, Press)
      .slice(0, 1)
      .map((back) => (
        <PressButton key="back" look="ghost" glyph={back.props.glyph} tells={back.press("does")} />
      ))}
  </span>
))
