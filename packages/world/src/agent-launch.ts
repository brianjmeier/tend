import type { World } from "./index";
import { apartFromAgents, realShareFiles, type OwnProcess } from "./own-share";
import {
  askingMacOS,
  behindTend,
  besideTend,
  type AgentLaunch,
} from "./real-launch";

const LAUNCHD = 1;

export const launchForAgents = async (
  world: Pick<World, "processes" | "clock" | "env">,
  self: OwnProcess & { readonly parent: number; readonly linked: boolean },
  report: (what: string, error: unknown) => void,
): Promise<AgentLaunch> => {
  if (self.linked) return apartFromAgents(world, realShareFiles, self, report);
  return self.platform === "darwin" && self.parent === LAUNCHD
    ? behindTend(world, askingMacOS, report)
    : besideTend;
};
