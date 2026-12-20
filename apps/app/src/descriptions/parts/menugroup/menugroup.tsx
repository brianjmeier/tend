import { MenuGroup } from "../../../../../../packages/kit/src/parts/menugroup/menugroup";
import { drawn, Named, Nothing } from "../drawing";

export const DrawnMenuGroup = drawn(MenuGroup, ({ props, held }) => (
  <Named name={props.name} level="h4" className="flex min-w-0 flex-col gap-2">
    {held(props.children) ?? <Nothing />}
  </Named>
));
