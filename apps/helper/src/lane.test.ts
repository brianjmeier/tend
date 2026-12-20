import { describe, expect, test } from "bun:test";

import { fakeSockets } from "../../../packages/world/src/fake";
import type { Wire } from "../../../packages/world/src/index";
import { handOver } from "./lane";

const encoded = (words: string): Uint8Array => new TextEncoder().encode(words);
const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const SOCKET = "/run/tend/far.sock";

const connected = async (): Promise<{
  readonly near: Wire;
  readonly far: Wire;
}> => {
  const sockets = fakeSockets();
  const accepting = await sockets.accept(SOCKET);
  if (accepting.kind !== "accepting") throw new Error(accepting.why);
  const dialing = await sockets.dial(SOCKET);
  if (dialing.kind !== "dialed") throw new Error(dialing.why);
  const far = await accepting.wires.getReader().read();
  if (far.done) throw new Error("the socket stopped accepting");
  return { near: dialing.wire, far: far.value };
};

type Feed = {
  readonly from: AsyncIterable<Uint8Array>;
  give(words: string): void;
  end(): void;
};

const feed = (): Feed => {
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start: (started) => {
      controller = started;
    },
  });
  return {
    from: stream,
    give: (words) => controller?.enqueue(encoded(words)),
    end: () => controller?.close(),
  };
};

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

describe("the far end's command hands its lane over to the daemon", () => {
  test("it names the lane as one line, then carries its input to the daemon, letting go once its input ends, and the daemon's bytes to its output, ending when the daemon lets go", async () => {
    const { near, far } = await connected();
    const input = feed();
    const written: string[] = [];
    const handing = handOver(near, "control", input.from, async (bytes) => {
      written.push(decoded(bytes));
    });

    input.give("request");
    input.end();
    expect(decoded(await new Response(far.incoming).bytes())).toBe(
      "control\nrequest",
    );
    expect((await settles(handing)).settled).toBe(false);
    await far.write(encoded("answer"));
    await far.end();
    await handing;

    expect(written.join("")).toBe("answer");
  });

  test("it ends when the daemon lets go, though its own input is still open", async () => {
    const { near, far } = await connected();
    const input = feed();
    const handing = handOver(near, "streams", input.from, async () => {});
    await far.end();
    await handing;
    expect((await settles(handing)).settled).toBe(true);
  });

  test("it ends when the daemon drops the connection", async () => {
    const { near, far } = await connected();
    const input = feed();
    const handing = handOver(near, "bulk", input.from, async () => {});
    await far.incoming.cancel();
    input.give("to nobody");
    await handing;
    expect((await settles(handing)).settled).toBe(true);
  });
});
