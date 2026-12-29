import type { ListenerSwitch, TendyId } from "../../protocol/src/index";
import type { Data } from "./index";

const listenerSwitchIn = (data: Data, garden: TendyId): ListenerSwitch =>
  data.listenerSwitches.find((one) => one.garden === garden)?.value ?? "off";

export const listenerSwitchShownIn = (
  data: Data,
  garden: TendyId,
): ListenerSwitch | null => {
  const parent =
    data.tendies.find((tendy) => tendy.id === garden)?.parent ?? null;
  const own = listenerSwitchIn(data, garden);
  return parent === null || listenerSwitchIn(data, parent) !== own ? own : null;
};
