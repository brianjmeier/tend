import {
  decodeChunk,
  encodeChunk,
  encodeRouteControl,
  parseRouteControl,
  routeIdOf,
  type RouteControl,
} from "../../../../../packages/protocol/src/relay";
import {
  phoneHello,
  sealFingerprint,
  type Seal,
} from "../../../../../packages/protocol/src/seal";
import {
  FAKE_START,
  fakeWorld,
  type FakeLines,
  type FakeWorld,
  type FarEnd,
} from "../../../../../packages/world/src/fake";
import type { Serve } from "../../../../../packages/world/src/index";
import { devices } from "../devices";
import { sealedDoor } from "../door";
import { relayLink, type PipeDoor, type RelayLink } from "../link";
import { waitFor } from "./waits";
import { NOTHING_REACHED } from "./reach";
import { phonesInFront } from "../in-front";

export type PipeClosed = {
  readonly id: number;
  readonly code: number;
  readonly reason: string;
};

export type HostileRelay = {
  readonly address: string;
  dialled(): boolean;
  tell(control: RouteControl): void;
  challenge(nonce: string): void;
  hello(): void;
  open(id: number): void;
  chunk(id: number, data: Uint8Array): void;
  close(code: number, reason: string): void;
  claims(): number;
  closed(): readonly PipeClosed[];
  hungUp(): readonly (readonly [number, string])[];
  admitted(): readonly number[];
  acked(id: number): number;
  toPipe(id: number): readonly Uint8Array[];
};

export const NONCE = "A".repeat(43);

export const hostileRelay = (
  lines: FakeLines,
  address: string,
): HostileRelay => {
  const http = new URL(address);
  const dialed = `${http.protocol === "https:" ? "wss:" : "ws:"}//${http.host}`;
  let far: FarEnd | null = null;
  let claims = 0;
  const closed: PipeClosed[] = [];
  const hungUp: (readonly [number, string])[] = [];
  let closing = false;
  const admitted: number[] = [];
  const acks = new Map<number, number>();
  const sent = new Map<number, Uint8Array[]>();
  lines.answer(dialed, (_url, end) => {
    far = end;
    return {
      text: (message) => {
        const control = parseRouteControl(message);
        if (control?.t === "claim") claims += 1;
        if (control?.t === "pipe-close")
          closed.push({
            id: control.id,
            code: control.code,
            reason: control.reason,
          });
        if (control?.t === "pipe-admitted") admitted.push(control.id);
        if (control?.t === "pipe-ack")
          acks.set(control.id, (acks.get(control.id) ?? 0) + control.bytes);
      },
      bytes: (message) => {
        const chunk = decodeChunk(message);
        if (chunk === null) return;
        sent.set(chunk.id, [...(sent.get(chunk.id) ?? []), chunk.data.slice()]);
      },
      closed: (code, reason) => {
        if (!closing) hungUp.push([code, reason]);
        closing = false;
        far = null;
      },
    };
  });
  const tell = (control: RouteControl): void =>
    far?.send(encodeRouteControl(control));
  return {
    address,
    dialled: () => far !== null,
    tell,
    challenge: (nonce) => tell({ t: "challenge", nonce }),
    hello: () => tell({ t: "hello", origin: http.origin, base: "/r/hostile" }),
    open: (id) => tell({ t: "pipe-open", id }),
    chunk: (id, data) => far?.send(encodeChunk(id, data)),
    close: (code, reason) => {
      closing = true;
      far?.close(code, reason);
    },
    claims: () => claims,
    closed: () => [...closed],
    hungUp: () => [...hungUp],
    admitted: () => [...admitted],
    acked: (id) => acks.get(id) ?? 0,
    toPipe: (id) => [...(sent.get(id) ?? [])],
  };
};

export const HOSTILE_RELAY = "http://relay.test";
const FOLDER = "/daemon/phone";

const healthOnly: Serve = async () => ({
  kind: "whole",
  status: 200,
  headers: [],
  body: new TextEncoder().encode("{}"),
});

export type Hostile = {
  readonly fake: FakeWorld;
  readonly relay: HostileRelay;
  readonly link: RelayLink;
  readonly fingerprint: string;
  readonly served: string[];
};

const present = <T>(what: string, value: T | null): T => {
  if (value === null) throw new Error(`${what} is missing`);
  return value;
};

export const dialledBy = async (
  door: "sealed" | "admitting",
): Promise<Hostile> => {
  const fake = fakeWorld(FAKE_START);
  const { crypto, random } = fake.world;
  const relay = hostileRelay(fake.lines, HOSTILE_RELAY);
  const signing = await crypto.mint("sign");
  const agreement = await crypto.mint("agree");
  const route = await routeIdOf(crypto, signing.public);
  const fingerprint = await sealFingerprint(crypto, agreement.public);
  const store = await devices(fake.world, FOLDER);
  const served: string[] = [];
  const serve: Serve = async (asked) => {
    served.push(asked.path);
    return healthOnly(asked);
  };
  const link = relayLink({
    relay: HOSTILE_RELAY,
    key: signing,
    route,
    lines: fake.lines,
    clock: fake.clock,
    crypto,
    door: (carrier): PipeDoor => {
      if (door === "admitting") {
        carrier.admit();
        return { heard: () => {}, ended: () => {} };
      }
      return sealedDoor({
        crypto,
        random,
        key: agreement,
        fingerprint,
        clock: fake.clock,
        serve,
        app: "the-app-credential",
        devices: { ...store, opened: () => () => {}, unpair: store.revoke },
        reach: NOTHING_REACHED,
        inFront: phonesInFront(fake.clock),
        carrier,
        report: () => {},
      });
    },
    changed: () => {},
    report: () => {},
  });
  await waitFor(
    () => relay.dialled(),
    (dialled) => dialled,
  );
  return { fake, relay, link, fingerprint, served };
};

export const greeted = async (hostile: Hostile): Promise<void> => {
  hostile.relay.challenge(NONCE);
  await waitFor(
    () => hostile.relay.claims(),
    (claims) => claims === 1,
  );
  hostile.relay.hello();
  await waitFor(
    () => hostile.link.state().kind,
    (kind) => kind === "up",
  );
};

export const sealedOn = async (hostile: Hostile, id: number): Promise<Seal> => {
  const hello = await phoneHello(
    hostile.fake.world.crypto,
    hostile.fingerprint,
  );
  hostile.relay.chunk(id, hello.hello);
  const welcomed = await waitFor(
    () => hostile.relay.toPipe(id),
    (sent) => sent.length >= 1,
  );
  const finished = await hello.finish(
    present("the welcome", welcomed[0] ?? null),
  );
  hostile.relay.chunk(id, finished.finished);
  await waitFor(
    () => hostile.relay.toPipe(id),
    (sent) => sent.length >= 2,
  );
  return finished.seal;
};
