import { Column } from "../../../../../../packages/kit/src/parts/column/column"
import { drawn, Named, Nothing } from "../drawing"

export const DrawnColumn = drawn(Column, ({ props, held }) => (
  <Named name={props.name} level="h4" className="flex min-w-0 flex-col gap-2 rounded-card bg-paper-deep p-2.5">
    {held(props.children) ?? <Nothing />}
  </Named>
))
