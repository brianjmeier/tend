import type { World } from "../../world/src/index";
import type { Host, Opening } from "./tend";

const INSIDE_HOST: ReadonlySet<PropertyKey> = new Set<keyof Host>([
  "archived",
  "board",
  "calls",
  "covered",
  "described",
  "items",
  "lastWrote",
  "linked",
  "listeners",
  "noteFacts",
  "offered",
  "openAsks",
  "opensRole",
  "pressable",
  "refused",
  "roster",
  "setting",
  "sources",
  "startable",
  "step",
  "supervises",
  "threads",
  "troubleOpen",
  "troubles",
]);

const INSIDE_WORLD: ReadonlySet<PropertyKey> = new Set<keyof World>([
  "clock",
  "crypto",
  "env",
  "gauges",
  "ids",
  "program",
  "random",
]);

const watching = <T extends object>(
  target: T,
  inside: ReadonlySet<PropertyKey>,
  went: () => void,
): T =>
  new Proxy(target, {
    get: (from, key) => {
      if (!inside.has(key)) went();
      return Reflect.get(from, key);
    },
  });

export const watchingOutside = (
  opening: Opening,
  went: () => void,
): Opening => {
  const { resources } = opening;
  return {
    ...opening,
    host: watching(opening.host, INSIDE_HOST, went),
    world: watching(opening.world, INSIDE_WORLD, went),
    resources:
      resources &&
      ((...asked) => {
        went();
        return resources(...asked);
      }),
  };
};
