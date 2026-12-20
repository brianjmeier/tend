import { Board } from "../../../../../../packages/kit/src/parts/board/board";
import { Lanes } from "../column/lane";
import { drawn, Named } from "../drawing";

export const DrawnBoard = drawn(Board, ({ props, held }) => (
  <Named
    name={props.name}
    level="h3"
    className="flex w-full min-w-0 max-w-full flex-col gap-2.5"
  >
    <Lanes>{held(props.children)}</Lanes>
  </Named>
));
