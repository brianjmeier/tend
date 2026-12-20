import { routeIdOf } from "../../../../../packages/protocol/src/relay";
import type { FakeWorld } from "../../../../../packages/world/src/fake";
import type {
  Line,
  LineDialed,
  LineHeard,
  Lines,
} from "../../../../../packages/world/src/index";
import { relayLink, type PipeDoor, type RelayLink } from "../link";

export type Stalled = {
  readonly url: string;
  readonly heard: LineHeard;
  resolve(dialled: LineDialed): void;
};

export type StalledClose = readonly [string, number, string];

export type StallingLines = {
  readonly lines: Lines;
  readonly pending: Stalled[];
  readonly closed: StalledClose[];
  readonly said: Map<string, string[]>;
  lineNamed(name: string): Line;
};

export const stallingLines = (): StallingLines => {
  const pending: Stalled[] = [];
  const closed: StalledClose[] = [];
  const said = new Map<string, string[]>();
  const lineNamed = (name: string): Line => ({
    send: (message) => {
      said.set(name, [
        ...(said.get(name) ?? []),
        typeof message === "string" ? message : "bytes",
      ]);
      return true;
    },
    close: (code, reason) => {
      closed.push([name, code, reason]);
    },
  });
  const lines: Lines = {
    dial: (url, heard) =>
      new Promise<LineDialed>((resolve) =>
        pending.push({ url, heard, resolve }),
      ),
  };
  return { lines, pending, closed, said, lineNamed };
};

export const stalledLink = async (
  fake: FakeWorld,
  lines: Lines,
  relay: string,
): Promise<RelayLink> => {
  const key = await fake.world.crypto.mint("sign");
  const route = await routeIdOf(fake.world.crypto, key.public);
  if (route === null) throw new Error("a minted key has no route");
  return relayLink({
    relay,
    key,
    route,
    lines,
    clock: fake.clock,
    crypto: fake.world.crypto,
    door: (): PipeDoor => ({ heard: () => {}, ended: () => {} }),
    changed: () => {},
    report: () => {},
  });
};
