import { MomentField } from "../../../../../../packages/kit/src/parts/momentfield/momentfield";
import { MomentField as Moment } from "../../../kit/time-field";
import { drawn } from "../drawing";
import { FieldRow, useField } from "../fields";

const msOf = (at: string): number | null => {
  const ms = Date.parse(at);
  return Number.isNaN(ms) ? null : ms;
};

export const DrawnMomentField = drawn(MomentField, ({ props, set }) => {
  const told = set("does");
  const { held, write } = useField(told, props.at);
  return (
    <FieldRow told={told}>
      <Moment
        label={props.name}
        value={msOf(held)}
        timeZone={props.zone}
        onSet={(at) => write(at === null ? "" : new Date(at).toISOString())}
      />
    </FieldRow>
  );
});
