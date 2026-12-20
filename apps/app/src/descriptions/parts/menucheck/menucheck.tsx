import { MenuCheck } from "../../../../../../packages/kit/src/parts/menucheck/menucheck";
import { Switch as Flip } from "../../../kit/switch";
import { drawn } from "../drawing";
import { FieldRow, useField } from "../fields";

export const DrawnMenuCheck = drawn(MenuCheck, ({ props, set }) => {
  const told = set("does");
  const { held, write } = useField(told, props.checked);
  return (
    <FieldRow told={told}>
      <Flip label={props.word} on={held} onFlip={write} />
    </FieldRow>
  );
});
