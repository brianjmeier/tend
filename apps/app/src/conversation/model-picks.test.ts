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
