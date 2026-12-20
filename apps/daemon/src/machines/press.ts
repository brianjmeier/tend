import type {
  Answer,
  LinkState as WireLinkState,
  MachineVerb,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import type { MachineId } from "../../../../packages/world/src/index";
import type { Link, LinkState } from "../link/index";

export const wireLink = (state: LinkState): WireLinkState => {
  if (state.kind === "connected") return { kind: "connected" };
  if (state.kind === "signed-out") return { kind: "signedOut" };
  return { kind: "down", since: state.since };
};

export type Pressed = {
  readonly machine: MachineId;
  readonly link: Link;
  readonly starting: boolean;
  restart(): Promise<Answer>;
};

export const press = async (
  verb: Exclude<MachineVerb, "stop" | "start" | "forceStop">,
  on: Pressed,
): Promise<Answer> => {
  const { machine } = on;
  if (verb === "reconnect") {
    on.link.redial();
    return done("redialled", machine);
  }
  if (verb === "restart")
    return on.starting
      ? refused("invalid", `${machine}'s daemon is being started already`)
      : on.restart();
  if (verb === "reload")
    return refused(
      "invalid",
      `${machine}'s daemon cannot be reloaded: a daemon on another machine has no reload call yet; Restart starts it again`,
    );
  return refused(
    "invalid",
    `${machine} cannot be synced: this Tend stages no builds on other machines yet`,
  );
};
