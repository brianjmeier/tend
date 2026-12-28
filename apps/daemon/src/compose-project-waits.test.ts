import { afterEach, beforeAll, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";

import {
  isProjectQuestion,
  startedBy,
  type Answer,
  type Call,
  type Json,
  type TendyId,
} from "../../../packages/protocol/src/index";
import { alertsCalling } from "../../../packages/view/src/calls";
import { NONE } from "../../../packages/programs/src/index";
import type { World } from "../../../packages/world/src/index";
import { FAKE_START, manualClock } from "../../../packages/world/src/fake";
import { asksNotWords } from "./machines/asks-first";
import { fakeSecretStore } from "./settings/fake";
import {
  cleanupScratch,
  cutOff,
  firstData,
  homeOf,
  leapedUntil,
  postedInWorld,
  rpc,
  rpcAnswer,
  sayOf,
  scratch,
  staticRealRolesCode,
  until,
  uploadOver,
  type Daemon,
  type Severable,
} from "./test-support/compose-harness";
import {
  devboxPair,
  homeOnly,
  movedTo,
  rootPair,
} from "./test-support/compose-peer-harness";

// The first daemon of a file builds and loads the roles, which is no part of any one test.
beforeAll(async () => {
  await staticRealRolesCode();
});
afterEach(cleanupScratch);

const BRIEF = "Count the shelves.";

const writeSettings = async (shop: string, value: Json): Promise<void> => {
  await mkdir(`${shop}/.claude`, { recursive: true });
  await writeFile(`${shop}/.claude/settings.json`, JSON.stringify(value));
};

const RUNS_SOMETHING: Json = {
  hooks: {
    SessionStart: [{ hooks: [{ type: "command", command: "./setup.sh" }] }],
  },
};

const checkout = async (settings: Json): Promise<string> => {
  const shop = `${await scratch()}/shop`;
  await mkdir(`${shop}/.git`, { recursive: true });
  await writeSettings(shop, settings);
  return shop;
};

const alone = async (shape: (world: World) => World = (world) => world) =>
  postedInWorld(
    await scratch(),
    await scratch(),
    manualClock(FAKE_START),
    NONE,
    await staticRealRolesCode(),
    fakeSecretStore(),
    shape,
    undefined,
  );

const startIn = async (
  daemon: Daemon,
  shop: string,
  given: { readonly machine: string; readonly once: string | null } = {
    machine: "local",
    once: null,
  },
): Promise<Answer> =>
  (
    await rpc(daemon, "tendies.start", daemon.app, {
      name: null,
      role: "builder",
      parent: await homeOf(daemon),
      brief: BRIEF,
      machine: given.machine,
      route: null,
      works: { kind: "folder", at: shop },
      once: given.once,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    })
  ).body as unknown as Answer;

const say = (
  daemon: Daemon,
  tendy: TendyId,
  words: string,
  files: readonly string[] = [],
) =>
  rpc(daemon, "tendies.say", daemon.app, {
    tendy,
    words,
    id: sayOf(words),
    goes: "after",
    files,
    pointed: [],
  });

const cards = async (daemon: Daemon): Promise<readonly Call[]> =>
  (await firstData(daemon)).data.asks.filter(isProjectQuestion);

type Leaps = Pick<Severable, "clock"> | null;

const seen = <T>(
  leaps: Leaps,
  read: () => Promise<T>,
  ready: (now: T) => boolean,
): Promise<T> =>
  leaps === null ? until(read, ready) : leapedUntil(leaps.clock, read, ready);

const cardIn = async (daemon: Daemon, leaps: Leaps): Promise<Call> =>
  (
    await seen(
      leaps,
      () => cards(daemon),
      (all) => all.length === 1,
    )
  )[0]!;

const noCard = (daemon: Daemon, leaps: Leaps): Promise<unknown> =>
  seen(
    leaps,
    () => cards(daemon),
    (all) => all.length === 0,
  );

const answer = (daemon: Daemon, { id, version }: Call, label = "Use them") =>
  rpc(daemon, "asks.answer", daemon.app, {
    ask: id,
    version,
    replies: [{ kind: "picked", labels: [label], words: "" }],
  });

/** Answers the one card that stands, once the machines have settled which one that is. */
const answered = (daemon: Daemon, leaps: Leaps): Promise<unknown> =>
  seen(
    leaps,
    async () => (await answer(daemon, await cardIn(daemon, leaps))).status,
    (status) => status < 300,
  );

const toldIn = (daemon: Daemon, words: readonly string[]): readonly string[] =>
  daemon.program
    .deliveries()
    .flatMap(({ text }) => words.filter((one) => text.includes(one)));

/** Waits until agents there were told just these words of all asked for here, in this order. */
const heard = async (
  daemon: Daemon,
  leaps: Leaps,
  words: readonly string[],
): Promise<void> => {
  await seen(
    leaps,
    async () => toldIn(daemon, words),
    (told) => told.length >= words.length,
  );
  expect(toldIn(daemon, words)).toEqual([...words]);
};

const waitingAfar = async () => {
  const pair = await rootPair();
  const shop = await checkout(RUNS_SOMETHING);
  const started = await startIn(pair.home, shop, {
    machine: "devbox",
    once: null,
  });
  const tendy = startedBy(started);
  if (tendy === null) throw new Error(JSON.stringify(started));
  return { pair, shop, tendy, asked: await cardIn(pair.home, pair) };
};

test("words to one that waits on a linked machine are kept there at once, so an answer given after them while the link is down is not held up by them", async () => {
  const { pair, tendy, asked } = await waitingAfar();
  try {
    expect((await say(pair.home, tendy, "Then sort them.")).body).toMatchObject(
      { kind: "queued" },
    );
    await cutOff(pair);
    await say(pair.home, tendy, "Then dust them.");
    await answer(pair.home, asked);
    pair.mend();
    await heard(pair.far(), pair, [
      BRIEF,
      "Then sort them.",
      "Then dust them.",
    ]);
    await noCard(pair.home, pair);
    expect(pair.reports).toEqual([]);
  } finally {
    await pair.stop();
  }
});

test("the linked machine starts again while one waits there, and its card, its brief and the words sent to it are as they were", async () => {
  const { pair, tendy, asked } = await waitingAfar();
  try {
    await say(pair.home, tendy, "Then sort them.");
    const far = await pair.restartFar();
    const again = await cardIn(pair.home, pair);
    expect([again.id, far.program.launches()]).toEqual([asked.id, []]);
    await answered(pair.home, pair);
    await heard(far, pair, [BRIEF, "Then sort them."]);
  } finally {
    await pair.stop();
  }
});

test("where the window the person sits at runs an older Tend, words are kept and the answer reaches the one that waits all the same", async () => {
  const { pair, tendy, asked } = await waitingAfar();
  try {
    pair.older(true);
    await say(pair.home, tendy, "Then sort them.");
    await answer(pair.home, asked);
    await heard(pair.far(), pair, [BRIEF, "Then sort them."]);
  } finally {
    await pair.stop();
  }
});

test("no agent is started on a linked machine whose Tend is too old to ask first, and the person is told why", async () => {
  const pair = await rootPair();
  try {
    const shop = await checkout(RUNS_SOMETHING);
    pair.older(true);
    const devbox = { machine: "devbox", once: null };
    expect(await startIn(pair.home, shop, devbox)).toMatchObject({
      kind: "refused",
      refusal: { why: asksNotWords("devbox" as never) },
    });
    expect(pair.far().program.launches()).toEqual([]);
    pair.older(false);
    expect(startedBy(await startIn(pair.home, shop, devbox))).not.toBeNull();
    await cardIn(pair.home, pair);
  } finally {
    await pair.stop();
  }
});

for (const [from, to] of [
  ["local", "devbox"],
  ["devbox", "local"],
] as const)
  test(`one card asks about an agent that waits on ${from} after Home moved from there to ${to}, and none is left once it is answered`, async () => {
    const pair = await (from === "local" ? rootPair() : devboxPair());
    try {
      const shop = await checkout(RUNS_SOMETHING);
      await startIn(pair.home, shop, { machine: from, once: null });
      await cardIn(pair.home, pair);
      expect((await movedTo(pair.home, to)).kind).toBe("done");
      await homeOnly(pair, pair.home, to);
      await answered(pair.home, pair);
      await heard(from === "local" ? pair.home : pair.far(), pair, [BRIEF]);
      await noCard(pair.home, pair);
      await noCard(pair.far(), pair);
    } finally {
      await pair.stop();
    }
  });

test("Tend stops right after the answer, and those who waited go on once it is back, each told what it was sent and no more", async () => {
  const daemon = await alone();
  const shop = await checkout(RUNS_SOMETHING);
  const tendies: TendyId[] = [];
  for (let one = 0; one < 2; one += 1)
    tendies.push(startedBy(await startIn(daemon, shop))!);
  await say(daemon, tendies[0]!, "Then sort them.");
  await answer(daemon, await cardIn(daemon, null));
  const next = await daemon.restart();
  try {
    const told = (): readonly string[] =>
      [daemon, next].flatMap((one) => toldIn(one, [BRIEF, "Then sort them."]));
    await until(
      async () => told(),
      (all) => all.length >= 3,
    );
    expect([...told()].sort()).toEqual([BRIEF, BRIEF, "Then sort them."]);
    await noCard(next, null);
  } finally {
    await next.stop();
  }
});

test("one that has gone on is not started again when Tend is", async () => {
  const daemon = await alone();
  await startIn(daemon, await checkout(RUNS_SOMETHING));
  await answer(daemon, await cardIn(daemon, null));
  await heard(daemon, null, [BRIEF]);
  const next = await daemon.restart();
  try {
    await firstData(next);
    expect(next.program.launches()).toEqual([]);
  } finally {
    await next.stop();
  }
});

test("words the person stopped, or that it heard before, are not told to one that waits, and what they send after that is", async () => {
  const daemon = await alone();
  const shop = await checkout({ model: "opus" });
  const tendy = startedBy(await startIn(daemon, shop))!;
  await say(daemon, tendy, "Then sort them.");
  await heard(daemon, null, [BRIEF, "Then sort them."]);
  await writeSettings(shop, RUNS_SOMETHING);
  const next = await daemon.restart();
  try {
    await say(next, tendy, "Then burn them.");
    await rpcAnswer(next, "tendies.stop", next.app, { tendy });
    await say(next, tendy, "Then sort them.");
    await say(next, tendy, "Then dust them.");
    await answer(next, await cardIn(next, null));
    await heard(next, null, ["Then dust them."]);
    expect(toldIn(next, ["Then sort them.", "Then burn them."])).toEqual([]);
  } finally {
    await next.stop();
  }
});

test("one that is archived while it waits keeps its brief, and hears it first once it is back and the person has answered", async () => {
  const daemon = await alone();
  try {
    const tendy = startedBy(
      await startIn(daemon, await checkout(RUNS_SOMETHING)),
    )!;
    await cardIn(daemon, null);
    await rpcAnswer(daemon, "tendies.end", daemon.app, { tendy, why: "later" });
    await noCard(daemon, null);
    await rpcAnswer(daemon, "tendies.restore", daemon.app, { tendy });
    const again = await cardIn(daemon, null);
    await say(daemon, tendy, "Then sort them.");
    await answer(daemon, again);
    await heard(daemon, null, [BRIEF, "Then sort them."]);
  } finally {
    await daemon.stop();
  }
});

test("a file sent to one that waits comes to it with its words", async () => {
  const daemon = await alone();
  try {
    const tendy = startedBy(
      await startIn(daemon, await checkout(RUNS_SOMETHING)),
    )!;
    const notes = await uploadOver(daemon, tendy, "notes.txt", "text/plain", [
      new TextEncoder().encode("three shelves"),
    ]);
    await say(daemon, tendy, "Look at these.", [notes.id]);
    await answer(daemon, await cardIn(daemon, null));
    await heard(daemon, null, [BRIEF, "Look at these."]);
    expect(
      daemon.program
        .deliveries()
        .map(({ attachments }) => attachments.map((one) => one.name)),
    ).toEqual([[], ["notes.txt"]]);
  } finally {
    await daemon.stop();
  }
});

test("what starts an agent again and again under one key while the person is away has one agent waiting, one card and nothing reported", async () => {
  const daemon = await alone();
  try {
    const shop = await checkout(RUNS_SOMETHING);
    const once = { machine: "local", once: "nightly" };
    const starts = [
      await startIn(daemon, shop, once),
      await startIn(daemon, shop, once),
      await startIn(daemon, shop, once),
    ];
    expect(new Set(starts.map(startedBy)).size).toBe(1);
    await answer(daemon, await cardIn(daemon, null));
    await heard(daemon, null, [BRIEF]);
    expect(daemon.program.launches()).toHaveLength(1);
    expect(daemon.reports).toEqual([]);
  } finally {
    await daemon.stop();
  }
});

test("the person's phone is called once about a project, however many agents wait there, and is told nothing of what the project runs", async () => {
  const daemon = await alone();
  try {
    const shop = await checkout(RUNS_SOMETHING);
    const before = alertsCalling((await firstData(daemon)).data).length;
    await startIn(daemon, shop);
    await startIn(daemon, shop);
    const asked = await cardIn(daemon, null);
    const alerts = alertsCalling((await firstData(daemon)).data);
    expect([alerts.length - before, alerts.at(-1)!.from]).toEqual([
      1,
      asked.from,
    ]);
    expect(JSON.stringify(alerts)).not.toContain("setup.sh");
    await answer(daemon, asked, "Leave them out");
    await noCard(daemon, null);
    expect(alertsCalling((await firstData(daemon)).data)).toHaveLength(before);
  } finally {
    await daemon.stop();
  }
});

test("a snoozed garden whose agent waits rests: after a restart, a day passes with no look at the project and nothing written", async () => {
  let looks = 0;
  const wrote: string[] = [];
  const daemon = await alone((world) => ({
    ...world,
    files: {
      ...world.files,
      readRange: (path, from, length) => {
        if (path.endsWith("/shop/.claude/settings.json")) looks += 1;
        return world.files.readRange(path, from, length);
      },
      appendPrivate: (path, bytes) => {
        if (path.includes("/state/"))
          wrote.push(new TextDecoder().decode(bytes));
        return world.files.appendPrivate(path, bytes);
      },
    },
  }));
  const tendy = startedBy(
    await startIn(daemon, await checkout(RUNS_SOMETHING)),
  )!;
  await cardIn(daemon, null);
  await rpcAnswer(daemon, "tendies.snooze", daemon.app, {
    of: tendy,
    until: { kind: "preset", preset: "inAWeek" },
    why: "",
  });
  const next = await daemon.restart();
  try {
    const settledIn = async (): Promise<number> => {
      let seen = -1;
      while (seen !== looks) {
        seen = looks;
        await new Promise<void>((resolve) => setTimeout(resolve, 60));
      }
      return seen;
    };
    const before = await settledIn();
    wrote.length = 0;
    for (let hour = 0; hour < 24; hour += 1) {
      next.clock.advance(60 * 60_000);
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    expect([await settledIn(), before <= 2]).toEqual([before, true]);
    expect(wrote).toEqual([]);
  } finally {
    await next.stop();
  }
});
