import { describe, expect, test } from "bun:test";

import { TendyId } from "../../protocol/src/index";
import { fixture } from "../../view/src/fake";
import { clientContract } from "./contract";
import { fakeClient } from "./fake";

clientContract("the fake", async (scene) => ({
  client: fakeClient(scene),
  close: async () => {},
}));

describe("the fake client's own edge", () => {
  test("counts every dial of the data stream, answered or not", async () => {
    const client = fakeClient({
      reachable: false,
      script: {},
      stream: [fixture()],
      live: [],
    });
    await client
      .data(new AbortController().signal, () => {})
      .catch(() => undefined);
    const stop = new AbortController();
    client.reaches(true);
    const followed = client.data(stop.signal, () => stop.abort());
    await followed;
    expect(client.dials()).toBe(2);
  });

  test("a stream it ends settles the dial with no error and stops handing data on", async () => {
    const client = fakeClient({
      reachable: true,
      script: {},
      stream: [],
      live: [],
    });
    const seen: unknown[] = [];
    const followed = client.data(new AbortController().signal, (data) =>
      seen.push(data),
    );
    client.ends();
    await followed;
    client.show(fixture());
    expect(seen).toEqual([]);
  });

  test("a daemon that goes away refuses calls and dials until it comes back", async () => {
    const client = fakeClient({
      reachable: true,
      script: {},
      stream: [],
      live: [],
    });
    client.reaches(false);
    expect(await client.call("tendies.archived", {})).toMatchObject({
      kind: "unreachable",
    });
    await expect(
      client.data(new AbortController().signal, () => {}),
    ).rejects.toThrow("nothing answers at the daemon's address");
    client.reaches(true);
    expect(await client.call("tendies.archived", {})).toMatchObject({
      kind: "unknown",
    });
  });

  test("holds every call answered until it is let go, then answers each as scripted", async () => {
    const client = fakeClient({
      reachable: true,
      script: {},
      stream: [],
      live: [],
    });
    const letGo = client.holds();
    const answers: unknown[] = [];
    const first = client
      .call("tendies.archived", {})
      .then((answer) => answers.push(answer));
    await Promise.resolve();
    expect(client.calls).toHaveLength(1);
    expect(answers).toEqual([]);
    letGo();
    await first;
    expect(answers).toEqual([expect.objectContaining({ kind: "unknown" })]);
    expect(await client.call("tendies.archived", {})).toMatchObject({
      kind: "unknown",
    });
  });
});

describe("the fake client's line of changes", () => {
  test("keeps what it is told until a page follows, hands that page each line after, and records each ask", async () => {
    const client = fakeClient({
      reachable: true,
      script: {},
      stream: [],
      live: [],
    });
    const stand = {
      kind: "stand",
      epoch: "e-1",
      n: 0,
      page: { rows: [], older: null, newer: null },
      open: [],
      queued: [],
    } as const;
    client.tell(stand);
    const seen: unknown[] = [];
    const stop = new AbortController();
    const followed = client.live(
      { tendy: TendyId.spelled("t-moss"), since: null },
      stop.signal,
      (line) => seen.push(line),
    );
    client.tell({ kind: "change", n: 1, change: { kind: "interrupted" } });
    stop.abort();
    await followed;
    expect([seen, client.follows]).toEqual([
      [stand, { kind: "change", n: 1, change: { kind: "interrupted" } }],
      [{ tendy: "t-moss", since: null }],
    ]);
  });

  test("a line it cuts fails, so the page redials", async () => {
    const client = fakeClient({
      reachable: true,
      script: {},
      stream: [],
      live: [],
    });
    const followed = client.live(
      { tendy: TendyId.spelled("t-moss"), since: null },
      new AbortController().signal,
      () => {},
    );
    client.cuts("the daemon went away");
    await expect(followed).rejects.toThrow("the daemon went away");
  });
});
