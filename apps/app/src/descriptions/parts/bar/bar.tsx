import { Bar } from "../../../../../../packages/kit/src/parts/bar/bar"
import { drawn, Nothing } from "../drawing"

export const DrawnBar = drawn(Bar, ({ props, held }) => (
  <div data-bar={props.at} className="flex min-w-0 flex-wrap items-center gap-2">
    {held(props.children) ?? <Nothing />}
  </div>
))
