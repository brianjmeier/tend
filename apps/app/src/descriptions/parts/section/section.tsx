import { Section } from "../../../../../../packages/kit/src/parts/section/section";
import { drawn, LAID_OUT, Named, Nothing } from "../drawing";

export const DrawnSection = drawn(Section, ({ props, held }) => (
  <Named name={props.name} level="h3" className="flex min-w-0 flex-col gap-2.5">
    <div className={LAID_OUT[props.as]}>
      {held(props.children) ?? <Nothing />}
    </div>
  </Named>
));
