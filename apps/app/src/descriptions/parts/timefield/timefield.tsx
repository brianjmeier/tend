import { TimeField } from "../../../../../../packages/kit/src/parts/timefield/timefield";
import { TimeOfDay } from "../../../kit/time-field";
import { drawn } from "../drawing";
import { FieldRow, useField } from "../fields";

export const DrawnTimeField = drawn(TimeField, ({ props, set }) => {
  const told = set("does");
  const { held, write } = useField(told, props.value);
  return (
    <FieldRow told={told}>
      <TimeOfDay label={props.name} value={held} onSet={write} />
    </FieldRow>
  );
});
