import { ListField } from "../../../../../../packages/kit/src/parts/listfield/listfield";
import { Icon } from "../../../kit/icons";
import { PressMenu, type MenuItem } from "../../../kit/menu";
import { COMPACT_PRESS } from "../../../kit/primitives";
import { drawn } from "../drawing";
import { FieldRow, useField } from "../fields";

const ALL_IN = "Every one is in already.";

export const DrawnListField = drawn(ListField, ({ props, set }) => {
  const told = set("does");
  const { held, write } = useField<readonly string[]>(told, props.values);
  const rest = props.offers.filter((offer) => !held.includes(offer));
  const items: readonly MenuItem[] =
    rest.length === 0
      ? [{ kind: "note", label: ALL_IN }]
      : rest.map((offer) => ({
          kind: "item",
          label: offer,
          onSelect: () => write([...held, offer]),
        }));
  return (
    <FieldRow told={told}>
      {held.map((one) => (
        <button
          key={one}
          type="button"
          aria-label={`Take out ${one}`}
          className={COMPACT_PRESS}
          onClick={() => write(held.filter((other) => other !== one))}
        >
          {one}
          <span className="text-muted">
            <Icon name="x" size={12} />
          </span>
        </button>
      ))}
      <PressMenu
        kind="ghost"
        label={`Add to ${props.name}`}
        menuLabel={props.name}
        word="Add one"
        glyph={<Icon name="plus" size={14} />}
        width={220}
        items={items}
      />
    </FieldRow>
  );
});
