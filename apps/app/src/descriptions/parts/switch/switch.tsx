import { Switch } from "../../../../../../packages/kit/src/parts/switch/switch";
import { Switch as Flip } from "../../../kit/switch";
import { drawn } from "../drawing";
import { FieldRow, useField } from "../fields";

export const DrawnSwitch = drawn(Switch, ({ props, set }) => {
  const told = set("does");
  const { held, write } = useField(told, props.on);
  return (
    <FieldRow told={told}>
      <Flip label={props.name} on={held} onFlip={write} />
    </FieldRow>
  );
});
