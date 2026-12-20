import { describe, expect, test } from "bun:test";

import {
  countShownOf,
  hostPicksOf,
  lengthOf,
  lengthPartsOf,
} from "./setting-kinds";
import { NO_SSH_HOSTS } from "./set-up";

describe("a count, as the settings page shows it", () => {
  test("shows the number kept, between its least and its most; a kept value that is no number shows the least", () => {
    const most = { kind: "count", least: 1, most: 100 } as const;
    expect([countShownOf(8, most), countShownOf("8", most)]).toEqual([
      { value: 8, least: 1, most: 100 },
      { value: 1, least: 1, most: 100 },
    ]);
  });
});

describe("a length of time, as the settings page shows it", () => {
  test("is shown in hours and minutes, never in milliseconds, and a kept value that is no number shows none", () => {
    expect([
      lengthPartsOf(7_200_000),
      lengthPartsOf(5_400_000),
      lengthPartsOf(60_000),
      lengthPartsOf(90_500),
      lengthPartsOf("2h"),
    ]).toEqual([
      { hours: 2, minutes: 0 },
      { hours: 1, minutes: 30 },
      { hours: 0, minutes: 1 },
      { hours: 0, minutes: 2 },
      { hours: 0, minutes: 0 },
    ]);
  });

  test("set in hours and minutes, it is kept in milliseconds", () => {
    expect([
      lengthOf({ hours: 2, minutes: 0 }),
      lengthOf({ hours: 1, minutes: 30 }),
      lengthOf({ hours: 0, minutes: 45 }),
    ]).toEqual([7_200_000, 5_400_000, 2_700_000]);
  });
});

describe("an ssh host, as the settings page offers it", () => {
  const hosts = (names: readonly string[], notes: readonly string[]) =>
    ({ kind: "read", hosts: { hosts: names, notes } }) as const;

  test("offers the hosts of ~/.ssh/config, the chosen one marked, and names the chosen one on the press", () => {
    expect(hostPicksOf(hosts(["devbox", "studio"], []), "studio")).toEqual({
      word: "studio",
      rows: [
        { host: "devbox", chosen: false },
        { host: "studio", chosen: true },
      ],
      notes: [],
    });
  });

  test("with none chosen the press asks for one; a kept host the config no longer names is said, and still named on the press", () => {
    expect([
      hostPicksOf(hosts(["devbox"], []), "").word,
      hostPicksOf(hosts(["devbox"], []), "gone"),
    ]).toEqual([
      "Choose a host",
      {
        word: "gone",
        rows: [{ host: "devbox", chosen: false }],
        notes: ["gone is not in ~/.ssh/config on this machine."],
      },
    ]);
  });

  test("says it is reading, says a refusal whole, and says when the config names no host, with the reader's own notes", () => {
    expect([
      hostPicksOf({ kind: "reading" }, ""),
      hostPicksOf(
        { kind: "refused", why: "the link to the daemon is down" },
        "",
      ),
      hostPicksOf(hosts([], []), ""),
      hostPicksOf(
        hosts(
          ["devbox"],
          [
            "~/.ssh/config includes files more than 8 deep, so those are not read.",
          ],
        ),
        "devbox",
      ).notes,
    ]).toEqual([
      {
        word: "Choose a host",
        rows: [],
        notes: ["Reading ~/.ssh/config on this machine."],
      },
      {
        word: "Choose a host",
        rows: [],
        notes: ["the link to the daemon is down"],
      },
      { word: "Choose a host", rows: [], notes: [NO_SSH_HOSTS] },
      ["~/.ssh/config includes files more than 8 deep, so those are not read."],
    ]);
  });
});
