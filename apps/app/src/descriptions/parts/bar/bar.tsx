import { Bar } from "../../../../../../packages/kit/src/parts/bar/bar"
import { cx } from "../../../kit/icons"
import { drawn, Nothing } from "../drawing"

const AT = {
  top: "justify-end @max-[720px]/shell:contents",
  foot: "ps-2 [&>button:first-of-type]:-ms-[7px] touch:[&>button:first-of-type]:-ms-[15px]",
} as const

export const DrawnBar = drawn(Bar, ({ props, held }) => (
  <div data-bar={props.at} className={cx("flex min-w-0 flex-wrap items-center gap-2", AT[props.at])}>
    {held(props.children) ?? <Nothing />}
  </div>
))
