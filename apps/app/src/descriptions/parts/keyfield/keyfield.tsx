import { useState, type KeyboardEvent } from "react";
import { KeyField } from "../../../../../../packages/kit/src/parts/keyfield/keyfield";
import { Kbd } from "../../../kit/primitives";
import { drawn } from "../drawing";
import { PressButton } from "../../../kit/press-button";
import { FieldRow, useField } from "../fields";

const ALONE = ["Meta", "Control", "Alt", "Shift", "Tab"];

const MARKS = [
  ["metaKey", "⌘"],
  ["ctrlKey", "⌃"],
  ["altKey", "⌥"],
  ["shiftKey", "⇧"],
] as const;

const NAMED: Readonly<Record<string, string>> = {
  Escape: "Esc",
  " ": "Space",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

const keysOf = (event: KeyboardEvent): string | null => {
  if (ALONE.includes(event.key)) return null;
  const held = MARKS.filter(([mark]) => event[mark])
    .map(([, sign]) => sign)
    .join("");
  const key =
    NAMED[event.key] ??
    (event.key.length === 1 ? event.key.toUpperCase() : event.key);
  return `${held}${key}`;
};

export const DrawnKeyField = drawn(KeyField, ({ props, set }) => {
  const { name } = props;
  const told = set("does");
  const { held, write } = useField(told, props.keys);
  const [listening, setListening] = useState(false);
  if (listening)
    return (
      <FieldRow told={told}>
        <PressButton
          look="primary"
          glyph="keyboard"
          word="Press the keys…"
          autoFocus
          aria-label={`Press the keys for ${name}`}
          onPress={() => setListening(true)}
          onBlur={() => setListening(false)}
          onKeyDown={(event) => {
            const next = keysOf(event);
            if (next === null) return;
            event.preventDefault();
            setListening(false);
            write(next);
          }}
        />
      </FieldRow>
    );
  return (
    <FieldRow told={told}>
      <Kbd>{held}</Kbd>
      <PressButton
        look="ghost"
        glyph="keyboard"
        word="Change"
        aria-label={`Change ${name}`}
        onPress={() => setListening(true)}
      />
    </FieldRow>
  );
});
