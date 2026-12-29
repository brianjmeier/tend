import { optionsFor, providerReply } from "../../test-support/providers";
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
  ModelId,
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

const listed = (name: string) =>
  providerReply({
    entries: [
      { name, kind: "pi", shown: name, on: true, models: null, accounts: [] },
    ],
  });

const connection = (read: () => Frame) =>
  fakeClient({
    live: [],
    stream: [],
    reachable: true,
    script: {
      "tendy.options": read,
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
    pickable: { entries: [{ name: "new" }] },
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
    pickable: { entries: [{ name: "new" }] },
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
  const catalog = { entries: [], banned: [] };
  const options = optionsFor(catalog, {
    machine: "devbox",
    issue: "Needs a sign-in",
  });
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

test("a missing model service is visible without requesting another catalog", async () => {
  const peer = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "tendy.options": () =>
        failed(404, "unknown", "no procedure is called tendy.options"),
    },
  });
  expect(
    await readPicks(peer.call, { kind: "tendy", tendy: REED.id }),
  ).toMatchObject({ kind: "refused" });
  expect(peer.calls.map((c) => c.name)).toEqual(["tendy.options"]);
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
        id: SettingId.spelled("models.defaults"),
        was: ["before"],
        value: ["after"],
      },
    ],
  });

test("a linked machine reports a missing service, and saving model defaults is one change of settings", async () => {
  const peer = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "tendy.options": () => oldDevbox("tendy.options"),
      "settings.change": () =>
        answered({ kind: "done", done: { changed: ["models.defaults"] } }),
    },
  });
  const of = { kind: "tendy" as const, tendy: REED.id };
  expect(await readPicks(peer.call, of)).toMatchObject({
    kind: "refused",
  });
  expect(await saveDefaults(peer.call)).toEqual({ kind: "done" });
  expect(peer.calls.map((c) => c.name)).toEqual([
    "tendy.options",
    "settings.change",
  ]);
  expect(peer.calls.at(-1)?.input).toEqual({
    garden: REED.parent,
    changes: [{ id: "models.defaults", was: ["before"], value: ["after"] }],
  });
});

test("a pre-save read cannot overwrite a personal choice after refresh", async () => {
  const catalog = { entries: [] };
  const before = connection(() => providerReply(catalog));
  const release = before.holds();
  const options = optionsFor(catalog);
  const personal = {
    model: ModelId.spelled("gpt-5.4"),
    effort: null,
    lock: null,
  };
  const after = connection(() =>
    providerReply(catalog, { providers: { ...options.providers, personal } }),
  );
  let saved = false;
  const call: Call = (name, input) =>
    (saved ? after : before).call(name, input);
  const source = modelPicks(call, REED, manualClock(0));
  const pending = source.read();
  saved = true;
  const current = await source.refresh();
  release();
  expect(await pending).toBe(current);
  expect(source.last()).toMatchObject({
    kind: "read",
    options: { providers: { personal } },
  });
});
