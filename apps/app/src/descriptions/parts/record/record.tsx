import { RecordPart } from "../../../../../../packages/kit/src/parts/record/record";
import { Icon } from "../../../kit/icons";
import { drawn } from "../drawing";
import { Linked } from "../../../transcript/markdown";

export const DrawnRecord = drawn(RecordPart, ({ props }) => (
  <div className="flex min-w-0 items-start gap-2 text-ui text-muted">
    <span className="mt-0.5 flex-none">
      <Icon name="check" size={14} />
    </span>
    <p className="m-0 min-w-0 max-w-[86ch] break-words">
      <span>
        <Linked text={props.what} />
      </span>
      {props.refs.map((ref) => (
        <span key={ref} className="ml-1.5 font-mono text-meta">
          <Linked text={ref} />
        </span>
      ))}
      <time className="ml-2 whitespace-nowrap text-meta tabular-nums">
        {props.when}
      </time>
    </p>
  </div>
));
