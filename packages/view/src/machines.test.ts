import { describe, expect, test } from "bun:test";

import {
  addRegion,
  BuildId,
  lockedBoard,
  own,
  TendyId,
  type Subject,
} from "../../protocol/src/index";
import {
  CATALOGUE,
  FIXTURE_NOW,
  fixture,
  fromDevboxFixture,
  linkDownFixture,
} from "./fake";
import {
  fillBoard,
  gardenFactsOf,
  heardWords,
  homeSettingsWords,
  machineChoices,
  machineWords,
  secretWords,
} from "./fill";
import {
  boardOf,
  type Board,
  type Data,
  type TendyHeaderView,
  type TendyRowView,
} from "./index";
import {
  machineToName,
  buildWords,
  DIALED_WORDS,
  hereMachineOf,
  machineWordsAt,
} from "./machines";

const windowNamed = (data: Data) => machineWordsAt(hereMachineOf(data));

const EMBER = TendyId.spelled("t-ember");
const FERN = TendyId.spelled("t-fern");
const MOSS = TendyId.spelled("t-moss");

const HOME: Subject = { kind: "home" };

const filled = (data: Data, subject: Subject): Board =>
  fillBoard(subject, boardOf(data, subject)!, data, FIXTURE_NOW);

const neverHeard = (data: Data): Data => ({
  ...data,
  machines: data.machines.map((one) =>
    one.kind === "notConnected" ? { ...one, lastConnected: null } : one,
  ),
});

const withHeader = (data: Data, tendy: TendyId): Data => ({
  ...data,
  tendies: data.tendies.map((each) => {
    if (each.id !== tendy) return each;
    const added = addRegion(
      each.board.template,
      {
        id: "tendy",
        title: null,
        component: "tendy-header",
        source: own("garden.tendy"),
      },
      CATALOGUE,
    );
    if (added.kind === "refused") throw new Error(added.reasons.join("\n"));
    return { ...each, board: lockedBoard(added.template) };
  }),
});

const headerOf = (data: Data, tendy: TendyId): TendyHeaderView | null => {
  const board = filled(withHeader(data, tendy), { kind: "tendy", tendy });
  const region = board.regions.find((one) => one.view?.shape === "tendy");
  return region?.view?.shape === "tendy" ? region.view.view : null;
};

const rowsOf = (board: Board): readonly TendyRowView[] => {
  const region = board.regions.find((one) => one.view?.shape === "tendies");
  const rows =
    region?.view?.shape === "tendies" ? region.view.view.tendies : [];
  const all = (each: readonly TendyRowView[]): readonly TendyRowView[] =>
    each.flatMap((row) => [row, ...all(row.started)]);
  return all(rows);
};

describe("the words for a machine", () => {
  test("the machine you sit at is named so from either daemon, wherever Home runs, and any other is its name as given", () => {
    expect([machineWords("local"), machineWords("devbox")]).toEqual([
      "the machine you sit at",
      "devbox",
    ]);
  });

  test("a Tendy's machine is named in a garden unless both are on the machine this window runs on", () => {
    const data = fixture();
    const on = (machine: string) =>
      data.tendies.find((one) => one.machine === machine)!.id;
    expect([
      machineToName(data, on("local"), "local"),
      machineToName(data, on("local"), "devbox"),
      machineToName(data, on("devbox"), "local"),
      machineToName(data, on("devbox"), "devbox"),
    ]).toEqual([false, true, true, true]);
  });

  test("a machine whose link is connected, or the one the daemon runs on, has no words of what was last heard", () => {
    expect([
      heardWords(fixture(), "devbox", FIXTURE_NOW),
      heardWords(fixture(), "local", FIXTURE_NOW),
      heardWords(fromDevboxFixture(), "devbox", FIXTURE_NOW),
    ]).toEqual([null, null, null]);
  });

  test("a machine whose link is down says when it was last heard, and one never heard says so without a time", () => {
    expect([
      heardWords(linkDownFixture(), "devbox", FIXTURE_NOW),
      heardWords(fromDevboxFixture(), "local", FIXTURE_NOW),
      heardWords(neverHeard(linkDownFixture()), "devbox", FIXTURE_NOW),
    ]).toEqual([
      "last heard 5m ago",
      "last heard 5m ago",
      "not heard from yet",
    ]);
  });
});

describe("where a new Tendy can run", () => {
  test("each machine the data names, the one the app is connected to first and marked so, the root's as the machine you sit at", () => {
    expect(
      machineChoices(fixture(), FIXTURE_NOW, windowNamed(fixture())),
    ).toEqual([
      { value: "local", label: "This machine" },
      { value: "devbox", label: "devbox" },
    ]);
    expect(
      machineChoices(
        fromDevboxFixture(),
        FIXTURE_NOW,
        windowNamed(fromDevboxFixture()),
      ),
    ).toEqual([
      { value: "devbox", label: "devbox · this machine" },
      { value: "local", label: "the machine you sit at · last heard 5m ago" },
    ]);
  });

  test("the machine the app is connected to goes by the name the client gives it", () => {
    expect(
      machineChoices(fixture(), FIXTURE_NOW, (machine) =>
        machine === "local" ? DIALED_WORDS : machine,
      ),
    ).toEqual([
      { value: "local", label: "The computer" },
      { value: "devbox", label: "devbox" },
    ]);
  });

  test("a machine whose link is down is still offered, and says so", () => {
    expect(
      machineChoices(
        linkDownFixture(),
        FIXTURE_NOW,
        windowNamed(linkDownFixture()),
      )[1],
    ).toEqual({
      value: "devbox",
      label: "devbox · last heard 5m ago",
    });
    expect(
      machineChoices(
        neverHeard(linkDownFixture()),
        FIXTURE_NOW,
        windowNamed(linkDownFixture()),
      )[1],
    ).toEqual({ value: "devbox", label: "devbox · not heard from yet" });
  });
});

describe("a Tendy on a machine whose link is down", () => {
  test("its row and its header say it is as last heard, and when; no other row does", () => {
    const data = linkDownFixture();
    const rows = rowsOf(filled(data, HOME));
    expect(
      rows
        .filter((row) => row.heard !== null)
        .map((row) => [row.id, row.machine, row.heard]),
    ).toEqual([[EMBER, "devbox", "last heard 5m ago"]]);
    expect([
      headerOf(data, EMBER)?.facts,
      headerOf(data, EMBER)?.heard,
    ]).toEqual([
      ["interrupted by a restart", "in Fern", "on devbox"],
      "last heard 5m ago",
    ]);
  });

  test("a Tendy on the root's machine says so too, where no machine is shown, and so does Home's own header", () => {
    const data = fromDevboxFixture();
    const rows = rowsOf(filled(data, HOME));
    const moss = rows.find((row) => row.id === MOSS);
    const ember = rows.find((row) => row.id === EMBER);
    expect([moss?.machine, moss?.heard, ember?.machine, ember?.heard]).toEqual([
      null,
      "last heard 5m ago",
      "devbox",
      null,
    ]);
    const home = gardenFactsOf(HOME, data, FIXTURE_NOW).header;
    expect([headerOf(data, FERN)?.facts, headerOf(data, FERN)?.heard]).toEqual([
      ["working · quiet 18 min", "in Home", "1 Tendy"],
      "last heard 5m ago",
    ]);
    expect([home.facts, home.heard]).toEqual([
      ["8 Tendies"],
      "last heard 5m ago",
    ]);
  });

  test("a machine never heard says so without a time, and with every link connected no row or header says anything new", () => {
    const never = rowsOf(filled(neverHeard(linkDownFixture()), HOME)).find(
      (row) => row.id === EMBER,
    );
    expect(never?.heard).toBe("not heard from yet");
    expect(
      rowsOf(filled(fixture(), HOME))
        .map((row) => row.heard)
        .filter((one) => one !== null),
    ).toEqual([]);
    expect([
      headerOf(fixture(), EMBER)?.heard,
      gardenFactsOf(HOME, fixture(), FIXTURE_NOW).header.heard,
    ]).toEqual([null, null]);
  });
});

describe("the words of a secret's row", () => {
  test("name the machine the app is connected to when the data names more than one, and stay plain with one", () => {
    const alone = { ...fixture(), machines: fixture().machines.slice(0, 1) };
    expect([
      secretWords(fixture()),
      secretWords(fromDevboxFixture()),
      secretWords(alone),
    ]).toEqual(["Kept on this machine", "Kept on this machine", "Kept"]);
  });
});

describe("the line above Home's settings", () => {
  test("says they are as last heard, and when, while the link to the root's machine is down; says nothing is heard yet from the machine Home runs on, without a time; and is nothing otherwise", () => {
    expect([
      homeSettingsWords(fromDevboxFixture(), FIXTURE_NOW),
      homeSettingsWords(neverHeard(fromDevboxFixture()), FIXTURE_NOW),
      homeSettingsWords(fixture(), FIXTURE_NOW),
      homeSettingsWords(linkDownFixture(), FIXTURE_NOW),
    ]).toEqual([
      "Home's settings as last heard 5m ago.",
      "Nothing is heard yet from the machine you sit at, where Home runs.",
      null,
      null,
    ]);
  });
});

describe("the build a linked machine runs, beside this computer's", () => {
  test("a build that differs from this computer's says so once, with this computer's, and the same version on another build says it is the same version", () => {
    expect([
      buildWords(
        BuildId.spelled("0.1.18+aaaaaaaaaaaa"),
        BuildId.spelled("0.1.19+bbbbbbbbbbbb"),
      ),
      buildWords(
        BuildId.spelled("0.1.19+aaaaaaaaaaaa"),
        BuildId.spelled("0.1.19+bbbbbbbbbbbb"),
      ),
    ]).toEqual([
      "0.1.18, another build than this computer (0.1.19)",
      "0.1.19, the same version as this computer but another build",
    ]);
  });

  test("a build that matches this computer's, or one beside a build not read yet, is the build alone", () => {
    expect([
      buildWords(
        BuildId.spelled("0.1.19+aaaaaaaaaaaa"),
        BuildId.spelled("0.1.19+aaaaaaaaaaaa"),
      ),
      buildWords(BuildId.spelled("0.1.19+aaaaaaaaaaaa"), null),
    ]).toEqual(["0.1.19", "0.1.19"]);
  });
});
