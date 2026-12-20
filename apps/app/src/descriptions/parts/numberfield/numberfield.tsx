import { NumberField } from "../../../../../../packages/kit/src/parts/numberfield/numberfield";
import { NumberField as Counted } from "../../../kit/number-field";
import { drawn } from "../drawing";
import { FieldRow, useField } from "../fields";

export const DrawnNumberField = drawn(NumberField, ({ props, set }) => {
  const told = set("does");
  const { held, write } = useField(told, props.value);
  return (
    <FieldRow told={told}>
      <span className="inline-flex min-w-0 max-w-full items-center pr-2">
        <Counted
          key={props.value}
          label={props.name}
          value={held}
          least={props.least}
          most={props.most}
          digits={String(props.most).length}
          unit={props.unit}
          steppers
          onCommit={write}
        />
      </span>
    </FieldRow>
  );
});
