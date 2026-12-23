import { Press } from "../../../../../../packages/kit/src/parts/press/press";
import { PressButton } from "../../../kit/press-button";
import { drawn } from "../drawing";

export const DrawnPress = drawn(Press, ({ props, press }) => (
  <PressButton look="plain" glyph={props.glyph} tells={press("does")} />
));
