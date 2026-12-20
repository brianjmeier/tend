import { Tab } from "../../../../../../packages/kit/src/parts/tab/tab";
import { drawn, Nothing } from "../drawing";

export const DrawnTab = drawn(Tab, ({ props, held }) => (
  <div className="flex min-w-0 flex-col gap-3">
    {held(props.children) ?? <Nothing />}
  </div>
));
