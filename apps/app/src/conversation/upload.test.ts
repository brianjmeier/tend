import { NO_ANSWER, retryIn } from "../retry";
import { describe, expect, test } from "bun:test";

import {
  answered,
  fakeClient,
  type Script,
} from "../../../../packages/client/src/fake";
import { refusal, type Call } from "../../../../packages/client/src/index";
import {
  base64Bytes,
  FileId,
  machineFaultWords,
  PIECE_BYTES,
  startingWords,
  TendyId,
  UploadId,
  type MachineReason,
} from "../../../../packages/protocol/src/index";
import {
  manualClock,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import type { Picked } from "../composer/attachments";
import { base64Of } from "../composer/attachments";
import { uploadsKeeper } from "../../test-support/uploads";
import {
  carry,
  discarded,
  heardOf,
  QUICK_PIECE_MS,
  SEND_PIECE_BYTES,
  stopped,
  toHome,
  toTendy,
  WAITS_FOR_CONNECTION,
  type Carried,
  type Carrier,
  type Sent,
} from "./upload";

const MOSS = TendyId.spelled("t-moss");
const ONE = UploadId.spelled("upload-1");

const BYTES = Uint8Array.from(
  { length: SEND_PIECE_BYTES * 3 + 5 },
  (_, n) => n % 251,
);

const pickedOf = (bytes: Uint8Array): Picked => ({
  name: "notes.bin",
  mimeType: "application/octet-stream",
  sizeBytes: bytes.byteLength,
  piece: async (offset, length) =>
    base64Of(bytes.subarray(offset, offset + length)),
  blob: null,
});

const calling = (script: Script): Call =>
  fakeClient({ live: [], reachable: true, script, stream: [] }).call;

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 60; turn += 1) await Promise.resolve();
};

const carrying = (
  carrier: Carrier,
  picked: Picked = pickedOf(BYTES),
  mostPiece: number = PIECE_BYTES,
): {
  readonly clock: ManualClock;
  readonly told: Sent[];
  readonly ended: Promise<Carried>;
  readonly stop: () => void;
} => {
  const clock = manualClock(0);
  const told: Sent[] = [];
  const life = new AbortController();
  return {
    clock,
    told,
    ended: carry(
      carrier,
      clock,
      ONE,
      picked,
      mostPiece,
      (sent) => told.push(sent),
      life.signal,
    ),
    stop: () => life.abort(),
  };
};

const KEPT: Carried = {
  kind: "kept",
  file: {
    id: FileId.spelled("upload-1.bin"),
    name: "notes.bin",
    mimeType: "application/octet-stream",
    sizeBytes: BYTES.byteLength,
  },
};

describe("a file on its way to its machine", () => {
  test("goes in pieces at rising offsets, says how much arrived after each, and is kept byte for byte, as a Tendy's file and as a share", async () => {
    for (const to of [(call: Call) => toTendy(call, MOSS), toHome]) {
      const machine = uploadsKeeper();
      const { ended, told } = carrying(to(calling(machine.script)));
      expect(await ended).toEqual(KEPT);
      expect(machine.bytesOf(ONE)).toEqual(BYTES);
      expect(told).toEqual([
        { sent: 0, stalled: null },
        { sent: SEND_PIECE_BYTES, stalled: null },
        { sent: SEND_PIECE_BYTES * 3, stalled: null },
        { sent: BYTES.byteLength, stalled: null },
      ]);
    }
  });

  const LONG = new Uint8Array(PIECE_BYTES * 3);

  /** Sends a long file over a line that takes this long for each piece, and gives back the pieces' sizes. */
  const sizesOver = async (
    mostPiece: number,
    answersIn: (piece: number) => number | "lost",
  ): Promise<readonly number[]> => {
    const machine = uploadsKeeper();
    const through = calling(machine.script);
    const sizes: number[] = [];
    const { clock, ended } = carrying(
      toTendy(async (procedure, input) => {
        if (procedure !== "files.append") return through(procedure, input);
        const { data } = input as { readonly data: string };
        const takes = answersIn(sizes.push(base64Bytes(data)));
        if (takes === "lost") {
          void settle().then(() => clock.advance(retryIn(0)));
          return refusal("unreachable", "down");
        }
        clock.advance(takes);
        return through(procedure, input);
      }, MOSS),
      pickedOf(LONG),
      mostPiece,
    );
    expect((await ended).kind).toBe("kept");
    expect(machine.taken()).toBe(LONG.byteLength);
    return sizes.map((size) => size / SEND_PIECE_BYTES);
  };

  test("a line that answers quickly gets larger pieces, up to the most a machine takes", async () => {
    expect(await sizesOver(PIECE_BYTES, () => QUICK_PIECE_MS)).toEqual([
      1, 2, 4, 4, 1,
    ]);
  });

  test("a slow line keeps the small pieces, and a piece that is lost makes them small again", async () => {
    expect(await sizesOver(PIECE_BYTES, () => QUICK_PIECE_MS + 1)).toEqual(
      Array.from({ length: 12 }, () => 1),
    );
    expect(
      await sizesOver(PIECE_BYTES, (piece) => (piece === 3 ? "lost" : 0)),
    ).toEqual([1, 2, 4, 1, 2, 4, 2]);
  });

  test("a line that turns slow gets small pieces again before any is given up", async () => {
    expect(
      await sizesOver(PIECE_BYTES, (piece) =>
        piece === 3 ? QUICK_PIECE_MS + 1 : 0,
      ),
    ).toEqual([1, 2, 4, 1, 2, 2]);
  });

  test("pieces never grow past the most they may be", async () => {
    expect(await sizesOver(SEND_PIECE_BYTES, () => 0)).toEqual(
      Array.from({ length: 12 }, () => 1),
    );
  });

  const CALLS = ["begin", "append 0", "append 1", "append 2", "complete"];

  for (const [at, name] of CALLS.entries())
    for (const lost of ["the call", "the answer"] as const)
      test(`goes on after ${lost} is lost at ${name}, and takes no piece twice that arrived`, async () => {
        const machine = uploadsKeeper();
        const through = calling(machine.script);
        let calls = 0;
        const dropping: Call = async (procedure, input) => {
          const mine = calls;
          calls += 1;
          if (mine !== at) return through(procedure, input);
          if (lost === "the answer") await through(procedure, input);
          return refusal("unreachable", "the line is down");
        };
        const { clock, ended, told } = carrying(toTendy(dropping, MOSS));
        await settle();
        expect(told.at(-1)?.stalled ?? null).not.toBeNull();
        expect(clock.pending()).toEqual([retryIn(0)]);
        clock.advance(retryIn(0));
        expect(await ended).toEqual(KEPT);
        expect(machine.bytesOf(ONE)).toEqual(BYTES);
        expect(machine.taken()).toBe(BYTES.byteLength);
      });

  test("waits for a line that stays down, trying at 1, 2, 4, 8 and then every 15 s, and starts at 1 s again once a piece has moved", async () => {
    const machine = uploadsKeeper();
    const through = calling(machine.script);
    let down = true;
    let pieces = 0;
    const { clock, ended } = carrying(
      toTendy(async (procedure, input) => {
        if (procedure === "files.append") pieces += 1;
        if (procedure === "files.append" && pieces === 2) down = true;
        return down
          ? refusal("unreachable", "down")
          : through(procedure, input);
      }, MOSS),
    );
    for (const wait of [0, 1, 2, 3, 4, 5, 6].map(retryIn)) {
      await settle();
      expect(clock.pending()).toEqual([wait]);
      if (clock.now() === 45_000) down = false;
      clock.advance(wait);
    }
    await settle();
    expect(clock.pending()).toEqual([1_000]);
    down = false;
    clock.advance(1_000);
    expect(await ended).toEqual(KEPT);
    expect(machine.taken()).toBe(BYTES.byteLength);
  });

  test("a call nobody answers is given up after 30 s and tried again", async () => {
    const machine = uploadsKeeper();
    const through = calling(machine.script);
    let first = true;
    const silent: Call = (procedure, input) => {
      if (!first) return through(procedure, input);
      first = false;
      return new Promise(() => {});
    };
    const { clock, ended, told } = carrying(toTendy(silent, MOSS));
    clock.advance(30_000);
    await settle();
    expect(told).toEqual([
      { sent: 0, stalled: { why: NO_ANSWER, words: WAITS_FOR_CONNECTION } },
    ]);
    clock.advance(1_000);
    expect(await ended).toEqual(KEPT);
  });

  test("a machine that lost the pieces halfway gets the file from its first byte", async () => {
    const machine = uploadsKeeper();
    const through = calling(machine.script);
    let forgotten = false;
    const { clock, ended } = carrying(
      toTendy(async (procedure, input) => {
        if (procedure === "files.complete" && !forgotten) {
          forgotten = true;
          machine.forget();
        }
        return through(procedure, input);
      }, MOSS),
    );
    await settle();
    clock.advance(retryIn(0));
    expect(await ended).toEqual(KEPT);
    expect(machine.bytesOf(ONE)).toEqual(BYTES);
  });

  test("a linked machine that cannot be reached, is signed out or does not answer is waited for at every step, and one that refuses is not", async () => {
    const machineSaid = (reason: MachineReason) => {
      const fault = {
        id: "devbox",
        procedure: "shares.append",
        reason,
        waited: 45_000,
      };
      return {
        kind: "refused",
        refusal: {
          kind: { kind: "machine", fault },
          why: machineFaultWords(fault),
        },
      } as const;
    };
    const heard = async (reason: MachineReason) =>
      heardOf(manualClock(0), Promise.resolve(machineSaid(reason)));
    expect(await heard({ kind: "unreachable" })).toEqual({
      kind: "passing",
      holdup: {
        why: "the link to devbox is down, so it got no answer",
        words: "Waiting for the connection to devbox",
      },
      kept: null,
    });
    const signedOut =
      "devbox is signed out, so it could not be reached; sign in to devbox again";
    expect(await heard({ kind: "signedOut" })).toEqual({
      kind: "passing",
      holdup: { why: signedOut, words: signedOut },
      kept: null,
    });
    expect((await heard({ kind: "deadline" })).kind).toBe("passing");
    const starting = await heard({
      kind: "refused",
      why: startingWords("shares.append"),
    });
    expect(starting).toMatchObject({
      kind: "passing",
      holdup: { words: "Waiting for devbox to start" },
    });
    expect(
      await heard({
        kind: "refused",
        why: "it was cut off while it ran on devbox",
      }),
    ).toEqual({
      kind: "refused",
      why: "devbox refused it: it was cut off while it ran on devbox",
      gone: false,
      sure: false,
    });
  });

  test("a refusal and a file that cannot be read end it, in words", async () => {
    const refusing = calling({
      "files.begin": () =>
        answered({
          kind: "refused",
          refusal: { kind: { kind: "invalid" }, why: "The disk is full." },
        }),
    });
    expect(await carrying(toTendy(refusing, MOSS)).ended).toEqual({
      kind: "failed",
      why: "The disk is full.",
    });
    expect(
      await carrying(toTendy(calling(uploadsKeeper().script), MOSS), {
        ...pickedOf(new Uint8Array(1)),
        piece: () => Promise.reject(new Error("gone from disk")),
      }).ended,
    ).toEqual({ kind: "failed", why: "Tend could not attach “notes.bin”." });
  });

  test("stopped, it sends nothing more, whether a piece was moving or it waited for the line", async () => {
    const machine = uploadsKeeper();
    const through = calling(machine.script);
    const held = Promise.withResolvers<void>();
    const moving = carrying(
      toTendy(async (procedure, input) => {
        if (procedure === "files.append") await held.promise;
        return through(procedure, input);
      }, MOSS),
    );
    await settle();
    moving.stop();
    held.resolve();
    expect(await moving.ended).toEqual({ kind: "stopped" });
    expect(machine.taken()).toBe(SEND_PIECE_BYTES);

    const waits = carrying(
      toTendy(async () => refusal("unreachable", "down"), MOSS),
    );
    await settle();
    waits.stop();
    expect(await waits.ended).toEqual({ kind: "stopped" });
    expect(waits.clock.pending()).toEqual([]);
  });

  test("a stop reaches a machine that was away once it is back, and removes the pieces", async () => {
    const machine = uploadsKeeper();
    const through = calling(machine.script);
    await through("files.begin", {
      tendy: MOSS,
      upload: ONE,
      name: "notes.bin",
      mimeType: "application/octet-stream",
      sizeBytes: 3,
    });
    let down = true;
    const clock = manualClock(0);
    const ended = stopped(
      toTendy(
        async (procedure, input) =>
          down ? refusal("unreachable", "down") : through(procedure, input),
        MOSS,
      ),
      clock,
      ONE,
      new AbortController().signal,
    );
    await settle();
    down = false;
    clock.advance(1_000);
    await ended;
    expect(machine.held()).toEqual([]);
  });

  test("a discard answers nothing when it went and the old words when it did not", async () => {
    const file = {
      id: FileId.spelled("f-1.txt"),
      name: "a.txt",
      mimeType: "text/plain",
      sizeBytes: 1,
    };
    const going = fakeClient({
      live: [],
      reachable: true,
      script: { "files.discard": () => answered({ kind: "discarded" }) },
      stream: [],
    });
    expect(await discarded(going.call, MOSS, file)).toBeNull();
    expect(going.calls.map((call) => call.input)).toEqual([
      { tendy: MOSS, file: file.id },
    ]);
    const stuck = fakeClient({
      live: [],
      reachable: false,
      script: {},
      stream: [],
    });
    expect(await discarded(stuck.call, MOSS, file)).toBe(
      "Tend could not discard “a.txt”.",
    );
  });
});
