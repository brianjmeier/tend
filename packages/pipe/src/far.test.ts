import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FAKE_START, fakeWorld } from "../../world/src/fake";
import type { Sockets, Wire } from "../../world/src/index";
import { installUnder } from "../../world/src/install";
import { realWorld } from "../../world/src/real";
import type { FarEnd } from "./index";
import { NAME_WAIT_MS, farEnds } from "./far";

const encoded = (words: string): Uint8Array => new TextEncoder().encode(words);
const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const SOCKET = "/run/tend/far.sock";

const settles = async <T>(
  promise: Promise<T>,
): Promise<{ readonly settled: boolean }> => {
  let settled = false;
  void promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  return { settled };
};

const dialed = async (sockets: Sockets, socket: string): Promise<Wire> => {
  const dialing = await sockets.dial(socket);
  if (dialing.kind !== "dialed")
    throw new Error(`the far end was not reached: ${dialing.why}`);
  return dialing.wire;
};

const heardAll = async (wire: Wire): Promise<string> =>
  decoded(await new Response(wire.incoming).bytes());

const serving = async () => {
  const fake = fakeWorld(FAKE_START);
  const served = await farEnds(fake.world, SOCKET);
  if (served.kind !== "serving")
    throw new Error(`the far end was refused: ${served.why}`);
  return { fake, served, ends: served.ends.getReader() };
};

const nextEnd = async (
  ends: ReadableStreamDefaultReader<FarEnd>,
): Promise<FarEnd> => {
  const next = await ends.read();
  if (next.done) throw new Error("the far end stopped serving");
  return next.value;
};

describe("the far end hands each lane's connection to the daemon", () => {
  test("a connection that names its lane is a far end on that lane, and what follows the name in the same chunk is the channel's first bytes", async () => {
    const { fake, served, ends } = await serving();
    const near = await dialed(fake.sockets, SOCKET);
    await near.write(encoded("streams\nfirst frame"));

    const end = await nextEnd(ends);
    const reader = end.channel.incoming.getReader();
    const first = await reader.read();

    expect([end.lane, first.done ? null : decoded(first.value)]).toEqual([
      "streams",
      "first frame",
    ]);
    await served.close();
  });

  test("a name may come in pieces, and the channel carries bytes each way until each end lets go", async () => {
    const { fake, served, ends } = await serving();
    const near = await dialed(fake.sockets, SOCKET);
    await near.write(encoded("con"));
    await near.write(encoded("trol\n"));
    const end = await nextEnd(ends);

    await near.write(encoded("request"));
    await near.end();
    expect(decoded(await new Response(end.channel.incoming).bytes())).toBe(
      "request",
    );
    expect(await end.channel.outgoing.send(encoded("answer"))).toEqual({
      kind: "sent",
    });
    await end.channel.outgoing.close();
    expect(await heardAll(near)).toBe("answer");
    expect(await end.channel.outgoing.send(encoded("late"))).toEqual({
      kind: "unreachable",
    });
    await served.close();
  });

  test("a connection that names no lane, says too long a line, or ends first is dropped and never handed on", async () => {
    const { fake, served, ends } = await serving();
    const said = ["upload\n", "controlx\n", "control", ""];
    const dropped = await Promise.all(
      said.map(async (words) => {
        const near = await dialed(fake.sockets, SOCKET);
        if (words !== "") await near.write(encoded(words));
        if (words === "control" || words === "") await near.end();
        return heardAll(near);
      }),
    );
    const next = ends.read();

    expect(dropped).toEqual(["", "", "", ""]);
    expect((await settles(next)).settled).toBe(false);
    await served.close();
  });

  test("a connection that has not named its lane in time is dropped, and a silent one never holds up the next", async () => {
    const { fake, served, ends } = await serving();
    const silent = await dialed(fake.sockets, SOCKET);
    const silentHeard = heardAll(silent);
    const next = await dialed(fake.sockets, SOCKET);
    await next.write(encoded("bulk\n"));

    expect((await nextEnd(ends)).lane).toBe("bulk");
    expect((await settles(silentHeard)).settled).toBe(false);
    fake.clock.advance(NAME_WAIT_MS);
    expect(await silentHeard).toBe("");
    await served.close();
  });

  test("closing stops serving: the far ends end and the socket answers nothing more", async () => {
    const { fake, served, ends } = await serving();
    await served.close();

    expect((await ends.read()).done).toBe(true);
    expect((await fake.sockets.dial(SOCKET)).kind).toBe("unreachable");
  });

  test("a socket that cannot be accepted on is refused, saying why", async () => {
    const fake = fakeWorld(FAKE_START);
    await fake.sockets.accept(SOCKET);
    const refused = await farEnds(fake.world, SOCKET);
    expect(refused.kind).toBe("refused");
  });
});

const folders: string[] = [];

afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

describe("the far end on a real socket", () => {
  test("a lane named on a real connection is handed on, and its channel carries bytes each way", async () => {
    const folder = await mkdtemp(join(tmpdir(), "tend-far-"));
    folders.push(folder);
    const world = realWorld();
    const socket = installUnder(`${folder}/far`).socket;
    const served = await farEnds(world, socket);
    if (served.kind !== "serving") throw new Error(served.why);
    try {
      const near = await dialed(world.sockets, socket);
      await near.write(encoded("bulk\nupload"));
      await near.end();
      const end = await nextEnd(served.ends.getReader());
      const heard = decoded(await new Response(end.channel.incoming).bytes());
      await end.channel.outgoing.send(encoded("stored"));
      await end.channel.outgoing.close();
      expect([end.lane, heard, await heardAll(near)]).toEqual([
        "bulk",
        "upload",
        "stored",
      ]);
    } finally {
      await served.close();
    }
  });
});
