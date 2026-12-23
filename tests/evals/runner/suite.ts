import type { Role } from "../../../packages/tend/src/role";
import type { Inventory } from "./role";
import type { Author, Launch, Settings } from "./models";
import type { Grade, Rubric } from "./replay";

export type Options = {
  config?: string;
  compare?: boolean;
  candidate?: boolean;
  id?: string;
  limit?: string;
  repeat?: string;
  model?: string;
  reader?: string;
};
export type Arm = {
  name: string;
  reference?: boolean;
  omitSkill?: string;
  onlyTool?: string;
};
type Scenario = { id: string };
type Context = {
  author: Author;
  settings: Settings;
  dir: string;
  image: string;
  probes: string[];
  inventory: Inventory;
};
type Definition<S extends Scenario, R> = {
  name: string;
  role: Role;
  carries?: readonly string[];
  version: number;
  scenarios: readonly S[];
  arms?: (options: Options) => Arm[];
  group: (s: S) => string;
  launch: (s: S, arm: Arm) => Launch;
  probes: (s: S) => string[];
  capture: (s: S, c: Context) => Promise<R>;
  validate: (s: S, record: R, probes: string[], image: boolean) => void;
  grade: (s: S, record: R, rubric: Rubric) => Grade;
  blocked: (record: R) => string[];
};
// Erase only at the registry boundary. A suite owns both sides of its payload.
export function defineSuite<S extends Scenario, R>(d: Definition<S, R>) {
  return {
    name: d.name,
    role: d.role,
    carries: d.carries ?? [],
    version: d.version,
    scenarios: d.scenarios as readonly Scenario[],
    arms: d.arms ?? ((): Arm[] => [{ name: "full" }]),
    plan: (scenario: Scenario, arm: Arm) => ({
      group: d.group(scenario as S),
      probes: d.probes(scenario as S),
      launch: d.launch(scenario as S, arm),
    }),
    capture: (scenario: Scenario, c: Context): Promise<unknown> =>
      d.capture(scenario as S, c),
    validate: (
      scenario: Scenario,
      r: unknown,
      probes: string[],
      image: boolean,
    ) => d.validate(scenario as S, r as R, probes, image),
    grade: (scenario: Scenario, r: unknown, v: Rubric) =>
      d.grade(scenario as S, r as R, v),
    blocked: (r: unknown) => d.blocked(r as R),
  };
}
export type Suite = ReturnType<typeof defineSuite>;
