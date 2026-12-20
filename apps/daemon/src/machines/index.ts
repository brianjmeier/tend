import type { Pipe } from "../../../../packages/pipe/src/index";
import type { MachineId, World } from "../../../../packages/world/src/index";
import {
  linkServing,
  type Link,
  type LinkCredential,
  type Served,
} from "../link/index";
import type { Report } from "../scope/task";

export type Links = {
  add(machine: MachineId, pipe: Pipe): Link;
  remove(machine: MachineId): void;
  get(machine: MachineId): Link | null;
  linked(): readonly MachineId[];
};

type Held = { readonly link: Link; readonly stop: AbortController };

export const linksServing = (
  credential: LinkCredential,
  serves: Served,
  world: Pick<World, "clock">,
  report: Report,
  life: AbortSignal,
): Links => {
  const held = new Map<MachineId, Held>();
  return {
    add: (machine, pipe) => {
      const found = held.get(machine);
      if (found !== undefined) return found.link;
      const stop = new AbortController();
      const added = linkServing(
        machine,
        pipe,
        credential,
        serves,
        world,
        report,
        AbortSignal.any([life, stop.signal]),
      );
      held.set(machine, { link: added, stop });
      return added;
    },
    remove: (machine) => {
      held.get(machine)?.stop.abort();
      held.delete(machine);
    },
    get: (machine) => held.get(machine)?.link ?? null,
    linked: () => [...held.keys()],
  };
};
