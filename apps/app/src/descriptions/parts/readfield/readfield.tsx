import { ReadField } from "../../../../../../packages/kit/src/parts/readfield/readfield";
import { drawn } from "../drawing";
import { FieldRow } from "../fields";

export const DrawnReadField = drawn(ReadField, ({ props }) => (
  <FieldRow name={props.name}>
    <span className="text-ui text-muted">{props.value}</span>
  </FieldRow>
));
