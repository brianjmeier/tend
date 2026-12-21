import {
  AUTOMATIONS_DEFAULT,
  SettingId,
  type Automations,
} from "../../packages/protocol/src/index";
import { Daemons, type Harness } from "./harness";
import { waitsOn, type ModuleId } from "./modules";
import { homeTendy, PERSON } from "./steps";

export type Scenario = {
  readonly name: string;
  readonly proves: string;
  readonly needs: readonly ModuleId[];
  readonly waitsFor: readonly string[];
  readonly daemons: "one" | "two";
  readonly automations: Automations;
  run(daemons: Daemons): Promise<void>;
};

export type Arming =
  | { readonly kind: "waits"; readonly on: string }
  | { readonly kind: "armed"; readonly run: () => Promise<void> };

const waitWords = (
  missing: readonly ModuleId[],
  waitsFor: readonly string[],
  harness: Harness | null,
): readonly string[] => {
  const named = [...missing, ...waitsFor];
  return harness === null ? [...named, "the harness"] : named;
};

export const arm = (
  scenario: Scenario,
  harness: Harness | null,
  wired: readonly ModuleId[],
): Arming => {
  const missing = waitWords(
    waitsOn(scenario.needs, wired),
    scenario.waitsFor,
    harness,
  );
  if (harness === null || missing.length > 0)
    return { kind: "waits", on: missing.join(", ") };
  return {
    kind: "armed",
    run: async () => {
      const daemons = await Daemons[scenario.daemons](harness);
      try {
        if (scenario.automations !== AUTOMATIONS_DEFAULT)
          await daemons.daemon(0).call(
            "settings.write",
            {
              tendy: await homeTendy(daemons.daemon(0)),
              id: SettingId.spelled("automations"),
              path: [],
              value: scenario.automations,
            },
            PERSON,
          );
        await scenario.run(daemons);
        const unplayed = daemons.unplayed();
        if (unplayed.length > 0)
          throw new Error(
            `${scenario.name} ended with its script unplayed: ${unplayed.join("; ")}`,
          );
      } finally {
        await daemons.stop();
      }
    },
  };
};

export const titleOf = (scenario: Scenario, arming: Arming): string =>
  arming.kind === "waits"
    ? `${scenario.name} waits on ${arming.on}`
    : `${scenario.name}: ${scenario.proves}`;
