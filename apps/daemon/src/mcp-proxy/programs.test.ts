import { expect, test } from "bun:test";
import { WITHOUT } from "../../../../packages/programs/src/project-settings";
import { ADAPTERS } from "../../../../packages/programs/src/adapters";
import {
  TendyId,
  type McpProxyServer,
} from "../../../../packages/protocol/src/index";
import { done } from "../../../../packages/tend/src/answers";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import { programMcps } from "./programs";

const server: McpProxyServer = {
  name: "notes",
  url: "https://notes.example/mcp",
  pinned: [],
  signIn: { kind: "registers" },
};
const alias = { host: "notes.example", name: "alias" } as const;

const launching = () => {
  let configured: readonly McpProxyServer[] = [server];
  const ready = Promise.withResolvers<void>();
  const mcps = programMcps({
    world: fakeWorld(FAKE_START).world,
    machine: "local",
    adapters: {
      ...ADAPTERS,
      pi: {
        ...ADAPTERS.pi,
        mcps: async () => {
          await ready.promise;
          return [alias];
        },
      },
    },
    settings: {
      here: () => ({
        chosen: [{ program: "pi", host: alias.host }],
        default: [],
      }),
      add: async () => done("written", true),
    },
    programs: () => [],
    servers: () => configured,
  });
  return {
    mcps,
    ready,
    remove: () => {
      configured = [];
    },
    launch: () =>
      mcps.forLaunch(TendyId.spelled("t-person"), "pi", {
        cwd: "/work",
        account: null,
        project: {
          read: {
            brings: { kind: "none", at: null },
            notUsed: [],
            renamed: [],
          },
          use: WITHOUT,
        },
      }),
  };
};

test("removing a Tend connection while the program is being checked keeps the program's connection available", async () => {
  const { launch, remove, ready } = launching();
  const result = launch();
  remove();
  ready.resolve();
  expect(await result).toEqual([]);
});

test("a launch with only approved duplicates does not schedule a fresh check of every program", async () => {
  const { mcps, launch, ready } = launching();
  ready.resolve();
  const before = mcps.changes.sequence();
  expect(await launch()).toEqual([alias]);
  expect(mcps.changes.sequence()).toBe(before);
});
