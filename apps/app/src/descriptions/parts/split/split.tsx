import {
  Split,
  type SplitRatio,
} from "../../../../../../packages/kit/src/parts/split/split";
import { cx } from "../../../kit/icons";
import {
  drawn,
  Nothing,
  READING_WIDE_IN_ITS_ROOM,
  useSizedBy,
} from "../drawing";

const RATIO_GRID: Readonly<Record<SplitRatio, string>> = {
  equal: "grid-cols-2",
  "wide-left": "grid-cols-[minmax(0,3fr)_minmax(0,2fr)]",
  "wide-right": "grid-cols-[minmax(0,2fr)_minmax(0,3fr)]",
};

export const DrawnSplit = drawn(Split, ({ props, held }) => {
  const count = props.children.length;
  const sizedBy = useSizedBy();
  const columns = count === 3 ? "grid-cols-3" : RATIO_GRID[props.ratio];
  return (
    <div
      data-split={props.ratio}
      data-wide=""
      className={cx(
        sizedBy === "its room" &&
          cx("@container/split", READING_WIDE_IN_ITS_ROOM),
        "w-full min-w-0",
      )}
    >
      <div
        data-beside=""
        className={cx(
          "grid items-start gap-3 [&>*]:min-w-0",
          columns,
          sizedBy === "its room" &&
            (count === 3
              ? "@max-[840px]/split:grid-cols-1"
              : "@max-[720px]/split:grid-cols-1"),
        )}
      >
        {held(props.children) ?? <Nothing />}
      </div>
    </div>
  );
});
