import type { World } from "./index";
import { apartFromAgents, realShareFiles, type OwnProcess } from "./own-share";
import {
  askingMacOS,
  behindTend,
  besideTend,
  type AgentLaunch,
} from "./real-launch";

const LAUNCHD = 1;

/** Says how agents are started so that they cannot hold Tend up. A linked Linux machine gives Tend a share of the processor of its own. On a Mac the agents run behind the Tend that launchd raised. Everywhere else, such as a linked Mac, a Tend started by hand or a Linux Home that systemd runs, both run alike. */
export const launchForAgents = async (
  world: Pick<World, "processes" | "clock" | "env">,
  self: OwnProcess & { readonly parent: number; readonly linked: boolean },
  report: (what: string, error: unknown) => void,
): Promise<AgentLaunch> => {
  if (self.linked) return apartFromAgents(world, realShareFiles, self, report);
  return self.parent === LAUNCHD
    ? behindTend(world, askingMacOS, report)
    : besideTend;
};
