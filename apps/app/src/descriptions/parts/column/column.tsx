import { drawsAs } from "../../../../../../packages/kit/src/index";
import { Column } from "../../../../../../packages/kit/src/parts/column/column";
import { drawn, Nothing } from "../drawing";
import { Lane } from "./lane";

export const DrawnColumn = drawn(Column, ({ props, held }) => (
  <Lane
    name={props.name}
    count={props.children.filter(drawsAs).length}
    waits={props.tone === "waits"}
    laid="column"
    folds={null}
    below={null}
  >
    {held(props.children) ?? <Nothing />}
  </Lane>
));
