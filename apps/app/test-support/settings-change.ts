import type { Frame } from "../../../packages/client/src/fake";
import type {
  SettingChoice,
  SettingsChange,
} from "../../../packages/protocol/src/index";

export const choiceOf = (asked: SettingsChange): SettingChoice => {
  const [change] = asked.changes;
  if (change === undefined || asked.changes.length > 1 || "secret" in change)
    throw new Error(
      `the page changes one setting at a time, by its value, and sent ${JSON.stringify(asked.changes)}`,
    );
  return { tendy: asked.garden, id: change.id, path: [], value: change.value };
};

export const changedThrough =
  (write: (choice: SettingChoice) => Frame) =>
  (asked: SettingsChange): Frame =>
    write(choiceOf(asked));

export const changedChoices = (
  calls: readonly { readonly name: string; readonly input: unknown }[],
): readonly SettingChoice[] =>
  calls
    .filter((call) => call.name === "settings.change")
    .map((call) => choiceOf(call.input as SettingsChange));
