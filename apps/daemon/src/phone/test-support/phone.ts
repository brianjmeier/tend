import { base64UrlOf } from "../../../../../packages/protocol/src/keys";
import {
  lineControl,
  linePieces,
  pairMessage,
  proveMessage,
  readLineTold,
  type DeviceKey,
  type LineAsk,
  type LineTold,
} from "../../../../../packages/protocol/src/phone";
import {
  ackBatcher,
  encodePipeAck,
} from "../../../../../packages/protocol/src/relay";
import {
  encodePlainChunk,
  encodePlainControl,
  phoneHello,
  readSealed,
  type PlainFrame,
  type Seal,
} from "../../../../../packages/protocol/src/seal";
import type {
  Cryptography,
  KeyPair,
  Line,
  Lines,
} from "../../../../../packages/world/src/index";

export type Answered = {
  readonly status: number;
  readonly body: Uint8Array;
  readonly ended: "end" | "cut" | "open";
  readonly why: string | null;
};

export type Verdict = Extract<
  LineTold,
  { readonly kind: "admitted" | "denied" }
>;

export type Reply = Extract<
  LineTold,
  { readonly kind: "admitted" | "denied" | "drawn" | "cpace" }
>;

export type SealedClient = {
  pair(
    code: string,
    device: KeyPair,
    name: string,
    signedFor: string,
  ): Promise<Verdict>;
  prove(device: KeyPair, signedFor: string): Promise<Verdict>;
  request(
    method: "GET" | "POST",
    path: string,
    body: unknown,
  ): Promise<Answered>;
  firstLines(
    method: "GET" | "POST",
    path: string,
    body: unknown,
    count: number,
  ): Promise<readonly string[]>;
  sendRaw(sealed: Uint8Array<ArrayBuffer>): void;
  session(): string | null;
  sendPlain(plain: Uint8Array): void;
  plainSent(): readonly number[];
  plainHeard(): readonly number[];
  sendAsk(ask: LineAsk): void;
  ask(ask: LineAsk): Promise<Verdict>;
  reply(ask: LineAsk): Promise<Reply>;
  challenge(): Promise<string>;
  sendPieces(id: number, bytes: Uint8Array): void;
  settled(): Promise<void>;
  sentFrames(): readonly Uint8Array<ArrayBuffer>[];
  readonly closed: Promise<{ readonly code: number; readonly reason: string }>;
  close(): void;
};

type Waiting = {
  status: number | null;
  readonly pieces: Uint8Array[];
  readonly heard: () => void;
  ended: Answered["ended"];
  why: string | null;
};

const joined = (pieces: readonly Uint8Array[]): Uint8Array => {
  const whole = new Uint8Array(
    pieces.reduce((total, piece) => total + piece.length, 0),
  );
  pieces.reduce((at, piece) => {
    whole.set(piece, at);
    return at + piece.length;
  }, 0);
  return whole;
};

const plainLengthOf = (frame: PlainFrame): number =>
  frame.kind === "control"
    ? encodePlainControl(frame.text).length
    : encodePlainChunk(frame.id, frame.data).length;

const encoded = (body: unknown): Uint8Array =>
  body === null
    ? new Uint8Array()
    : new TextEncoder().encode(JSON.stringify(body));

export const pipeAddressOf = (pipes: string): string =>
  `${pipes.replace(/^http/, "ws")}/pipe`;

export const sealedClient = async (
  lines: Lines,
  crypto: Cryptography,
  pipes: string,
  fingerprint: string,
): Promise<SealedClient> => {
  const hello = await phoneHello(crypto, fingerprint);
  const welcomed = Promise.withResolvers<Seal>();
  const closed = Promise.withResolvers<{
    readonly code: number;
    readonly reason: string;
  }>();
  const waiting = new Map<number, Waiting>();
  const frames: Uint8Array<ArrayBuffer>[] = [];
  const sentLengths: number[] = [];
  const heardLengths: number[] = [];
  const challenged = Promise.withResolvers<string>();
  const replies: Array<(reply: Reply) => void> = [];
  let seal: Seal | null = null;
  let line: Line | null = null;
  let reading: Promise<void> = Promise.resolve();
  let sending: Promise<void> = Promise.resolve();
  let next = 1;
  let gone = false;
  const acked = ackBatcher((bytes) => line?.send(encodePipeAck(bytes)));

  const heardSealed = async (bytes: Uint8Array): Promise<void> => {
    if (seal === null) {
      const finished = await hello.finish(bytes);
      line?.send(finished.finished);
      seal = finished.seal;
      welcomed.resolve(seal);
      return;
    }
    const read = await readSealed(seal, bytes);
    if (read.kind === "broken") throw new Error(read.why);
    heardLengths.push(plainLengthOf(read.frame));
    if (read.frame.kind === "chunk") {
      const one = waiting.get(read.frame.id);
      one?.pieces.push(read.frame.data.slice());
      one?.heard();
      return;
    }
    const told = readLineTold(read.frame.text);
    if (told === null) return;
    if (told.kind === "challenge") {
      challenged.resolve(told.nonce);
      return;
    }
    if (
      told.kind === "admitted" ||
      told.kind === "denied" ||
      told.kind === "drawn" ||
      told.kind === "cpace"
    ) {
      replies.shift()?.(told);
      return;
    }
    const one = waiting.get(told.id);
    if (one === undefined) return;
    if (told.kind === "answer") one.status = told.status;
    else one.ended = told.kind;
    if (told.kind === "cut") one.why = told.why;
    one.heard();
  };

  const dialing = await lines.dial(pipeAddressOf(pipes), {
    text: () => {},
    bytes: (message) => {
      reading = reading
        .then(() => heardSealed(message))
        .then(() => acked(message.length))
        .catch((error: unknown) =>
          line?.close(
            4400,
            `the phone could not read the daemon: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
    },
    closed: (code, reason) => {
      reading = reading.then(() => {
        gone = true;
        closed.resolve({ code, reason });
        for (const one of waiting.values()) one.heard();
      });
    },
  });
  if (dialing.kind !== "open")
    throw new Error(`the pipe did not open: ${dialing.why}`);
  line = dialing.line;
  line.send(hello.hello);
  const opened = await Promise.race([
    welcomed.promise,
    closed.promise.then(() => null),
  ]);

  const sendSealed = (plain: Uint8Array): void => {
    sending = sending.then(async () => {
      if (opened === null) return;
      sentLengths.push(plain.length);
      const sealed = await opened.seal(plain);
      frames.push(sealed);
      line?.send(sealed);
    });
  };

  const asked = (
    method: "GET" | "POST",
    path: string,
    body: unknown,
    heard: () => void,
  ): Waiting => {
    const id = next;
    next += 1;
    const bytes = encoded(body);
    const one: Waiting = {
      status: null,
      pieces: [],
      heard,
      ended: "open",
      why: null,
    };
    waiting.set(id, one);
    sendSealed(
      lineControl({ kind: "request", id, method, path, bytes: bytes.length }),
    );
    for (const piece of linePieces(id, bytes)) sendSealed(piece);
    if (gone) void Promise.resolve().then(heard);
    return one;
  };

  const keyOf = (device: KeyPair): DeviceKey => base64UrlOf(device.public);

  const orClosed = <T>(waiting: Promise<T>): Promise<T> =>
    Promise.race([
      waiting,
      closed.promise.then(({ code, reason }) =>
        Promise.reject(new Error(`the line closed ${code}: ${reason}`)),
      ),
    ]);

  const replied = (): Promise<Reply> =>
    orClosed(new Promise((resolve) => replies.push(resolve)));

  const verdict = (): Promise<Verdict> =>
    replied().then((told) =>
      told.kind === "admitted" || told.kind === "denied"
        ? told
        : Promise.reject(
            new Error(`the daemon told ${told.kind}, not a verdict`),
          ),
    );

  return {
    pair: async (code, device, name, signedFor) => {
      const nonce = await orClosed(challenged.promise);
      const signature = base64UrlOf(
        await crypto.sign(
          device.secret,
          pairMessage(signedFor, opened?.session ?? "", code, nonce),
        ),
      );
      const heard = verdict();
      sendSealed(
        lineControl({
          kind: "pair",
          code,
          key: keyOf(device),
          name,
          signature,
        }),
      );
      return heard;
    },
    prove: async (device, signedFor) => {
      const nonce = await orClosed(challenged.promise);
      const signature = base64UrlOf(
        await crypto.sign(
          device.secret,
          proveMessage(signedFor, opened?.session ?? "", nonce),
        ),
      );
      const heard = verdict();
      sendSealed(lineControl({ kind: "prove", key: keyOf(device), signature }));
      return heard;
    },
    request: (method, path, body) =>
      new Promise((resolve) => {
        const one: Waiting = asked(method, path, body, () => {
          if (one.ended !== "open" || gone)
            resolve({
              status: one.status ?? 0,
              body: joined(one.pieces),
              ended: one.ended,
              why: one.why,
            });
        });
      }),
    firstLines: (method, path, body, count) =>
      new Promise((resolve) => {
        const one: Waiting = asked(method, path, body, () => {
          const said = new TextDecoder()
            .decode(joined(one.pieces))
            .split("\n")
            .filter((text) => text !== "");
          if (said.length >= count || one.ended !== "open" || gone)
            resolve(said.slice(0, count));
        });
      }),
    sendRaw: (sealed) => {
      line?.send(sealed);
    },
    sendPlain: sendSealed,
    plainSent: () => [...sentLengths],
    plainHeard: () => [...heardLengths],
    sendAsk: (ask) => sendSealed(lineControl(ask)),
    ask: (ask) => {
      const heard = verdict();
      sendSealed(lineControl(ask));
      return heard;
    },
    reply: (ask) => {
      const heard = replied();
      sendSealed(lineControl(ask));
      return heard;
    },
    challenge: () => orClosed(challenged.promise),
    session: () => opened?.session ?? null,
    sendPieces: (id, bytes) => {
      for (const piece of linePieces(id, bytes)) sendSealed(piece);
    },
    settled: () => sending,
    sentFrames: () => [...frames],
    closed: closed.promise,
    close: () => line?.close(1000, "the phone is done"),
  };
};
