import { describe, expect, test } from "bun:test";

import type { Call } from "../../../../../../packages/client/src/index";
import { TendyId } from "../../../../../../packages/protocol/src/index";
import { settingsReaders, settingsStore } from "../../../settings/readers";
import { NOWHERE } from "../../../shell/tabs";
import { gardenPlaces, PLACE_CALLS_NONE, placeCallsOn } from "./places";

const UNCALLED: Call = (async () => {
  throw new Error("nothing is asked of a machine this window is not on");
}) as Call;

describe("whether a reviewer can start, read from a window on no machine", () => {
  test("says so in the window's own machine words", async () => {
    expect(
      await placeCallsOn(UNCALLED, null).served(TendyId.spelled("t-moss")),
    ).toEqual({
      kind: "refused",
      why: "This window is not on a machine, so whether a reviewer can start cannot be read here.",
    });
  });
});

test("settings lookups keep the first matching garden and leave all choices in order", () => {
  const home = TendyId.spelled("t-home");
  const moss = TendyId.spelled("t-moss");
  const fern = TendyId.spelled("t-fern");
  const first = {
    id: moss,
    name: "Moss",
    machine: "devbox",
    around: [moss, home],
  };
  let reads = 0;
  const machines: string[] = [];
  const places = gardenPlaces(
    {
      ...PLACE_CALLS_NONE,
      folders: (id, machine) => {
        machines.push(machine);
        return PLACE_CALLS_NONE.folders(id, machine);
      },
    },
    {
      home,
      homeOn: "desk",
      gardens: [
        {
          ...first,
          get id() {
            reads++;
            return moss;
          },
        },
        {
          id: moss,
          name: "Other",
          machine: "remote",
          around: [moss, fern, home],
        },
      ],
      secrets: "",
      satAt: "",
      machines: [],
      roles: [],
      mapRoles: [],
      now: 0,
      viewer: { timeZone: "UTC", locale: "en-US" },
    },
    settingsReaders(
      settingsStore(),
      () => {
        throw new Error("unexpected read");
      },
      async () => true,
    ),
    () => NOWHERE,
  );
  const before = reads;
  expect(places.atOf(moss)).toEqual({
    id: moss,
    name: "Moss",
    home: false,
    around: [moss, home],
  });
  expect(places.atOf(home)).toEqual({
    id: home,
    name: "Home",
    home: true,
    around: [home],
  });
  expect(places.atOf(fern)).toEqual({
    id: fern,
    name: fern,
    home: false,
    around: [fern],
  });
  const row = places.rowAtOf(moss);
  expect(row.facts.gardens.map((one) => one.label)).toEqual([
    "Home",
    "Moss",
    "Other",
  ]);
  expect(row.name).toBe("Moss");
  expect(places.rowAtOf(home).name).toBe("Home");
  expect(places.rowAtOf(fern).name).toBe(fern);
  expect(machines).toEqual(["devbox", "desk", "desk"]);
  expect(reads).toBe(before);
});
