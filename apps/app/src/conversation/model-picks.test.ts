import { answersOn } from "../answers";
import { readPicks } from "../outcome";
import { expect, test } from "bun:test";
import {
  answered,
  failed,
  fakeClient,
  waiting,
  type Frame,
} from "../../../../packages/client/src/fake";
import type { Call } from "../../../../packages/client/src/index";
import {
  LadderName,
  ProgramName,
  RoleId,
  SettingId,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import { modelPicks } from "./model-picks";
import { KEPT_WARM_MS } from "./use-live";

const REED = {
  id: TendyId.spelled("t-reed"),
  role: RoleId.spelled("builder"),
  parent: TendyId.spelled("t-moss"),
  machine: "local",
};

const listed = (ladder: string) =>
  answered({
    entries: [],
    ladders: [LadderName.spelled(ladder)],
    maps: [],
    banned: [],
  });

const connection = (read: () => Frame) =>
  fakeClient({
    live: [],
    stream: [],
    reachable: true,
    script: {
      "tendies.picks": read,
      "models.askAgain": () =>
        answered({ kind: "done", done: { refreshed: true } }),
    },
  });

test("a retained list belongs to one connection, Tendy, garden, role and machine", async () => {
  const clock = manualClock(0);
  const { call } = connection(() => listed("studio"));
  const source = modelPicks(call, REED, clock);
  const read = await source.read();
  expect(read.kind).toBe("read");
  expect(modelPicks(call, { ...REED }, clock).last()).toBe(read);
  const another = connection(() => listed("another"));
  expect(modelPicks(another.call, REED, clock).last().kind).toBe("reading");
  for (const change of [
    { id: TendyId.spelled("t-fern") },
    { parent: null },
    { role: RoleId.spelled("reviewer") },
    { machine: "remote" },
  ]) {
    await modelPicks(call, REED, clock).read();
    expect(modelPicks(call, { ...REED, ...change }, clock).last().kind).toBe(
      "reading",
    );
  }
});

test("a pending read from the old garden cannot supply the new one after a move", async () => {
  const clock = manualClock(0);
  const { call, holds } = connection(() => listed("studio"));
  const release = holds();
  const pending = modelPicks(call, REED, clock).read();
  const moved = modelPicks(
    call,
    { ...REED, parent: TendyId.spelled("t-fern") },
    clock,
  );
  release();
  expect((await pending).kind).toBe("reading");
  expect(moved.last().kind).toBe("reading");
});

test("asking the program again bypasses a pending read and its late answer cannot roll the list back", async () => {
  const fresh = connection(() => listed("new"));
  const old = connection(() => listed("old"));
  const release = old.holds();
  let asked = false;
  const call: Call = (name, input) => {
    if (name === "models.askAgain") asked = true;
    return (asked ? fresh : old).call(name, input);
  };
  const source = modelPicks(call, REED, manualClock(0));
  const first = source.read();
  const answer = await source.host.askAgain(
    { kind: "tendy", tendy: REED.id },
    ProgramName.spelled("work-pi"),
  );
  expect(answer.picks).toMatchObject({
    kind: "read",
    pickable: { ladders: ["new"] },
  });
  release();
  expect(await first).toBe(answer.picks);
  expect(source.last()).toBe(answer.picks);
});

test("a dropped connection keeps the last good list, a refusal clears it and a retry reads afresh", async () => {
  let frame = listed("studio");
  const client = connection(() => frame);
  const source = modelPicks(client.call, REED, manualClock(0));
  const read = await source.read();
  frame = waiting("ask-2", "remote");
  expect((await source.read()).kind).toBe("refused");
  expect(source.last()).toBe(read);
  client.reaches(false);
  await source.read();
  expect(source.last()).toBe(read);
  client.reaches(true);
  frame = failed(403, "unauthorized", "no access");
  await source.read();
  expect(source.last().kind).toBe("refused");
  frame = listed("new");
  await source.read();
  expect(source.last()).toMatchObject({
    kind: "read",
    pickable: { ladders: ["new"] },
  });
});

test("a rejected request leaves the next read free to try again", async () => {
  const client = connection(() => listed("studio"));
  let broken = true;
  const call: Call = (name, input) =>
    broken
      ? Promise.reject(new Error("connection closed"))
      : client.call(name, input);
  const source = modelPicks(call, REED, manualClock(0));
  expect((await source.read()).kind).toBe("refused");
  broken = false;
  expect((await source.read()).kind).toBe("read");
});

test("a closed conversation's list expires with its warm transcript unless the conversation is reopened", async () => {
  const clock = manualClock(0);
  const { call } = connection(() => listed("studio"));
  const first = modelPicks(call, REED, clock);
  const close = first.watch(() => {});
  await first.read();
  close();
  clock.advance(KEPT_WARM_MS - 1);
  const reopened = modelPicks(call, REED, clock);
  const closeAgain = reopened.watch(() => {});
  clock.advance(KEPT_WARM_MS);
  expect(modelPicks(call, REED, clock).last().kind).toBe("read");
  closeAgain();
  clock.advance(KEPT_WARM_MS);
  expect(modelPicks(call, REED, clock).last().kind).toBe("reading");
});

test("the conversation and Settings read the same typed options and never silently fall back after a denial", async () => {
  const targets: unknown[] = [];
  const catalog = { entries: [], ladders: [], maps: [], banned: [] };
  const order = { accounts: [], models: [] };
  const options = {
    catalog,
    order,
    inherited: order,
    available: [],
    machine: "devbox",
    current: null,
    custom: false,
    temporary: false,
    next: null,
    issue: "Needs a sign-in",
  };
  const client = fakeClient({
    live: [],
    stream: [],
    reachable: true,
    script: {
      "tendy.options": ({ of }) => {
        targets.push(of);
        return answered({ kind: "done", done: { options } });
      },
    },
  });
  const picked = await modelPicks(client.call, REED, manualClock(0)).read();
  const scope = {
    kind: "garden" as const,
    garden: REED.parent,
    machine: "devbox",
  };
  const settings = await readPicks(client.call, scope);
  expect(picked).toMatchObject({ kind: "read", options });
  expect(settings).toMatchObject({ kind: "read", options });
  expect(targets).toEqual([{ kind: "tendy", tendy: REED.id }, scope]);
  const denied = fakeClient({
    live: [],
    stream: [],
    reachable: true,
    script: {
      "tendy.options": () =>
        answered({
          kind: "refused",
          refusal: { kind: { kind: "denied" }, why: "not permitted" },
        }),
    },
  });
  expect(await readPicks(denied.call, scope)).toMatchObject({
    kind: "refused",
    why: "not permitted",
  });
  expect(denied.calls.map((x) => x.name)).toEqual(["tendy.options"]);
});

test("a devbox on the previous protocol can still serve its catalog", async () => {
  const peer = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "tendy.options": () =>
        failed(404, "unknown", "no procedure is called tendy.options"),
      "tendies.picks": () => listed("devbox"),
    },
  });
  expect(
    await readPicks(peer.call, { kind: "tendy", tendy: REED.id }),
  ).toMatchObject({ kind: "read", pickable: { ladders: ["devbox"] } });
});

const oldDevbox = (name: string) =>
  answered({
    kind: "refused",
    refusal: {
      kind: { kind: "unknown", closest: [] },
      why: `devbox runs an older Tend, which serves no ${name}: update Tend there`,
    },
  });
const saveDefaults = (call: Call) =>
  answersOn(call).changeSettings({
    kind: "changeSettings",
    garden: REED.parent,
    changes: [
      {
        id: SettingId.spelled("models.ladders"),
        was: ["before"],
        value: ["after"],
      },
    ],
  });

test("a linked older daemon can still serve choices and save model defaults through its earlier procedures", async () => {
  const peer = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "tendy.options": () => oldDevbox("tendy.options"),
      "tendies.picks": () => listed("devbox"),
      "tendy.pick": () => oldDevbox("tendy.pick"),
      "settings.change": () =>
        answered({ kind: "done", done: { changed: ["models.ladders"] } }),
    },
  });
  const of = { kind: "tendy" as const, tendy: REED.id };
  expect(await readPicks(peer.call, of)).toMatchObject({
    kind: "read",
    pickable: { ladders: ["devbox"] },
  });
  expect(await saveDefaults(peer.call)).toEqual({ kind: "done" });
  expect(peer.calls.map((c) => c.name)).toEqual([
    "tendy.options",
    "tendies.picks",
    "tendy.pick",
    "settings.change",
  ]);
  expect(peer.calls.at(-1)?.input).toEqual({
    garden: REED.parent,
    changes: [{ id: "models.ladders", was: ["before"], value: ["after"] }],
  });
});

test("a denied, uncertain or unrelated failure never sends a second write", async () => {
  for (const reply of [
    failed(403, "denied", "no procedure tendy.pick"),
    failed(503, "unreachable", "the link closed"),
    failed(400, "unknown", "no such model"),
    oldDevbox("tendy.options"),
    answered({
      kind: "refused",
      refusal: {
        kind: { kind: "denied" },
        why: "devbox runs an older Tend, which serves no tendy.pick: update Tend there",
      },
    }),
    answered({
      kind: "refused",
      refusal: { kind: { kind: "unknown", closest: [] }, why: "unknown Tendy" },
    }),
    waiting("c-1", "devbox"),
  ]) {
    const peer = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: { "tendy.pick": () => reply },
    });
    expect((await saveDefaults(peer.call)).kind).not.toBe("done");
    expect(peer.calls.map((c) => c.name)).toEqual(["tendy.pick"]);
  }
});
