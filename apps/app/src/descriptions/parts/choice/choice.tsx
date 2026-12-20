import { Choice } from "../../../../../../packages/kit/src/parts/choice/choice";
import { Segmented } from "../../../kit/segmented";
import { drawn } from "../drawing";
import { FieldRow, useField } from "../fields";

export const DrawnChoice = drawn(Choice, ({ props, set }) => {
  const told = set("does");
  const { held, write } = useField(told, props.value);
  return (
    <FieldRow told={told}>
      <Segmented
        label={props.name}
        value={held}
        options={props.options.map((option) => ({
          value: option,
          label: option,
        }))}
        onChange={write}
      />
    </FieldRow>
  );
});
