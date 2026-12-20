import { Busy } from "../../../../../../packages/kit/src/parts/busy/busy";
import { Icon } from "../../../kit/icons";
import { drawn } from "../drawing";

const LINE_WIDTHS = ["92%", "74%", "55%"] as const;

export const DrawnBusy = drawn(Busy, ({ props }) => (
  <div
    aria-busy="true"
    className="flex min-w-0 flex-col gap-2 rounded-card bg-turn px-3.5 py-3"
  >
    <p className="m-0 flex items-center gap-2 text-ui font-semibold text-muted">
      <Icon name="clock" size={14} />
      {props.words}
    </p>
    {LINE_WIDTHS.slice(0, props.lines).map((width) => (
      <span
        key={width}
        data-busy-line=""
        aria-hidden="true"
        className="block h-2 rounded-full bg-line"
        style={{ width }}
      />
    ))}
  </div>
));
