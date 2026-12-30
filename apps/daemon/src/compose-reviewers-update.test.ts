import { afterEach, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import {
  isRecord,
  type Answer,
  type Json,
  type TendyId,
} from "../../../packages/protocol/src/index";
import { realWorld } from "../../../packages/world/src/real";
import { partKey } from "./runtime/stores";
import { fakeSecretStore } from "./settings/fake";
import { gardenPart, HOME_PART } from "./settings/index";
import { openWriter, type PartKey } from "./state/index";
import { NONE } from "../../../packages/programs/src/index";
import {
  buildersInWorld,
  callerIn,
  type HomeCaller,
  cleanupScratch,
  FAKE_REPO,
  firstData,
  GITHUB_SHED,
  githubStandIn,
  homeOf,
  linkedPairOn,
  listedOf,
  realBuild,
  pressCard,
  proposalsOf,
  rowsOf,
  rpc,
  rpcAnswer,
  scratch,
  settingsCard,
  SDK,
  shedCode,
  startUnder,
  toldOf,
  until,
  type Daemon,
  type GitHubStandIn,
  type Restarting,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const LOOK_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const OLD = "reviewers.autoReview";
const NEW = "reviewers.autoReviewFor";

type OldOn = "itself" | "Home" | "nowhere";

const write = async (
  daemon: Daemon,
  tendy: TendyId,
  id: string,
  value: Json,
): Promise<Answer> =>
  rpcAnswer(daemon, "settings.write", daemon.app, {
    tendy,
    id,
    path: [],
    value,
  });

const watches = async (daemon: Daemon, garden: TendyId): Promise<void> => {
  const named = await rpc(daemon, "tendies.rename", daemon.app, {
    tendy: garden,
    name: "Shed reviews",
  });
  expect(named.status).toBe(200);
  for (const [id, value] of [
    [
      "roles.carry",
      ["reviewers", "pr", "github"].map((toolkit) => ({
        role: "gardener",
        toolkit,
      })),
    ],
    ["roles.board", [{ role: "gardener", component: "reviewers.desk" }]],
    ["repository", GITHUB_SHED],
    ["reviewers.watch", true],
    ["listeners", "on"],
  ] as const) {
    const written = await write(daemon, garden, id, value as Json);
    if (written.kind !== "done") throw new Error(JSON.stringify(written));
  }
};

const editState = async (
  under: string,
  change: (
    part: (key: PartKey) => Json | null,
  ) => readonly (readonly [PartKey, Json])[],
): Promise<void> => {
  const opened = await openWriter(realWorld(), `${under}/state`, "the test");
  if (opened.kind !== "opened") throw new Error(opened.kind);
  await opened.writer.commit((doc) => new Map(change((key) => doc.part(key))));
  await opened.writer.close();
};

const saveOld = (
  under: string,
  garden: TendyId,
  oldOn: OldOn,
  lookedBefore: boolean,
): Promise<void> =>
  editState(under, (part) => {
    const at = oldOn === "Home" ? HOME_PART : gardenPart(garden);
    const kept = part(at);
    return [
      ...(oldOn === "nowhere"
        ? []
        : [[at, { ...(isRecord(kept) ? kept : {}), [OLD]: true }] as const]),
      ...(lookedBefore
        ? [
            [
              partKey(["tools", "reviewers", `${garden}/board`.toLowerCase()]),
              { repository: "o/shed", pulls: [] },
            ] as const,
          ]
        : []),
    ];
  });

const updated = async (oldOn: OldOn, lookedBefore: boolean) => {
  const github: GitHubStandIn = {
    shown: null,
    asked: [],
    listed: [],
    opened: [],
    tips: new Map(),
    merged: [],
  };
  const first = await buildersInWorld(
    await scratch(),
    NONE,
    await shedCode(),
    fakeSecretStore(),
    (world) => githubStandIn(world, github),
  );
  const garden = await startUnder(first, "gardener", first.home);
  await watches(first, garden);
  await first.stop();
  await saveOld(first.under, garden, oldOn, lookedBefore);
  return {
    daemon: await first.restart(),
    home: first.home,
    garden,
    look: lookOn(github),
  };
};

const cardOf = async (
  daemon: Daemon,
  garden: TendyId,
): Promise<readonly string[]> => (await settingsCard(daemon, garden)).words;

const CARD = (repository: string, now = "off"): readonly string[] => [
  "Change 1 setting in Shed reviews",
  `Automatic reviews: \`${now}\` → \`${repository}\``,
];

const lookOn =
  (github: GitHubStandIn) =>
  async (daemon: Restarting): Promise<void> => {
    const before = github.listed.length;
    await until(
      async () => {
        daemon.clock.advance(LOOK_MS);
        for (let tries = 0; tries < 60; tries += 1) {
          if (github.listed.length > before) return true;
          await new Promise<void>((resolve) => setTimeout(resolve, 5));
        }
        return false;
      },
      (looked) => looked,
    );
  };

const aDayLater = async (
  daemon: Restarting,
  look: (daemon: Restarting) => Promise<void>,
): Promise<void> => {
  daemon.clock.advance(DAY_MS);
  await look(daemon);
  await look(daemon);
};

const boardSays = async (
  daemon: Restarting,
  garden: TendyId,
  words: string,
): Promise<void> => {
  await until(
    async () => {
      daemon.clock.advance(30_000);
      const { data } = await firstData(daemon);
      return JSON.stringify(
        data.tendies
          .find(({ id }) => id === garden)
          ?.readings?.filter(({ source }) => source.name === "reviewers.pulls"),
      );
    },
    (read) => read?.includes(`"o/shed, automatic reviews ${words}"`) === true,
  );
};

const rests = (daemon: Daemon, garden: TendyId) =>
  until(
    () => rpcAnswer(daemon, "tendies.state", daemon.app, { tendy: garden }),
    (state) => state.kind !== "working",
  );

const hears = async (
  daemon: Daemon,
  garden: TendyId,
  words: string,
): Promise<void> => {
  await toldOf(daemon, garden, words);
  await rests(daemon, garden);
};

const answer = async (
  daemon: Daemon,
  garden: TendyId,
  label: "Save" | "Drop",
): Promise<string> => {
  const pressed = await pressCard(daemon, garden, { label });
  if (pressed.kind === "done")
    await hears(daemon, garden, `[tend answer] ${pressed.done.answered}`);
  return pressed.kind;
};

const close = async (daemon: Daemon, garden: TendyId): Promise<void> => {
  const card = await proposalsOf(daemon, garden);
  const closed = await rpc(daemon, "asks.dismiss", daemon.app, {
    ask: card!.id,
  });
  expect(closed.status).toBe(200);
  await hears(daemon, garden, "The person cleared your proposals");
  expect(await proposalsOf(daemon, garden)).toBeNull();
};

const chosen = async (daemon: Daemon, garden: TendyId) =>
  listedOf(
    await rpcAnswer(daemon, "tendies.settings", daemon.app, { tendy: garden }),
  ).find(([id]) => id === NEW);

const oldSwitch = async (daemon: Daemon, garden: TendyId) => {
  const call = await callerIn(daemon, garden);
  const read = await call("settings.read", { garden, find: OLD });
  if (read.kind !== "done") throw new Error(JSON.stringify(read));
  return read.done.settings;
};

const RETIREMENT = [
  "Change 1 setting in Shed reviews",
  "Old automatic reviews: On → Off",
];

test("a second watch with permission owns the review without another migration request", async () => {
  const { daemon, garden, home, look } = await updated("itself", true);
  try {
    const owner = await startUnder(daemon, "gardener", home);
    await watches(daemon, owner);
    expect((await write(daemon, owner, NEW, "O/SHED")).kind).toBe("done");
    await look(daemon);
    await boardSays(daemon, owner, "on");
    expect(await cardOf(daemon, garden)).toEqual([]);
    expect(await cardOf(daemon, owner)).toEqual([]);
  } finally {
    await daemon.stop();
  }
});

test("a garden that reviewed by itself before the update gets the ordinary settings card, once, and Save turns it on for that repository", async () => {
  const at = await updated("itself", true);
  let { daemon } = at;
  const { garden, look } = at;
  try {
    await look(daemon);
    expect(await cardOf(daemon, garden)).toEqual(CARD("o/shed"));
    const card = (await proposalsOf(daemon, garden))!;
    expect(card.wants).toMatchObject({
      questions: [
        {
          options: [{ label: "Save" }, { label: "Drop" }],
          settings: {
            garden,
            rows: [
              {
                id: NEW,
                value: "o/shed",
                now: "`off`",
                says: {
                  label: "Automatic reviews",
                  to: "o/shed",
                  critical: {
                    why: "it posts reviews of pull requests in your name. Each repository needs your yes, also where automatic reviews were on before Tend was updated",
                  },
                },
              },
            ],
          },
        },
      ],
    });
    expect(await chosen(daemon, garden)).toEqual([NEW, "off", false]);
    await boardSays(daemon, garden, "off");
    await look(daemon);
    daemon = await daemon.restart();
    await look(daemon);
    const still = (await proposalsOf(daemon, garden))!;
    expect([still.id, still.version]).toEqual([card.id, card.version]);
    expect(await answer(daemon, garden, "Save")).toBe("done");
    expect(await chosen(daemon, garden)).toEqual([NEW, "o/shed", true]);
    expect(JSON.stringify(await rowsOf(daemon, garden))).toContain(
      "do not propose or ask it again",
    );
    await look(daemon);
    expect(await proposalsOf(daemon, garden)).toBeNull();
    await boardSays(daemon, garden, "on");
  } finally {
    await daemon.stop();
  }
});

test("Drop leaves automatic reviews off in a garden that took the old switch from Home, and it is never asked again", async () => {
  const at = await updated("Home", true);
  let { daemon } = at;
  const { garden, home, look } = at;
  try {
    await look(daemon);
    expect(await cardOf(daemon, garden)).toEqual(CARD("o/shed"));
    expect(await proposalsOf(daemon, home)).toBeNull();
    expect(await answer(daemon, garden, "Drop")).toBe("done");
    await look(daemon);
    expect(await cardOf(daemon, garden)).toEqual(RETIREMENT);
    expect(await answer(daemon, garden, "Drop")).toBe("done");
    daemon = await daemon.restart();
    await aDayLater(daemon, look);
    expect(await proposalsOf(daemon, garden)).toBeNull();
    expect(await chosen(daemon, garden)).toEqual([NEW, "off", false]);
    expect(await oldSwitch(daemon, garden)).toMatchObject([
      { id: OLD, now: true, here: null },
    ]);
    await boardSays(daemon, garden, "off");
  } finally {
    await daemon.stop();
  }
});

test("a card left past its time approves nothing and is still the only one", async () => {
  const { daemon, garden, look } = await updated("itself", true);
  try {
    await look(daemon);
    const card = (await proposalsOf(daemon, garden))!;
    daemon.clock.advance(3 * 24 * 60 * 60_000);
    await look(daemon);
    expect((await proposalsOf(daemon, garden))?.id).toBe(card.id);
    expect(await chosen(daemon, garden)).toEqual([NEW, "off", false]);
  } finally {
    await daemon.stop();
  }
});

for (const [why, oldOn, lookedBefore] of [
  ["set up since the update, under a Home where it was on", "Home", false],
  ["that had it off", "nowhere", true],
] as const)
  test(`a garden ${why} is asked nothing, also after its own first look`, async () => {
    const { daemon, garden, look } = await updated(oldOn, lookedBefore);
    try {
      await look(daemon);
      await look(daemon);
      expect(await proposalsOf(daemon, garden)).toBeNull();
      expect(await chosen(daemon, garden)).toEqual([NEW, "off", false]);
    } finally {
      await daemon.stop();
    }
  });

type Set = readonly { readonly id: string; readonly value: Json }[];

const GUARDIANS_SHOWN: Set = [{ id: "reviewers.guardians", value: "show" }];

const proposing = async (
  daemon: Daemon,
  garden: TendyId,
  set: Set,
): Promise<HomeCaller["call"]> => {
  const call = await callerIn(daemon, garden);
  const proposed = await call("settings.change", {
    garden,
    changes: set.map((one) => ({ ...one, was: null })),
  });
  expect(proposed.kind).toBe("done");
  await rests(daemon, garden);
  return call;
};

test("a proposal of the garden's agent that waits is left alone, and automatic reviews are asked about after it", async () => {
  const { daemon, garden, look } = await updated("itself", true);
  try {
    await proposing(daemon, garden, GUARDIANS_SHOWN);
    await look(daemon);
    await look(daemon);
    expect((await cardOf(daemon, garden))[1]).toMatch(/Guardians/);
    expect(await answer(daemon, garden, "Drop")).toBe("done");
    await look(daemon);
    expect(await cardOf(daemon, garden)).toEqual(CARD("o/shed"));
  } finally {
    await daemon.stop();
  }
});

const gone = async (daemon: Daemon, garden: TendyId): Promise<void> => {
  await until(
    () => proposalsOf(daemon, garden),
    (card) => card === null,
  );
};

const OTHER_REPOSITORY: Set = [
  { id: NEW, value: "o/barn" },
  { id: "pr.adrLabel", value: "o/shed" },
];

const LOST: readonly (readonly [
  string,
  (daemon: Daemon, garden: TendyId) => Promise<unknown>,
])[] = [
  ["the person closes it", close],
  [
    "the agent withdraws it",
    async (daemon, garden) =>
      (await callerIn(daemon, garden))("settings.withdraw", {}),
  ],
  [
    "the agent replaces it and withdraws that",
    async (daemon, garden) =>
      (await proposing(daemon, garden, GUARDIANS_SHOWN))(
        "settings.withdraw",
        {},
      ),
  ],
  [
    "the agent replaces it and the person closes that",
    async (daemon, garden) => {
      await proposing(daemon, garden, GUARDIANS_SHOWN);
      await close(daemon, garden);
    },
  ],
  ...(["Save", "Drop"] as const).map(
    (label) =>
      [
        `the agent replaces it and the person's ${label} is for that`,
        async (daemon: Daemon, garden: TendyId) => {
          await proposing(daemon, garden, GUARDIANS_SHOWN);
          expect(await answer(daemon, garden, label)).toBe("done");
        },
      ] as const,
  ),
  [
    "the agent replaces it with another repository, and names this one in another setting",
    async (daemon, garden) => {
      await proposing(daemon, garden, OTHER_REPOSITORY);
      expect(await answer(daemon, garden, "Drop")).toBe("done");
    },
  ],
];

for (const [how, loses] of LOST)
  test(`when ${how}, the question is asked again after a day, once, until its own Drop`, async () => {
    const { daemon, garden, look } = await updated("itself", true);
    try {
      await look(daemon);
      expect(await cardOf(daemon, garden)).toEqual(CARD("o/shed"));
      await loses(daemon, garden);
      await gone(daemon, garden);
      await look(daemon);
      await look(daemon);
      expect(await proposalsOf(daemon, garden)).toBeNull();
      expect(await chosen(daemon, garden)).toEqual([NEW, "off", false]);
      await aDayLater(daemon, look);
      expect(await cardOf(daemon, garden)).toEqual(CARD("o/shed"));
      expect(await answer(daemon, garden, "Drop")).toBe("done");
      await look(daemon);
      expect(await cardOf(daemon, garden)).toEqual(RETIREMENT);
      expect(await answer(daemon, garden, "Drop")).toBe("done");
      await aDayLater(daemon, look);
      expect(await proposalsOf(daemon, garden)).toBeNull();
    } finally {
      await daemon.stop();
    }
  });

for (const isSeen of [true, false])
  test(`with the conversation lost ${isSeen ? "after" : "before"} a look saw the Drop, the question ${isSeen ? "stays answered" : "is asked again after a day"}`, async () => {
    const at = await updated("itself", true);
    let { daemon } = at;
    const { garden, look } = at;
    try {
      await look(daemon);
      expect(await answer(daemon, garden, "Drop")).toBe("done");
      if (isSeen) {
        await look(daemon);
        expect(await cardOf(daemon, garden)).toEqual(RETIREMENT);
        expect(await answer(daemon, garden, "Drop")).toBe("done");
      }
      await daemon.stop();
      await rm(`${daemon.under}/conversations/${garden}`, { recursive: true });
      daemon = await daemon.restart();
      await look(daemon);
      expect(await proposalsOf(daemon, garden)).toBeNull();
      await aDayLater(daemon, look);
      expect(await cardOf(daemon, garden)).toEqual(
        isSeen ? [] : CARD("o/shed"),
      );
    } finally {
      await daemon.stop();
    }
  });

for (const [label, now] of [
  ["Save", "o/shed"],
  ["Drop", "off"],
] as const)
  test(`${label} on the card about a repository the garden left allows nothing in the one it works in now, which is asked about next`, async () => {
    const { daemon, garden, look } = await updated("Home", true);
    try {
      await look(daemon);
      const barn = "https://github.com/o/barn.git";
      const moved = await write(daemon, garden, "repository", barn);
      expect(moved.kind).toBe("done");
      await look(daemon);
      expect(await cardOf(daemon, garden)).toEqual(CARD("o/shed"));
      expect(await answer(daemon, garden, label)).toBe("done");
      expect((await chosen(daemon, garden))?.[1]).toBe(now);
      await look(daemon);
      expect(await cardOf(daemon, garden)).toEqual(CARD("o/barn", now));
      expect(await answer(daemon, garden, "Save")).toBe("done");
      expect(await chosen(daemon, garden)).toEqual([NEW, "o/barn", true]);
      await look(daemon);
      expect(await proposalsOf(daemon, garden)).toBeNull();
    } finally {
      await daemon.stop();
    }
  });

const KEPT = (garden: TendyId) =>
  partKey(["tools", "reviewers", `${garden}/keep-reviewing`.toLowerCase()]);

test("upgrade reminder regression: a real Drop identifies a repository beyond 120 characters", async () => {
  const { daemon, garden, look } = await updated("itself", true);
  const repository = `${"orchard-".repeat(4)}grove/${"seedlings-".repeat(9)}bed`;
  try {
    expect(repository.length).toBeGreaterThan(120);
    expect(
      (
        await write(
          daemon,
          garden,
          "repository",
          `https://github.com/${repository}.git`,
        )
      ).kind,
    ).toBe("done");
    await look(daemon);
    expect(await cardOf(daemon, garden)).toEqual(CARD(repository));
    expect(await answer(daemon, garden, "Drop")).toBe("done");
    expect(
      (
        await write(
          daemon,
          garden,
          "repository",
          `https://github.com/${repository.toUpperCase()}.git`,
        )
      ).kind,
    ).toBe("done");
    await look(daemon);
    expect(await cardOf(daemon, garden)).toEqual(RETIREMENT);
    expect(await answer(daemon, garden, "Drop")).toBe("done");
    await aDayLater(daemon, look);
    expect(await proposalsOf(daemon, garden)).toBeNull();
    const another = `${repository.slice(0, -1)}s`;
    expect(
      (
        await write(
          daemon,
          garden,
          "repository",
          `https://github.com/${another}.git`,
        )
      ).kind,
    ).toBe("done");
    await look(daemon);
    expect(await cardOf(daemon, garden)).toEqual(CARD(another));
    expect(await chosen(daemon, garden)).toEqual([NEW, "off", false]);
  } finally {
    await daemon.stop();
  }
});

test("upgrade reminder regression: a future timestamp cannot silence the next proposal", async () => {
  const at = await updated("itself", true);
  let { daemon } = at;
  const { garden, look } = at;
  try {
    await daemon.stop();
    await editState(daemon.under, () => [
      [KEPT(garden), { "O/Shed": daemon.clock.now() + 365 * DAY_MS }],
    ]);
    daemon = await daemon.restart();
    await look(daemon);
    expect(await cardOf(daemon, garden)).toEqual(CARD("o/shed"));
    const card = (await proposalsOf(daemon, garden))!;
    await look(daemon);
    expect((await proposalsOf(daemon, garden))?.id).toBe(card.id);
    expect(await chosen(daemon, garden)).toEqual([NEW, "off", false]);
  } finally {
    await daemon.stop();
  }
});

for (const action of ["Close", "Drop"] as const)
  test(`after the clock moves back, ${action} still applies to the open reminder`, async () => {
    const { daemon, garden, look } = await updated("itself", true);
    try {
      await look(daemon);
      expect(await cardOf(daemon, garden)).toEqual(CARD("o/shed"));
      daemon.clock.stepWall(-DAY_MS);
      if (action === "Drop") await answer(daemon, garden, "Drop");
      else await close(daemon, garden);
      await look(daemon);
      if (action === "Drop")
        expect(await cardOf(daemon, garden)).toEqual(RETIREMENT);
      else {
        expect(await proposalsOf(daemon, garden)).toBeNull();
        await aDayLater(daemon, look);
        expect(await cardOf(daemon, garden)).toEqual(CARD("o/shed"));
      }
      expect(await chosen(daemon, garden)).toEqual([NEW, "off", false]);
    } finally {
      await daemon.stop();
    }
  });

test("a clock rollback after closing a reminder starts one fresh delay, not another question", async () => {
  const { daemon, garden, look } = await updated("itself", true);
  try {
    await look(daemon);
    await close(daemon, garden);
    await look(daemon);
    daemon.clock.stepWall(-12 * LOOK_MS);
    await look(daemon);
    expect(await proposalsOf(daemon, garden)).toBeNull();
    await aDayLater(daemon, look);
    expect(await cardOf(daemon, garden)).toEqual(CARD("o/shed"));
  } finally {
    await daemon.stop();
  }
});

test("upgrade reminder regression: closing a day-old card starts a fresh daily delay", async () => {
  const at = await updated("itself", true);
  let { daemon } = at;
  const { garden, look } = at;
  try {
    await look(daemon);
    daemon.clock.advance(2 * DAY_MS);
    await close(daemon, garden);
    await look(daemon);
    expect(await proposalsOf(daemon, garden)).toBeNull();
    daemon = await daemon.restart();
    await look(daemon);
    expect(await proposalsOf(daemon, garden)).toBeNull();
    await aDayLater(daemon, look);
    expect(await cardOf(daemon, garden)).toEqual(CARD("o/shed"));
    expect(await chosen(daemon, garden)).toEqual([NEW, "off", false]);
  } finally {
    await daemon.stop();
  }
});

for (const oldOn of ["itself", "Home"] as const)
  test(`upgrade reminder regression: declining proposes retirement of the old switch from ${oldOn}, only Save writes it here`, async () => {
    const { daemon, garden, home, look } = await updated(oldOn, true);
    try {
      await look(daemon);
      expect(await answer(daemon, garden, "Drop")).toBe("done");
      await look(daemon);
      expect(await cardOf(daemon, garden)).toEqual(RETIREMENT);
      expect(await oldSwitch(daemon, garden)).toMatchObject([
        { id: OLD, now: true, here: oldOn === "itself" ? true : null },
      ]);
      expect(await chosen(daemon, garden)).toEqual([NEW, "off", false]);
      expect(await answer(daemon, garden, "Save")).toBe("done");
      expect(await oldSwitch(daemon, garden)).toMatchObject([
        { id: OLD, now: false, here: false },
      ]);
      expect(await oldSwitch(daemon, home)).toMatchObject([
        { id: OLD, now: oldOn === "Home" },
      ]);
      expect(await chosen(daemon, garden)).toEqual([NEW, "off", false]);
      await aDayLater(daemon, look);
      expect(await proposalsOf(daemon, garden)).toBeNull();
    } finally {
      await daemon.stop();
    }
  });

test("upgrade reminder regression: retirement waits behind another proposal, including across a restart", async () => {
  const at = await updated("itself", true);
  let { daemon } = at;
  const { garden, look } = at;
  try {
    await look(daemon);
    expect(await answer(daemon, garden, "Drop")).toBe("done");
    await proposing(daemon, garden, GUARDIANS_SHOWN);
    const card = (await proposalsOf(daemon, garden))!;
    await look(daemon);
    daemon = await daemon.restart();
    await look(daemon);
    const still = (await proposalsOf(daemon, garden))!;
    expect([still.id, still.version]).toEqual([card.id, card.version]);
    expect(await oldSwitch(daemon, garden)).toMatchObject([
      { id: OLD, now: true },
    ]);
    expect(await answer(daemon, garden, "Drop")).toBe("done");
    await look(daemon);
    expect(await cardOf(daemon, garden)).toEqual(RETIREMENT);
    expect(await chosen(daemon, garden)).toEqual([NEW, "off", false]);
  } finally {
    await daemon.stop();
  }
});

test("Tend stopping between noting the question and proposing it asks a day later, not never", async () => {
  const at = await updated("itself", true);
  let { daemon } = at;
  const { garden, look } = at;
  try {
    await daemon.stop();
    await editState(daemon.under, () => [
      [KEPT(garden), { "o/shed": daemon.clock.now() }],
    ]);
    daemon = await daemon.restart();
    await look(daemon);
    expect(await proposalsOf(daemon, garden)).toBeNull();
    await aDayLater(daemon, look);
    expect(await cardOf(daemon, garden)).toEqual(CARD("o/shed"));
  } finally {
    await daemon.stop();
  }
});

test("a choice the person makes in Settings while the card waits stands, and nothing is asked after it", async () => {
  const { daemon, garden, look } = await updated("itself", true);
  try {
    await look(daemon);
    expect((await write(daemon, garden, NEW, "off")).kind).toBe("done");
    await until(
      () => answer(daemon, garden, "Drop"),
      (kind) => kind === "done",
    );
    await look(daemon);
    expect(await cardOf(daemon, garden)).toEqual(RETIREMENT);
    expect(await answer(daemon, garden, "Drop")).toBe("done");
    expect((await write(daemon, garden, NEW, null)).kind).toBe("done");
    await look(daemon);
    expect(await proposalsOf(daemon, garden)).toBeNull();
  } finally {
    await daemon.stop();
  }
});

test("a garden that ends takes its card with it", async () => {
  const { daemon, garden, look } = await updated("itself", true);
  try {
    await look(daemon);
    const ended = await rpc(daemon, "tendies.end", daemon.app, {
      tendy: garden,
      why: "done",
    });
    expect(ended.status).toBe(200);
    await until(
      () => proposalsOf(daemon, garden),
      (card) => card === null,
    );
  } finally {
    await daemon.stop();
  }
});

test("the old switch cannot be turned on again, by the person either", async () => {
  const { daemon, garden } = await updated("nowhere", true);
  try {
    expect((await write(daemon, garden, OLD, true)).kind).toBe("refused");
  } finally {
    await daemon.stop();
  }
});

test("a garden on a linked machine is asked about on this computer, and Save is kept where it runs", async () => {
  const pair = await linkedPairOn(
    await shedCode(),
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "dialing",
  );
  try {
    const garden = await startUnder(
      pair.home,
      "gardener",
      await homeOf(pair.home),
      "devbox",
    );
    await watches(pair.home, garden);
    const { under } = pair.far();
    await pair.stopFar();
    await saveOld(under, garden, "itself", true);
    await pair.restartFar();
    await pair.clock.until(
      2 * LOOK_MS,
      () => proposalsOf(pair.home, garden),
      (card) => card !== null,
    );
    expect(await cardOf(pair.home, garden)).toEqual(CARD("o/shed"));
    expect(await answer(pair.home, garden, "Save")).toBe("done");
    expect(await chosen(pair.far(), garden)).toEqual([NEW, "o/shed", true]);
  } finally {
    await pair.stop();
  }
});
