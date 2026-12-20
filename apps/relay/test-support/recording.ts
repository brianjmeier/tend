import {
  createRelayCore,
  type RelayClock,
  type RelayCore,
  type RouteSocket,
} from "../src/core";
import {
  parseRoutePath,
  type RouteDoor,
} from "../../../packages/protocol/src/relay";
import type {
  FakeLines,
  FarEnd,
  FarHeard,
} from "../../../packages/world/src/fake";
import type { Cryptography, Random } from "../../../packages/world/src/index";

export type CarriedWay = "heard" | "sent";

export type DialledDoor = RouteDoor | "elsewhere";

export type Carried =
  | {
      readonly door: DialledDoor;
      readonly line: number;
      readonly way: "heard";
      readonly kind: "dialled";
      readonly address: string;
    }
  | {
      readonly door: RouteDoor;
      readonly line: number;
      readonly way: CarriedWay;
      readonly kind: "text";
      readonly text: string;
    }
  | {
      readonly door: RouteDoor;
      readonly line: number;
      readonly way: CarriedWay;
      readonly kind: "bytes";
      readonly bytes: Uint8Array;
    }
  | {
      readonly door: RouteDoor;
      readonly line: number;
      readonly way: CarriedWay;
      readonly kind: "closed";
      readonly code: number;
      readonly reason: string;
    };

export type MeddleWay = "to-daemon" | "to-phone";

export type Meddle = (
  way: MeddleWay,
  frame: Uint8Array,
  at: number,
) => readonly Uint8Array[];

export type InProcessRelay = {
  readonly core: RelayCore;
  readonly address: string;
  readonly reports: readonly string[];
  carried(): readonly Carried[];
  stop(): void;
};

type RelayWorld = {
  readonly clock: RelayClock;
  readonly random: Random;
  readonly crypto: Cryptography;
};

const NOT_A_ROUTE_CODE = 4404;

export const passThrough: Meddle = (_way, frame) => [frame];

type Taped = {
  readonly far: FarEnd;
  readonly heard: (kept: FarHeard) => FarHeard;
  closedHere: boolean;
};

const taped = (
  tape: Carried[],
  door: RouteDoor,
  line: number,
  far: FarEnd,
): Taped => {
  const one: Taped = {
    far: {
      send: (message) => {
        tape.push(
          typeof message === "string"
            ? { door, line, way: "sent", kind: "text", text: message }
            : {
                door,
                line,
                way: "sent",
                kind: "bytes",
                bytes: message.slice(),
              },
        );
        far.send(message);
      },
      close: (code, reason) => {
        if (!one.closedHere)
          tape.push({ door, line, way: "sent", kind: "closed", code, reason });
        one.closedHere = true;
        far.close(code, reason);
      },
    },
    heard: (kept) => ({
      text: (message) => {
        tape.push({ door, line, way: "heard", kind: "text", text: message });
        kept.text(message);
      },
      bytes: (message) => {
        tape.push({
          door,
          line,
          way: "heard",
          kind: "bytes",
          bytes: message.slice(),
        });
        kept.bytes(message);
      },
      closed: (code, reason) => {
        if (!one.closedHere)
          tape.push({ door, line, way: "heard", kind: "closed", code, reason });
        one.closedHere = true;
        kept.closed(code, reason);
      },
    }),
    closedHere: false,
  };
  return one;
};

const unheard: FarHeard = { text: () => {}, bytes: () => {}, closed: () => {} };

const socketOf = (far: FarEnd, heard: () => void): RouteSocket => {
  let open = true;
  return {
    send: (data) => {
      if (open) far.send(data);
    },
    close: (code, reason) => {
      open = false;
      far.close(code, reason);
    },
    ping: () => {
      if (open) void Promise.resolve().then(heard);
    },
  };
};

const meddled = (far: FarEnd, meddle: Meddle): FarEnd => {
  let at = 0;
  return {
    send: (message) => {
      if (typeof message === "string") {
        far.send(message);
        return;
      }
      const mine = at;
      at += 1;
      meddle("to-phone", message, mine).forEach((frame) => far.send(frame));
    },
    close: (code, reason) => far.close(code, reason),
  };
};

export const meddlingRelay = (
  lines: FakeLines,
  address: string,
  world: RelayWorld,
  meddle: Meddle,
): InProcessRelay => {
  const reports: string[] = [];
  const tape: Carried[] = [];
  let lineCount = 0;
  const core = createRelayCore({
    clock: world.clock,
    random: world.random,
    crypto: world.crypto,
    remember: () => {},
    report: (line) => reports.push(line),
  });
  const http = new URL(address);
  const dialed = `${http.protocol === "https:" ? "wss:" : "ws:"}//${http.host}`;
  lines.answer(dialed, (url, far) => {
    const place = parseRoutePath(new URL(url).pathname);
    lineCount += 1;
    tape.push({
      door:
        place?.door === "endpoint" || place?.door === "pipe"
          ? place.door
          : "elsewhere",
      line: lineCount,
      way: "heard",
      kind: "dialled",
      address: url,
    });
    if (place?.door === "endpoint") {
      const line = taped(tape, "endpoint", lineCount, far);
      let heard = (): void => {};
      const session = core.endpointOpened(
        socketOf(line.far, () => heard()),
        place.route,
        { origin: http.origin, host: http.host },
      );
      heard = () => session.heard();
      return line.heard({
        text: (message) => {
          void session.text(message);
        },
        bytes: (message) => session.bytes(message),
        closed: () => session.closed(),
      });
    }
    if (place?.door === "pipe") {
      const line = taped(tape, "pipe", lineCount, far);
      const pipe = core.pipeOpened(
        socketOf(meddled(line.far, meddle), () => {}),
        place.route,
      );
      if ("refused" in pipe) {
        line.far.close(pipe.refused, pipe.reason);
        return line.heard(unheard);
      }
      let at = 0;
      return line.heard({
        text: (message) => pipe.text(message),
        bytes: (message) => {
          const mine = at;
          at += 1;
          meddle("to-daemon", message, mine).forEach((frame) =>
            pipe.bytes(frame),
          );
        },
        closed: () => pipe.closed(),
      });
    }
    far.close(NOT_A_ROUTE_CODE, "not a route");
    return unheard;
  });
  return {
    core,
    address,
    reports,
    carried: () => [...tape],
    stop: () => {
      lines.stopAnswering(dialed);
      core.stop();
    },
  };
};

export const relayInProcess = (
  lines: FakeLines,
  address: string,
  world: RelayWorld,
): InProcessRelay => meddlingRelay(lines, address, world, passThrough);
