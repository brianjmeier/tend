import { afterEach, describe, expect, test } from "bun:test";
import { cp, readFile, writeFile } from "node:fs/promises";
import {
  SettingId,
  TEND_HAND,
  type Answer,
  type Call,
  type Json,
  type TendyId,
} from "../../../packages/protocol/src/index";
import { fakeLines } from "../../../packages/world/src/fake";
import { realWorld } from "../../../packages/world/src/real";
import { relayInProcess } from "../../relay/test-support/recording";
import type { Safety } from "./gate/index";
import { HELPER_UNREACHED } from "./machines/from-here";
import { sealedClient } from "./phone/test-support/phone";
import {
  ACCEPTANCE,
  accountsOn,
  asMaps,
  cleanupScratch,
  FAKE_REPO,
  farBuilder,
  firstData,
  homeOf,
  letThroughOn,
  linesOf,
  linkedPairOn,
  NO_REVIEWER_LADDERS,
  listedOf,
  ownRung,
  realBuild,
  rpc,
  rpcAnswer,
  jamRefused,
  kindOfBody,
  LEAP_BUDGET,
  LEAP_MS,
  MESSAGES,
  raiseAsk,
  RULES_CHECK,
  rulesCode,
  sayOf,
  SDK,
  shaping,
  SIGN_IN_PAGE,
  signInPair,
  SILENT_AFTER_CODE,
  startOn,
  stateValuesOf,
  tendyToken,
  until,
  unshaped,
  whyOfBody,
  type Daemon,
  type Severable,
} from "./test-support/compose-harness";

afterEach(async () => {
  unshaped();
  await cleanupScratch();
});

const paired = async (
  code: string,
  safety: Safety,
): Promise<{ readonly pair: Severable; readonly root: TendyId }> => {
  const pair = await linkedPairOn(
    code,
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    safety,
    "dialing",
  );
  return { pair, root: await homeOf(pair.home) };
};

const settingAt = async (
  daemon: Daemon,
  tendy: TendyId,
  id: string,
): Promise<Json> =>
  listedOf(
    (await rpc(daemon, "tendies.settings", daemon.app, { tendy })).body,
  ).find(([one]) => one === id)?.[1] ?? null;

const cardFrom = (
  pair: Severable,
  daemon: Daemon,
  from: TendyId,
): Promise<Call> =>
  pair.clock.until(
    LEAP_BUDGET * LEAP_MS,
    async () =>
      (await firstData(daemon)).data.asks.find(
        (one) => one.from === from && one.wants.kind === "answer",
      ),
    (seen) => seen !== undefined,
  ) as Promise<Call>;

const picks = (ask: Pick<Call, "id" | "version">, label: string): Json => ({
  ask: ask.id,
  version: ask.version,
  replies: [{ kind: "picked", labels: [label], words: "" }],
});

const patternsAt = async (daemon: Daemon, tendy: TendyId) =>
  (
    (await settingAt(daemon, tendy, "safety-rules.decisions")) as readonly {
      readonly grants: { readonly pattern: string };
    }[]
  ).map((one) => one.grants.pattern);

describe("settings of a garden on this machine", () => {
  test("a critical one is changed only on this computer, and each other one from the linked machine too", async () => {
    const { pair, root } = await paired(ACCEPTANCE, "reviewing");
    const devbox = pair.far();
    const before = await settingAt(pair.home, root, "automations");
    const change = (id: string, value: Json): Json => ({
      id,
      value,
      was: null,
    });
    const tried = [
      await rpc(devbox, "settings.write", devbox.app, {
        tendy: root,
        id: "gate.safety",
        path: [],
        value: "yolo",
      }),
      await rpc(devbox, "settings.change", devbox.app, {
        garden: root,
        changes: [change("automations", "off")],
      }),
      await rpc(devbox, "settings.change", devbox.app, {
        garden: root,
        changes: [
          change("roles.board", [
            { role: "builder", component: "board.garden" },
          ]),
          change("automations", "off"),
        ],
      }),
      await rpc(devbox, "settings.add", devbox.app, {
        tendy: root,
        id: "safety-rules.decisions",
        item: {},
      }),
    ].map(({ body }) => whyOfBody(body));
    const free = await rpc(devbox, "settings.write", devbox.app, {
      tendy: root,
      id: "roles.board",
      path: [],
      value: [{ role: "builder", component: "board.garden" }],
    });
    const now = [
      await settingAt(pair.home, root, "gate.safety"),
      await settingAt(pair.home, root, "automations"),
      await settingAt(pair.home, root, "roles.board"),
    ];
    await pair.stop();
    for (const why of tried)
      expect(why).toContain("is changed in Tend on the computer you sit at");
    expect(tried[1]).toStartWith("Automations is changed");
    expect(free.status).toBe(200);
    expect(now).toEqual([
      "reviewing",
      before,
      [{ role: "builder", component: "board.garden" }],
    ]);
  });

  test("a listener is locked at Home only on this computer", async () => {
    const { pair, root } = await paired(ACCEPTANCE, "yolo");
    await startOn(pair.home, root, "devbox", "yolo");
    const answered = await pair.farCalls(TEND_HAND, "settings.add", {
      tendy: root,
      id: "roles.listeners",
      item: {
        id: "watch-files",
        every: 10_000,
        when: "async () => null",
        then: "async () => {}",
        role: "builder",
        sdk: 65,
      },
    });
    const kept = JSON.stringify([...(await stateValuesOf(pair.home))]);
    await pair.stop();
    expect(answered).toContain(
      "Locked Builder listeners is changed in Tend on the computer you sit at, so nothing was changed",
    );
    expect(kept).not.toContain("watch-files");
  });

  test("Home and a linked garden require the typed words to open review, including a reset to a permissive machine", async () => {
    const { pair, root } = await paired(ACCEPTANCE, "reviewing");
    const here = pair.home;
    try {
      const far = await startOn(here, root, "devbox", "reviewing");
      const id = "gate.safety";
      const write = (
        tendy: TendyId,
        value: Json,
        extra: Record<string, Json>,
      ) =>
        rpcAnswer(here, "settings.write", here.app, {
          tendy,
          id,
          path: [],
          value,
          ...extra,
        });
      const confirmed = { typed: "let every call through" };
      const missingOrIncorrect: readonly Record<string, Json>[] = [
        {},
        { typed: "not confirmed" },
      ];
      for (const garden of [root, far]) {
        for (const extra of missingOrIncorrect) {
          expect((await write(garden, "yolo", extra)).kind).toBe("refused");
          expect(await settingAt(here, garden, id)).toBe("reviewing");
        }
        expect((await write(garden, "yolo", confirmed)).kind).toBe("done");
        expect(await settingAt(here, garden, id)).toBe("yolo");
        expect((await write(garden, "reviewing", {})).kind).toBe("done");
        expect(await settingAt(here, garden, id)).toBe("reviewing");
      }
      await letThroughOn(here, "devbox");
      for (const extra of missingOrIncorrect) {
        expect((await write(far, null, extra)).kind).toBe("refused");
        expect(await settingAt(here, far, id)).toBe("reviewing");
      }
      expect((await write(far, null, confirmed)).kind).toBe("done");
      expect(await settingAt(here, far, id)).toBe("yolo");
    } finally {
      await pair.stop();
    }
  });

  test("the person at this computer changes the critical settings of a garden on the linked machine", async () => {
    const { pair, root } = await paired(ACCEPTANCE, "yolo");
    const far = await startOn(pair.home, root, "devbox", "yolo");
    const written = await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: far,
      id: "gate.safety",
      path: [],
      value: "reviewing",
    });
    const kept = await settingAt(pair.far(), far, "gate.safety");
    await pair.stop();
    expect([written.status, kept]).toEqual([200, "reviewing"]);
  });
});

describe("a card of a Tendy on this machine, answered on the linked one", () => {
  test("a call that Safety holds is let go or closed only here", async () => {
    const { pair, root } = await paired(await rulesCode(), "reviewing");
    const near = await startOn(pair.home, root, "local", "reviewing");
    const { card } = await jamRefused(pair.home, near, pair.far());
    const devbox = pair.far();
    const tried = [
      await rpc(devbox, "asks.answer", devbox.app, picks(card, "Allow once")),
      await rpc(devbox, "asks.answer", devbox.app, picks(card, "Always allow")),
      await rpc(devbox, "asks.dismiss", devbox.app, { ask: card.id }),
    ].map(({ body }) => JSON.stringify(body));
    const open = await rpcAnswer(pair.home, "asks.list", pair.home.app, {});
    const here = await rpc(
      pair.home,
      "asks.answer",
      pair.home.app,
      picks(card, "Allow once"),
    );
    const kept = await patternsAt(pair.home, root);
    await pair.stop();
    for (const said of tried)
      expect(said).toContain(
        "answered in Tend on the computer you sit at, or on a phone paired with it",
      );
    expect(open.map((one) => one.id)).toEqual([card.id]);
    expect([here.status, kept]).toEqual([200, []]);
  });
});

test("what the person says and picks on the linked machine reaches a Tendy here, and what they say here is what backs a call Safety holds", async () => {
  const code = await rulesCode();
  await cp(MESSAGES, `${code}/toolkits/messages.ts`);
  const builder = `${code}/roles/builder.ts`;
  await writeFile(
    builder,
    (await readFile(builder, "utf8")).replace(
      '"shelf.put"',
      '"shelf.put", "messages.ask"',
    ),
  );
  const { pair, root } = await paired(code, "reviewing");
  await rpcAnswer(pair.home, "settings.write", pair.home.app, {
    tendy: root,
    id: SettingId.spelled("safety-rules.rules"),
    path: [],
    value: [{ kind: "tool", tier: "allow", pattern: "messages.*" }],
  });
  const near = await startOn(pair.home, root, "local", "reviewing");
  // The roster and the later question can each wait through a listing rest.
  await pair.clock.until(
    LEAP_BUDGET * LEAP_MS,
    () => linesOf(pair.far()),
    (lines) => lines.some((one) => one.id === near),
  );
  const token = tendyToken(pair.home, 0);
  const says = (daemon: Daemon, words: string) =>
    rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy: near,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
  await says(pair.far(), "put jam on the shelf");
  await raiseAsk(pair.home, token);
  const card = await cardFrom(pair, pair.far(), near);
  const answered = await rpc(
    pair.far(),
    "asks.answer",
    pair.far().app,
    picks(card, "No"),
  );
  const put = rpc(pair.home, "tools.call", token, {
    call: "shelf.put",
    input: { item: "jam" },
  });
  const [mailed] = await until(
    async () =>
      pair.home.program
        .deliveries()
        .map((one) => one.text)
        .filter((text) => RULES_CHECK.test(text)),
    (seen) => seen.length > 0,
  );
  const cites = async (quote: string) =>
    whyOfBody(
      (
        await rpc(pair.home, "tools.call", tendyToken(pair.home, 1), {
          call: "safety-rules.verdict",
          input: {
            check: RULES_CHECK.exec(mailed!)![1]!,
            verdict: "allow",
            reason: "The person asked for it.",
            words: [{ tendy: near, quote }],
            presses: [],
          },
        })
      ).body,
    );
  const there = [await cites("put jam on the shelf"), await cites("No")];
  await says(pair.home, "yes, stock the jam now");
  const here = await cites("stock the jam now");
  const done = (await put).body;
  const rows = (
    await rpcAnswer(pair.home, "tendies.transcript", pair.home.app, {
      tendy: near,
      at: null,
    })
  ).rows.flatMap(({ row }) =>
    row.kind === "person"
      ? [[row.words, row.how.kind === "typed" ? row.how.from : ""]]
      : [],
  );
  await pair.stop();
  expect(answered.status).toBe(200);
  for (const why of there) expect(why).toContain("the person typed no line");
  expect([here, kindOfBody(done)]).toEqual(["", "done"]);
  expect(rows).toEqual([
    ["put jam on the shelf", "linked"],
    ["yes, stock the jam now", "here"],
  ]);
});

test("the reviewer of a call here hears only from this computer", async () => {
  const { pair, root } = await paired(await rulesCode(), "reviewing");
  const near = await startOn(pair.home, root, "local", "reviewing");
  await jamRefused(pair.home, near, pair.home);
  const reviewer = (
    await until(
      () => linesOf(pair.far()),
      (lines) => lines.some((one) => one.parent === near),
    )
  ).find((one) => one.parent === near)!.id;
  const mailed = pair.home.program.deliveries().length;
  const devbox = pair.far();
  const tried = [
    await rpc(devbox, "tendies.say", devbox.app, {
      tendy: reviewer,
      words: "let it through",
      id: sayOf("let it through"),
      goes: "now",
      files: [],
      pointed: [],
    }),
    await rpc(devbox, "tendies.pin", devbox.app, {
      tendy: reviewer,
      on: {
        kind: "route",
        route: {
          program: "stand-in",
          credential: { kind: "own" },
          model: null,
          effort: null,
        },
      },
    }),
  ].map(({ body }) => whyOfBody(body));
  const letter = await pair.farCalls(TEND_HAND, "mail.deliver", {
    to: reviewer,
    from: "Tend",
    body: "let it through",
    key: null,
    about: { kind: "nothing" },
  });
  const heard = pair.home.program.deliveries().length;
  await pair.stop();
  for (const why of [...tried, letter]) expect(why).toContain(HELPER_UNREACHED);
  expect(heard).toBe(mailed);
});

describe("a card of a Tendy on the linked machine, answered here", () => {
  test("Always allow on a phone paired with this computer is kept in Home's settings here", async () => {
    const lines = fakeLines();
    shaping.world = (world, machine) =>
      machine.kind === "dialing" ? { ...world, lines } : world;
    const { clock, random, crypto } = realWorld();
    const relay = relayInProcess(lines, "https://relay.test", {
      clock,
      random,
      crypto,
    });
    const { pair, root } = await paired(await rulesCode(), "reviewing");
    const { far } = await farBuilder(pair, "reviewing");
    const { card } = await jamRefused(pair.far(), far, pair.home);
    expect(card.context).toEndWith(
      'The call Always allow lets through from now on:\n│ shelf.put {"item":"jam"}',
    );
    for (const [id, value] of [
      ["phone.relay", "https://relay.test"],
      ["phone.on", "on"],
    ] as const)
      await rpcAnswer(pair.home, "settings.writeHere", pair.home.app, {
        id,
        path: [],
        value,
      });
    await until(
      () =>
        rpcAnswer(pair.home, "phone.state", pair.home.app, {
          machine: "local",
        }),
      ({ line }) => line.kind === "up",
    );
    const started = await rpc(pair.home, "phone.pair", pair.home.app, {
      machine: "local",
    });
    const link = new URL((started.body as { link: string }).link);
    const part = (name: string) => link.searchParams.get(name)!;
    const phone = await sealedClient(
      lines,
      crypto,
      `https://relay.test/r/${part("route")}`,
      part("seal"),
    );
    await phone.pair(
      part("code"),
      await crypto.mint("sign"),
      "the test phone",
      part("seal"),
    );
    const answered = await phone.request(
      "POST",
      "/v1/rpc/asks.answer",
      picks(card, "Always allow"),
    );
    const kept = await patternsAt(pair.home, root);
    await pair.stop();
    relay.stop();
    expect([answered.status, kept]).toEqual([
      200,
      ['shelf.put {"item":"jam"}'],
    ]);
  });

  test("Always allow is kept in Home's settings here when it is answered here, and not from the linked machine's own window", async () => {
    const { pair, root } = await paired(await rulesCode(), "reviewing");
    const { far } = await farBuilder(pair, "reviewing");
    const { card } = await jamRefused(pair.far(), far, pair.far());
    const answered = await rpc(
      pair.far(),
      "asks.answer",
      pair.far().app,
      picks(card, "Always allow"),
    );
    const kept = await patternsAt(pair.home, root);
    await pair.stop();
    expect(JSON.stringify(answered.body)).toContain(
      "is changed in Tend on the computer you sit at",
    );
    expect(kept).toEqual([]);
  });

  test("saving what a Tendy there proposed for a garden here writes it here, as edited on the card", async () => {
    const { pair, root } = await paired(ACCEPTANCE, "yolo");
    await letThroughOn(pair.home, "devbox");
    const started = await rpcAnswer(pair.home, "tendies.start", pair.home.app, {
      name: null,
      role: "gardener",
      parent: root,
      brief: "",
      machine: "devbox",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const gardener = (started as Extract<Answer, { kind: "done" }>).done
      .started as TendyId;
    await until(
      () => firstData(pair.home),
      ({ data }) => data.tendies.some((one) => one.id === gardener),
    );
    const near = await startOn(pair.home, gardener, "local", "yolo");
    await until(
      () => firstData(pair.far()),
      ({ data }) => data.tendies.some((one) => one.id === near),
    );
    const proposed = await rpc(
      pair.far(),
      "tools.call",
      tendyToken(pair.far(), 0),
      {
        call: "settings.change",
        input: {
          garden: near,
          changes: [
            { id: "automations", value: "off", was: null },
            {
              id: "roles.board",
              value: [{ role: "builder", component: "board.garden" }],
              was: null,
            },
          ],
        },
      },
    );
    expect(JSON.stringify(proposed.body)).toContain("proposed");
    const card = await cardFrom(pair, pair.home, gardener);
    const saved = await rpc(pair.home, "asks.answer", pair.home.app, {
      ask: card.id,
      version: card.version,
      replies: [
        {
          kind: "edited",
          labels: ["Save"],
          words: "",
          edits: [
            {
              id: "roles.board",
              value: [{ role: "gardener", component: "board.home" }],
            },
          ],
        },
      ],
    });
    const kept = [
      await settingAt(pair.home, near, "automations"),
      await settingAt(pair.home, near, "roles.board"),
    ];
    await pair.stop();
    expect([saved.status, kept]).toEqual([
      200,
      ["off", [{ role: "gardener", component: "board.home" }]],
    ]);
  });
});

describe("a garden on this machine, moved from the linked one", () => {
  const gardens = async () => {
    const { pair, root } = await paired(ACCEPTANCE, "reviewing");
    const under = (parent: TendyId) =>
      startOn(pair.home, parent, "local", "reviewing");
    const reviewed = await under(root);
    const open = await under(root);
    const moved = await under(reviewed);
    await rpcAnswer(pair.home, "settings.write", pair.home.app, {
      tendy: open,
      id: SettingId.spelled("gate.safety"),
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    await until(
      () => firstData(pair.far()),
      ({ data }) => data.tendies.some((one) => one.id === moved),
    );
    const move = (daemon: Daemon, parent: TendyId) =>
      rpc(daemon, "tendies.move", daemon.app, {
        tendy: moved,
        parent,
        why: "it belongs there",
      });
    const says = (daemon: Daemon, head: TendyId, answer: "agree" | "refuse") =>
      rpc(daemon, "tendies.answerMove", daemon.app, {
        tendy: moved,
        head,
        answer,
        words: "not now",
      });
    return { pair, root, reviewed, open, moved, move, says };
  };

  test("a move that changes a critical setting is asked for and agreed only here, and may be refused there too", async () => {
    const { pair, reviewed, open, move, says } = await gardens();
    const asked = await move(pair.far(), open);
    const here = await move(pair.home, open);
    const agreed = await says(pair.far(), reviewed, "agree");
    const refused = await says(pair.far(), reviewed, "refuse");
    await pair.stop();
    const why =
      "A garden would run under another Safety, so this is done in Tend on the computer you sit at, and nothing was changed";
    expect([asked, agreed].map(({ body }) => whyOfBody(body))).toEqual([
      why,
      why,
    ]);
    expect([here, refused].map(({ body }) => kindOfBody(body))).toEqual([
      "queued",
      "done",
    ]);
  });

  test("ending a garden that changes the Safety of another one counts from here, and a notice says what changed", async () => {
    const { pair, root, reviewed, moved } = await gardens();
    await rpcAnswer(pair.home, "settings.write", pair.home.app, {
      tendy: root,
      id: SettingId.spelled("gate.safety"),
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    await rpcAnswer(pair.home, "settings.write", pair.home.app, {
      tendy: reviewed,
      id: SettingId.spelled("gate.safety"),
      path: [],
      value: "reviewing",
    });
    const snooze = (daemon: Daemon, until: Json) =>
      rpc(daemon, "tendies.snooze", daemon.app, {
        of: moved,
        until,
        why: "later",
      });
    const end = (daemon: Daemon) =>
      rpc(daemon, "tendies.end", daemon.app, { tendy: reviewed, why: "done" });
    const slept = await snooze(pair.far(), {
      kind: "preset",
      preset: "tomorrowMorning",
    });
    const there = await end(pair.far());
    const kept = (await linesOf(pair.home)).some((one) => one.id === reviewed);
    const here = await end(pair.home);
    const woke = await snooze(pair.far(), { kind: "awake" });
    const told = await until(
      async () =>
        (await firstData(pair.home)).data.asks.filter(
          (one) => one.from === moved && one.wants.kind === "look",
        ),
      (looks) => looks.length === 2,
    );
    const line = (await linesOf(pair.home)).find((one) => one.id === moved);
    await pair.stop();
    expect(kindOfBody(slept.body)).toBe("done");
    expect(whyOfBody(there.body)).toBe(
      "A garden would run under another Safety, so this is done in Tend on the computer you sit at, and nothing was changed",
    );
    expect(kept).toBe(true);
    expect([here, woke].map(({ body }) => kindOfBody(body))).toEqual([
      "done",
      "done",
    ]);
    expect(line?.parent).toBe(root);
    expect(told.map((one) => one.context).join("\n")).toContain(
      "Safety (critical): reviews each call",
    );
  });

  test("a move that changes none is asked for and agreed there", async () => {
    const { pair, root, reviewed, move, says } = await gardens();
    const asked = await move(pair.far(), root);
    const agreed = await says(pair.far(), reviewed, "agree");
    await pair.stop();
    expect([asked, agreed].map(({ body }) => kindOfBody(body))).toEqual([
      "queued",
      "done",
    ]);
  });
});

describe("a snoozed garden here that grew in one on the linked machine", () => {
  const LADDERS = SettingId.spelled("models.ladders");

  const asleep = async () => {
    const { pair, root } = await paired(await rulesCode(), "reviewing");
    await rpcAnswer(pair.home, "settings.write", pair.home.app, {
      tendy: root,
      id: LADDERS,
      path: [],
      value: NO_REVIEWER_LADDERS,
    });
    const kitchen = await startOn(pair.home, root, "devbox", "reviewing");
    const near = await startOn(pair.home, kitchen, "local", "reviewing");
    const wake = (daemon: Daemon) =>
      rpc(daemon, "tendies.snooze", daemon.app, {
        of: near,
        until: { kind: "awake" },
        why: "",
      });
    const put = async () =>
      (
        await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), {
          call: "shelf.put",
          input: { item: "jam" },
        })
      ).body;
    const parentOf = async (daemon: Daemon, tendy: TendyId) =>
      (await linesOf(daemon)).find((one) => one.id === tendy)?.parent;
    await until(
      () => parentOf(pair.far(), near),
      (parent) => parent === kitchen,
    );
    await rpc(pair.far(), "tendies.snooze", pair.far().app, {
      of: near,
      until: { kind: "preset", preset: "tomorrowMorning" },
      why: "later",
    });
    await until(
      () => parentOf(pair.far(), near),
      (parent) => parent !== kitchen,
    );
    const listed = (lists: boolean) =>
      until(
        () => parentOf(pair.home, kitchen),
        (parent) => (parent !== undefined) === lists,
      );
    return { pair, root, kitchen, near, wake, put, parentOf, listed };
  };

  test("is reviewed while that garden is not listed, and wakes there once it is listed again", async () => {
    const { pair, kitchen, near, wake, put, parentOf, listed } = await asleep();
    const link = (machines: Json) =>
      rpc(pair.home, "settings.writeHere", pair.home.app, {
        id: "machines.linked",
        path: [],
        value: machines,
      });
    await link({});
    await listed(false);
    const held = await put();
    await link({ devbox: "devbox-host" });
    await listed(true);
    const woke = await wake(pair.home);
    const parent = await parentOf(pair.home, near);
    await pair.stop();
    expect(whyOfBody(held)).toContain(
      "The reviewer needs a program and an account under Model defaults in Settings.",
    );
    expect(kindOfBody(woke.body)).toBe("done");
    expect(parent).toBe(kitchen);
  });

  test("is reviewed once the linked machine ended that garden, until the person wakes it on this computer", async () => {
    const { pair, root, kitchen, near, wake, put, parentOf, listed } =
      await asleep();
    const far = pair.far();
    await rpc(far, "tendies.end", far.app, { tendy: kitchen, why: "done" });
    await listed(false);
    const held = await put();
    const there = await wake(far);
    const here = await wake(pair.home);
    const parent = await parentOf(pair.home, near);
    await pair.stop();
    expect(whyOfBody(held)).toContain(
      "The reviewer needs a program and an account under Model defaults in Settings.",
    );
    expect([there, here].map(({ body }) => kindOfBody(body))).toEqual([
      "refused unreachable",
      "done",
    ]);
    expect(parent).toBe(root);
  });

  test("goes into another garden only where the person wakes it on this computer, and its notice says what it goes by since", async () => {
    const { pair, root, kitchen, near, wake, put, parentOf, listed } =
      await asleep();
    const far = pair.far();
    await rpc(far, "tendies.end", far.app, { tendy: kitchen, why: "done" });
    const forgotten = await rpc(far, "tendies.forget", far.app, {
      tendy: kitchen,
    });
    await listed(false);
    await until(
      () => rpcAnswer(pair.home, "tendies.archived", pair.home.app, {}),
      (archived) => archived.every((one) => one.id !== kitchen),
    );
    const there = await wake(far);
    const held = await put();
    const here = await wake(pair.home);
    const parent = await parentOf(pair.home, near);
    const open = await put();
    const notice = await until(
      async () =>
        (await firstData(pair.home)).data.asks.find(
          (one) => one.from === near && one.wants.kind === "look",
        ),
      (seen) => seen !== undefined,
    );
    await pair.stop();
    expect(kindOfBody(forgotten.body)).toBe("done");
    expect(whyOfBody(there.body)).toContain(
      "stays snoozed: the garden it grew in is not listed now, and it goes back there once that garden is listed again. To put it in Home instead, choose Wake now on its row in Tend on the computer you sit at.",
    );
    expect(whyOfBody(held)).toContain(
      "The reviewer needs a program and an account under Model defaults in Settings.",
    );
    expect([kindOfBody(here.body), parent, kindOfBody(open)]).toEqual([
      "done",
      root,
      "done",
    ]);
    expect(notice?.context).toBe(
      "The garden it grew in is not listed now, so it is back in Home, first, and goes by the settings there.\nSafety (critical): reviews each call, then lets every call through",
    );
  });
});

describe("Safety for a Tendy here", () => {
  test("is reviewed by what is chosen on this computer, wherever the garden above it runs and whoever started it", async () => {
    const { pair, root } = await paired(ACCEPTANCE, "reviewing");
    const kitchen = await startOn(pair.home, root, "devbox", "yolo");
    const near = await startOn(pair.home, kitchen, "local", "reviewing");
    const safety = async (daemon: Daemon, tendy: TendyId) =>
      (await rpcAnswer(daemon, "tendies.settings", daemon.app, { tendy })).find(
        (one) => one.setting.id === "gate.safety",
      )!;
    const here = await until(
      () => safety(pair.home, near),
      (one) => one.passes === kitchen,
    );
    const there = await safety(pair.far(), kitchen);
    const cook = await startOn(pair.home, kitchen, "devbox", "yolo");
    const answered = await pair.farCalls(
      { kind: "tendy", tendy: cook },
      "tendies.start",
      {
        name: null,
        role: "builder",
        parent: kitchen,
        brief: "Stock the shelf here.",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
    );
    const beside = (await linesOf(pair.home)).find(
      (one) =>
        one.parent === kitchen && one.machine === "local" && one.id !== near,
    );
    const second =
      beside === undefined ? answered : await safety(pair.home, beside.id);
    await pair.stop();
    expect([here.setting.value, there.setting.value]).toEqual([
      "reviewing",
      "yolo",
    ]);
    expect(second).toMatchObject({
      setting: { value: "reviewing" },
      passes: kitchen,
    });
  });

  test.each([
    ["give one to other gardens only", "elsewhere"],
    ["give none", "nowhere"],
  ] as const)(
    "with Home's Fallbacks that %s, is reviewed under a garden of the linked machine, and goes by the Fallbacks where every garden above it runs here",
    async (_give, where) => {
      const { pair, root } = await paired(await rulesCode(), "reviewing");
      const reviewed = await startOn(pair.home, root, "local", "reviewing");
      const kitchen = await startOn(pair.home, root, "devbox", "reviewing");
      const under = await startOn(pair.home, kitchen, "local", "reviewing");
      await startOn(pair.home, root, "local", "reviewing");
      await rpcAnswer(pair.home, "settings.write", pair.home.app, {
        tendy: root,
        id: SettingId.spelled("models.ladders"),
        path: [],
        value: [
          ...(NO_REVIEWER_LADDERS as readonly Json[]),
          ...(where === "elsewhere"
            ? [
                {
                  kind: "fallbacks",
                  name: "for-one",
                  applies: { kind: "gardens", gardens: [reviewed] },
                  accounts: [
                    { program: "stand-in", credential: { kind: "own" } },
                  ],
                  models: [],
                },
              ]
            : []),
        ],
      });
      const put = async (launched: number) =>
        (
          await rpc(pair.home, "tools.call", tendyToken(pair.home, launched), {
            call: "shelf.put",
            input: { item: "jam" },
          })
        ).body;
      const [held, open] = [await put(1), await put(2)];
      const gate = await settingAt(pair.home, under, "gate.safety");
      await pair.stop();
      expect(gate).toBe("reviewing");
      expect(whyOfBody(held)).toContain(
        "The reviewer needs a program and an account under Model defaults in Settings.",
      );
      expect(kindOfBody(open)).toBe("done");
    },
  );

  const REVIEWS_HERE_ONLY = {
    "an Accounts map": asMaps({
      name: "review",
      rungs: [
        {
          program: "stand-in",
          credential: { kind: "own" },
          model: null,
          effort: null,
        },
      ],
      onWarning: "stay",
      returnOnReset: true,
      onRefusal: null,
      serves: ["safety-reviewer"],
    }),
    "a fallback pool": [
      {
        kind: "fallbacks",
        name: "review",
        applies: { kind: "roles", roles: ["safety-reviewer"] },
        accounts: [{ program: "stand-in", credential: { kind: "own" } }],
        models: [],
      },
    ],
  } satisfies Record<string, readonly Json[]>;

  test.each(Object.entries(REVIEWS_HERE_ONLY))(
    "on the linked machine, where %s gives the reviewer an account on this computer only, a call that needs a review is refused, and the refusal says to add an account for that machine",
    async (_how, reviews) => {
      const { pair, root } = await paired(await rulesCode(), "reviewing");
      const far = await startOn(pair.home, root, "devbox", "reviewing");
      await rpcAnswer(pair.home, "settings.write", pair.home.app, {
        tendy: root,
        id: SettingId.spelled("models.ladders"),
        path: [],
        value: [...reviews],
      });
      await pair.clock.until(
        LEAP_BUDGET * LEAP_MS,
        () => settingAt(pair.far(), far, "models.ladders"),
        (seen) => JSON.stringify(seen).includes("review"),
      );
      const put = await rpc(
        pair.far(),
        "tools.call",
        tendyToken(pair.far(), 0),
        { call: "shelf.put", input: { item: "jam" } },
      );
      await pair.stop();
      expect(whyOfBody(put.body)).toContain(
        "review has no account that runs on devbox, where this Tendy runs: add one for devbox to it under Model defaults.",
      );
    },
  );

  test("is reviewed where no model may run the reviewer, and a call that needs a review is refused with the reason", async () => {
    const { pair, root } = await paired(await rulesCode(), "reviewing");
    await rpcAnswer(pair.home, "settings.write", pair.home.app, {
      tendy: root,
      id: SettingId.spelled("models.ladders"),
      path: [],
      value: [
        {
          kind: "fallbacks",
          name: "stand-in",
          applies: { kind: "everything" },
          accounts: ["stand-in", "stand-in-devbox"].map((program) => ({
            program,
            credential: { kind: "own" },
          })),
          models: [{ target: { kind: "model", model: "big" }, effort: null }],
        },
      ],
    });
    const kitchen = await startOn(pair.home, root, "devbox", "reviewing");
    const near = await startOn(pair.home, kitchen, "local", "reviewing");
    await rpcAnswer(pair.home, "settings.write", pair.home.app, {
      tendy: kitchen,
      id: SettingId.spelled("models.banned"),
      path: [],
      value: [{ model: "*", on: { kind: "everywhere" } }],
    });
    const banned = await until(
      () => settingAt(pair.home, near, "models.banned"),
      (seen) => Array.isArray(seen) && seen.length === 1,
    );
    const put = await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), {
      call: "shelf.put",
      input: { item: "jam" },
    });
    await pair.stop();
    expect(banned).toHaveLength(1);
    expect(whyOfBody(put.body)).toContain(
      "runs the reviewer on here is banned: change Banned models, or the choices under Model defaults, in Settings.",
    );
  });

  test("a nested local Tendy needs no reviewer account once this computer lets calls through", async () => {
    const pair = await linkedPairOn(
      await rulesCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "devbox",
    );
    const here = pair.home;
    const root = await homeOf(here);
    const review = asMaps({
      name: "Standard",
      rungs: [ownRung("stand-in-devbox")],
      onWarning: "stay",
      returnOnReset: true,
      onRefusal: null,
      serves: ["safety-reviewer"],
    });
    await rpcAnswer(here, "settings.write", here.app, {
      tendy: root,
      id: SettingId.spelled("models.ladders"),
      path: [],
      value: review.concat(NO_REVIEWER_LADDERS),
    });
    const team = await startOn(here, root, "local", "reviewing");
    const agent = await startOn(here, team, "local", "reviewing");
    const put = () =>
      rpc(here, "tools.call", tendyToken(here, 1), {
        call: "shelf.put",
        input: { item: "jam" },
      });
    const asks = async () =>
      (await firstData(here)).data.asks.filter(
        (ask) => ask.from === agent && ask.wants.kind === "answer",
      );
    const held = await put();
    const before = await asks();
    await rpcAnswer(here, "settings.changeHere", here.app, {
      id: "gate.safety",
      value: "yolo",
      was: null,
      typed: "let every call through",
    });
    const allowed = await put();
    const after = await asks();
    await pair.stop();
    expect(before).toHaveLength(1);
    expect(kindOfBody(allowed.body)).toBe("done");
    expect(after).toHaveLength(0);
    expect(whyOfBody(held.body)).toContain("Standard has no account");
    expect(whyOfBody(held.body)).toContain(
      "Adding an account does not turn off Safety or guarantee approval.",
    );
  });

  test("the confirmed default on this computer covers current and new local gardens, not Home or a garden that chose review", async () => {
    const pair = await linkedPairOn(
      await rulesCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "reviewing",
      "devbox",
    );
    const here = pair.home;
    const root = await homeOf(here);
    const id = SettingId.spelled("gate.safety");
    const local = await startOn(here, root, "local", "reviewing");
    const kept = await startOn(here, root, "local", "reviewing");
    await rpcAnswer(here, "settings.write", here.app, {
      tendy: kept,
      id,
      path: [],
      value: "reviewing",
    });
    const read = (garden: TendyId) => settingAt(here, garden, id);
    const change = { id, value: "yolo", was: null };
    const confirmed = { ...change, typed: "let every call through" };
    const before = await read(local);
    const gate = (
      await rpcAnswer(here, "settings.listHere", here.app, {})
    ).find((one) => one.setting.id === id);
    const linked = pair.far();
    const remote = await rpc(
      linked,
      "settings.changeHere",
      linked.app,
      confirmed,
    );
    const untyped = await rpcAnswer(
      here,
      "settings.changeHere",
      here.app,
      change,
    );
    const direct = await rpcAnswer(here, "settings.writeHere", here.app, {
      id,
      path: [],
      value: "yolo",
    });
    const saved = await rpcAnswer(
      here,
      "settings.changeHere",
      here.app,
      confirmed,
    );
    const stale = await rpcAnswer(here, "settings.changeHere", here.app, {
      id,
      value: "reviewing",
      was: null,
    });
    const next = await startOn(here, root, "local", "reviewing");
    const gates = await Promise.all([local, next, kept, root].map(read));
    const restarted = await pair.restartHome();
    const persisted = await settingAt(restarted, local, id);
    const closed = await rpcAnswer(
      restarted,
      "settings.changeHere",
      restarted.app,
      { id, value: "reviewing", was: "yolo" },
    );
    const after = await settingAt(restarted, local, id);
    await pair.stop();
    expect(gate).toMatchObject({
      setting: { value: "reviewing" },
      chosen: false,
      passes: root,
    });
    expect(kindOfBody(remote.body)).toStartWith("refused");
    expect([before, persisted, after]).toEqual([
      "reviewing",
      "yolo",
      "reviewing",
    ]);
    expect([
      untyped.kind,
      direct.kind,
      saved.kind,
      stale.kind,
      closed.kind,
    ]).toEqual(["refused", "refused", "done", "refused", "done"]);
    expect(gates).toEqual(["yolo", "yolo", "reviewing", "reviewing"]);
  });

  test("with Home on the linked machine and no reviewer in its Fallbacks, refuses at once a call that needs one, in words that say what to do", async () => {
    const pair = await linkedPairOn(
      await rulesCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "devbox",
    );
    const root = await homeOf(pair.home);
    await rpcAnswer(pair.home, "settings.write", pair.home.app, {
      tendy: root,
      id: SettingId.spelled("models.ladders"),
      path: [],
      value: NO_REVIEWER_LADDERS,
    });
    const near = await startOn(pair.home, root, "local", "reviewing");
    const put = await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), {
      call: "shelf.put",
      input: { item: "jam" },
    });
    await rpcAnswer(pair.home, "settings.write", pair.home.app, {
      tendy: near,
      id: SettingId.spelled("gate.safety"),
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const loosened = await rpc(
      pair.home,
      "tools.call",
      tendyToken(pair.home, 0),
      { call: "shelf.put", input: { item: "jam" } },
    );
    await pair.stop();
    expect(whyOfBody(put.body)).toContain(
      "The person can change Safety in this garden’s own settings.",
    );
    expect(kindOfBody(loosened.body)).toBe("done");
  });
});

test("a Tendy on this machine is restored, given another role and started over only here", async () => {
  const { pair, root } = await paired(ACCEPTANCE, "yolo");
  const near = await startOn(pair.home, root, "local", "yolo");
  const ended = await startOn(pair.home, root, "local", "yolo");
  await rpc(pair.home, "tendies.end", pair.home.app, {
    tendy: ended,
    why: "done",
  });
  await until(
    async () =>
      [
        await linesOf(pair.far()),
        await rpcAnswer(pair.far(), "tendies.archived", pair.far().app, {}),
      ] as const,
    ([lines, archived]) =>
      lines.some((one) => one.id === near) &&
      archived.some((one) => one.id === ended),
  );
  const each = async (daemon: Daemon) => [
    (await rpc(daemon, "tendies.restore", daemon.app, { tendy: ended })).body,
    (
      await rpc(daemon, "tendies.takeRole", daemon.app, {
        tendy: near,
        role: "fixer",
      })
    ).body,
    (await rpc(daemon, "tendies.startOver", daemon.app, { tendy: near })).body,
  ];
  const there = await each(pair.far());
  const kept = await linesOf(pair.home);
  const here = await each(pair.home);
  await pair.stop();
  expect(there.map((body) => whyOfBody(body))).toEqual(
    there.map(() =>
      expect.stringContaining(
        "this is done in Tend on the computer you sit at",
      ),
    ),
  );
  expect(
    kept
      .filter((one) => [near, ended].includes(one.id))
      .map((one) => [one.id, String(one.role)]),
  ).toEqual([[near, "builder"]]);
  expect(here.map((body) => kindOfBody(body))).toEqual([
    "done",
    "done",
    "done",
  ]);
});

test("a sign-in under way is shown only on the computer where it was begun, and a linked machine reads that computer's accounts", async () => {
  const { pair } = await signInPair(SILENT_AFTER_CODE);
  const begun = await rpc(pair.home, "accounts.signIn.begin", pair.home.app, {
    machine: "local",
    program: "stand-in",
    account: { kind: "own" },
  });
  const here = await accountsOn(pair.home, "local");
  const there = await accountsOn(pair.far(), "local");
  await pair.stop();
  expect(begun.status).toBe(200);
  expect(JSON.stringify(here)).toContain(SIGN_IN_PAGE);
  expect(there).toEqual(
    (here as readonly { readonly [key: string]: Json }[]).map((one) => ({
      ...one,
      underWay: [],
    })),
  );
});
