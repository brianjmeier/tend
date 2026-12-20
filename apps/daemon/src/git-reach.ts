import type { Env } from "../../../packages/world/src/index";

export const gitReach = (
  env: Pick<Env, "var">,
): readonly (readonly [string, string])[] => [
  ["PATH", env.var("PATH") ?? "/usr/bin:/bin"],
  ["HOME", env.var("HOME") ?? "/"],
];
