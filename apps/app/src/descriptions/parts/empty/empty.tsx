import { Empty } from "../../../../../../packages/kit/src/parts/empty/empty";
import { Icon } from "../../../kit/icons";
import { drawn } from "../drawing";
import { Linked } from "../../../transcript/markdown";

export function EmptyPlace({
  title,
  says,
}: {
  readonly title: string;
  readonly says: string | null;
}) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1 rounded-card bg-turn px-5 py-11 text-center">
      <span className="mb-1.5 text-green">
        <Icon name="sprout" size={28} />
      </span>
      <h4 className="m-0 max-w-full text-pane-title font-semibold text-ink">
        {title}
      </h4>
      {says === null ? null : (
        <p className="m-0 max-w-[44ch] text-ui text-muted">
          <Linked text={says} />
        </p>
      )}
    </div>
  );
}

export const DrawnEmpty = drawn(Empty, ({ props }) => (
  <EmptyPlace title={props.title} says={props.says} />
));
