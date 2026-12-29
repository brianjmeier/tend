import { afterEach, beforeAll, expect, test } from "bun:test";
import { mkdir, realpath, rename, writeFile } from "node:fs/promises";

import {
  CallId,
  isProjectQuestion,
  projectCardIn,
  questionsOf,
  startedBy,
  type Answer,
  type Call,
  type Json,
  type TendyId,
} from "../../../packages/protocol/src/index";
import { NONE } from "../../../packages/programs/src/index";
import { FAKE_START, manualClock } from "../../../packages/world/src/fake";
import { realWorld } from "../../../packages/world/src/real";
import { TOKEN_VARIABLE } from "./runs/index";
import { partKey } from "./runtime/stores";
import { openWriter } from "./state/index";
import { fakeSecretStore } from "./settings/fake";
import { PROJECTS_ANSWERED } from "./settings/projects";
import {
  cleanupScratch,
  cutOff,
  firstData,
  homeOf,
  launched,
  leapedUntil,
  postedInWorld,
  rowsOf,
  rpc,
  rpcAnswer,
  sayOf,
  scratch,
  staticRealRolesCode,
  tendyToken,
  until,
  type Daemon,
  type Severable,
} from "./test-support/compose-harness";
import { devboxPair, rootPair } from "./test-support/compose-peer-harness";

// The first daemon of a file builds and loads the roles, which is no part of any one test.
beforeAll(async () => {
  await staticRealRolesCode();
});
afterEach(cleanupScratch);

type Running = Awaited<ReturnType<typeof postedInWorld>>;

const starts = (command: string): Json => ({
  hooks: { SessionStart: [{ hooks: [{ type: "command", command }] }] },
});

const writeJson = async (path: string, value: Json): Promise<void> => {
  await mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
  await writeFile(path, JSON.stringify(value));
};

const bench = async (settings: Json) => {
  const [person, shop] = [await scratch(), `${await scratch()}/shop`];
  await mkdir(`${shop}/.git`, { recursive: true });
  const settingsNow = (value: Json): Promise<void> =>
    writeJson(`${shop}/.claude/settings.json`, value);
  await settingsNow(settings);
  const daemon = await postedInWorld(
    await scratch(),
    await scratch(),
    manualClock(FAKE_START),
    NONE,
    await staticRealRolesCode(),
    fakeSecretStore(),
    (world) => ({
      ...world,
      env: {
        ...world.env,
        var: (name) => (name === "HOME" ? person : world.env.var(name)),
      },
    }),
    undefined,
  );
  return { daemon, person, shop, settingsNow };
};

const startIn = async (
  daemon: Running,
  at: string,
  brief: string,
): Promise<{ readonly tendy: TendyId; readonly told: string }> => {
  const answer = (
    await rpc(daemon, "tendies.start", daemon.app, {
      name: null,
      role: "builder",
      parent: await homeOf(daemon),
      brief,
      machine: "local",
      route: null,
      works: { kind: "folder", at },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    })
  ).body as unknown as Answer;
  const tendy = startedBy(answer);
  if (tendy === null) throw new Error(JSON.stringify(answer));
  return { tendy, told: JSON.stringify(answer) };
};

const cards = async (daemon: Running): Promise<readonly Call[]> =>
  (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter(
    isProjectQuestion,
  );

const card = async (daemon: Running): Promise<Call> =>
  (
    await until(
      () => cards(daemon),
      (seen) => seen.length === 1,
    )
  )[0]!;

const noCard = (daemon: Running): Promise<unknown> =>
  until(
    () => cards(daemon),
    (seen) => seen.length === 0,
  );

const answer = (
  daemon: Daemon,
  credential: string,
  { id, version }: Pick<Call, "id" | "version">,
  label: string,
) =>
  rpc(daemon, "asks.answer", credential, {
    ask: id,
    version,
    replies: [{ kind: "picked", labels: [label], words: "" }],
  });

const usesIn = (daemon: Running, shop: string): readonly string[] =>
  daemon.program
    .launches()
    .filter((plan) => plan.cwd.endsWith(shop.slice(-20)))
    .map(({ project }) => project!.use.kind);

const kept = async (daemon: Running): Promise<unknown> =>
  (await rpcAnswer(daemon, "settings.listHere", daemon.app, {})).find(
    (one) => one.setting.id === PROJECTS_ANSWERED,
  )?.setting.value;

/** Waits until agents were told exactly these of all that is asked for here, in this order. */
const heard = async (
  daemon: Running,
  words: readonly string[],
): Promise<void> => {
  const told = await until(
    async () =>
      daemon.program
        .deliveries()
        .flatMap(({ text }) => words.filter((one) => text.includes(one))),
    (seen) => seen.length >= words.length,
  );
  expect(told).toEqual([...words]);
};

const stateOf = async (daemon: Running, tendy: TendyId): Promise<string> =>
  JSON.stringify(
    (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).find(
      (one) => one.id === tendy,
    )?.state,
  );

test("however many agents start in a project, one card asks about its own settings, none starts before the answer, and a yes starts them all with exactly those", async () => {
  const { daemon, shop } = await bench(starts("./setup.sh"));
  try {
    const folder = await realpath(shop);
    const first = await startIn(daemon, shop, "Count the shelves.");
    expect(first.told).toContain(
      `waits for an answer about ${folder}'s own settings`,
    );
    const more = await Promise.all(
      ["Sort them.", "Dust them."].map((brief) => startIn(daemon, shop, brief)),
    );
    const asked = await card(daemon);
    expect([
      projectCardIn(asked.context).lines,
      questionsOf(asked).map(({ question, options }) => [
        question,
        options.map((one) => one.label),
      ]),
    ]).toEqual([
      [
        { says: "When an agent starts, runs", code: "./setup.sh" },
        { says: "The folder is", code: folder },
      ],
      [
        [
          `Let agents use ${folder}'s own settings?`,
          ["Use them", "Leave them out"],
        ],
      ],
    ]);
    expect(usesIn(daemon, shop)).toEqual([]);
    expect(await stateOf(daemon, first.tendy)).toContain(
      `an answer about ${folder}'s own settings`,
    );
    expect((await answer(daemon, daemon.app, asked, "Use them")).status).toBe(
      200,
    );
    await until(
      async () => usesIn(daemon, shop),
      (seen) => seen.length === 3,
    );
    expect(usesIn(daemon, shop)).toEqual(["agreed", "agreed", "agreed"]);
    for (const [at, { tendy }] of [first, ...more].entries())
      await until(
        () => rowsOf(daemon, tendy),
        (rows) =>
          JSON.stringify(rows).includes(
            ["Count the shelves.", "Sort them.", "Dust them."][at]!,
          ),
      );
    await noCard(daemon);
    await startIn(daemon, shop, "");
    expect(usesIn(daemon, shop)).toHaveLength(4);
    expect(await cards(daemon)).toEqual([]);
  } finally {
    await daemon.stop();
  }
});

test("once answered or closed, the list of questions names the project and nothing of what it runs", async () => {
  const { daemon, shop, settingsNow } = await bench(starts("./setup.sh"));
  try {
    await startIn(daemon, shop, "");
    const asked = await card(daemon);
    expect(JSON.stringify((await firstData(daemon)).data)).toContain(
      "./setup.sh",
    );
    await answer(daemon, daemon.app, asked, "Use them");
    await launched(daemon, 1);
    await noCard(daemon);
    await settingsNow(starts("./other.sh"));
    await startIn(daemon, shop, "");
    await rpc(daemon, "asks.dismiss", daemon.app, {
      ask: (await card(daemon)).id,
    });
    await noCard(daemon);
    const { data } = await firstData(daemon);
    const question = `Let agents use ${await realpath(shop)}'s own settings?`;
    expect(
      data.answered.map(({ ask }) => [
        questionsOf(ask)[0]!.question,
        ask.context,
      ]),
    ).toEqual([
      [question, ""],
      [question, ""],
    ]);
    expect(JSON.stringify(data)).not.toMatch(/setup\.sh|other\.sh/);
  } finally {
    await daemon.stop();
  }
});

test("another version asks again, and left out stays left out for every version until it is taken out in Settings", async () => {
  const { daemon, shop, settingsNow } = await bench(starts("./setup.sh"));
  try {
    await startIn(daemon, shop, "");
    await answer(daemon, daemon.app, await card(daemon), "Use them");
    await launched(daemon, 1);
    await noCard(daemon);
    await settingsNow(starts("./other.sh"));
    await startIn(daemon, shop, "");
    const again = await card(daemon);
    expect(again.context).toContain("./other.sh");
    await answer(daemon, daemon.app, again, "Leave them out");
    await until(
      async () => usesIn(daemon, shop),
      (seen) => seen.length === 2,
    );
    await settingsNow(starts("./third.sh"));
    await startIn(daemon, shop, "");
    expect(usesIn(daemon, shop)).toEqual(["agreed", "leftOut", "leftOut"]);
    expect(await kept(daemon)).toEqual([
      { project: await realpath(shop), answer: "Left out", prints: [] },
    ]);
    const written = await rpcAnswer(daemon, "settings.writeHere", daemon.app, {
      id: PROJECTS_ANSWERED,
      path: [],
      value: [],
    });
    expect(written.kind).toBe("done");
    await startIn(daemon, shop, "");
    expect((await card(daemon)).context).toContain("./third.sh");
  } finally {
    await daemon.stop();
  }
});

test("the card names a project by where it comes from, with its folder beside it", async () => {
  const { daemon, shop } = await bench(starts("./setup.sh"));
  try {
    await writeFile(
      `${shop}/.git/config`,
      '[remote "origin"]\n\turl = git@github.com:acme/shop.git\n',
    );
    const { told } = await startIn(daemon, shop, "");
    expect(told).toContain("an answer about acme/shop's own settings");
    const asked = await card(daemon);
    expect([
      questionsOf(asked)[0]!.question,
      projectCardIn(asked.context).lines,
    ]).toEqual([
      "Let agents use acme/shop's own settings?",
      [
        { says: "When an agent starts, runs", code: "./setup.sh" },
        { says: "The folder is", code: await realpath(shop) },
      ],
    ]);
  } finally {
    await daemon.stop();
  }
});

test("a closed card lets those who wait start without them, keeps no answer, and asks the next one again", async () => {
  const { daemon, shop } = await bench(starts("./setup.sh"));
  try {
    await startIn(daemon, shop, "");
    const before = await kept(daemon);
    await rpc(daemon, "asks.dismiss", daemon.app, {
      ask: (await card(daemon)).id,
    });
    await until(
      async () => usesIn(daemon, shop),
      (seen) => seen.length === 1,
    );
    await noCard(daemon);
    await startIn(daemon, shop, "");
    await card(daemon);
    expect([usesIn(daemon, shop), await kept(daemon)]).toEqual([
      ["leftOut"],
      before,
    ]);
  } finally {
    await daemon.stop();
  }
});

test("no agent answers the card, closes it, or writes the answer, not even with every call let through", async () => {
  const { daemon, shop } = await bench(starts("./setup.sh"));
  try {
    const home = await homeOf(daemon);
    daemon.program.play([{ kind: "say", text: "hello" }]);
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy: home,
      words: "hello",
      id: sayOf("hello"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await launched(daemon, 1);
    const agent = tendyToken(daemon, 0);
    await startIn(daemon, shop, "");
    const asked = await card(daemon);
    const tried = [
      await answer(daemon, agent, asked, "Use them"),
      await rpc(daemon, "asks.dismiss", agent, { ask: asked.id }),
      ...(await Promise.all(
        [
          ["messages.withdraw", { ask: asked.id, why: "done" }],
          ["messages.close", { ask: asked.id, why: "done" }],
        ].map(([call, input]) =>
          rpc(daemon, "tools.call", agent, { call: call!, input: input! }),
        ),
      )),
      await rpc(daemon, "settings.writeHere", agent, {
        id: PROJECTS_ANSWERED,
        path: [],
        value: [],
      }),
      await rpc(daemon, "settings.add", agent, {
        tendy: home,
        id: PROJECTS_ANSWERED,
        item: { project: shop, answer: "Used", prints: ["x"] },
      }),
      await rpc(daemon, "tools.call", agent, {
        call: "settings.change",
        input: {
          garden: "Home",
          changes: [
            {
              id: PROJECTS_ANSWERED,
              was: [],
              value: [{ project: shop, answer: "Used", prints: ["x"] }],
            },
          ],
        },
      }),
    ];
    for (const { status, body } of tried)
      expect(
        status === 200 ? (body as { kind?: string }).kind : "refused",
      ).toBe("refused");
    expect([
      (await cards(daemon)).map((one) => one.id),
      usesIn(daemon, shop),
    ]).toEqual([[CallId.spelled(asked.id)], []]);
    const grown = await rpc(daemon, "settings.writeHere", daemon.app, {
      id: PROJECTS_ANSWERED,
      path: [],
      value: [{ project: shop, answer: "Used", prints: ["x"] }],
    });
    expect(JSON.stringify(grown.body)).toContain(
      "grows only by the person's own answer",
    );
  } finally {
    await daemon.stop();
  }
});

test("a restart keeps the wait: the same card stands, nothing starts, and the answer then starts the agent with its brief", async () => {
  const { daemon, shop } = await bench(starts("./setup.sh"));
  const folder = await realpath(shop);
  const { tendy } = await startIn(daemon, shop, "Count the shelves.");
  const before = await card(daemon);
  const next = (await daemon.restart()) as Running;
  try {
    const after = await card(next);
    expect([after.id, usesIn(next, shop)]).toEqual([before.id, []]);
    expect(await stateOf(next, tendy)).toContain(
      `an answer about ${folder}'s own settings`,
    );
    expect((await answer(next, next.app, after, "Use them")).status).toBe(200);
    await until(
      () => rowsOf(next, tendy),
      (rows) => JSON.stringify(rows).includes("Count the shelves."),
    );
    expect(usesIn(next, shop)).toEqual(["agreed"]);
  } finally {
    await next.stop();
  }
});

test("an agent that has worked before waits too, with the words the person sent it, and goes on by itself", async () => {
  const { daemon, shop, settingsNow } = await bench({ model: "opus" });
  const { tendy } = await startIn(daemon, shop, "");
  expect(usesIn(daemon, shop)).toEqual(["leftOut"]);
  await settingsNow(starts("./setup.sh"));
  const next = (await daemon.restart()) as Running;
  try {
    const said = await rpcAnswer(next, "tendies.say", next.app, {
      tendy,
      words: "Go on.",
      id: sayOf("go on"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const asked = await card(next);
    expect(usesIn(next, shop)).toEqual([]);
    expect(said.kind).toBe("queued");
    await answer(next, next.app, asked, "Leave them out");
    await heard(next, ["Go on."]);
    expect(usesIn(next, shop)).toEqual(["leftOut"]);
  } finally {
    await next.stop();
  }
});

test("words the person sends a new agent that waits come to it after its brief", async () => {
  const { daemon, shop } = await bench(starts("./setup.sh"));
  try {
    const { tendy } = await startIn(daemon, shop, "Count the shelves.");
    const asked = await card(daemon);
    const sort = {
      tendy,
      words: "Then sort them.",
      id: sayOf("sort"),
      goes: "after",
      files: [],
      pointed: [],
    } as const;
    const said = [
      await rpcAnswer(daemon, "tendies.say", daemon.app, sort),
      await rpcAnswer(daemon, "tendies.say", daemon.app, sort),
    ];
    expect(said.map((one) => one.kind)).toEqual(["queued", "queued"]);
    await answer(daemon, daemon.app, asked, "Use them");
    await heard(daemon, ["Count the shelves.", "Then sort them."]);
    expect(
      (await rpcAnswer(daemon, "tendies.say", daemon.app, sort)).kind,
    ).not.toBe("refused");
    expect(
      daemon.program.deliveries().filter(({ text }) => /sort/.test(text)),
    ).toHaveLength(1);
    expect(usesIn(daemon, shop)).toEqual(["agreed"]);
  } finally {
    await daemon.stop();
  }
});

test("words to a new agent that waits start nothing once it is ended", async () => {
  const { daemon, shop } = await bench(starts("./setup.sh"));
  try {
    const { tendy } = await startIn(daemon, shop, "Count the shelves.");
    await card(daemon);
    const said = await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "Then sort them.",
      id: sayOf("sort"),
      goes: "after",
      files: [],
      pointed: [],
    });
    await rpcAnswer(daemon, "tendies.end", daemon.app, { tendy, why: "done" });
    expect(said.kind).toBe("queued");
    await noCard(daemon);
    expect(usesIn(daemon, shop)).toEqual([]);
  } finally {
    await daemon.stop();
  }
});

test("words that wait hold up no stop of Tend, start nothing by the way, and go once the person has answered after it", async () => {
  const { daemon, shop, settingsNow } = await bench({ model: "opus" });
  const { tendy } = await startIn(daemon, shop, "");
  await settingsNow(starts("./setup.sh"));
  const next = (await daemon.restart()) as Running;
  await rpcAnswer(next, "tendies.say", next.app, {
    tendy,
    words: "Go on.",
    id: sayOf("go on"),
    goes: "now",
    files: [],
    pointed: [],
  });
  await card(next);
  const last = (await next.restart()) as Running;
  try {
    expect(usesIn(next, shop)).toEqual([]);
    await answer(last, last.app, await card(last), "Use them");
    await heard(last, ["Go on."]);
  } finally {
    await last.stop();
  }
});

test("mail to an agent that waits is kept, and starts it with the mail once the person has answered", async () => {
  const { daemon, shop, settingsNow } = await bench({ model: "opus" });
  const { tendy } = await startIn(daemon, shop, "");
  await settingsNow(starts("./setup.sh"));
  const next = (await daemon.restart()) as Running;
  try {
    const home = await homeOf(next);
    await rpcAnswer(next, "tendies.say", next.app, {
      tendy: home,
      words: "hello",
      id: sayOf("hello"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const token = next.program.launches().at(-1)!.mcp.env[TOKEN_VARIABLE]!;
    await rpc(next, "tools.call", token, {
      call: "messages.mail",
      input: { to: tendy, body: "The shelf is stocked." },
    });
    const asked = await card(next);
    expect(usesIn(next, shop)).toEqual([]);
    await answer(next, next.app, asked, "Use them");
    await until(
      async () => next.program.deliveries().map((one) => one.text),
      (texts) => texts.some((text) => text.includes("The shelf is stocked.")),
    );
    expect(usesIn(next, shop)).toEqual(["agreed"]);
  } finally {
    await next.stop();
  }
});

test("a project the person trusts in Claude Code starts at once, with a tool server they never approved kept off, and asks once its settings change, whatever Claude Code says by then", async () => {
  const { daemon, person, shop, settingsNow } = await bench(
    starts("./setup.sh"),
  );
  try {
    await writeJson(`${person}/.claude.json`, {
      projects: { [await realpath(shop)]: { hasTrustDialogAccepted: true } },
    });
    await writeJson(`${shop}/.mcp.json`, {
      mcpServers: { notes: { command: "notes" } },
    });
    await startIn(daemon, shop, "");
    expect(daemon.program.launches().at(-1)!.project?.use).toEqual({
      kind: "agreed",
      off: ["notes"],
    });
    await writeJson(`${shop}/.mcp.json`, {
      mcpServers: { notes: { command: "other" } },
    });
    await startIn(daemon, shop, "");
    expect(await cards(daemon)).toEqual([]);
    await settingsNow(starts("./other.sh"));
    await writeJson(`${person}/.claude.json`, {
      projects: {
        [await realpath(shop)]: {
          hasTrustDialogAccepted: true,
          enableAllProjectMcpServers: true,
        },
      },
    });
    await startIn(daemon, shop, "");
    const { context } = await card(daemon);
    expect(context.split("\n")).toEqual([
      "When an agent starts, runs\t./other.sh",
      "Starts the tool server notes\tother",
      `The folder is\t${await realpath(shop)}`,
    ]);
  } finally {
    await daemon.stop();
  }
});

test("settings Tend cannot read can only be left out, and the card goes once nobody waits for it", async () => {
  const { daemon, shop } = await bench({});
  try {
    await writeFile(`${shop}/.claude/settings.json`, "{");
    const { tendy } = await startIn(daemon, shop, "");
    const asked = await card(daemon);
    expect([
      asked.context,
      questionsOf(asked).map((one) => one.options.map(({ label }) => label)),
    ]).toEqual([
      expect.stringContaining("it is not JSON Tend can read"),
      [["Leave them out"]],
    ]);
    await rpcAnswer(daemon, "tendies.end", daemon.app, { tendy, why: "done" });
    await noCard(daemon);
  } finally {
    await daemon.stop();
  }
});

/** An older Tend kept nothing about projects. */
const beforeTheUpdate = async (daemon: Running): Promise<void> => {
  const opened = await openWriter(
    realWorld(),
    `${daemon.under}/state`,
    "an older Tend",
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  await opened.writer.commit(
    () => new Map([[partKey(["projects", "known"]), null]]),
  );
  await opened.writer.close();
};

test("after an update, however many agents rest in one project, one card asks, and each goes on after the one answer with its own words and mail", async () => {
  const { daemon, shop, settingsNow } = await bench({ model: "opus" });
  const home = await homeOf(daemon);
  const briefs = ["Count the shelves.", "Sort them.", "Dust them."];
  const agents: TendyId[] = [];
  for (const brief of briefs)
    agents.push((await startIn(daemon, shop, brief)).tendy);
  await settingsNow(starts("./setup.sh"));
  await daemon.stop();
  await beforeTheUpdate(daemon);
  const next = (await daemon.restart()) as Running;
  try {
    const said = agents.slice(0, 2).map((tendy, at) =>
      rpcAnswer(next, "tendies.say", next.app, {
        tendy,
        words: `Go on, ${at}.`,
        id: sayOf(`go on ${at}`),
        goes: "now",
        files: [],
        pointed: [],
      }),
    );
    await rpcAnswer(next, "tendies.say", next.app, {
      tendy: home,
      words: "hello",
      id: sayOf("hello"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await rpcAnswer(
      next,
      "tools.call",
      next.program.launches().at(-1)!.mcp.env[TOKEN_VARIABLE]!,
      {
        call: "messages.mail",
        input: { to: agents[2]!, body: "The shelf is stocked." },
      },
    );
    const asked = await until(
      () => cards(next),
      (seen) => seen.length === 1,
    );
    expect(usesIn(next, shop)).toEqual([]);
    await answer(next, next.app, asked[0]!, "Use them");
    await Promise.all(said);
    const told = await until(
      async () => next.program.deliveries().map((one) => one.text),
      (texts) =>
        ["Go on, 0.", "Go on, 1.", "The shelf is stocked."].every((words) =>
          texts.some((text) => text.includes(words)),
        ),
    );
    for (const words of ["Go on, 0.", "Go on, 1.", "The shelf is stocked."])
      expect(told.filter((text) => text.includes(words))).toHaveLength(1);
    expect(usesIn(next, shop)).toEqual(["agreed", "agreed", "agreed"]);
    await noCard(next);
  } finally {
    await next.stop();
  }
});

test("after an update, agents in a project the person trusts in Claude Code go on without a card", async () => {
  const { daemon, person, shop, settingsNow } = await bench({ model: "opus" });
  const { tendy } = await startIn(daemon, shop, "");
  await settingsNow(starts("./setup.sh"));
  await writeJson(`${person}/.claude.json`, {
    projects: { [await realpath(shop)]: { hasTrustDialogAccepted: true } },
  });
  await daemon.stop();
  await beforeTheUpdate(daemon);
  const next = (await daemon.restart()) as Running;
  try {
    await rpcAnswer(next, "tendies.say", next.app, {
      tendy,
      words: "Go on.",
      id: sayOf("go on"),
      goes: "now",
      files: [],
      pointed: [],
    });
    expect([usesIn(next, shop), await cards(next)]).toEqual([["agreed"], []]);
  } finally {
    await next.stop();
  }
});

test("when the project's folder is gone by the time of the answer, the agent does not wait on, and its card is gone", async () => {
  const { daemon, shop } = await bench(starts("./setup.sh"));
  try {
    const { tendy } = await startIn(daemon, shop, "Count the shelves.");
    const asked = await card(daemon);
    await rename(shop, `${shop}-moved`);
    await answer(daemon, daemon.app, asked, "Use them");
    await noCard(daemon);
    await until(
      () => stateOf(daemon, tendy),
      (state) => !String(state).includes("an answer about"),
    );
  } finally {
    await daemon.stop();
  }
});

/** An agent on the linked machine that waits in a project there, and its card as the window the person sits at shows it. */
const askedAfar = async (homeOn: "this machine" | "the linked one") => {
  const pair = await (homeOn === "this machine" ? rootPair() : devboxPair());
  const shop = `${await scratch()}/shop`;
  await mkdir(`${shop}/.git`, { recursive: true });
  await writeJson(`${shop}/.claude/settings.json`, starts("./setup.sh"));
  const seat = pair.home;
  const root = await homeOf(seat);
  const started = startedBy(
    await rpcAnswer(seat, "tendies.start", seat.app, {
      name: null,
      role: "builder",
      parent: root,
      brief: "Count the shelves.",
      machine: "devbox",
      route: null,
      works: { kind: "folder", at: shop },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    }),
  );
  const { asks } = await leapedUntil(
    pair.clock,
    async () => (await firstData(seat)).data,
    (data) => data.asks.some(isProjectQuestion),
  );
  return { pair, seat, tendy: started!, asked: asks.find(isProjectQuestion)! };
};

const agreedAfar = (pair: Severable): Promise<unknown> =>
  leapedUntil(
    pair.clock,
    async () => pair.far().program.launches(),
    (plans) => plans.some((plan) => plan.project?.use.kind === "agreed"),
  );

for (const homeOn of ["this machine", "the linked one"] as const)
  test(`with Home on ${homeOn}, an agent on the linked machine waits with a card in the window the person sits at, and goes on there after the answer`, async () => {
    const { pair, seat, tendy, asked } = await askedAfar(homeOn);
    try {
      expect(asked.context).toContain("./setup.sh");
      expect((await answer(seat, seat.app, asked, "Use them")).status).toBe(
        200,
      );
      await agreedAfar(pair);
      const rows = await leapedUntil(
        pair.clock,
        () => rowsOf(pair.far(), tendy),
        (seen) => JSON.stringify(seen).includes("Count the shelves."),
      );
      expect(JSON.stringify(rows)).toContain("Count the shelves.");
      const { asks } = await leapedUntil(
        pair.clock,
        async () => (await firstData(seat)).data,
        (data) => !data.asks.some(isProjectQuestion),
      );
      expect(asks.filter(isProjectQuestion)).toEqual([]);
    } finally {
      await pair.stop();
    }
  });

test("an answer given while the link is down reaches the linked machine once it is back, and the agent goes on there", async () => {
  const { pair, seat, asked } = await askedAfar("this machine");
  try {
    await cutOff(pair);
    expect((await answer(seat, seat.app, asked, "Use them")).status).toBe(202);
    expect(
      pair
        .far()
        .program.launches()
        .filter((plan) => plan.project !== null),
    ).toEqual([]);
    pair.mend();
    await agreedAfar(pair);
  } finally {
    await pair.stop();
  }
});

test("a card stands for whoever connects later, with no window or phone there as it was asked", async () => {
  const { daemon, shop } = await bench(starts("./setup.sh"));
  const { tendy } = await startIn(daemon, shop, "Count the shelves.");
  await card(daemon);
  const next = (await daemon.restart()) as Running;
  try {
    const { data } = await firstData(next);
    expect(data.asks.filter(isProjectQuestion)).toHaveLength(1);
    expect(await stateOf(next, tendy)).toContain("an answer about");
  } finally {
    await next.stop();
  }
});

test("a card about a project on this machine is not answered from a linked one", async () => {
  const pair = await rootPair();
  try {
    const shop = `${await scratch()}/shop`;
    await mkdir(`${shop}/.git`, { recursive: true });
    await writeJson(`${shop}/.claude/settings.json`, starts("./setup.sh"));
    await startIn(pair.home as Running, shop, "");
    const { asks } = await leapedUntil(
      pair.clock,
      async () => (await firstData(pair.far())).data,
      (data) => data.asks.some(isProjectQuestion),
    );
    const refused = await answer(
      pair.far() as Running,
      pair.far().app,
      asks.find(isProjectQuestion)!,
      "Use them",
    );
    expect(JSON.stringify(refused.body)).toContain("the computer you sit at");
    expect(await cards(pair.home as Running)).toHaveLength(1);
  } finally {
    await pair.stop();
  }
});
