import { Picker } from "../../../../../../packages/kit/src/parts/picker/picker";
import { Icon } from "../../../kit/icons";
import { PressMenu, type MenuItem } from "../../../kit/menu";
import { drawn } from "../drawing";
import { FieldRow, useField } from "../fields";

const CHOOSE_ONE = "Choose one";

export const DrawnPicker = drawn(Picker, ({ props, set }) => {
  const told = set("does");
  const { held, write } = useField(told, props.value);
  const items = props.options.map((option): MenuItem =>
    option === held
      ? {
          kind: "glyph",
          label: option,
          icon: "check",
          onSelect: () => write(option),
        }
      : { kind: "item", label: option, onSelect: () => write(option) },
  );
  return (
    <FieldRow told={told}>
      <PressMenu
        kind="quiet"
        label={props.name}
        menuLabel={props.name}
        word={held === "" ? CHOOSE_ONE : held}
        glyph={<Icon name="chevron_d" size={14} />}
        width={220}
        items={items}
      />
    </FieldRow>
  );
});
