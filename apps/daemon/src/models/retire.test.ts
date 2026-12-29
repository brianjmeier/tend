import { expect, test } from "bun:test";
import {
  decodeWith,
  modelDefault,
  providerChoice,
  list,
  type Json,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Doc, PartKey } from "../state/index";
import { retireOrders } from "./retire";
import { resolveProviders } from "./providers";
import { ANYTHING } from "./routing";

test("opening pre-provider state requires a new choice, never broadens a restriction or silently removes Safety", () => {
  const home = partKey(["settings", "home"]),
    tendy = partKey(["models", "tendies", "ash"]),
    side = partKey(["models", "tendies", "ash", "choices"]);
  const parts = new Map<PartKey, Json>([
    [
      home,
      {
        "models.ladders": [{ name: "EU" }],
        programs: [],
        "models.banned": [{ model: "opus", on: { kind: "pool", pool: "EU" } }],
      },
    ],
    [
      tendy,
      {
        pin: { on: { kind: "ladder", ladder: "EU" } },
        over: null,
        landing: null,
        retry: null,
        wanted: null,
        warnedOff: null,
      },
    ],
    [side, { choices: {} }],
  ]);
  const doc: Doc = {
    revision: 1,
    keys: () => [...parts.keys()],
    part: (key) => parts.get(key) ?? null,
  };
  const when = "2026-12-29T12:00:00.000Z";
  for (const [key, value] of retireOrders(doc, when))
    value === null ? parts.delete(key) : parts.set(key, value);
  const settings = parts.get(home) as Record<string, Json>;
  expect(settings["models.ladders"]).toBeUndefined();
  expect(settings["models.banned"]).toEqual([
    { model: "opus", on: { kind: "everywhere" } },
  ]);
  expect(decodeWith(providerChoice, settings["gate.reviewer"]).kind).toBe(
    "decoded",
  );
  const defaults = decodeWith(list(modelDefault), settings["models.defaults"]);
  if (defaults.kind !== "decoded") throw Error(defaults.why);
  const lock = defaults.value[0]!.lock!;
  expect(lock).toBeTruthy();
  const plan = resolveProviders({
    machine: lock.machine,
    role: null,
    defaults: defaults.value,
    personal: null,
    matches: [],
    entries: [
      {
        account: { program: lock.account.program, credential: { kind: "own" } },
        billing: "subscription",
        lockable: true,
        instance: null,
        catalog: [],
      },
    ],
    restriction: () => null,
    fence: ANYTHING,
    ban: () => null,
  });
  expect(plan.routes).toEqual([]);
  expect(parts.get(tendy)).toMatchObject({
    pin: { on: { kind: "choice", lock }, by: { kind: "person" } },
    turn: null,
    over: null,
  });
  expect(parts.has(side)).toBe(false);
  expect(retireOrders(doc, when).size).toBe(0);
});
