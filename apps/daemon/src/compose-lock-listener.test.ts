import { afterEach, expect, test } from "bun:test";
import { cp, readFile, writeFile } from "node:fs/promises";
import {
  isApproval,
  isRecord,
  type Answer,
  type Json,
  type TendyId,
} from "../../../packages/protocol/src/index";
import {
  alertsCalling,
  asksCalling,
  faceIn,
} from "../../../packages/view/src/calls";
import builder from "../../../roles/builder/index";
import {
  ACCEPTANCE,
  FAKE_REPO,
  ROOT,
  MESSAGES,
  SDK,
  TENDY_TOOL,
  cleanupScratch,
  farBuilder,
  firstData,
  leapedUntil,
  linkedPairOn,
  realBuild,
  rpcAnswer,
  scratch,
  stateValuesOf,
  startOn,
  until,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const lastCheck = (answer: Answer) => {
  const list = answer.kind === "done" ? answer.done.listeners : null;
  const last = Array.isArray(list) && isRecord(list[0]) ? list[0].last : null;
  return isRecord(last) ? last.answered : null;
};

const explanation = {
  title: "Watch each Builder for changes",
  why: "Explain changes on the board without editing the worktree.",
  statements:
    'root = Diagram("Watch", "flow", [Node("files","Files",[],"","same"), Node("board","Board",[],"","added"),Edge("files","board","changed","solid","","added")])',
};

const open = async (homeOn: "dialing" | "devbox" = "dialing") => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await cp(MESSAGES, code + "/toolkits/messages.ts");
  await cp(TENDY_TOOL, code + "/toolkits/tendy.ts");
  await cp(ROOT + "/toolkits/saving", code + "/toolkits/saving", {
    recursive: true,
  });
  const role = code + "/roles/builder.ts";
  const picks = builder.tools.filter(
    (name) =>
      name.startsWith("saving.") ||
      name.startsWith("tendy.listen") ||
      name === "tendy.unlisten" ||
      name === "messages.show",
  );
  await writeFile(
    role,
    (await readFile(role, "utf8")).replace(
      '"shelf.put"',
      ["shelf.put", ...picks].map((s) => JSON.stringify(s)).join(", "),
    ),
  );
  const pair = await linkedPairOn(
    code,
    (under) => realBuild(under + "/builds", SDK),
    FAKE_REPO,
    "yolo",
    homeOn,
  );
  const mac = pair.home;
  try {
    const { token, far, home } = await farBuilder(pair, "yolo");
    const call = (call: string, input: Json = {}) =>
      rpcAnswer(pair.far(), "tools.call", token, { call, input });
    const watch = async (source: typeof refined) => {
      expect(await call("tendy.listen", source)).toMatchObject({
        kind: "done",
        done: { listening: source.id },
      });
      pair.clock.leap(source.every);
      await until(
        () => call("tendy.listeners"),
        (a) => lastCheck(a) === "nothing",
      );
    };
    const pending = async () =>
      (await firstData(mac)).data.asks.filter(isApproval);
    const propose = async (source = refined) => {
      const result = await call("saving.lock", { id: refined.id, explanation });
      expect(result).toMatchObject({
        kind: "done",
        done: { proposed: expect.any(String) },
      });
      const asks = await until(pending, (a) => a.length === 1);
      const request = { ask: asks[0]!.id, version: asks[0]!.version };
      const review = await rpcAnswer(mac, "code.review", mac.app, request);
      expect(review).toMatchObject({
        kind: "done",
        done: {
          review: {
            machine: "devbox",
            listener: { ...source, role: "builder" },
            explanation: { title: explanation.title },
          },
        },
      });
      if (review.kind !== "done") throw new Error(JSON.stringify(review));
      const { approval } = review.done.review as { approval: string };
      return {
        approval,
        decide: (approval: string | null) =>
          rpcAnswer(mac, "code.decide", mac.app, { ...request, approval }),
      };
    };
    const held = async (id: TendyId) =>
      (await firstData(mac)).data.tendies
        .find((t) => t.id === id)
        ?.holds?.listeners.filter((l) => l.of.id === refined.id) ?? [];
    return { pair, mac, home, far, call, watch, pending, propose, held };
  } catch (error) {
    await pair.stop();
    throw error;
  }
};

const refined = {
  id: "watch-files",
  every: 10000,
  when: 'async tend => { const n = await tend.store.get("checked"); await tend.store.put("checked", (n ?? 0) + 1); return null }',
  then: 'async (tend, seen) => tend.mail(tend.caller.who.tendy, "Changed " + seen)',
};

// Protocol integration. The separate Builder eval is in tests/evals/listeners.
test("one board approval promotes a verified devbox trial unchanged to existing and future Builders without a toolkit", async () => {
  const { pair, mac, home, far, call, watch, pending, propose, held } =
    await open();
  try {
    const local = await startOn(mac, home, "local", "yolo");
    await watch({ ...refined, every: 5000, when: "async () => null" });
    await watch(refined);
    const drop = await propose();
    expect(await held(local)).toEqual([]);
    expect((await drop.decide(null)).kind).toBe("done");
    await until(pending, (a) => !a.length);
    expect(await call("tendy.listeners")).toMatchObject({
      done: { listeners: [refined] },
    });
    expect(await held(local)).toEqual([]);
    const lock = await propose();
    expect((await lock.decide("not the review")).kind).toBe("refused");
    expect((await lock.decide(lock.approval)).kind).toBe("done");
    await until(pending, (a) => !a.length);
    expect((await lock.decide(lock.approval)).kind).toBe("refused");
    const future = await startOn(mac, local, "devbox", "yolo");
    for (const id of [local, far, future]) {
      const watchers = await until(
        () => held(id),
        (l) => l.some((one) => one.of.kind === "role"),
      );
      expect(watchers).toMatchObject([
        { of: { kind: "role", id: refined.id }, every: refined.every },
      ]);
    }
    expect(await call("tendy.listeners")).toMatchObject({
      done: { listeners: [] },
    });
    expect(await held(home)).toEqual([]);
    pair.clock.leap(refined.every);
    for (const id of [local, far, future]) {
      const rows = await until(
        () => held(id),
        (l) => l.some((one) => one.looked !== null),
      );
      expect(rows).toMatchObject([
        { failed: null, looked: expect.any(String) },
      ]);
    }
    expect(await pending()).toEqual([]);
    for (const id of [local, far, future]) {
      await until(
        async () =>
          (await stateValuesOf(id === local ? mac : pair.far())).get(
            "listeners/store/" + id + "/checked",
          ),
        (checked) => checked === (id === far ? 2 : 1),
      );
    }
    expect(await call("tendy.listen", refined)).toMatchObject({
      kind: "refused",
      refusal: {
        why: expect.stringContaining(
          "remove it under Locked Builder listeners",
        ),
      },
    });
    expect(await call("saving.where")).toMatchObject({
      kind: "done",
      done: {
        active: {
          listeners: expect.arrayContaining([
            expect.objectContaining({ of: { kind: "role", id: refined.id } }),
          ]),
        },
      },
    });
    const locks = (await rpcAnswer(mac, "settings.list", mac.app, {})).find(
      (x) => x.setting.id === "roles.listeners",
    );
    expect(locks?.setting.value).toMatchObject([
      { ...refined, role: "builder" },
    ]);
    expect(
      (
        await rpcAnswer(mac, "settings.write", mac.app, {
          tendy: home,
          id: "roles.listeners",
          value: [],
          path: [],
        })
      ).kind,
    ).toBe("done");
    for (const id of [local, far, future])
      await until(
        () => held(id),
        (l) => l.length === 0,
      );
    expect(await call("tendy.listeners")).toMatchObject({
      done: { listeners: [] },
    });
  } finally {
    await pair.stop();
  }
}, 30000);

test("a lock is refused before the first check, after a failure or edit, and through a raw settings write", async () => {
  const { pair, mac, home, call, watch, propose, pending } = await open();
  const lock = () => call("saving.lock", { id: refined.id, explanation });
  try {
    expect((await lock()).kind).toBe("refused");
    await call("tendy.listen", {
      ...refined,
      when: "async () => {throw new Error('failed check')}",
    });
    expect((await lock()).kind).toBe("refused");
    pair.clock.leap(refined.every);
    await until(
      () => call("tendy.listeners"),
      (a) => lastCheck(a) === "threw",
    );
    expect((await lock()).kind).toBe("refused");
    await watch(refined);
    const seen = await propose();
    await watch({ ...refined, every: 7000 });
    expect((await seen.decide(seen.approval)).kind).toBe("refused");
    expect((await seen.decide(null)).kind).toBe("done");
    await until(pending, (a) => a.length === 0);
    expect(await call("tendy.listeners")).toMatchObject({
      done: { listeners: [{ ...refined, every: 7000 }] },
    });
    const item = { ...refined, role: "builder", sdk: 65 };
    expect(
      (
        await rpcAnswer(mac, "settings.write", mac.app, {
          tendy: home,
          id: "roles.listeners",
          path: [],
          value: [item],
        })
      ).kind,
    ).toBe("refused");
    expect(
      (
        await rpcAnswer(mac, "settings.add", mac.app, {
          tendy: home,
          id: "roles.listeners",
          item,
        })
      ).kind,
    ).toBe("refused");
  } finally {
    await pair.stop();
  }
}, 30000);

test("the Mac still owns the decision when Home itself runs on the devbox", async () => {
  const { pair, mac, home, watch, propose, held } = await open("devbox");
  try {
    await watch(refined);
    const lock = await propose();
    expect(await lock.decide(lock.approval)).toMatchObject({ kind: "done" });
    const local = await startOn(mac, home, "local", "yolo");
    await until(
      () => held(local),
      (l) => l.some((one) => one.of.kind === "role"),
    );
  } finally {
    await pair.stop();
  }
}, 30000);

test("a locked listener can bring a change to the person's attention without asking a question", async () => {
  const { pair, mac, far, watch, propose, pending } = await open();
  try {
    const source = {
      ...refined,
      when: `async t => {
        const seen = await t.store.get("seen")
        if (seen === 3) return null
        await t.store.put("seen", (seen ?? 0) + 1)
        return seen
      }`,
      then: `async (t, n) => {
        await t.call("messages.show", {key:"attention", what:"Change "+n, at:{kind:"none"}})
      }`,
    };
    await watch(source);
    const lock = await propose(source);
    expect((await lock.decide(lock.approval)).kind).toBe("done");
    await until(pending, (a) => !a.length);
    pair.clock.leap(source.every);
    const { data } = await until(
      () => firstData(mac),
      ({ data }) => data.asks.some((a) => a.key === "attention"),
    );
    const owner = data.tendies.find((t) => t.id === far)!;
    expect(asksCalling(data).filter((a) => a.from === far)).toMatchObject([
      { key: "attention", wants: { kind: "look" } },
    ]);
    const alerts = alertsCalling(data).filter((a) => a.from === far);
    expect(alerts).toHaveLength(1);
    expect(faceIn(data, owner).state).toBe("needs");
    expect(owner.state.kind).not.toBe("waitingOnYou");
    const { data: again } = await leapedUntil(
      pair.clock,
      () => firstData(mac),
      ({ data }) =>
        data.asks.some((a) => a.key === "attention" && a.version === 2),
    );
    expect(again.asks.filter((a) => a.key === "attention")).toMatchObject([
      { wants: { kind: "look", what: "Change 2" } },
    ]);
    const updated = alertsCalling(again).filter((a) => a.from === far);
    expect(updated).toHaveLength(1);
    expect(updated[0]!.key).not.toBe(alerts[0]!.key);
  } finally {
    await pair.stop();
  }
}, 30000);
