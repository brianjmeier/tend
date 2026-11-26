import { Column } from "../../../../../../packages/kit/src/parts/column/column"
import { drawn, Named } from "../drawing"

export const DrawnColumn = drawn(Column, ({ props, held }) => (
  <Named name={props.name} level="h4" className="flex min-w-0 flex-col gap-2 rounded-card bg-turn p-2.5">
    {props.children.length > 0 ? held(props.children) : <p className="m-0 text-meta text-muted">Nothing here.</p>}
  </Named>
))
