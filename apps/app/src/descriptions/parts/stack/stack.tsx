import { Stack } from "../../../../../../packages/kit/src/parts/stack/stack";
import { drawn, LAID_OUT, Nothing } from "../drawing";

export const DrawnStack = drawn(Stack, ({ props, held }) => (
  <div className={LAID_OUT[props.as]}>
    {held(props.children) ?? <Nothing />}
  </div>
));
