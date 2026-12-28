import { deflateRawSync } from "node:zlib";

import type { LiveAsk, LiveLine, Since } from "../../protocol/src/index";
import { base64UrlOf, fromBase64Url } from "../../protocol/src/keys";
import {
  cpaceGenerator,
  cpaceTagsOf,
  lineControl,
  linePieces,
  pairingLinkOf,
  pairMessage,
  PHONE_NOT_PAIRED,
  PHONE_UNPAIRED,
  proveMessage,
  readLineAsk,
  type LineAsk,
  type LineTold,
  DATA_STREAM,
  PACKED_DATA_STREAM,
} from "../../protocol/src/phone";
import {
  daemonSeal,
  readSealed,
  sealFingerprint,
  type Seal,
  type Welcomed,
} from "../../protocol/src/seal";
import { packedFirst, takenApart } from "../../protocol/src/packed";
import { WIRE_MARK } from "../../protocol/src/wire";
import type { FakeWorld, FarEnd } from "../../world/src/fake";
import type { KeyPair } from "../../world/src/index";
import { wireLines, type Frame, type Scene } from "../src/fake";
import { WAITS_STATUS } from "../src/index";
import type { Sealed } from "../src/relay";
import { deviceKeyOf } from "../src/sealed";

export const RELAY = "https://relay.test";
export const ROUTE = "abcdefghijklmnopqrstuvwxyz";
export const BUILD = "0.1.1+scene";
export const CODE = "ABCD2345";
export const SPENT = "this pairing code no longer works";
export const GUESSED = "AAAAAAAA";

export type Asked = {
  readonly method: string;
  readonly path: string;
  readonly body: string;
};

export type SceneDaemon = {
  readonly sealed: Sealed;
  readonly asked: readonly Asked[];
  readonly pipes: () => number;
  readonly link: string;
  tell(line: string): void;
  finish(): void;
  wire(mark: string | null): void;
  answering(on: boolean): void;
  quiet(stage: Quiet): void;
  held(): number;
  cut(code: number, reason: string): void;
  bare(name: string): void;
  /** Refuses the packed stream; a computer from before it answers 404. */
  refusePacked(status: number): void;
  /** Says the packed first line's frame comes to this many bytes, whatever it does. */
  packedSays(length: number): void;
  readonly aborted: readonly number[];
  /** Unpairs every phone it knows, as a press on the computer does. */
  unpairs(): void;
};

export type Quiet = "health" | "proof" | null;

const bodyOf = (
  frame: Frame,
): { readonly status: number; readonly body: unknown } => {
  if (frame.kind === "error")
    return { status: frame.status, body: { error: frame.error } };
  if (frame.kind === "waits")
    return {
      status: WAITS_STATUS,
      body: { waits: { id: frame.id, machine: frame.machine } },
    };
  return { status: 200, body: frame.body };
};

/** As the daemon does: where things stand, or only what is new since, which may be nothing. */
const linesSince = (
  live: readonly LiveLine[],
  since: Since | null,
): readonly LiveLine[] => {
  const stand = live.find((line) => line.kind === "stand");
  if (since === null || stand === undefined) return live;
  const newest = Math.max(
    ...live.flatMap((line) =>
      line.kind === "stand" || line.kind === "change" ? [line.n] : [],
    ),
  );
  if (since.epoch !== stand.epoch || since.n < stand.n || since.n > newest)
    return live;
  return live.filter((line) => line.kind === "change" && line.n > since.n);
};

type Filling = {
  readonly asked: Extract<LineAsk, { readonly kind: "request" }>;
  readonly pieces: Uint8Array[];
  have: number;
};

const packedLines = (
  [first, ...after]: readonly string[],
  says: number | null,
): readonly Uint8Array[] => {
  if (first === undefined) return [];
  const { frame, values } = takenApart(first, () => true, new Map());
  const line = packedFirst({
    bytes: deflateRawSync(frame),
    length: says ?? Buffer.byteLength(frame),
    values: Buffer.from(values),
  });
  return [Buffer.concat([line, ...after.map((one) => Buffer.from(one))])];
};

export const sceneDaemon = async (
  fake: FakeWorld,
  scene: Scene,
  held: readonly string[],
): Promise<SceneDaemon> => {
  const { crypto, random } = fake.world;
  const key = await crypto.mint("agree");
  const fingerprint = await sealFingerprint(crypto, key.public);
  const device: KeyPair = await crypto.mint("sign");
  const asked: Asked[] = [];
  const streams = new Set<(line: string) => void>();
  const finishers = new Set<() => void>();
  let pipes = 0;
  let mark: string | null = WIRE_MARK;
  let packedStatus = 200;
  let packedLength: number | null = null;
  const aborted: number[] = [];
  const known = new Set<string>([deviceKeyOf(device)]);
  let spent = false;
  let silent: Quiet = null;
  const heldBack: Array<() => Promise<void>> = [];
  const ends = new Set<FarEnd>();
  const bares = new Set<string>();

  const answer = (_url: string, far: FarEnd) => {
    pipes += 1;
    ends.add(far);
    let welcomed: Welcomed | null = null;
    let seal: Seal | null = null;
    let challenge = "";
    let paced: {
      readonly secret: Uint8Array;
      readonly mine: string;
      readonly theirs: string;
    } | null = null;
    let sending: Promise<void> = Promise.resolve();
    let reading: Promise<void> = Promise.resolve();
    const filling = new Map<number, Filling>();
    const send = (plain: Uint8Array): void => {
      sending = sending.then(async () => far.send(await seal!.seal(plain)));
    };
    const tell = (told: LineTold): void => send(lineControl(told));
    const reply = (
      id: number,
      status: number,
      lines: readonly (string | Uint8Array)[],
      ends: boolean,
    ): void => {
      tell({ kind: "answer", id, status });
      for (const line of lines)
        for (const piece of linePieces(
          id,
          typeof line === "string" ? new TextEncoder().encode(line) : line,
        ))
          send(piece);
      if (ends) tell({ kind: "end", id });
    };
    const served = (request: Filling["asked"], body: string): void => {
      asked.push({ method: request.method, path: request.path, body });
      if (request.path.startsWith("/v1/health?"))
        return reply(
          request.id,
          401,
          [JSON.stringify({ kind: "unauthorized", why: PHONE_UNPAIRED })],
          true,
        );
      if (request.path === "/v1/health")
        return reply(
          request.id,
          200,
          [
            JSON.stringify({
              status: "ready",
              instance: "scene",
              build: BUILD,
              startedAt: "2026-11-23T09:00:00.000Z",
              ...(mark === null ? {} : { wire: mark }),
            }),
          ],
          true,
        );
      if (request.path === PACKED_DATA_STREAM && packedStatus !== 200)
        return reply(
          request.id,
          packedStatus,
          [JSON.stringify({ error: { kind: "unknown", why: "nothing" } })],
          true,
        );
      if (request.path === DATA_STREAM || request.path === PACKED_DATA_STREAM) {
        const lines = wireLines(scene.stream).map((line) => `${line}\n`);
        reply(
          request.id,
          200,
          request.path === DATA_STREAM
            ? lines
            : packedLines(lines, packedLength),
          false,
        );
        streams.add((line) =>
          send(linePieces(request.id, new TextEncoder().encode(line))[0]!),
        );
        finishers.add(() => tell({ kind: "end", id: request.id }));
        return;
      }
      if (request.path === "/v1/live")
        return reply(
          request.id,
          200,
          linesSince(scene.live, (JSON.parse(body) as LiveAsk).since).map(
            (line) => `${JSON.stringify(line)}\n`,
          ),
          false,
        );
      const name = request.path.slice("/v1/rpc/".length);
      if (held.includes(name)) return;
      if (bares.has(name)) return tell({ kind: "end", id: request.id });
      const scripted = (
        scene.script as Record<string, ((input: unknown) => Frame) | undefined>
      )[name];
      const frame =
        scripted === undefined
          ? bodyOf({
              kind: "error",
              status: 404,
              error: { kind: "unknown", why: `no procedure ${name}` },
            })
          : bodyOf(scripted(JSON.parse(body)));
      reply(request.id, frame.status, [JSON.stringify(frame.body)], true);
    };
    const control = async (text: string): Promise<void> => {
      const said = readLineAsk(text);
      if (
        (silent === "health" && said?.kind === "request") ||
        (silent === "proof" &&
          (said?.kind === "prove" || said?.kind === "pair"))
      )
        return void heldBack.push(() => control(text));
      if (said?.kind === "abort") return void aborted.push(said.id);
      if (said?.kind === "request" && said.bytes === 0) return served(said, "");
      if (said?.kind === "request")
        return void filling.set(said.id, { asked: said, pieces: [], have: 0 });
      if (said?.kind === "pair") {
        const signature = fromBase64Url(said.signature);
        const signed =
          signature !== null &&
          (await crypto.verify(
            fromBase64Url(said.key)!,
            pairMessage(fingerprint, seal!.session, said.code, challenge),
            signature,
          ));
        if (!signed || spent || said.code !== CODE)
          return tell({ kind: "denied", why: SPENT });
        spent = true;
        known.add(said.key);
        return tell({
          kind: "admitted",
          device: "d-2",
          name: said.name,
          confirm: null,
        });
      }
      if (said?.kind === "ask")
        return tell({
          kind: "admitted",
          device: "d-3",
          name: said.name,
          confirm: null,
        });
      if (said?.kind === "cpace") {
        const share = await crypto.cpaceShare(
          cpaceGenerator(GUESSED, fingerprint, seal!.session),
        );
        paced = {
          secret: share.secret,
          mine: base64UrlOf(share.public),
          theirs: said.share,
        };
        return tell({ kind: "cpace", share: paced.mine });
      }
      if (said?.kind === "confirm" && paced !== null) {
        const met = await crypto.cpaceMeet(
          paced.secret,
          fromBase64Url(paced.theirs)!,
        );
        const tags = await cpaceTagsOf(
          crypto,
          met!,
          fingerprint,
          seal!.session,
          paced.theirs,
          paced.mine,
        );
        return tell({
          kind: "admitted",
          device: "d-3",
          name: said.name,
          confirm: tags.daemon,
        });
      }
      if (said?.kind !== "prove") return;
      const signature = fromBase64Url(said.signature);
      const signed =
        signature !== null &&
        (await crypto.verify(
          fromBase64Url(said.key)!,
          proveMessage(fingerprint, seal!.session, challenge),
          signature,
        ));
      tell(
        signed && known.has(said.key)
          ? { kind: "admitted", device: "d-1", name: "iPhone", confirm: null }
          : { kind: "denied", why: PHONE_NOT_PAIRED },
      );
    };
    const heard = async (bytes: Uint8Array): Promise<void> => {
      if (welcomed === null) {
        const welcome = await daemonSeal(crypto, key, bytes);
        if (welcome.kind === "refused") return far.close(4403, welcome.why);
        welcomed = welcome;
        sending = sending.then(() => far.send(welcome.welcome));
        return;
      }
      if (seal === null) {
        const opened = await welcomed.finish(bytes);
        if (opened.kind === "refused") return far.close(4403, opened.why);
        seal = opened.seal;
        const drawn = new Uint8Array(32);
        random.fill(drawn);
        challenge = base64UrlOf(drawn);
        return tell({ kind: "challenge", nonce: challenge });
      }
      const read = await readSealed(seal, bytes);
      if (read.kind === "broken") return far.close(4400, read.why);
      if (read.frame.kind === "control") return control(read.frame.text);
      const waiting = filling.get(read.frame.id);
      if (waiting === undefined) return;
      waiting.pieces.push(read.frame.data.slice());
      waiting.have += read.frame.data.length;
      if (waiting.have < waiting.asked.bytes) return;
      filling.delete(read.frame.id);
      served(
        waiting.asked,
        new TextDecoder().decode(Buffer.concat(waiting.pieces)),
      );
    };
    return {
      text: () => {},
      bytes: (bytes: Uint8Array) => {
        reading = reading.then(() => heard(bytes));
      },
      closed: () => {
        ends.delete(far);
        pipes -= 1;
        streams.clear();
      },
    };
  };

  const answering = (on: boolean): void => {
    if (on) fake.lines.answer("wss://relay.test", answer);
    else fake.lines.stopAnswering("wss://relay.test");
  };
  answering(scene.reachable);

  return {
    sealed: { relay: RELAY, route: ROUTE, seal: fingerprint, key: device },
    asked,
    pipes: () => pipes,
    link: pairingLinkOf({
      relay: RELAY,
      route: ROUTE,
      code: CODE,
      seal: fingerprint,
    }),
    tell: (line) => streams.forEach((send) => send(line)),
    finish: () => finishers.forEach((finish) => finish()),
    wire: (next) => {
      mark = next;
    },
    answering,
    cut: (code, reason) => ends.forEach((far) => far.close(code, reason)),
    bare: (name) => void bares.add(name),
    unpairs: () => known.clear(),
    refusePacked: (status) => {
      packedStatus = status;
    },
    packedSays: (length) => {
      packedLength = length;
    },
    aborted,
    held: () => heldBack.length,
    quiet: (stage) => {
      silent = stage;
      if (stage === null)
        void heldBack
          .splice(0)
          .reduce((before, again) => before.then(again), Promise.resolve());
    },
  };
};
