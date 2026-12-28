import { Label } from "../../../../../../packages/kit/src/parts/label/label";
import { drawn } from "../drawing";

export const DrawnLabel = drawn(Label, ({ props }) => (
  <p className="m-0 text-group text-muted">{props.words}</p>
));
