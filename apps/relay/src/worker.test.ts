import { expect, test } from "bun:test";
import { resolve } from "node:path";

import {
  ROUTE_CHUNK_HEADER_BYTES,
  ROUTE_ENDPOINT_AWAY_CODE,
  ROUTE_FRAME_BOUND,
  decodeChunk,
} from "../../../packages/protocol/src/relay";
import { realWorld } from "../../../packages/world/src/real";
import type { RouteSocketFacts } from "./core";
import { RouteDoor } from "./worker";

const RELAY = resolve(import.meta.dir, "..");
const ROUTE = "a".repeat(26);

type HeldSocket = {
  readonly sent: Array<string | Uint8Array>;
  readonly closes: number[];
  facts(): unknown;
  send(data: string | Uint8Array): void;
  close(code: number, reason: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
};

const heldSocket = (facts: RouteSocketFacts): HeldSocket => {
  const sent: Array<string | Uint8Array> = [];
  const closes: number[] = [];
  let attachment: unknown = facts;
  return {
    sent,
    closes,
    facts: () => attachment,
    send: (data) => {
      sent.push(data);
    },
    close: (code) => {
      closes.push(code);
    },
    serializeAttachment: (value) => {
      attachment = value;
    },
    deserializeAttachment: () => attachment,
  };
};

const wokenDoor = (sockets: readonly HeldSocket[]): RouteDoor =>
  new RouteDoor({
    acceptWebSocket: () => {},
    getWebSockets: () => [...sockets],
    storage: { setAlarm: async () => {}, deleteAlarm: async () => {} },
  });

test("the Worker's settings name a door of its own, never the older Tend's tend-door or tend-relay, and its code, and nothing of an account, a domain or a person", async () => {
  const { files } = realWorld();
  const settings = Bun.TOML.parse(
    new TextDecoder().decode(await files.read(`${RELAY}/wrangler.toml`)),
  ) as Record<string, unknown>;
  expect(settings.name).toBe("tend-phone-relay");
  expect(["tend-door", "tend-relay"]).not.toContain(settings.name);
  expect(await files.kind(resolve(RELAY, String(settings.main)))).toEqual({
    kind: "file",
  });
  expect(Object.keys(settings).sort()).toEqual([
    "compatibility_date",
    "durable_objects",
    "main",
    "migrations",
    "name",
  ]);
  expect(settings.durable_objects).toEqual({
    bindings: [{ name: "ROUTES", class_name: "RouteDoor" }],
  });
});

test("a door woken from hibernation carries its daemon's held pipes, refuses one from an earlier claim, and lets them go with the daemon", async () => {
  const daemon = heldSocket({
    role: "endpoint",
    route: ROUTE,
    phase: "claimed",
    generation: "now",
    nextPipeId: 3,
    heardAt: 0,
  });
  const phone = heldSocket({
    role: "pipe",
    route: ROUTE,
    generation: "now",
    id: 1,
    admitted: true,
  });
  const stale = heldSocket({
    role: "pipe",
    route: ROUTE,
    generation: "before",
    id: 2,
    admitted: true,
  });
  const retired = heldSocket({ role: "retired" });
  const door = wokenDoor([stale, phone, retired, daemon]);
  expect([stale.closes, phone.closes, retired.closes]).toEqual([
    [ROUTE_ENDPOINT_AWAY_CODE],
    [],
    [],
  ]);

  await door.webSocketMessage(phone, new Uint8Array([7, 8]).buffer);
  expect(decodeChunk(daemon.sent.at(-1) as Uint8Array)).toEqual({
    id: 1,
    data: new Uint8Array([7, 8]),
  });

  door.webSocketClose(daemon);
  expect(phone.closes).toEqual([ROUTE_ENDPOINT_AWAY_CODE]);
  expect(phone.facts()).toEqual({ role: "retired" });
  await door.webSocketMessage(phone, new Uint8Array([9]).buffer);
  expect(daemon.sent).toHaveLength(1);
});

test("a frame past the bound is not passed on, and the line that sent it is closed as too large", async () => {
  const daemon = heldSocket({
    role: "endpoint",
    route: ROUTE,
    phase: "claimed",
    generation: "now",
    nextPipeId: 2,
    heardAt: 0,
  });
  const phone = heldSocket({
    role: "pipe",
    route: ROUTE,
    generation: "now",
    id: 1,
    admitted: true,
  });
  const door = wokenDoor([phone, daemon]);
  await door.webSocketMessage(
    phone,
    new Uint8Array(ROUTE_FRAME_BOUND + ROUTE_CHUNK_HEADER_BYTES).buffer,
  );
  const chunks = (): number =>
    daemon.sent.filter((one) => typeof one !== "string").length;
  const atTheBound = chunks();
  await door.webSocketMessage(
    phone,
    new Uint8Array(ROUTE_FRAME_BOUND + ROUTE_CHUNK_HEADER_BYTES + 1).buffer,
  );
  expect([atTheBound, chunks(), phone.closes]).toEqual([1, 1, [1009]]);
});
