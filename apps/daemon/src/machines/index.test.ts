import { afterEach, describe, expect, test } from "bun:test";

import { fakePipe } from "../../../../packages/pipe/src/fake";
import {
  FAKE_START,
  fakeWorld,
  manualClock,
  seededRandom,
} from "../../../../packages/world/src/fake";
import type { MachineId } from "../../../../packages/world/src/index";
import {
  LISTS_NOTHING,
  farLink,
  mintLinkCredential,
  serveLink,
  servingNothing,
  type Served,
} from "../link/index";
import { appliedOn } from "./applied";
import { farServed } from "./far";
import { linksServing } from "./index";

const devbox = "devbox" as MachineId;
const vm = "vm" as MachineId;
const home = "local" as MachineId;
const reported: string[] = [];
const report = (what: string): void => {
  reported.push(what);
};

afterEach(() => {
  expect(reported).toEqual([]);
  reported.length = 0;
});

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve();
};

const echoing: Served = {
  call: async (_id, _by, _procedure, input) => ({
    kind: "answered",
    value: input,
  }),
  frames: async function* () {},
  listedAt: () => LISTS_NOTHING,
};

const bench = () => {
  const clock = manualClock(FAKE_START);
  const pipe = fakePipe();
  const credential = mintLinkCredential({ random: seededRandom(5n) });
  const life = new AbortController();
  const links = linksServing(
    credential,
    servingNothing(home),
    { clock },
    report,
    life.signal,
  );
  const serve = (machine: MachineId): void => {
    void serveLink(
      pipe.serve(machine),
      home,
      credential,
      echoing,
      { clock },
      report,
      life.signal,
    );
  };
  return { clock, pipe, links, life, serve };
};

describe("the links this daemon holds, one per machine", () => {
  test("a machine added is linked with this daemon start's credential and reads connected once its daemon answers", async () => {
    const { pipe, links, serve, life } = bench();
    serve(devbox);
    const added = links.add(devbox, pipe);
    await settle();
    expect(added.state().kind).toBe("connected");
    expect(links.get(devbox)).toBe(added);
    expect(links.linked()).toEqual([devbox]);
    expect(
      await added.request("r-1", { kind: "person" }, "echo", "hello", null),
    ).toEqual({ kind: "answered", value: "hello" });
    life.abort();
  });

  test("a machine added twice keeps its one link", async () => {
    const { pipe, links, serve, life } = bench();
    serve(devbox);
    const first = links.add(devbox, pipe);
    await settle();
    expect(links.add(devbox, pipe)).toBe(first);
    expect(pipe.opened(devbox)).toEqual(["control"]);
    life.abort();
  });

  test("a machine removed is unlinked: its link is stopped, its calls fault, and it dials no more", async () => {
    const { clock, pipe, links, serve, life } = bench();
    serve(devbox);
    serve(vm);
    const gone = links.add(devbox, pipe);
    links.add(vm, pipe);
    await settle();
    links.remove(devbox);
    expect(links.get(devbox)).toBeNull();
    expect(links.linked()).toEqual([vm]);
    expect(
      await gone.request("r-gone", { kind: "person" }, "echo", "late", null),
    ).toEqual({
      kind: "fault",
      fault: {
        machine: devbox,
        procedure: "echo",
        reason: "the link to devbox was stopped",
        waitMs: null,
      },
    });
    clock.advance(60_000);
    await settle();
    expect(pipe.opened(devbox)).toEqual(["control"]);
    life.abort();
  });

  test("a machine never added has no link", () => {
    const { links, life } = bench();
    expect(links.get(devbox)).toBeNull();
    links.remove(devbox);
    expect(links.linked()).toEqual([]);
    life.abort();
  });
});

describe("what Home serves to the machines it links", () => {
  test("every link serves the one named set, and a call from a machine's far side is given the hand it states", async () => {
    const clock = manualClock(FAKE_START);
    const pipe = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(6n) });
    const life = new AbortController();
    const links = linksServing(
      credential,
      farServed(
        { "machines.who": async (by) => ({ kind: "answered", value: by }) },
        [],
        async function* () {},
        () => [],
        appliedOn({
          files: fakeWorld(FAKE_START).files,
          under: "/tend/applied",
          report,
          machine: devbox,
        }),
        {
          machine: devbox,
          at: () => LISTS_NOTHING,
          caughtUp: async () => true,
        },
      ),
      { clock },
      report,
      life.signal,
    );
    const fromDevbox = farLink(
      pipe.serve(devbox),
      home,
      credential,
      echoing,
      { clock },
      report,
      life.signal,
    ).link;
    const fromVm = farLink(
      pipe.serve(vm),
      home,
      credential,
      echoing,
      { clock },
      report,
      life.signal,
    ).link;
    links.add(devbox, pipe);
    links.add(vm, pipe);
    await settle();
    expect(
      await fromDevbox.request(
        "r-2",
        { kind: "tend" },
        "machines.who",
        null,
        null,
      ),
    ).toEqual({ kind: "answered", value: { kind: "tend" } });
    expect(
      await fromVm.request(
        "r-3",
        { kind: "person" },
        "machines.who",
        { machine: devbox },
        null,
      ),
    ).toEqual({ kind: "answered", value: { kind: "person" } });
    life.abort();
  });
});
