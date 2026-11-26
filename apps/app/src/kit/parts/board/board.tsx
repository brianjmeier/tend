import { Board } from "../../../../../../packages/kit/src/parts/board/board"
import { drawn, Named } from "../drawing"

export const DrawnBoard = drawn(Board, ({ props, held }) => (
  <Named name={props.name} level="h3" className="@container/board flex min-w-0 flex-col gap-2.5">
    <div className="grid items-start gap-2.5 @min-[720px]/board:auto-cols-fr @min-[720px]/board:grid-flow-col">{held(props.children)}</div>
  </Named>
))
