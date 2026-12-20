import {
  decodeChunk,
  parsePipeAck,
  parseRouteControl,
  type RouteControl,
  type RouteDoor,
} from "../../../packages/protocol/src/relay";
import type { Carried, CarriedWay } from "./recording";

export type Marker = { readonly name: string; readonly bytes: Uint8Array };

export const textMarker = (name: string, text: string): Marker => ({
  name,
  bytes: new TextEncoder().encode(text),
});

const encoder = new TextEncoder();

const stableBase64 = (bytes: Uint8Array, shift: number): string => {
  const padded = new Uint8Array(shift + bytes.length);
  padded.set(bytes, shift);
  const whole = Buffer.from(padded).toString("base64");
  return whole.slice(
    Math.ceil((8 * shift) / 6),
    Math.floor((8 * (shift + bytes.length)) / 6),
  );
};

export const shapesOf = (bytes: Uint8Array): readonly Uint8Array[] => {
  const base64 = [0, 1, 2].map((shift) => stableBase64(bytes, shift));
  const base64Url = base64.map((one) =>
    one.replaceAll("+", "-").replaceAll("/", "_"),
  );
  return [
    bytes,
    ...[...new Set([...base64, ...base64Url])].map((one) =>
      encoder.encode(one),
    ),
  ];
};

const holds = (haystack: Uint8Array, needle: Uint8Array): boolean => {
  if (needle.length === 0) return true;
  const first = needle[0]!;
  for (
    let at = haystack.indexOf(first);
    at !== -1 && at + needle.length <= haystack.length;
    at = haystack.indexOf(first, at + 1)
  ) {
    let same = true;
    for (let step = 1; step < needle.length && same; step += 1)
      same = haystack[at + step] === needle[step];
    if (same) return true;
  }
  return false;
};

const bytesOf = (one: Carried): Uint8Array => {
  if (one.kind === "bytes") return one.bytes;
  if (one.kind === "text") return encoder.encode(one.text);
  if (one.kind === "dialled") return encoder.encode(one.address);
  return encoder.encode(one.reason);
};

export const markersCarried = (
  carried: readonly Carried[],
  markers: readonly Marker[],
): readonly string[] =>
  markers
    .filter((marker) =>
      shapesOf(marker.bytes).some((shape) =>
        carried.some((one) => holds(bytesOf(one), shape)),
      ),
    )
    .map((marker) => marker.name);

const kindOf = (door: RouteDoor, text: string): string => {
  if (door === "pipe")
    return parsePipeAck(text) === null ? "not a control" : "ack";
  return parseRouteControl(text)?.t ?? "not a control";
};

export const controlsCarried = (
  carried: readonly Carried[],
): readonly string[] =>
  [
    ...new Set(
      carried.flatMap((one) =>
        one.kind === "text"
          ? [`${one.door} ${one.way} ${kindOf(one.door, one.text)}`]
          : [],
      ),
    ),
  ].sort();

export type Placed = {
  readonly at: number;
  readonly line: number;
  readonly control: RouteControl;
};

export const endpointControls = (
  carried: readonly Carried[],
  way: CarriedWay,
): readonly Placed[] =>
  carried.flatMap((one, at) => {
    if (one.door !== "endpoint" || one.way !== way || one.kind !== "text")
      return [];
    const control = parseRouteControl(one.text);
    return control === null ? [] : [{ at, line: one.line, control }];
  });

export const phoneAcks = (
  carried: readonly Carried[],
  line: number,
): readonly number[] =>
  carried.flatMap((one) =>
    one.door === "pipe" &&
    one.line === line &&
    one.way === "heard" &&
    one.kind === "text"
      ? [parsePipeAck(one.text) ?? -1]
      : [],
  );

export const dialsCarried = (carried: readonly Carried[]): readonly string[] =>
  carried.flatMap((one) => (one.kind === "dialled" ? [one.address] : []));

export type Told = readonly [number, string];

export const toldRelay = (carried: readonly Carried[]): readonly Told[] =>
  carried.flatMap((one): Told[] => {
    if (one.door !== "endpoint" || one.way !== "heard") return [];
    if (one.kind === "closed") return [[one.code, one.reason]];
    if (one.kind !== "text") return [];
    const control = parseRouteControl(one.text);
    return control?.t === "pipe-close" ? [[control.code, control.reason]] : [];
  });

export const phoneClosed = (carried: readonly Carried[]): readonly Told[] =>
  carried.flatMap((one): Told[] =>
    one.door === "pipe" && one.way === "heard" && one.kind === "closed"
      ? [[one.code, one.reason]]
      : [],
  );

export const pipeLines = (carried: readonly Carried[]): readonly number[] => [
  ...new Set(
    carried
      .filter((one) => one.door === "pipe" && one.kind === "dialled")
      .map((one) => one.line),
  ),
];

export const pipeBytes = (
  carried: readonly Carried[],
  line: number,
  way: CarriedWay,
): readonly Uint8Array[] =>
  carried.flatMap((one) =>
    one.door === "pipe" &&
    one.line === line &&
    one.way === way &&
    one.kind === "bytes"
      ? [one.bytes]
      : [],
  );

export const endpointChunks = (
  carried: readonly Carried[],
  way: CarriedWay,
  id: number,
): readonly Uint8Array[] =>
  placedChunks(carried, way, id).map((one) => one.data);

export const placedChunks = (
  carried: readonly Carried[],
  way: CarriedWay,
  id: number,
): readonly { readonly at: number; readonly data: Uint8Array }[] =>
  carried.flatMap((one, at) => {
    if (one.door !== "endpoint" || one.way !== way || one.kind !== "bytes")
      return [];
    const chunk = decodeChunk(one.bytes);
    return chunk !== null && chunk.id === id
      ? [{ at, data: chunk.data.slice() }]
      : [];
  });
