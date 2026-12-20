import { describe, expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "../../world/src/fake";
import { AGREE_PUBLIC_BYTES, type Cryptography } from "../../world/src/index";
import { finishedOn, shaken, welcomed } from "../test-support/handshake";
import { unmarking } from "../test-support/unmarking";
import { base64UrlOf, decodeKeyPair, keptKeyPair } from "./keys";
import {
  LINE_PIECE_BYTES,
  LINE_REQUEST_BYTES_BOUND,
  lineControl,
  linePieces,
} from "./phone";
import { ROUTE_FRAME_BOUND, ROUTE_PIPE_BACKLOG_BOUND } from "./relay";
import {
  SEAL_FINGERPRINT,
  SEAL_FINISH_BYTES,
  SEAL_FRAME_BOUND,
  SEAL_HELLO_BYTES,
  SEAL_STEP_ABOVE,
  SEAL_STEPS,
  SEAL_TAG_BYTES,
  SEAL_WELCOME_BYTES,
  SealBroken,
  daemonSeal,
  encodePlainChunk,
  encodePlainControl,
  phoneHello,
  readSealed,
  sealFingerprint,
  type Seal,
} from "./seal";

const concatOf = (...parts: readonly Uint8Array[]): Uint8Array =>
  Uint8Array.from(parts.flatMap((part) => [...part]));

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const read = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const cryptoOf = (): Cryptography => fakeWorld(FAKE_START).world.crypto;

const sealedLengths = async (lengths: readonly number[]): Promise<number[]> => {
  const { phone } = await opened(cryptoOf());
  const sealed: number[] = [];
  for (const length of lengths)
    sealed.push(
      (await phone.seal(new Uint8Array(length).fill(7))).length -
        SEAL_TAG_BYTES,
    );
  return sealed;
};

const opened = async (crypto: Cryptography) =>
  shaken(crypto, await crypto.mint("agree"));

const changed = (bytes: Uint8Array, at: number): Uint8Array => {
  const out = bytes.slice();
  out[at] = (out[at] ?? 0) ^ 1;
  return out;
};

const brokenBetween = async (
  phone: Seal,
  daemon: Seal,
): Promise<readonly [boolean, boolean]> => [
  await daemon.open(await phone.seal(text("up"))).then(
    () => false,
    (error: unknown) => error instanceof SealBroken,
  ),
  await phone.open(await daemon.seal(text("down"))).then(
    () => false,
    (error: unknown) => error instanceof SealBroken,
  ),
];

describe("the daemon's key", () => {
  test("a fingerprint is 32 base32 letters, the same for the same key and another for another", async () => {
    const crypto = cryptoOf();
    const one = await crypto.mint("agree");
    const two = await crypto.mint("agree");
    const first = await sealFingerprint(crypto, one.public);
    expect(first).toMatch(SEAL_FINGERPRINT);
    expect(await sealFingerprint(crypto, one.public)).toBe(first);
    expect(await sealFingerprint(crypto, two.public)).not.toBe(first);
  });

  test("a stored seal key reads back as a key pair", async () => {
    const key = await cryptoOf().mint("agree");
    expect(
      decodeKeyPair(JSON.parse(JSON.stringify(keptKeyPair(key))), "agree"),
    ).toEqual(key);
  });
});

describe("the handshake", () => {
  test("a phone holding the fingerprint and the daemon holding the key agree, and both directions carry bytes", async () => {
    const { phone, daemon } = await opened(cryptoOf());
    expect(
      read(await daemon.open(await phone.seal(text("hello from the phone")))),
    ).toBe("hello from the phone");
    expect(
      read(await phone.open(await daemon.seal(text("hello from the daemon")))),
    ).toBe("hello from the daemon");
    for (let turn = 0; turn < 5; turn += 1) {
      expect(
        read(await daemon.open(await phone.seal(text(`up ${turn}`)))),
      ).toBe(`up ${turn}`);
      expect(
        read(await phone.open(await daemon.seal(text(`down ${turn}`)))),
      ).toBe(`down ${turn}`);
    }
  });

  test("both ends name their session alike, another handshake with the same daemon is another session, and nothing a relay carried names it", async () => {
    const crypto = cryptoOf();
    const { key, hello, welcome, finish, phone, daemon } = await opened(crypto);
    const second = await shaken(crypto, key);
    const digests = await Promise.all(
      [
        concatOf(hello, welcome, finish),
        concatOf(hello, welcome),
        hello,
        welcome,
        finish,
      ].map(async (bytes) => base64UrlOf(await crypto.digest(bytes))),
    );
    expect([
      phone.session === daemon.session,
      second.phone.session === second.daemon.session,
      phone.session === second.phone.session,
      phone.session,
      digests.includes(phone.session),
    ]).toEqual([
      true,
      true,
      false,
      expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      false,
    ]);
  });

  test("a fake world shakes hands in the same bytes every run, so every key and nonce came from the world", async () => {
    const first = await opened(cryptoOf());
    const again = await opened(cryptoOf());
    expect([
      again.hello,
      again.welcome,
      again.finish,
      await again.phone.seal(text("same")),
    ]).toEqual([
      first.hello,
      first.welcome,
      first.finish,
      await first.phone.seal(text("same")),
    ]);
  });

  test("what the relay carries is not what was said, and is as long as the seal's smallest size and a tag", async () => {
    const { phone } = await opened(cryptoOf());
    const sealed = await phone.seal(text("the board stream, in the clear"));
    expect(read(sealed)).not.toContain("board");
    expect(sealed.length).toBe(256 + SEAL_TAG_BYTES);
  });

  test("under the cipher go the words, one byte of 0x80 and zeros, with keys drawn under the label tend seal v3", async () => {
    const crypto = cryptoOf();
    const labels: string[] = [];
    const sealedPlain: number[][] = [];
    const watched: Cryptography = {
      ...crypto,
      derive: (secret, salt, info, length) => {
        labels.push(read(info));
        return crypto.derive(secret, salt, info, length);
      },
      sealer: async (key) => {
        const real = await crypto.sealer(key);
        return {
          seal: (nonce, plain) => {
            sealedPlain.push([...plain]);
            return real.seal(nonce, plain);
          },
          open: real.open,
        };
      },
    };
    const { phone } = await shaken(crypto, await crypto.mint("agree"), watched);
    await phone.seal(text("one"));
    expect(labels).toEqual(["tend seal v3"]);
    expect(sealedPlain).toEqual([
      [...text("one"), 0x80, ...new Uint8Array(256 - 4)],
    ]);
  });

  test("a full piece of a body fills one of the seal's sizes to the byte, so only a body's last piece is padded", async () => {
    const { phone } = await opened(cryptoOf());
    const sealed: number[] = [];
    for (const piece of linePieces(1, new Uint8Array(2 * LINE_PIECE_BYTES)))
      sealed.push((await phone.seal(piece)).length - SEAL_TAG_BYTES);
    expect(sealed).toEqual([LINE_PIECE_BYTES, LINE_PIECE_BYTES, 256]);
  });

  test("the largest request a phone may send, sealed with its head, fits a pipe's backlog with none of it read yet", async () => {
    const { phone } = await opened(cryptoOf());
    const frames = [
      lineControl({
        kind: "request",
        id: 1,
        method: "POST",
        path: "/v1/rpc/tendies.say",
        bytes: LINE_REQUEST_BYTES_BOUND,
      }),
      ...linePieces(1, new Uint8Array(LINE_REQUEST_BYTES_BOUND)),
    ];
    let sealed = 0;
    for (const frame of frames) sealed += (await phone.seal(frame)).length;
    expect([
      sealed <= ROUTE_PIPE_BACKLOG_BOUND,
      LINE_REQUEST_BYTES_BOUND,
    ]).toEqual([true, 7 * 1024 * 1024]);
  });

  test("the seal's sizes are 256 bytes, 1 KiB, 4 KiB, and then every 16 KiB", () => {
    expect([[...SEAL_STEPS], SEAL_STEP_ABOVE]).toEqual([
      [256, 1024, 4096],
      16384,
    ]);
  });

  test("frames of any length inside one size are one length to a relay", async () => {
    expect(await sealedLengths([0, 1, 30, 143, 187, 255])).toEqual([
      256, 256, 256, 256, 256, 256,
    ]);
    expect(await sealedLengths([256, 600, 1023])).toEqual([1024, 1024, 1024]);
    expect(await sealedLengths([1024, 4095])).toEqual([4096, 4096]);
    expect(await sealedLengths([4096, 16383])).toEqual([16384, 16384]);
    expect(await sealedLengths([16384, 20000, 32767, 32768])).toEqual([
      32768, 32768, 32768, 49152,
    ]);
  });

  test("what was sealed opens as it was, whatever bytes it ends in", async () => {
    const { phone, daemon } = await opened(cryptoOf());
    const said = [
      new Uint8Array(0),
      Uint8Array.of(0x80),
      Uint8Array.of(1, 0x80, 0, 0),
      new Uint8Array(12),
      new Uint8Array(255).fill(0x80),
      new Uint8Array(256),
      new Uint8Array(70_000).fill(9),
    ];
    const heard: Uint8Array[] = [];
    for (const plain of said)
      heard.push(await daemon.open(await phone.seal(plain)));
    expect(heard.map((plain) => [...plain])).toEqual(
      said.map((plain) => [...plain]),
    );
  });

  test("a sealed frame of the most the seal carries still fits a route's pipe, and one byte more is refused", async () => {
    const { phone, daemon } = await opened(cryptoOf());
    const most = await phone.seal(new Uint8Array(SEAL_FRAME_BOUND).fill(3));
    expect(most.length).toBe(ROUTE_FRAME_BOUND);
    expect((await daemon.open(most)).length).toBe(SEAL_FRAME_BOUND);
    await expect(
      phone.seal(new Uint8Array(SEAL_FRAME_BOUND + 1)),
    ).rejects.toThrow("a frame larger than the seal carries");
  });

  test("the hello, the welcome and the finish keep their lengths, and each says the seal is the third", async () => {
    const { hello, welcome, finish } = await opened(cryptoOf());
    expect([
      hello.length,
      hello[0],
      welcome.length,
      welcome[0],
      finish.length,
      finish[0],
    ]).toEqual([1237, 3, 2337, 3, 1121, 3]);
    expect([SEAL_HELLO_BYTES, SEAL_WELCOME_BYTES, SEAL_FINISH_BYTES]).toEqual([
      1237, 2337, 1121,
    ]);
  });

  test("a hello, a welcome or a finish of the seal before is refused", async () => {
    const crypto = cryptoOf();
    const key = await crypto.mint("agree");
    const before = (bytes: Uint8Array): Uint8Array =>
      Uint8Array.of(2, ...bytes.subarray(1));
    const phone = await phoneHello(
      crypto,
      await sealFingerprint(crypto, key.public),
    );
    expect(await daemonSeal(crypto, key, before(phone.hello))).toEqual({
      kind: "refused",
      why: "not a hello this seal knows",
    });
    const daemon = await welcomed(crypto, key, phone.hello);
    await expect(phone.finish(before(daemon.welcome))).rejects.toThrow(
      "not a welcome this seal knows",
    );
    const again = await phoneHello(
      crypto,
      await sealFingerprint(crypto, key.public),
    );
    const answered = await welcomed(crypto, key, again.hello);
    const { finished } = await again.finish(answered.welcome);
    expect(await answered.finish(before(finished))).toEqual({
      kind: "refused",
      why: "not a finish this seal knows",
    });
  });

  test("a phone expecting another daemon is refused before any secret", async () => {
    const crypto = cryptoOf();
    const key = await crypto.mint("agree");
    const other = await crypto.mint("agree");
    const phone = await phoneHello(
      crypto,
      await sealFingerprint(crypto, other.public),
    );
    expect(await daemonSeal(crypto, key, phone.hello)).toEqual({
      kind: "refused",
      why: "the phone expects another daemon",
    });
  });

  test("a welcome from another daemon, even a well-formed one, does not finish", async () => {
    const crypto = cryptoOf();
    const key = await crypto.mint("agree");
    const impostor = await crypto.mint("agree");
    const phone = await phoneHello(
      crypto,
      await sealFingerprint(crypto, key.public),
    );
    const forged = await phoneHello(
      crypto,
      await sealFingerprint(crypto, impostor.public),
    );
    const answer = await welcomed(crypto, impostor, forged.hello);
    await expect(phone.finish(answer.welcome)).rejects.toThrow(
      "the welcome is another daemon's",
    );
  });

  test("a relay that changes one bit of the hello's key, the welcome's secret or the finish's secret leaves two ends that cannot read each other", async () => {
    const crypto = cryptoOf();
    const key = await crypto.mint("agree");
    const fingerprint = await sealFingerprint(crypto, key.public);
    const meddled = async (at: "hello" | "welcome" | "finish") => {
      const hello = await phoneHello(crypto, fingerprint);
      const daemon = await welcomed(
        crypto,
        key,
        at === "hello" ? changed(hello.hello, 1 + 600) : hello.hello,
      );
      const phone = await hello.finish(
        at === "welcome"
          ? changed(daemon.welcome, SEAL_WELCOME_BYTES - 1)
          : daemon.welcome,
      );
      return brokenBetween(
        phone.seal,
        await finishedOn(
          daemon,
          at === "finish"
            ? changed(phone.finished, SEAL_FINISH_BYTES - 1)
            : phone.finished,
        ),
      );
    };
    expect([
      await meddled("hello"),
      await meddled("welcome"),
      await meddled("finish"),
    ]).toEqual([
      [true, true],
      [true, true],
      [true, true],
    ]);
  });

  test("a relay in the middle that answers the phone with a secret of its own, and the daemon with a key of its own, still holds neither end's keys", async () => {
    const crypto = cryptoOf();
    const key = await crypto.mint("agree");
    const relayKey = await crypto.mint("agree");
    const hello = await phoneHello(
      crypto,
      await sealFingerprint(crypto, key.public),
    );
    const toRelay = await welcomed(
      crypto,
      key,
      concatOf(
        hello.hello.subarray(0, 1),
        relayKey.public,
        hello.hello.subarray(1 + AGREE_PUBLIC_BYTES),
      ),
    );
    const toPhone = await crypto.encapsulate(
      hello.hello.subarray(1, 1 + AGREE_PUBLIC_BYTES),
    );
    if (toPhone === null) throw new Error("the phone's key takes no secret");
    const forged = concatOf(Uint8Array.of(3), key.public, toPhone.cipherText);
    const phone = await hello.finish(forged);
    const sent = await phone.seal.seal(text("only for the daemon"));
    const fromDaemon = await crypto.decapsulate(
      relayKey.secret,
      toRelay.welcome.subarray(1 + AGREE_PUBLIC_BYTES),
    );
    if (fromDaemon === null)
      throw new Error("the daemon's welcome holds no secret for the relay");
    const salt = await crypto.digest(
      concatOf(hello.hello, forged, phone.finished),
    );
    const known = [
      toPhone.secret,
      fromDaemon,
      new Uint8Array(toPhone.secret.length),
    ];
    const guesses = known.flatMap((first) => [
      first,
      ...known.map((second) => concatOf(first, second)),
    ]);
    const held = await Promise.all(
      guesses.map(async (secret) => {
        const keys = await crypto.derive(
          secret,
          salt,
          text("tend seal v3"),
          96,
        );
        const opened = await (
          await crypto.sealer(keys.subarray(0, 32))
        ).open(new Uint8Array(12), sent);
        return (
          opened !== null ||
          base64UrlOf(keys.subarray(64)) === phone.seal.session
        );
      }),
    );
    expect([
      held.includes(true),
      await brokenBetween(
        phone.seal,
        await finishedOn(toRelay, phone.finished),
      ),
    ]).toEqual([false, [true, true]]);
  });

  test("a hello that is not one, or whose key is not one, is refused in words", async () => {
    const crypto = cryptoOf();
    const key = await crypto.mint("agree");
    expect(await daemonSeal(crypto, key, new Uint8Array([3, 3, 4]))).toEqual({
      kind: "refused",
      why: "not a hello this seal knows",
    });
    const phone = await phoneHello(
      crypto,
      await sealFingerprint(crypto, key.public),
    );
    const noKey = phone.hello.slice();
    noKey.fill(0, 1, 1 + AGREE_PUBLIC_BYTES);
    expect(await daemonSeal(crypto, key, noKey)).toEqual({
      kind: "refused",
      why: "the hello's key is not one",
    });
  });

  test("a finish that is not one is refused in words, and the line does not open", async () => {
    const crypto = cryptoOf();
    const key = await crypto.mint("agree");
    const phone = await phoneHello(
      crypto,
      await sealFingerprint(crypto, key.public),
    );
    const daemon = await welcomed(crypto, key, phone.hello);
    const { finished } = await phone.finish(daemon.welcome);
    expect([
      await daemon.finish(finished.subarray(1)),
      await daemon.finish(
        new Uint8Array(SEAL_FINISH_BYTES).fill(0, 1).fill(3, 0, 1),
      ),
    ]).toEqual([
      { kind: "refused", why: "not a finish this seal knows" },
      { kind: "refused", why: "not a finish this seal knows" },
    ]);
  });

  test("a fingerprint that is not one says no hello, and a finished hello cannot finish twice", async () => {
    const crypto = cryptoOf();
    await expect(phoneHello(crypto, "short")).rejects.toThrow(
      "that is not a daemon's fingerprint",
    );
    await expect(phoneHello(crypto, "a".repeat(31) + "1")).rejects.toThrow(
      "that is not a daemon's fingerprint",
    );
    const key = await crypto.mint("agree");
    const phone = await phoneHello(
      crypto,
      await sealFingerprint(crypto, key.public),
    );
    const daemon = await welcomed(crypto, key, phone.hello);
    await phone.finish(daemon.welcome);
    await expect(phone.finish(daemon.welcome)).rejects.toThrow(
      "this hello was already finished",
    );
    await expect(phone.finish(new Uint8Array(3))).rejects.toThrow(
      "this hello was already finished",
    );
  });

  test("a welcome that is not one is refused", async () => {
    const crypto = cryptoOf();
    const key = await crypto.mint("agree");
    const phone = await phoneHello(
      crypto,
      await sealFingerprint(crypto, key.public),
    );
    await expect(phone.finish(new Uint8Array(3))).rejects.toThrow(
      "not a welcome this seal knows",
    );
  });
});

describe("a line under attack", () => {
  test("a changed byte, a repeated frame and a frame out of order each break the seal", async () => {
    const { phone, daemon } = await opened(cryptoOf());
    const first = await phone.seal(text("one"));
    const second = await phone.seal(text("two"));
    const changed = second.slice();
    changed[0] = (changed[0] ?? 0) ^ 1;
    await expect(daemon.open(second)).rejects.toThrow(
      "a frame that is not the next one from the other end",
    );
    expect(read(await daemon.open(first))).toBe("one");
    await expect(daemon.open(changed)).rejects.toThrow(SealBroken);
    expect(read(await daemon.open(second))).toBe("two");
    await expect(daemon.open(second)).rejects.toThrow(SealBroken);
    await expect(phone.open(first)).rejects.toThrow(SealBroken);
  });

  test("a frame sent back to the end that sealed it is refused, even at the count that end expects next", async () => {
    const { phone, daemon } = await opened(cryptoOf());
    const first = await phone.seal(text("one"));
    const second = await phone.seal(text("two"));
    await expect(phone.open(second)).rejects.toThrow(
      "a frame that is not the next one from the other end",
    );
    expect(read(await daemon.open(first))).toBe("one");
    const down = await daemon.seal(text("down"));
    await expect(daemon.open(down)).rejects.toThrow(
      "a frame that is not the next one from the other end",
    );
    expect(read(await phone.open(down))).toBe("down");
  });

  test("a frame cut short by one byte breaks the seal, and the frame whole still opens after it", async () => {
    const { phone, daemon } = await opened(cryptoOf());
    const frame = await phone.seal(text("one"));
    await expect(
      daemon.open(frame.subarray(0, frame.length - 1)),
    ).rejects.toThrow("a frame that is not the next one from the other end");
    expect(read(await daemon.open(frame))).toBe("one");
  });

  test("the first frame each way is sealed at the same count under another key, so the same words are two frames", async () => {
    const { phone, daemon } = await opened(cryptoOf());
    const up = await phone.seal(text("same"));
    const down = await daemon.seal(text("same"));
    expect(up.length).toBe(down.length);
    expect(Buffer.from(up).equals(Buffer.from(down))).toBe(false);
  });

  test("two lines to one daemon share no key: a frame sealed on one opens on neither end of the other", async () => {
    const crypto = cryptoOf();
    const key = await crypto.mint("agree");
    const one = await shaken(crypto, key);
    const other = await shaken(crypto, key);
    await expect(
      other.daemon.open(await one.phone.seal(text("up"))),
    ).rejects.toThrow(SealBroken);
    await expect(
      other.phone.open(await one.daemon.seal(text("down"))),
    ).rejects.toThrow(SealBroken);
  });

  test("a recorded hello and finish sent again get a fresh welcome, and what the phone sealed on the first line does not open on the second", async () => {
    const crypto = cryptoOf();
    const { key, hello, welcome, finish, phone } = await opened(crypto);
    const replayed = await welcomed(crypto, key, hello);
    const seal = await finishedOn(replayed, finish);
    expect(Buffer.from(replayed.welcome).equals(Buffer.from(welcome))).toBe(
      false,
    );
    await expect(seal.open(await phone.seal(text("up")))).rejects.toThrow(
      SealBroken,
    );
  });

  test("a welcome recorded from one handshake gives another hello to the same daemon a line it cannot read", async () => {
    const crypto = cryptoOf();
    const { key, welcome } = await opened(crypto);
    const later = await phoneHello(
      crypto,
      await sealFingerprint(crypto, key.public),
    );
    const daemon = await welcomed(crypto, key, later.hello);
    const phone = await later.finish(welcome);
    expect(
      await brokenBetween(phone.seal, await finishedOn(daemon, phone.finished)),
    ).toEqual([true, true]);
  });

  test("a frame too short to carry a tag, or longer than the seal carries, is refused without opening", async () => {
    const { daemon } = await opened(cryptoOf());
    await expect(daemon.open(new Uint8Array(3))).rejects.toThrow(
      "a frame too short to be sealed",
    );
    await expect(
      daemon.open(new Uint8Array(ROUTE_FRAME_BOUND + 1)),
    ).rejects.toThrow("a frame larger than the seal carries");
  });

  test("a frame the other end sealed with no end mark breaks the seal, in words", async () => {
    const crypto = cryptoOf();
    const { phone, daemon } = await shaken(
      crypto,
      await crypto.mint("agree"),
      unmarking(crypto),
    );
    await expect(daemon.open(await phone.seal(text("one")))).rejects.toThrow(
      "a frame with no end mark",
    );
    expect(await readSealed(daemon, await phone.seal(text("two")))).toEqual({
      kind: "broken",
      why: "The seal is broken: a frame with no end mark.",
    });
  });

  test("a sealed read is a frame, or a sentence saying why the seal broke", async () => {
    const { phone, daemon } = await opened(cryptoOf());
    expect(
      await readSealed(
        daemon,
        await phone.seal(encodePlainControl('{"t":"req","id":1}')),
      ),
    ).toEqual({
      kind: "frame",
      frame: { kind: "control", text: '{"t":"req","id":1}' },
    });
    const chunk = await readSealed(
      daemon,
      await phone.seal(encodePlainChunk(7, text("bytes"))),
    );
    expect(
      chunk.kind === "frame" && chunk.frame.kind === "chunk"
        ? [chunk.frame.id, read(chunk.frame.data)]
        : null,
    ).toEqual([7, "bytes"]);
    expect(
      await readSealed(daemon, await phone.seal(new Uint8Array([9]))),
    ).toEqual({ kind: "broken", why: "a frame that is not one" });
    expect(await readSealed(daemon, new Uint8Array(40))).toEqual({
      kind: "broken",
      why: "The seal is broken: a frame that is not the next one from the other end.",
    });
  });
});
