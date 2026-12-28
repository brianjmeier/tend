import {
  BuildId,
  type DaemonHealth,
} from "../../../../../packages/protocol/src/index";
import { refused } from "../../../../../packages/tend/src/answers";
import type { Data } from "../../../../../packages/view/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  manualClock,
} from "../../../../../packages/world/src/fake";
import type { Serve } from "../../../../../packages/world/src/index";
import { serve, type Handler } from "../../serve/index";
import { pulse } from "../../serve/pulse";
import {
  fingerprintOf,
  phone,
  phoneKeys,
  phoneTurnOf,
  type Phone,
  type PhoneKeys,
} from "../index";
import { sealedClient, type SealedClient } from "./phone";
import {
  meddlingRelay,
  type InProcessRelay,
  type Meddle,
} from "../../../../relay/test-support/recording";
import { eventually } from "./waits";
import { relayHereIn } from "./relay-here";
import { NOTHING_REACHED } from "./reach";

export const RELAY = "https://relay.test";
export const FOLDER = "/daemon/phone";
export const HEALTH: DaemonHealth = {
  status: "ready",
  instance: "instance-1",
  build: BuildId.spelled("relay-test.1"),
  startedAt: "2026-11-23T09:00:00.000Z",
};
export const NO_DATA: Data = {
  roles: [],
  tendies: [],
  asks: [],
  answered: [],
  drawn: [],
  pages: [],
  threads: [],
  waiting: [],
  machines: [],
  automations: [],
  repositories: [],
  descriptions: [],
  views: [],
  appearances: [],
  homesAway: [],
  moves: [],
  machineRoles: [],
  snoozes: [],
  backyards: [],
};

export type FrontDoor = {
  readonly app: string;
  readonly data: Data;
  readonly procedures: readonly Handler[];
};

export const frontDoor = (door: FrontDoor, served: string[]): Serve => {
  const inner = serve({
    clock: manualClock(FAKE_START),
    drew: () => {},
    held: (_name, work) => work(),
    holds: async () => ({
      kind: "whole",
      status: 403,
      headers: [],
      body: new Uint8Array(),
    }),
    health: HEALTH,
    app: door.app,
    holder: () => null,
    procedures: door.procedures,
    mcp: {
      waiting: () => null,
      list: async () => [],
      call: async () => refused("invalid", "no tools"),
    },
    data: () => door.data,
    startingBoards: () => [],
    live: () => ({
      kind: "refused",
      error: "unknown",
      why: "nothing to follow",
    }),
    terminal: () => ({ kind: "refused", error: "invalid", why: "no terminal" }),
    pulse: pulse(),
    closing: new AbortController().signal,
  });
  return (asked) => {
    served.push(asked.path);
    return inner(asked);
  };
};

export type Answering = {
  readonly fake: FakeWorld;
  readonly relay: InProcessRelay;
  readonly owner: Phone;
  readonly served: string[];
  readonly fingerprint: string;
  readonly keys: PhoneKeys;
  phone(): Promise<SealedClient>;
  pipes(): string;
  code(): Promise<string>;
};

export const answering = async (
  meddle: Meddle,
  door: FrontDoor,
): Promise<Answering> => {
  const fake = fakeWorld(FAKE_START);
  const { crypto } = fake.world;
  const relay = meddlingRelay(
    fake.lines,
    RELAY,
    { clock: fake.clock, random: fake.world.random, crypto },
    meddle,
  );
  const served: string[] = [];
  const owner = phone({
    world: fake.world,
    folder: FOLDER,
    serve: frontDoor(door, served),
    app: door.app,
    reach: NOTHING_REACHED,
    relayHere: relayHereIn(fake.world.processes),
    changed: () => {},
    report: () => {},
  });
  await owner.turn(phoneTurnOf("on", RELAY, "off"));
  await eventually(() => owner.state().kind, "up");
  const keys = await phoneKeys(fake.world, FOLDER);
  const fingerprint = await fingerprintOf(fake.world, keys);
  const pipes = (): string => {
    const state = owner.state();
    if (state.kind !== "up") throw new Error("the phone is not up");
    return state.pipes;
  };
  return {
    fake,
    relay,
    owner,
    served,
    fingerprint,
    keys,
    pipes,
    phone: () => sealedClient(fake.lines, crypto, pipes(), fingerprint),
    code: async () => {
      const started = await owner.pair();
      if (started.kind !== "read") throw new Error("pairing did not start");
      return started.answer.code;
    },
  };
};
