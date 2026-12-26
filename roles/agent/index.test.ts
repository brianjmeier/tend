import { describe, expect, test } from "bun:test";

import { actsFor } from "tend";
import { garden } from "tend/testing";

import gardenToolkit from "../../toolkits/garden/index";
import messagesToolkit from "../../toolkits/messages/index";
import tendyToolkit from "../../toolkits/tendy/index";
import builder from "../builder/index";
import gardener from "../gardener/index";
import agent from "./index";

describe("the Agent, the general role a Tendy wears to do what its brief asks", () => {
  test("an Agent mails the Tendy that started it, by the name it is told is above it", async () => {
    const g = garden({
      toolkits: [gardenToolkit, tendyToolkit, messagesToolkit],
      roles: [gardener, builder, agent],
    });
    const starter = g.wear("builder");
    await starter.call("garden.start", {
      role: "agent",
      parent: actsFor(starter.caller),
      name: "Trace the shelf module",
      brief: "trace the shelf module and mail me what you find as you go",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
    });
    const started = g.record().starts.at(-1)!;
    const starterName = g.roster
      .roster()
      .entries.find((entry) => entry.id === actsFor(starter.caller))!.name;
    const mailed = await g.tendOf(started.tendy).call("messages.mail", {
      to: starterName,
      body: "the shelf module reads its rows twice",
    });
    expect([started.role, mailed.kind, g.record().mails.at(-1)]).toEqual([
      "agent",
      "done",
      {
        by: { kind: "tendy", tendy: started.tendy },
        to: actsFor(starter.caller),
        body: "the shelf module reads its rows twice",
      },
    ] as never);
  });
});
