import { Bar } from "../../../../../../packages/kit/src/parts/bar/bar"
import { cx } from "../../../kit/icons"
import { drawn, Nothing } from "../drawing"

export const DrawnBar = drawn(Bar, ({ props, held }) => (
  <div data-bar={props.at} className={cx("flex min-w-0 flex-wrap items-center gap-2", props.at === "top" && "justify-end @max-[720px]/shell:contents")}>
    {held(props.children) ?? <Nothing />}
  </div>
))
