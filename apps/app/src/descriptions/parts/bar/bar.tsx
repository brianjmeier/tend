import { Bar } from "../../../../../../packages/kit/src/parts/bar/bar";
import { useUpdateSeat } from "../../seats";
import { cx } from "../../../kit/icons";
import { drawn, Nothing } from "../drawing";

const AT = {
  top: "justify-end @max-[720px]/shell:contents",
  foot: "relative gap-1",
} as const;

function UpdateSeat() {
  return <>{useUpdateSeat()}</>;
}

export const DrawnBar = drawn(Bar, ({ props, held }) => (
  <div
    data-bar={props.at}
    className={cx("flex min-w-0 flex-wrap items-center gap-2", AT[props.at])}
  >
    {held(props.children) ?? <Nothing />}
    {props.at === "foot" && <UpdateSeat />}
  </div>
));
