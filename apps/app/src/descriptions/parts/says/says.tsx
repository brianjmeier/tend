import { Says } from "../../../../../../packages/kit/src/parts/says/says";
import { drawn } from "../drawing";

export const DrawnSays = drawn(Says, ({ props }) => (
  <p className="m-0 max-w-[60ch] text-pretty text-pane-title font-normal text-muted">
    {props.words}
  </p>
));
