import type { CommandKind, ProgramCommand } from "../../protocol/src/index";
import { filledTextOf, isFields, type Fields } from "./fields";
import type { ProgramEvent } from "./index";

export type KindOf = (fields: Fields) => CommandKind;

export const UNSAID: KindOf = () => "unsaid";

export const commandOf = (
  value: unknown,
  kindOf: KindOf,
): ProgramCommand | null => {
  if (typeof value === "string")
    return value === ""
      ? null
      : { name: value, description: null, kind: kindOf({}) };
  if (!isFields(value)) return null;
  const name = filledTextOf(value.name);
  return name === null
    ? null
    : {
        name,
        description: filledTextOf(value.description),
        kind: kindOf(value),
      };
};

export const commandsOf = (
  value: unknown,
  kindOf: KindOf,
): readonly ProgramCommand[] | null =>
  Array.isArray(value)
    ? value.flatMap((one) => commandOf(one, kindOf) ?? [])
    : null;

export const listedCommands = (value: unknown): readonly ProgramEvent[] => {
  const commands = commandsOf(value, UNSAID);
  return commands === null ? [] : [{ kind: "commands", commands }];
};
