import { afterEach, expect, test } from "bun:test";
import { cp, readFile, writeFile } from "node:fs/promises";
import {
  isApproval,
  type Json,
  type TendyId,
} from "../../../packages/protocol/src/index";
import builder from "../../../roles/builder/index";
import {
  ACCEPTANCE,
  FAKE_REPO,
  ROOT,
  SDK,
  TENDY_TOOL,
  cleanupScratch,
  farBuilder,
  firstData,
  linkedPairOn,
  realBuild,
  rpcAnswer,
  scratch,
  startOn,
  until,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const explanation = {
  title: "Watch each Builder for changes",
  why: "Explain changes on the board without editing the worktree.",
  statements:
    'root = Diagram("Watch", "flow", [Node("files","Files",[],"","same"), Node("board","Board",[],"","added"),Edge("files","board","changed","solid","","added")])',
};

const open = async () => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await cp(TENDY_TOOL, code + "/toolkits/tendy.ts");
  await cp(ROOT + "/toolkits/saving", code + "/toolkits/saving", {
    recursive: true,
  });
  const role = code + "/roles/builder.ts";
  const picks = builder.tools.filter(
    (name) =>
      name.startsWith("saving.") ||
      name.startsWith("tendy.listen") ||
      name === "tendy.unlisten",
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
    "dialing",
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
        (a) =>
          a.kind === "done" &&
          JSON.stringify(a.done).includes('"answered":"nothing"'),
      );
    };
    const pending = async () =>
      (await firstData(mac)).data.asks.filter(isApproval);
    const propose = async () => {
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
            listener: { ...refined, role: "builder" },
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
  when: 'async tend => { await tend.store.put("checked", true); return null }',
  then: 'async (tend, seen) => tend.mail(tend.caller.who.tendy, "Changed " + seen)',
};

test("listener lock eval: one board approval promotes a verified devbox trial unchanged to existing and future Builders without a toolkit", async () => {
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
  } finally {
    await pair.stop();
  }
}, 30000);
