import { describe, expect, test } from "bun:test";

import { tendJobId } from "../../../../packages/protocol/src/index";
import { refusesNothing } from "../../../../packages/tend/src/declare";
import type { MachineId } from "../../../../packages/world/src/index";
import {
  LINKED_SETTING,
  linkedTwiceRefusal,
  MACHINES_LINKED,
  namedOnce,
  readLinked,
} from "./linked";

describe("the machine you sit ats.linked setting", () => {
  test("it is Tend's own json setting, an empty map until the person names a machine", () => {
    expect(LINKED_SETTING).toEqual({
      shownOn: "page",
      job: tendJobId("machines"),
      id: MACHINES_LINKED,
      label: "Linked machines",
      default: {},
      control: { kind: "json" },
      critical: {
        why: "it lets Tend reach and run on another machine",
        runs: "never",
      },
      refuses: refusesNothing,
    });
    expect(String(MACHINES_LINKED)).toBe("machines.linked");
  });

  test("it reads as each machine and the ssh host alias that reaches it", () => {
    expect(
      readLinked({ devbox: "tend-devbox", "vm-2": "ubuntu@vm2.internal" }),
    ).toEqual({
      kind: "read",
      linked: new Map([
        ["devbox" as MachineId, "tend-devbox"],
        ["vm-2" as MachineId, "ubuntu@vm2.internal"],
      ]),
    });
    expect(readLinked({})).toEqual({ kind: "read", linked: new Map() });
  });

  test("a value that is not a map from names to hosts is refused in words", () => {
    const why =
      'machines.linked must map each machine\'s name to the ssh host that reaches it, as { "devbox": "devbox-host" }';
    for (const value of [
      null,
      "devbox",
      ["devbox"],
      3,
      { devbox: 3 },
      { devbox: { host: "tend-devbox" } },
    ])
      expect(readLinked(value)).toEqual({ kind: "refused", why });
  });

  test("a name that is not a machine's is refused naming it", () => {
    expect(readLinked({ "dev box": "tend-devbox" })).toEqual({
      kind: "refused",
      why: "machines.linked names dev box, which is not a machine's name: letters, digits, dots and dashes, at most 64",
    });
  });

  test("Home's own name is refused: Home does not link to itself", () => {
    expect(readLinked({ local: "tend-local" })).toEqual({
      kind: "refused",
      why: "machines.linked names local, which is this machine, the one you sit at: name each other machine by its own name",
    });
  });

  test("a host the ssh pipe would refuse is refused in the pipe's words", () => {
    expect(readLinked({ devbox: "-oProxyCommand=sh" })).toEqual({
      kind: "refused",
      why: "machines.linked: the ssh host of devbox is not a host alias: one of letters, digits and ._@+-, starting with a letter or digit, at most 255 long",
    });
  });

  test("every refusal is said at once", () => {
    const read = readLinked({ local: "a", "dev box": "b", vm: "" });
    expect(read.kind === "refused" ? read.why.split("; ") : []).toHaveLength(3);
  });
});

describe("a machine is linked under one name", () => {
  const twice = (name: string, host: string, holder: string): string =>
    `machines.linked names ${name} for ${host}, which is linked as ${holder} already: a machine is linked under one name`;

  test("a second name for a host that is linked is refused naming the first, also when it is written before it", () => {
    const kept = { devbox: "box-host" };
    expect([
      linkedTwiceRefusal({ ...kept, workbox: "box-host" }, kept),
      linkedTwiceRefusal({ abox: "box-host", ...kept }, kept),
      linkedTwiceRefusal({ devbox: "box-host", workbox: "box-host" }, {}),
      linkedTwiceRefusal({ devbox: "a-host", vm: "a-host" }, { vm: "a-host" }),
    ]).toEqual([
      twice("workbox", "box-host", "devbox"),
      twice("abox", "box-host", "devbox"),
      twice("workbox", "box-host", "devbox"),
      twice("devbox", "a-host", "vm"),
    ]);
  });

  test("another name in place of the first, and another host, are not refused", () => {
    const kept = { devbox: "box-host" };
    expect([
      linkedTwiceRefusal({ workbox: "box-host" }, kept),
      linkedTwiceRefusal({ ...kept, vm: "vm-host" }, kept),
      linkedTwiceRefusal({ ...kept, vm: "someone@box-host" }, kept),
    ]).toEqual([null, null, null]);
  });

  test("names kept twice before may be taken out one at a time, and another machine may be added beside them", () => {
    const kept = { a: "box-host", b: "box-host", c: "box-host" };
    expect([
      linkedTwiceRefusal({ a: "box-host", b: "box-host" }, kept),
      linkedTwiceRefusal({ ...kept, vm: "vm-host" }, kept),
      linkedTwiceRefusal({ ...kept, d: "box-host" }, kept),
    ]).toEqual([null, null, twice("d", "box-host", "a")]);
  });

  test("of two names kept for one host the first is linked", () => {
    const read = readLinked({ devbox: "h", vm: "v", workbox: "h" });
    if (read.kind === "refused") throw new Error(read.why);
    const { linked, twice: again } = namedOnce(read.linked, () => false);
    expect([[...linked.keys()], [...again]].map(String)).toEqual([
      "devbox,vm",
      "workbox,devbox",
    ]);
  });
});
