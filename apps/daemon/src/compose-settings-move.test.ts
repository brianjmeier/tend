import { afterEach, expect, test } from "bun:test";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  isRecord,
  TEND_JOB_IDS,
  tendJobId,
  type KeptPlace,
  type TendyId,
  type TendyLine,
  type Json,
} from "../../../packages/protocol/src/index";
import { installUnder } from "../../../packages/world/src/install";
import { realWorld } from "../../../packages/world/src/real";
import { FAR_HOME, homeOlderWords } from "./tendies/home-move";
import { jobGoneWords } from "./tendies/kept";
import { asideFolderOf } from "./tendies/home-copy";
import {
  cleanupScratch,
  answerCard,
  settingsCard,
  toldOf,
  listedOf,
  cutOff,
  FAKE_REPO,
  firstData,
  homeOf,
  letThroughOn,
  judgedTwice,
  leapedUntil,
  linesOf,
  linkedPairOn,
  linkedPairWith,
  listingNear,
  socketPipe,
  linkKind,
  realRolesCode,
  reviewedCode,
  rowsOf,
  rpc,
  rpcAnswer,
  sayOf,
  scratch,
  shaping,
  stateValuesOf,
  tendyToken,
  until,
  type Daemon,
  type Severable,
} from "./test-support/compose-harness";
import {
  BUILT,
  WRITES_WAIT,
  cycled,
  farAgain,
  holdsHome,
  homeIdle,
  homeOnly,
  keptCopyOn,
  movedTo,
  paged,
  personWords,
  raised,
  textUnder,
} from "./test-support/compose-peer-harness";
import { POTS, wearing } from "./test-support/job-toolkits";

afterEach(cleanupScratch);

const KEPT = 1 + TEND_JOB_IDS.length;

const isSafety = (one: { readonly kept: KeptPlace }): boolean =>
  one.kept.kind === "job" && one.kept.job === tendJobId("safety");

const planted = (pair: Severable, daemon: Daemon, machine: string) =>
  leapedUntil(
    pair.clock,
    async () =>
      (await linesOf(daemon)).filter((row) => row.kept.kind !== "none"),
    (rows) =>
      rows.length === KEPT && rows.every((row) => row.machine === machine),
  );

const start = async () => {
  const pair = await linkedPairOn(
    await realRolesCode(),
    BUILT,
    FAKE_REPO,
    "yolo",
    "dialing",
  );
  const root = await homeOf(pair.home);
  await homeIdle(pair.home, root);
  const before = await planted(pair, pair.home, "local");
  return {
    pair,
    root,
    before,
    safety: before.find(isSafety)!,
  };
};

const say = (d: Daemon, tendy: TendyId, words: string) =>
  rpcAnswer(d, "tendies.say", d.app, {
    tendy,
    words,
    id: sayOf(words),
    goes: "now",
    files: [],
    pointed: [],
  });
const draft = (d: Daemon, tendy: TendyId) =>
  rpcAnswer(d, "tendies.draft", d.app, { tendy });
const message = async (d: Daemon, tendy: TendyId, words: string) => {
  d.program.play([{ kind: "say", text: "got it" }]);
  expect((await say(d, tendy, words)).kind).toBe("done");
  await until(
    () => rowsOf(d, tendy),
    (rows) => rows.some((r) => r.kind === "agent" && r.words === "got it"),
  );
  await homeIdle(d, tendy);
  expect(
    (
      await rpc(d, "tendies.keepDraft", d.app, {
        tendy,
        draft: words + " draft",
      })
    ).body,
  ).toEqual({ kept: tendy });
};

test("Settings and Safety transcripts and drafts reach the new owner", async () => {
  const { pair, before } = await start();
  try {
    for (const row of before)
      await message(pair.home, row.id, row.name + " question");
    const snapshot = async (d: Daemon, ids: typeof before) =>
      Promise.all(
        ids.map(async (row) => ({
          name: row.name,
          words: personWords(await rowsOf(d, row.id)),
          draft: await draft(d, row.id),
        })),
      );
    const initial = await snapshot(pair.home, before);
    const settings = before.find((row) => row.kept.kind === "settings")!;
    expect(
      (
        await rpcAnswer(pair.home, "settings.write", pair.home.app, {
          tendy: settings.id,
          id: "listeners",
          path: [],
          value: "off",
        })
      ).kind,
    ).toBe("done");
    const key = "settings/gardens/" + settings.id;
    expect((await stateValuesOf(pair.home)).get(key)).toMatchObject({
      listeners: "off",
    });
    expect((await movedTo(pair.home, "devbox")).kind).toBe("done");
    await homeOnly(pair, pair.home, "devbox");
    const after = await planted(pair, pair.far(), "devbox");
    expect(await snapshot(pair.far(), after)).toEqual(initial);
    expect((await stateValuesOf(pair.far())).get(key)).toMatchObject({
      listeners: "off",
    });
    expect((await stateValuesOf(pair.home)).has(key)).toBe(false);
    await message(pair.far(), settings.id, "after the move");
    expect(personWords(await rowsOf(pair.far(), settings.id))).toEqual([
      "Settings question",
      "after the move",
    ]);
  } finally {
    await pair.stop();
  }
}, 30000);

test("the last peer listing, restart and an incompatible target leave garden ownership intact", async () => {
  const { pair, root, before, safety } = await start();
  try {
    const ids = before.map((r) => r.id);
    expect((await planted(pair, pair.far(), "local")).map((r) => r.id)).toEqual(
      ids,
    );
    await cutOff(pair);
    expect(
      (await linesOf(pair.far()))
        .filter((r) => r.kept.kind !== "none")
        .map((r) => r.id),
    ).toEqual(ids);
    pair.mend();
    await leapedUntil(
      pair.clock,
      () => linkKind(pair.home),
      (k) => k === "connected",
    );
    await message(pair.home, safety.id, "kept across restart");
    const home = await pair.restartHome();
    await homeOnly(pair, home, "local");
    expect((await planted(pair, home, "local")).map((r) => r.id)).toEqual(ids);
    expect(await draft(home, safety.id)).toBe("kept across restart draft");
    expect(personWords(await rowsOf(home, safety.id))).toEqual([
      "kept across restart",
    ]);
    pair.readsOld(true);
    expect(await movedTo(home, "devbox")).toMatchObject({
      kind: "refused",
      refusal: { why: homeOlderWords("devbox") },
    });
    pair.readsOld(false);
    expect(await draft(home, safety.id)).toBe("kept across restart draft");
    expect((await movedTo(home, "devbox")).kind).toBe("done");
    await homeOnly(pair, home, "devbox");
    const installed = await planted(pair, pair.far(), "devbox");
    const far = await pair.restartFar();
    await leapedUntil(
      pair.clock,
      () => linkKind(home),
      (k) => k === "connected",
    );
    await homeOnly(pair, home, "devbox");
    expect((await planted(pair, far, "devbox")).map((r) => r.id)).toEqual(
      installed.map((r) => r.id),
    );
    for (const row of installed) {
      expect(
        (
          await rpc(home, "tendies.rename", home.app, {
            tendy: row.id,
            name: "elsewhere",
          })
        ).body,
      ).toMatchObject({ kind: "refused" });
    }
    expect((await movedTo(home, "local")).kind).toBe("done");
    await homeOnly(pair, home, "local");
    const returned = await planted(pair, home, "local");
    expect(returned[0]!.parent).toBe(root);
    expect(returned[1]!.parent).toBe(returned[0]!.id);
  } finally {
    await pair.stop();
  }
}, 30000);

test("an active Safety reply receives the same protection as Home's own turn", async () => {
  const { pair, safety } = await start();
  try {
    pair.home.program.play([
      { kind: "say", text: "not done yet" },
      { kind: "pause" },
    ]);
    await say(pair.home, safety.id, "hold please");
    await until(
      () => linesOf(pair.home),
      (l) => l.find((r) => r.id === safety.id)?.state.kind === "working",
    );
    expect((await movedTo(pair.home, "devbox")).kind).toBe("refused");
  } finally {
    pair.home.program.carryOn();
    await pair.stop();
  }
}, 30000);

test("moving Home fences messages and drafts on every member", async () => {
  const { pair, before, root } = await start();
  try {
    const members = [root, ...before.map((one) => one.id)];
    for (const tendy of members) {
      const prior = await rpc(pair.home, "tendies.keepDraft", pair.home.app, {
        tendy,
        draft: "before",
      });
      expect(prior).toEqual({ status: 200, body: { kept: tendy } });
    }
    pair.holdTakes();
    const pending = movedTo(pair.home, "devbox");
    await until(
      async () => pair.takesHeld(),
      (held) => held > 0,
    );
    for (const tendy of members) {
      const blocked = await rpc(pair.home, "tendies.keepDraft", pair.home.app, {
        tendy,
        draft: "during",
      });
      const held = await rpc(pair.home, "tendies.say", pair.home.app, {
        tendy,
        words: "during",
        id: sayOf("during"),
        goes: "now",
        files: [],
        pointed: [],
      });
      expect(blocked).toEqual({
        status: 404,
        body: { error: { kind: "unknown", why: WRITES_WAIT } },
      });
      expect(
        await rpc(pair.home, "tendies.replaceDraft", pair.home.app, {
          tendy,
          version: "any",
          draft: "during",
        }),
      ).toEqual(blocked);
      expect(held).toMatchObject({
        status: 200,
        body: { kind: "refused", refusal: { why: WRITES_WAIT } },
      });
    }
    pair.letTakesGo();
    expect((await pending).kind).toBe("done");
    await homeOnly(pair, pair.home, "devbox");
    for (const tendy of members)
      expect(await draft(pair.far(), tendy)).toBe("before");
  } finally {
    pair.letTakesGo();
    await pair.stop();
  }
}, 30000);

test("an open Safety question and its page follow the owner without leaving stale records", async () => {
  const { pair, safety } = await start();
  try {
    const owner = pair.home.program.launches().length;
    await message(pair.home, safety.id, "open question");
    const token = tendyToken(pair.home, owner);
    expect((await paged(pair.home, token)).kind).toBe("done");
    const ask = await raised(pair.home, token);
    const pending = async (d: Daemon) =>
      (await rpcAnswer(d, "asks.list", d.app, {})).map((a) => [
        String(a.id),
        String(a.from),
      ]);
    expect(await pending(pair.home)).toContainEqual([ask, safety.id]);
    expect((await movedTo(pair.home, "devbox")).kind).toBe("done");
    await homeOnly(pair, pair.home, "devbox");
    const records = async (d: Daemon) => {
      const values = await stateValuesOf(d);
      return [values.has("asks/" + ask), values.has("draws/" + safety.id)];
    };
    expect({
      source: await records(pair.home),
      target: await records(pair.far()),
      pending: await pending(pair.far()),
    }).toEqual({
      source: [false, false],
      target: [true, true],
      pending: [[ask, safety.id]],
    });
  } finally {
    await pair.stop();
  }
}, 30000);

test("an offline claim restores the keeper snapshot and sets aside divergent changes", async () => {
  const { pair, before, safety, root } = await start();
  try {
    const settings = before.find((r) => r.kept.kind === "settings")!;
    for (const [tendy, value] of [
      [root, "off"],
      [settings.id, "on"],
    ] as const)
      expect(
        (
          await rpcAnswer(pair.home, "settings.write", pair.home.app, {
            tendy,
            id: "listeners",
            path: [],
            value,
          })
        ).kind,
      ).toBe("done");
    await message(pair.home, settings.id, "before copy");
    await cycled(pair);
    const saved = await until(
      () => keptCopyOn(pair.far()),
      (c) =>
        c?.home.gardens.some(
          (g) =>
            g.id === settings.id &&
            g.files.some(
              (file) =>
                file.path === "draft.txt" &&
                atob(file.bytes) === "before copy draft",
            ),
        ) === true,
    );
    for (const [key, choice] of [
      ["settings/home", "off"],
      ["settings/gardens/" + settings.id, "on"],
    ] as const) {
      const value = saved!.home.parts.find((part) => part.key === key)?.value;
      expect(value).toMatchObject({ automations: choice });
      expect(value).not.toHaveProperty("listeners");
    }
    await cutOff(pair);
    await until(
      async () => (await firstData(pair.far())).data.machines,
      (machines) => machines.some((one) => one.kind === "notConnected"),
    );
    expect(personWords(await rowsOf(pair.far(), settings.id))).toEqual([
      "before copy",
    ]);
    await message(pair.home, safety.id, "after disconnect");
    expect(
      (await rpcAnswer(pair.far(), "tendies.claimHome", pair.far().app, {}))
        .kind,
    ).toBe("done");
    const far = pair.far();
    const switchOf = async (tendy: TendyId) =>
      (await rpcAnswer(far, "tendies.settings", far.app, { tendy })).find(
        (row) => row.setting.id === "listeners",
      )?.setting.value;
    expect(await switchOf(root)).toBe("off");
    expect(await switchOf(settings.id)).toBe("on");
    expect(
      (
        await rpcAnswer(far, "settings.write", far.app, {
          tendy: settings.id,
          id: "listeners",
          path: [],
          value: null,
        })
      ).kind,
    ).toBe("done");
    expect(await switchOf(settings.id)).toBe("off");
    pair.mend();
    await homeOnly(pair, pair.home, "devbox");
    const after = await planted(pair, pair.far(), "devbox");
    const folder = asideFolderOf({ epoch: 0, by: "", generation: 0 });
    const aside = await leapedUntil(
      pair.clock,
      () => textUnder(join(pair.home.under, "state", folder)),
      (t) => t.length > 0,
    );
    const claimed = after.find((r) => r.kept.kind === "settings")!.id;
    const arrived = personWords(await rowsOf(pair.far(), claimed));
    expect({
      arrived,
      draft: await draft(pair.far(), claimed),
      aside: aside.includes("after disconnect"),
    }).toEqual({
      arrived: ["before copy"],
      draft: "before copy draft",
      aside: true,
    });
  } finally {
    await pair.stop();
  }
}, 30000);

test("a live reviewer still has a parent after a move and restart", async () => {
  let leaving = "";
  let sampled = "";
  let atDrop: Json | undefined;
  let source: Daemon | null = null;
  shaping.world = (world, machine) =>
    machine.kind !== "linked"
      ? world
      : {
          ...world,
          files: {
            ...world.files,
            remove: async (path) => {
              if (path === leaving && source)
                atDrop = (await stateValuesOf(source)).get(sampled);
              return world.files.remove(path);
            },
          },
        };
  const code = await reviewedCode();
  await writeFile(
    code + "/roles/settings-keeper.ts",
    `import {defineRole} from "tend";
 export default defineRole({id:"settings-keeper",tools:["shelf.put"],listens:[],skills:[],settings:[],secrets:[],board:"board.garden",helpers:[],carries:[],worksIn:{kind:"reading"},programTools:"all",palette:"home",offeredFirst:false});`,
  );
  const pair = await linkedPairOn(
    code,
    BUILT,
    FAKE_REPO,
    "reviewing",
    "devbox",
  );
  try {
    const safety = (await planted(pair, pair.far(), "devbox")).find(isSafety)!;
    await message(pair.far(), safety.id, "Please review");
    const { reviewer } = await judgedTwice(pair, 1);
    expect(reviewer.parent).toBe(safety.id);
    source = pair.far();
    leaving = join(source.under, "conversations", await homeOf(source));
    sampled = "roster/tendies/" + reviewer.id;
    await homeIdle(pair.far(), safety.id);
    await homeIdle(pair.far(), reviewer.id);
    expect((await movedTo(pair.home, "local")).kind).toBe("done");
    await homeOnly(pair, pair.home, "local");
    const reopened = await pair.restartFar();
    await leapedUntil(
      pair.clock,
      () => linkKind(pair.home),
      (k) => k === "connected",
    );
    await homeOnly(pair, pair.home, "local");
    const raw = (await stateValuesOf(reopened)).get(
      "roster/tendies/" + reviewer.id,
    );
    expect(atDrop).toMatchObject({ kind: "ended" });
    expect(raw).toMatchObject({ kind: "ended" });
  } finally {
    shaping.world = (world) => world;
    await pair.stop();
  }
}, 30000);

test("a failed last folder installation restores prior folders and keeps the original Home", async () => {
  let failAt = "";
  let failed = false;
  shaping.world = (world, machine) =>
    machine.kind !== "linked"
      ? world
      : {
          ...world,
          files: {
            ...world.files,
            rename: async (from, to) => {
              if (!failed && to === failAt && from.includes("/incoming/")) {
                failed = true;
                throw new Error("The test refused the last rename");
              }
              await world.files.rename(from, to);
            },
          },
        };
  try {
    const { pair, before, safety } = await start();
    try {
      const target = join(pair.far().under, "conversations");
      failAt = join(target, safety.id);
      const prior = join(target, before[0]!.id);
      await mkdir(prior, { recursive: true });
      await message(pair.home, safety.id, "original");
      expect((await movedTo(pair.home, "devbox")).kind).toBe("refused");
      expect(failed).toBe(true);
      expect(await readdir(prior)).toEqual([]);
      expect(
        (await readdir(target)).some((name) => name.startsWith(".moving-")),
      ).toBe(false);
      expect((await stateValuesOf(pair.far())).has("roster/settings")).toBe(
        false,
      );
      expect(await draft(pair.home, safety.id)).toBe("original draft");
      expect(
        (await planted(pair, pair.home, "local")).map((r) => r.id),
      ).toEqual(before.map((r) => r.id));
    } finally {
      await pair.stop();
    }
  } finally {
    shaping.world = (world) => world;
  }
}, 30000);

test("private edits at an unclaimed destination are never overwritten", async () => {
  const { pair, before, safety } = await start();
  try {
    const prior = join(pair.far().under, "conversations", safety.id);
    await mkdir(prior, { recursive: true });
    await writeFile(join(prior, "draft.txt"), "already here");
    await message(pair.home, safety.id, "new on source");
    expect((await movedTo(pair.home, "devbox")).kind).toBe("refused");
    expect(await readFile(join(prior, "draft.txt"), "utf8")).toBe(
      "already here",
    );
    expect(await draft(pair.home, safety.id)).toBe("new on source draft");
    expect(
      (await planted(pair, pair.home, "local")).map((one) => one.id),
    ).toEqual(before.map((one) => one.id));
  } finally {
    await pair.stop();
  }
}, 30000);

test("a bad keeper identity, role, parent, file or part cannot install any member", async () => {
  const { pair, root } = await start();
  const life = new AbortController();
  try {
    await cycled(pair);
    const saved = await until(
      () => keptCopyOn(pair.far()),
      (one) => one?.home.gardens.length === KEPT,
    );
    const home = saved!.home;
    const settings = home.gardens.find((one) => one.kept.kind === "settings");
    const safety = home.gardens.find(isSafety);
    if (!settings || !safety || !isRecord(safety.record))
      throw new Error("missing keeper fixture");
    const instead = (one: typeof safety) =>
      home.gardens.map((garden) => (garden === safety ? one : garden));
    await pair.home.stop();
    const far = pair.far();
    const near = listingNear(
      socketPipe(installUnder(far.under).linkSocket, realWorld().sockets),
      pair.credential(),
      life.signal,
    );
    const prior = await stateValuesOf(far);
    const variants = [
      { gardens: instead(settings) },
      {
        gardens: instead({
          ...safety,
          record: { ...safety.record, parent: root },
        }),
      },
      {
        gardens: instead({
          ...safety,
          record: { ...safety.record, role: "builder" },
        }),
      },
      {
        gardens: instead({
          ...safety,
          files: [{ path: "../stray.txt", bytes: btoa("none") }],
        }),
      },
      { parts: [{ key: "settings/machine", value: {} }] },
      { from: "some-other-machine" },
    ];
    for (const [n, change] of variants.entries()) {
      const result = await near.request(
        "r-" + n,
        { kind: "tend" },
        FAR_HOME,
        {
          ...home,
          at: { ...home.at, generation: home.at.generation + 1 },
          ...change,
        } as unknown as Json,
        null,
      );
      if (n === variants.length - 1) expect(result.kind).toBe("fault");
      else
        expect(result).toMatchObject({
          kind: "answered",
          value: { kind: "refused", why: "unread" },
        });
    }
    const after = await stateValuesOf(far);
    for (const key of [
      "roster/index",
      "roster/settings",
      "roster/tendies/" + root,
      "settings/machine",
    ])
      expect(after.get(key)).toEqual(prior.get(key));
  } finally {
    life.abort();
    await pair.stop();
  }
}, 30000);

test("a root-only payload from an older peer gets new Settings gardens under its original Home", async () => {
  const { pair, root } = await start();
  const life = new AbortController();
  try {
    await cycled(pair);
    const saved = await until(
      () => keptCopyOn(pair.far()),
      (c) => c !== null,
    );
    const { from, record, at, secrets } = saved!.home;
    await pair.home.stop();
    const far = pair.far();
    const near = listingNear(
      socketPipe(installUnder(far.under).linkSocket, realWorld().sockets),
      pair.credential(),
      life.signal,
    );
    const sent = {
      from,
      record,
      at: { ...at, generation: at.generation + 1 },
      parts: [],
      files: [],
      secrets,
    };
    expect(
      await near.request("legacy", { kind: "tend" }, FAR_HOME, sent, null),
    ).toMatchObject({ kind: "answered", value: { kind: "taken" } });
    const kept = await planted(pair, far, "devbox");
    expect(kept.map((row) => row.parent)).toEqual([
      root,
      ...TEND_JOB_IDS.map(() => kept[0]!.id),
    ]);
    const next = {
      ...sent,
      at: { ...sent.at, generation: sent.at.generation + 1 },
    };
    expect(
      await near.request("newer", { kind: "tend" }, FAR_HOME, next, null),
    ).toMatchObject({
      kind: "answered",
      value: {
        kind: "refused",
        why: "another",
        about: { home: root, said: { kind: "holds", at: sent.at } },
      },
    });
    expect(
      await near.request(
        "invalid",
        { kind: "tend" },
        FAR_HOME,
        { ...next, record: { id: root } },
        null,
      ),
    ).toMatchObject({
      kind: "answered",
      value: {
        kind: "refused",
        why: "unread",
        about: { home: root, said: { kind: "holds", at: sent.at } },
      },
    });
  } finally {
    life.abort();
    await pair.stop();
  }
}, 30000);

test("a machine that holds Home keeps it, with its settings and gardens, when a linked one sends another", async () => {
  const { pair, root } = await start();
  const life = new AbortController();
  try {
    await cycled(pair);
    const saved = await until(
      () => keptCopyOn(pair.far()),
      (one) => one?.home.gardens.length === KEPT,
    );
    const home = saved!.home;
    await pair.home.stop();
    const far = pair.far();
    const near = listingNear(
      socketPipe(installUnder(far.under).linkSocket, realWorld().sockets),
      pair.credential(),
      life.signal,
    );
    const sends = (id: string, sent: typeof home) =>
      near.request(
        id,
        { kind: "tend" },
        FAR_HOME,
        sent as unknown as Json,
        null,
      );
    const at = { ...home.at, generation: home.at.generation + 1 };
    expect(await sends("held", { ...home, at })).toMatchObject({
      kind: "answered",
      value: { kind: "taken" },
    });
    const settings = "settings/home";
    const prior = await stateValuesOf(far);
    expect(home.parts.map((part) => part.key)).toContain(settings);
    const parts = home.parts.map((part) =>
      part.key === settings ? { ...part, value: {} } : part,
    );
    const later = { ...at, generation: at.generation + 1 };
    const claimed = { ...at, epoch: at.epoch + 1, by: home.from };
    const minted = (id: string) =>
      id.replace(/^t-./, (start) => (start === "t-0" ? "t-1" : "t-0"));
    const another: typeof home = JSON.parse(
      [root, ...home.gardens.map((one) => String(one.id))].reduce(
        (text, id) => text.replaceAll(id, minted(id)),
        JSON.stringify({ ...home, at: later, parts }),
      ),
    );
    const answers = [
      await sends("later", { ...home, at: later, parts }),
      await sends("claimed", { ...home, at: claimed, parts }),
      await sends("another", another),
    ];
    const after = await stateValuesOf(far);
    expect(answers).toMatchObject(
      ["another", "behind", "another"].map((why) => ({
        kind: "answered",
        value: { kind: "refused", why },
      })),
    );
    for (const key of [
      settings,
      "roster/index",
      "roster/settings",
      `roster/tendies/${root}`,
    ])
      expect(after.get(key)).toEqual(prior.get(key));
  } finally {
    life.abort();
    await pair.stop();
  }
}, 30000);

for (const side of ["source", "destination"]) {
  test(`lost move acknowledgement and a ${side} restart leave one copy of Safety`, async () => {
    const { pair, root, before, safety } = await start();
    try {
      await message(pair.home, safety.id, "move once");
      pair.stall();
      const pressing = rpc(pair.home, "tendies.moveHome", pair.home.app, {
        machine: "devbox",
      }).catch(() => null);
      await until(
        async () => (await holdsHome(pair.far(), root))[0],
        (value) => value === true,
      );
      const was = pair.far();
      const home = side === "source" ? await pair.restartHome() : pair.home;
      if (side === "destination") await pair.restartFar();
      pair.mend();
      await pressing;
      const far = await farAgain(pair, was);
      await homeOnly(pair, home, "devbox");
      expect((await planted(pair, far, "devbox")).map((row) => row.id)).toEqual(
        before.map((row) => row.id),
      );
      expect(personWords(await rowsOf(far, safety.id))).toEqual(["move once"]);
      expect(await draft(far, safety.id)).toBe("move once draft");
      expect((await stateValuesOf(home)).has("roster/settings")).toBe(false);
    } finally {
      pair.mend();
      await pair.stop();
    }
  }, 30000);
}

for (const edited of [false, true]) {
  test(
    edited
      ? "an edited folder survives an interrupted installation and retry"
      : "a restart recovers the folders left by an interrupted transfer",
    async () => {
      let at = "";
      let interrupted = false;
      shaping.world = (world, machine) =>
        machine.kind !== "linked"
          ? world
          : {
              ...world,
              files: {
                ...world.files,
                rename: async (from, to) => {
                  if (interrupted && to.includes("/incoming/"))
                    throw new Error("rollback could not run");
                  await world.files.rename(from, to);
                  if (to === at && from.includes("/incoming/")) {
                    interrupted = true;
                    throw new Error(
                      "last rename completed before the daemon died",
                    );
                  }
                },
              },
            };
      try {
        const { pair, before, safety } = await start();
        try {
          await message(pair.home, safety.id, "please keep");
          at = join(pair.far().under, "conversations", safety.id);
          expect((await movedTo(pair.home, "devbox")).kind).toBe("refused");
          expect(interrupted).toBe(true);
          at = "";
          const folder = join(pair.far().under, "conversations", safety.id);
          expect(await readFile(join(folder, "draft.txt"), "utf8")).toBe(
            "please keep draft",
          );
          if (edited)
            await writeFile(join(folder, "draft.txt"), "private edit");
          const far = await pair.restartFar();
          await leapedUntil(
            pair.clock,
            () => linkKind(pair.home),
            (k) => k === "connected",
          );
          const result = await movedTo(pair.home, "devbox");
          if (edited) {
            expect(result.kind).toBe("refused");
            expect(await readFile(join(folder, "draft.txt"), "utf8")).toBe(
              "private edit",
            );
            expect(await draft(pair.home, safety.id)).toBe("please keep draft");
          } else {
            expect(result.kind).toBe("done");
            await homeOnly(pair, pair.home, "devbox");
            expect(
              (await planted(pair, far, "devbox")).map((row) => row.id),
            ).toEqual(before.map((row) => row.id));
            expect(await draft(far, safety.id)).toBe("please keep draft");
          }
        } finally {
          await pair.stop();
        }
      } finally {
        shaping.world = (world) => world;
      }
    },
    30000,
  );
}

test("a pending Safety proposal moves with its owner, still requires a person to save it, and Home is told there that they did", async () => {
  const { pair, safety, root } = await start();
  try {
    const gate = async (d: Daemon) =>
      listedOf(
        (await rpc(d, "tendies.settings", d.app, { tendy: root })).body,
      ).find(([id]) => id === "gate.safety");
    await letThroughOn(pair.home, "devbox");
    const before = await gate(pair.home);
    if (!before) throw new Error("No Safety setting in fixture");
    const value = before[1] === "reviewing" ? "yolo" : "reviewing";
    const owner = pair.home.program.launches().length;
    await message(pair.home, safety.id, "propose a review policy");
    const propose = await rpcAnswer(
      pair.home,
      "tools.call",
      tendyToken(pair.home, owner),
      {
        call: "settings.change",
        input: {
          garden: "home",
          changes: [
            { id: "gate.safety", value, was: before[2] ? before[1] : null },
          ],
        },
      },
    );
    expect(propose.kind).toBe("done");
    const card = await settingsCard(pair.home, safety.id);
    expect(card.words[0]).toBe("Change 1 setting in Home");
    await toldOf(pair.home, root, "Safety and permissions proposed settings");
    await homeIdle(pair.home, root);
    expect((await movedTo(pair.home, "devbox")).kind).toBe("done");
    await homeOnly(pair, pair.home, "devbox");
    const far = pair.far();
    expect(await gate(far)).toEqual(before);
    expect(await settingsCard(far, safety.id)).toEqual(card);
    const next = far.program.launches().length;
    await message(far, safety.id, "after moving");
    const outside = await rpcAnswer(far, "tools.call", tendyToken(far, next), {
      call: "settings.change",
      input: {
        garden: "home",
        changes: [{ id: "pr.landNeedsApproval", value: false, was: null }],
      },
    });
    expect(outside.kind).toBe("refused");
    expect((await answerCard(far, safety.id, ["Save"])).kind).toBe("done");
    expect(
      await until(
        () => gate(far),
        (seen) => seen?.[1] === value,
      ),
    ).toEqual(["gate.safety", value, true]);
    await toldOf(
      far,
      root,
      "The person saved what Safety and permissions proposed.",
    );
  } finally {
    await pair.stop();
  }
}, 30000);

const isPots = (one: { readonly kept: KeptPlace }): boolean =>
  one.kept.kind === "job" && one.kept.job === "pots";

const potsIn = async (folder: string): Promise<void> => {
  await mkdir(`${folder}/toolkits`, { recursive: true });
  await mkdir(`${folder}/roles`, { recursive: true });
  await writeFile(`${folder}/toolkits/pots.ts`, POTS);
  await writeFile(`${folder}/roles/potter.ts`, wearing("potter", "pots"));
};

const HANDED = "Pots4Jobs0";

const potsHanded = async (own: string): Promise<void> => {
  await potsIn(`${own}/${HANDED}`);
  await writeFile(`${own}/handed`, `${HANDED}\n${"a".repeat(64)}\n/pots\n`);
};

const keptOn = (
  pair: Severable,
  d: Daemon,
  holds: (rows: readonly TendyLine[]) => boolean,
) =>
  leapedUntil(
    pair.clock,
    async () => (await linesOf(d)).filter((row) => row.kept.kind !== "none"),
    holds,
  );

const startOwning = async (farOwn: string) => {
  const pair = await linkedPairWith(
    await realRolesCode(),
    BUILT,
    FAKE_REPO,
    "yolo",
    "dialing",
    farOwn,
  );
  await homeIdle(pair.home, await homeOf(pair.home));
  return { pair, before: await planted(pair, pair.home, "local") };
};

test("Home reaches a machine that does not declare a toolkit's job with that job's garden archived, and the same garden comes back when the machine declares it", async () => {
  const farOwn = await scratch();
  const { pair, before } = await startOwning(farOwn);
  try {
    const own = await scratch();
    await potsIn(own);
    await rpcAnswer(pair.home, "settings.writeHere", pair.home.app, {
      id: "code.own",
      path: [],
      value: own,
    });
    const pots = (
      await keptOn(pair, pair.home, (rows) => rows.some(isPots))
    ).find(isPots)!;
    await message(pair.home, pots.id, "water daily");
    expect((await movedTo(pair.home, "devbox")).kind).toBe("done");
    await homeOnly(pair, pair.home, "devbox");
    const arrived = await planted(pair, pair.far(), "devbox");
    const archived = (
      await rpcAnswer(pair.far(), "tendies.archived", pair.far().app, {})
    ).find((one) => one.id === pots.id);
    await potsHanded(farOwn);
    const back = (
      await keptOn(pair, pair.far(), (rows) => rows.some(isPots))
    ).find(isPots);
    expect([
      arrived.map((row) => row.id),
      archived?.why,
      back?.id,
      back?.machine,
      back?.parent,
      personWords(await rowsOf(pair.far(), pots.id)),
    ]).toEqual([
      before.map((row) => row.id),
      jobGoneWords("Watering"),
      pots.id,
      "devbox",
      arrived.find((row) => row.kept.kind === "settings")!.id,
      ["water daily"],
    ]);
  } finally {
    await pair.stop();
  }
}, 30000);

test("Home reaches a machine that declares a job the sending machine does not, and that machine plants the job's garden", async () => {
  const farOwn = await scratch();
  await potsHanded(farOwn);
  const { pair, before } = await startOwning(farOwn);
  try {
    expect((await movedTo(pair.home, "devbox")).kind).toBe("done");
    await homeOnly(pair, pair.home, "devbox");
    const after = await keptOn(
      pair,
      pair.far(),
      (rows) =>
        rows.length === KEPT + 1 &&
        rows.every((row) => row.machine === "devbox"),
    );
    expect([
      after.filter((row) => !isPots(row)).map((row) => row.id),
      after.find(isPots)?.parent,
    ]).toEqual([
      before.map((row) => row.id),
      after.find((row) => row.kept.kind === "settings")!.id,
    ]);
  } finally {
    await pair.stop();
  }
}, 30000);

test("a linked machine ending Safety's garden in Tend's hand is refused, and the garden stays", async () => {
  const { pair, safety } = await start();
  const life = new AbortController();
  try {
    expect((await movedTo(pair.home, "devbox")).kind).toBe("done");
    await homeOnly(pair, pair.home, "devbox");
    await planted(pair, pair.far(), "devbox");
    const near = listingNear(
      socketPipe(
        installUnder(pair.far().under).linkSocket,
        realWorld().sockets,
      ),
      pair.credential(),
      life.signal,
    );
    const ended = await near.request(
      "end-safety",
      { kind: "tend" },
      "tendies.end",
      { tendy: safety.id, why: "tidying up" },
      null,
    );
    const still = (await linesOf(pair.far())).some(
      (row) => row.id === safety.id,
    );
    expect([ended, still]).toMatchObject([
      {
        kind: "answered",
        value: {
          answer: { kind: "refused", refusal: { kind: { kind: "denied" } } },
        },
      },
      true,
    ]);
  } finally {
    life.abort();
    await pair.stop();
  }
}, 30000);

test("a job's garden archived before Home moves goes with Home as archived, stays out of the sender's archive, and comes back with its conversation once the receiver declares the job", async () => {
  const farOwn = await scratch();
  const { pair, before } = await startOwning(farOwn);
  try {
    const own = await scratch();
    await potsIn(own);
    await rpcAnswer(pair.home, "settings.writeHere", pair.home.app, {
      id: "code.own",
      path: [],
      value: own,
    });
    const pots = (
      await keptOn(pair, pair.home, (rows) => rows.some(isPots))
    ).find(isPots)!;
    await message(pair.home, pots.id, "water daily");
    await rm(`${own}/toolkits/pots.ts`);
    await rm(`${own}/roles/potter.ts`);
    await planted(pair, pair.home, "local");
    expect((await movedTo(pair.home, "devbox")).kind).toBe("done");
    await homeOnly(pair, pair.home, "devbox");
    await planted(pair, pair.far(), "devbox");
    const archivedOn = async (d: Daemon) =>
      (await rpcAnswer(d, "tendies.archived", d.app, {}))
        .filter((one) => one.id === pots.id)
        .map((one) => one.machine);
    const away = [
      (await stateValuesOf(pair.home)).has("roster/tendies/" + pots.id),
      await until(
        () => archivedOn(pair.far()),
        (machines) => machines.length === 1,
      ),
    ];
    await potsHanded(farOwn);
    const back = (
      await keptOn(pair, pair.far(), (rows) => rows.some(isPots))
    ).find(isPots);
    expect([
      away,
      back?.id,
      back?.machine,
      personWords(await rowsOf(pair.far(), pots.id)),
      before.length,
    ]).toEqual([[false, ["devbox"]], pots.id, "devbox", ["water daily"], KEPT]);
  } finally {
    await pair.stop();
  }
}, 30000);
