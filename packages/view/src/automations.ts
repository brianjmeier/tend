import type { Automations, TendyId } from "../../protocol/src/index";
import type { Data } from "./index";

export const automationsIn = (data: Data, garden: TendyId): Automations =>
  data.automations.find((one) => one.garden === garden)?.automations ?? "off";

export const automationsSaidIn = (
  data: Data,
  garden: TendyId,
): Automations | null => {
  const parent =
    data.tendies.find((tendy) => tendy.id === garden)?.parent ?? null;
  const own = automationsIn(data, garden);
  return parent === null || automationsIn(data, parent) !== own ? own : null;
};
