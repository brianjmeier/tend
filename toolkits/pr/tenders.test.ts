import { done, refused, type Answer, type TendyId } from "tend";
import { contract, garden, type Garden } from "tend/testing";

import { HOLDING } from "./fixtures";

type Entry = ReturnType<Garden["roster"]["roster"]>["entries"][number];

const fakeHolding: contract.MakeHoldingBench = async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  const seen = new Map<TendyId, Entry>();
  const noted = (): void => {
    g.roster.roster().entries.forEach((entry) => seen.set(entry.id, entry));
  };
  const restore = async (tendy: TendyId): Promise<Answer> => {
    const entry = seen.get(tendy);
    if (entry === undefined)
      return refused("gone", `${tendy} was never seen on the fake roster`);
    if (g.roster.roster().entries.some((one) => one.id === tendy))
      return refused(
        "invalid",
        `${entry.name} has not ended, so there is nothing to restore`,
      );
    g.roster.put(entry);
    return done("restored", tendy);
  };
  return {
    home: g.home,
    http: g.world.http,
    processes: g.world.processes,
    wear: g.wear,
    tendOf: (tendy) => {
      noted();
      return g.tendOf(tendy);
    },
    press: (call, input) => {
      noted();
      return g.press(g.home).call(call, input);
    },
    advance: g.advance,
    acted: g.acted,
    letters: async (tendy) =>
      g
        .record()
        .mails.filter((one) => one.to === tendy)
        .map((one) => one.body),
    carry: async (garden, role, toolkit) => g.carry(garden, role, toolkit),
    choose: g.choose,
    endByPerson: async (tendy) => {
      noted();
      await g.leave(tendy, { kind: "person" });
      return done("ended", tendy);
    },
    restore,
    started: async (role) =>
      g.record().starts.filter((one) => one.role === role).length,
    restart: async () => g.restart(),
    published: g.published,
  };
};

contract.holders(fakeHolding, HOLDING);
