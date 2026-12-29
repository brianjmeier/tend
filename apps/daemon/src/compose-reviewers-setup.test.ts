import { afterEach, describe, expect, test } from "bun:test";
import {
  TendyId,
  SettingId,
  type Answer,
  type Json,
} from "../../../packages/protocol/src/index";
import { NONE } from "../../../packages/programs/src/index";
import { fakeSecretStore } from "./settings/fake";
import {
  buildersInWorld,
  buildersWith,
  cleanupScratch,
  firstData,
  GITHUB_SHED,
  githubStandIn,
  git,
  kindOfBody,
  listedOf,
  pressCard,
  rowsOf,
  rpc,
  rpcAnswer,
  sayOf,
  scratch,
  settingsCard,
  shedCode,
  startUnder,
  tendyToken,
  until,
  type Builders,
  type GitHubStandIn,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const SHELF = "file:///shelf.git";
const GARDEN = "shelf reviews";
const SET_UP = [
  "roles.carry",
  "roles.board",
  "listeners",
  "reviewers.watch",
  "reviewers.guardians",
  "reviewers.autoReviewFor",
  "repository",
];

type Home = {
  readonly daemon: Builders;
  readonly call: (name: string, input: Json) => Promise<Answer>;
};

const homeCarryingReviewers = async (): Promise<Home> =>
  carryingReviewers(
    await buildersWith(
      await scratch(),
      NONE,
      await shedCode(),
      fakeSecretStore(),
    ),
  );

const carryingReviewers = async (daemon: Builders): Promise<Home> => {
  await rpc(daemon, "settings.write", daemon.app, {
    tendy: daemon.home,
    id: "roles.carry",
    path: [],
    value: [{ role: "gardener", toolkit: "reviewers" }],
  });
  daemon.program.play([{ kind: "say", text: "hello" }]);
  const said = await rpc(daemon, "tendies.say", daemon.app, {
    tendy: daemon.home,
    words: "set up reviews",
    id: sayOf("set up reviews"),
    goes: "now",
    files: [],
    pointed: [],
  });
  if (kindOfBody(said.body) !== "done")
    throw new Error(JSON.stringify(said.body));
  await until(
    () => rowsOf(daemon, daemon.home),
    (rows) => rows.some((row) => row.kind === "agent"),
  );
  const token = tendyToken(daemon, daemon.program.launches().length - 1);
  return {
    daemon,
    call: (name, input) =>
      rpcAnswer(daemon, "tools.call", token, { call: name, input }),
  };
};

const gardensOf = async (home: Home): Promise<readonly string[]> => {
  const peers = await home.call("garden.peers", {});
  const all =
    peers.kind === "done"
      ? (peers.done.peers as readonly {
          readonly name: string;
          readonly parent: string | null;
          readonly role: string;
        }[])
      : [];
  return all
    .filter(
      (one) =>
        one.parent === String(home.daemon.home) && one.role === "gardener",
    )
    .map((one) => one.name);
};

const gardenId = async (home: Home): Promise<TendyId> => {
  const peers = await home.call("garden.peers", {});
  const found =
    peers.kind === "done"
      ? (
          peers.done.peers as readonly {
            readonly id: string;
            readonly name: string;
          }[]
        ).find((one) => one.name === GARDEN)
      : undefined;
  if (found === undefined) throw new Error(`${GARDEN} was not started`);
  return found.id as TendyId;
};

const settingsOf = async (home: Home, garden: TendyId) =>
  listedOf(
    await rpcAnswer(home.daemon, "tendies.settings", home.daemon.app, {
      tendy: garden,
    }),
  ).filter(([id]) => SET_UP.includes(id));

const ANSWERS = { machine: "local", repository: SHELF, guardians: "show" };

describe("reviewers.setUp sets up a garden that reviews a repository's pull requests, when Home is asked", () => {
  test("its choices are every repository each machine holds, the garden each would make, and the ways a guardian may take a review", async () => {
    const home = await homeCarryingReviewers();
    const choices = await home.call("reviewers.setUpChoices", {});
    await home.daemon.stop();
    expect(
      choices.kind === "done"
        ? [choices.done.repositories, choices.done.guardians]
        : choices,
    ).toEqual([
      [
        {
          machine: "local",
          machineName: "the machine you sit at",
          repository: SHELF,
          garden: GARDEN,
        },
      ],
      [
        { value: "off", words: "Off: every review is read here" },
        { value: "show", words: "Show who would guard it, and read it here" },
        { value: "hand", words: "Hand it to its guardian" },
      ],
    ]);
  });

  test("it starts the garden, chooses its repository and proposes its settings on one card, Auto Review left off; the person's Change writes them", async () => {
    const home = await homeCarryingReviewers();
    const set = await home.call("reviewers.setUp", ANSWERS);
    const garden = await gardenId(home);
    const card = await settingsCard(home.daemon, home.daemon.home);
    await pressCard(home.daemon, home.daemon.home, card.presses[0]!);
    const after = await settingsOf(home, garden);
    const layout = await rpc(home.daemon, "boards.layout", home.daemon.app, {
      tendy: garden,
      choice: null,
    });
    const asAgent = await rpc(
      home.daemon,
      "boards.layout",
      tendyToken(home.daemon, 0),
      { tendy: garden, choice: null },
    );
    await home.daemon.stop();
    expect(layout.body).toEqual({
      kind: "current",
      component: "reviewers.desk",
    });
    expect(asAgent.status).not.toBe(200);
    expect(set.kind).toBe("done");
    expect(card.words[0]).toBe(`Change 4 settings in ${GARDEN}`);
    expect(after).toEqual([
      ["listeners", "on", false],
      ["repository", SHELF, true],
      [
        "roles.carry",
        [
          { role: "gardener", toolkit: "pr" },
          { role: "gardener", toolkit: "github" },
          { role: "reviewer", toolkit: "review-approval" },
          { role: "gardener", toolkit: "reviewers" },
        ],
        true,
      ],
      [
        "roles.board",
        [
          { role: "gardener", component: "reviewers.desk" },
          { role: "reviewer", component: "reviewers.review" },
        ],
        true,
      ],
      ["reviewers.autoReviewFor", "off", false],
      ["reviewers.watch", true, true],
      ["reviewers.guardians", "show", true],
    ]);
  });

  test("one Gardener watches its own repository after five minutes while Home, its sibling and a child inheriting watch stay off", async () => {
    const github: GitHubStandIn = {
      shown: null,
      asked: [],
      listed: [],
      opened: [],
      tips: new Map(),
      merged: [],
    };
    const daemon = await buildersInWorld(
      await scratch(),
      NONE,
      await shedCode(),
      fakeSecretStore(),
      (world) => githubStandIn(world, github),
    );
    try {
      const home = await carryingReviewers(daemon);
      const sibling = await startUnder(daemon, "gardener", daemon.home);
      const enabled = await rpcAnswer(daemon, "settings.write", daemon.app, {
        tendy: daemon.home,
        id: "reviewers.watch",
        path: [],
        value: true,
      });
      expect(enabled.kind).toBe("done");
      await home.call("reviewers.setUp", ANSWERS);
      const garden = await gardenId(home);
      const card = await settingsCard(daemon, daemon.home);
      await pressCard(daemon, daemon.home, card.presses[0]!);
      const write = async (tendy: TendyId, id: string, value: Json) => {
        const written = await rpcAnswer(daemon, "settings.write", daemon.app, {
          tendy,
          id,
          path: [],
          value,
        });
        if (written.kind !== "done") throw new Error(JSON.stringify(written));
      };
      await write(garden, "repository", GITHUB_SHED);
      await write(daemon.home, "reviewers.watch", false);
      await write(daemon.home, "listeners", "on");
      const child = await startUnder(daemon, "gardener", garden);
      const watchers = async () => {
        const { data } = await firstData(daemon);
        return [daemon.home, sibling, child, garden].map((id) =>
          data.tendies
            .find((entry) => entry.id === id)
            ?.holds?.listeners.find(
              ({ of }) =>
                of.kind === "toolkit" &&
                of.toolkit === "reviewers" &&
                of.id === "look",
            ),
        );
      };
      const ready = await until(watchers, (seen) =>
        seen.every((listener) => listener !== undefined),
      );
      expect(ready.map((listener) => listener?.looked)).toEqual([
        null,
        null,
        null,
        null,
      ]);
      expect(github.listed).toEqual([]);
      daemon.clock.advance(5 * 60_000);
      const looked = await until(
        watchers,
        (seen) =>
          github.listed.length > 0 &&
          seen.every((listener) => listener?.looked != null),
      );
      expect(
        looked.map((listener) => [
          listener?.looked != null,
          listener?.acted != null,
          listener?.failed,
        ]),
      ).toEqual([
        [true, false, null],
        [true, false, null],
        [true, false, null],
        [true, true, null],
      ]);
      expect(github.listed).toEqual([
        { owner: "o", name: "shed", after: null },
      ]);
      expect(github.asked).toEqual([]);
      expect(github.opened).toEqual([]);
    } finally {
      await daemon.stop();
    }
  });

  test("a real origin identifies a watched alias, never a saved grant or folder name", async () => {
    const folder = await scratch();
    await git(["init", "-q"], folder);
    await git(["remote", "add", "origin", "git@github.com:o/shed.git"], folder);
    const home = await homeCarryingReviewers();
    const { daemon } = home;
    try {
      const garden = await startUnder(daemon, "gardener", daemon.home);
      for (const [id, value] of [
        ["repository", folder],
        ["reviewers.watch", true],
        ["reviewers.autoReviewFor", "o/shed"],
      ] as const) {
        expect(
          (
            await rpcAnswer(daemon, "settings.write", daemon.app, {
              tendy: garden,
              id,
              path: [],
              value,
            })
          ).kind,
        ).toBe("done");
      }
      const project = async () => {
        const rows = await rpcAnswer(daemon, "settings.compare", daemon.app, {
          ids: [SettingId.spelled("repository.github")],
        });
        return rows.find((row) => row.garden === garden)?.values[0]?.value;
      };
      expect(await project()).toEqual({ address: folder, project: "o/shed" });
      const before = await gardensOf(home);
      const choices = await home.call("reviewers.setUpChoices", {});
      expect(
        choices.kind === "done" && choices.done.repositories,
      ).toContainEqual({
        machine: "local",
        machineName: "the machine you sit at",
        repository: folder,
        garden: before[0]!,
      });
      const again = await home.call("reviewers.setUp", {
        ...ANSWERS,
        repository: GITHUB_SHED,
      });
      expect(again).toMatchObject({
        kind: "done",
        done: { proposed: before[0] },
      });
      const repair = await settingsCard(daemon, daemon.home);
      expect(repair.presses.length).toBeGreaterThan(0);
      await pressCard(daemon, daemon.home, repair.presses[0]!);
      const kept = await settingsOf(home, garden);
      expect(kept).toContainEqual(["repository", folder, true]);
      expect(kept).toContainEqual(["reviewers.autoReviewFor", "o/shed", true]);
      expect(kept).toContainEqual(["reviewers.guardians", "off", false]);
      expect(kept.find(([id]) => id === "roles.carry")?.[1]).toContainEqual({
        role: "reviewer",
        toolkit: "review-approval",
      });
      expect(await gardensOf(home)).toEqual(before);
      expect(
        await home.call("reviewers.setUp", {
          ...ANSWERS,
          repository: GITHUB_SHED,
        }),
      ).toMatchObject({ kind: "done", done: { setUp: before[0] } });
      expect((await settingsCard(daemon, daemon.home)).presses).toEqual([]);
      await git(
        ["remote", "set-url", "origin", "https://github.com/other/shed"],
        folder,
      );
      expect(await project()).toEqual({
        address: folder,
        project: "other/shed",
      });
      await git(["remote", "remove", "origin"], folder);
      expect(await project()).toEqual({ address: folder, project: null });
    } finally {
      await daemon.stop();
    }
  });

  test("taking down another owner's same-named repository leaves the review garden alone", async () => {
    const home = await homeCarryingReviewers();
    try {
      await home.call("reviewers.setUp", ANSWERS);
      await home.call("reviewers.tearDown", {
        repository: "https://github.com/other/shelf.git",
      });
      expect(await gardensOf(home)).toEqual([GARDEN]);
    } finally {
      await home.daemon.stop();
    }
  });

  test("asked again once it is set up, it starts nothing and proposes nothing", async () => {
    const home = await homeCarryingReviewers();
    await home.call("reviewers.setUp", ANSWERS);
    await pressCard(
      home.daemon,
      home.daemon.home,
      (await settingsCard(home.daemon, home.daemon.home)).presses[0]!,
    );
    const again = await home.call("reviewers.setUp", ANSWERS);
    const gardens = await gardensOf(home);
    const card = await settingsCard(home.daemon, home.daemon.home);
    await home.daemon.stop();
    expect(again.kind === "done" ? again.done.setUp : again).toBe(GARDEN);
    expect([gardens, card.presses]).toEqual([[GARDEN], []]);
  });

  test("a garden of that name started by hand is finished, not started twice", async () => {
    const home = await homeCarryingReviewers();
    await home.call("garden.start", {
      role: "gardener",
      parent: home.daemon.home,
      name: GARDEN,
      brief: "Review shelf.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
    });
    const set = await home.call("reviewers.setUp", ANSWERS);
    const gardens = await gardensOf(home);
    const card = await settingsCard(home.daemon, home.daemon.home);
    await home.daemon.stop();
    expect(set.kind).toBe("done");
    expect([gardens, card.words[0]]).toEqual([
      [GARDEN],
      `Change 4 settings in ${GARDEN}`,
    ]);
  });

  test("a garden of that name that works in another repository is refused, and nothing is proposed", async () => {
    const home = await homeCarryingReviewers();
    await home.call("garden.start", {
      role: "gardener",
      parent: home.daemon.home,
      name: GARDEN,
      brief: "Review shelf.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
    });
    await home.call("garden.chooseRepository", {
      garden: GARDEN,
      repository: SHELF,
    });
    const set = await home.call("reviewers.setUp", {
      ...ANSWERS,
      repository: "file:///other.git",
    });
    const card = await settingsCard(home.daemon, home.daemon.home);
    await home.daemon.stop();
    expect(set.kind).toBe("refused");
    expect(card.presses).toEqual([]);
  });

  test("reviewers.tearDown ends the garden, and asked again ends nothing and refuses nothing", async () => {
    const home = await homeCarryingReviewers();
    await home.call("reviewers.setUp", ANSWERS);
    const down = await home.call("reviewers.tearDown", { repository: SHELF });
    const gardens = await gardensOf(home);
    const again = await home.call("reviewers.tearDown", { repository: SHELF });
    await home.daemon.stop();
    expect([down.kind, gardens, again.kind]).toEqual(["done", [], "done"]);
  });
});

test("a repository opt-in and watch stay local, even when a child has the same repository", async () => {
  const { daemon } = await homeCarryingReviewers();
  try {
    const child = await startUnder(daemon, "gardener", daemon.home);
    const id = SettingId.spelled("reviewers.autoReviewFor");
    const watch = SettingId.spelled("reviewers.watch");
    for (const [key, value] of [
      [watch, true],
      [id, "o/shed"],
    ] as const) {
      expect(
        (
          await rpcAnswer(daemon, "settings.write", daemon.app, {
            tendy: daemon.home,
            id: key,
            path: [],
            value,
          })
        ).kind,
      ).toBe("done");
    }
    const compared = await rpcAnswer(daemon, "settings.compare", daemon.app, {
      ids: [watch, id],
    });
    const values = (garden: TendyId) =>
      Object.fromEntries(
        compared
          .find((row) => row.garden === garden)!
          .values.map((one) => [one.id, one.value]),
      );
    expect(values(daemon.home)).toEqual({ [id]: "o/shed", [watch]: true });
    expect(values(child)).toEqual({ [id]: "off", [watch]: false });
    for (const value of [true, "on", "other"]) {
      expect(
        (
          await rpcAnswer(daemon, "settings.write", daemon.app, {
            tendy: child,
            id,
            path: [],
            value,
          })
        ).kind,
      ).toBe("refused");
    }
  } finally {
    await daemon.stop();
  }
});
