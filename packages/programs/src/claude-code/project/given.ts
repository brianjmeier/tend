import type { Fields } from "../../fields";
import type { Hand } from "./part";

export type Given = {
  readonly hooks: Readonly<Record<string, readonly Fields[]>>;
  readonly settings: Fields;
  readonly servers: Fields;
  readonly agents: Fields;
  readonly skills: readonly Extract<Hand, { readonly gives: "skill" }>[];
  readonly styles: readonly Extract<Hand, { readonly gives: "style" }>[];
  readonly words: readonly string[];
  readonly folders: readonly string[];
};

/** The plugin its skills and styles come in. */
export const PLUGIN = "project";

/** Without what holds nothing, since each of them is asked for on its own. */
const filled = (settings: Fields): Fields =>
  Object.fromEntries(
    Object.entries(settings).filter(
      ([, value]) => Object.keys(value as object).length > 0,
    ),
  );

const setAt = (
  settings: Record<string, unknown>,
  [first, ...rest]: readonly string[],
  value: unknown,
): void => {
  if (first === undefined) return;
  if (rest.length === 0) settings[first] = value;
  else setAt((settings[first] ??= {}) as typeof settings, rest, value);
};

/** All of it as Claude Code takes it. Of two that say the same thing the later one counts, and of two agents the first. */
export const givenBy = (hands: readonly Hand[]): Given => {
  const of = <Gives extends Hand["gives"]>(gives: Gives) =>
    hands.filter(
      (one): one is Extract<Hand, { readonly gives: Gives }> =>
        one.gives === gives,
    );
  const styles = of("style").slice(-1);
  const settings: Record<string, unknown> = {};
  for (const { path, value } of of("setting")) setAt(settings, path, value);
  const env = Object.fromEntries(of("env").map((one) => [one.name, one.value]));
  const hooks: Record<string, Fields[]> = {};
  for (const { event, group } of of("hooks")) (hooks[event] ??= []).push(group);
  const rules = (list: "ask" | "deny"): readonly string[] => [
    ...new Set(
      of("rule")
        .filter((one) => one.list === list)
        .map((one) => one.rule),
    ),
  ];
  return {
    hooks,
    settings: {
      ...settings,
      ...Object.fromEntries(
        styles.map((one) => ["outputStyle", `${PLUGIN}:${one.name}`]),
      ),
      ...filled({
        enabledPlugins: Object.fromEntries(
          of("plugin").map((one) => [one.name, one.value]),
        ),
        env,
        permissions: filled({ deny: rules("deny"), ask: rules("ask") }),
      }),
    },
    servers: Object.fromEntries(
      of("server").map((one) => [one.name, one.server]),
    ),
    agents: Object.fromEntries(
      [...of("agent")].reverse().map((one) => [one.name, one.agent]),
    ),
    skills: of("skill"),
    styles,
    words: of("words").map((one) => one.text),
    folders: [...new Set(of("folder").map((one) => one.path))],
  };
};
