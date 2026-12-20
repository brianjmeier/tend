import {
  SIGNATURE_BYTES,
  SIGN_PUBLIC_BYTES,
  type Cryptography,
  type KeyPair,
  type Verifying,
} from "../../world/src/index";
import { hasExactKeys, isRecord } from "./decode";
import { base32Of, base64UrlOf, bytesOf, isBase64UrlOf } from "./keys";

export const ROUTE_FRAME_BOUND = 4 * 1024 * 1024;
export const ROUTE_CHUNK_HEADER_BYTES = 4;
export const ROUTE_CONTROL_FRAME_BOUND = 64 * 1024;
export const ROUTE_PIPE_BACKLOG_BOUND = 2 * ROUTE_FRAME_BOUND;
export const ROUTE_UNADMITTED_BYTES_BOUND =
  ROUTE_FRAME_BOUND + ROUTE_CONTROL_FRAME_BOUND;
export const ROUTE_PIPES_PER_ROUTE = 32;
export const ROUTE_UNADMITTED_PIPES = 8;
export const ROUTE_CLAIM_GRACE_MS = 5_000;
export const ROUTE_PING_INTERVAL_MS = 30_000;
export const ROUTE_PONG_GRACE_MS = 60_000;
export const ROUTE_NONCE_BYTES = 32;
export const ROUTE_PIPE_ACK_BYTES = 64 * 1024;

export const ROUTE_MALFORMED_CODE = 4400;
export const ROUTE_REFUSED_CODE = 4403;
export const ROUTE_SILENT_CODE = 4408;
export const ROUTE_CLAIM_TIMEOUT_CODE = 4409;
export const ROUTE_REPLACED_CODE = 4410;
export const ROUTE_PIPE_BACKLOG_CODE = 4413;
export const ROUTE_PIPES_FULL_CODE = 4429;
export const ROUTE_ENDPOINT_AWAY_CODE = 4502;

const ROUTE_ID = /^[a-z2-7]{26}$/;
const ROUTE_NONCE = /^[A-Za-z0-9_-]{43}$/;
const ROUTE_DOOR = /^\/r\/([a-z2-7]{26})\/(endpoint|pipe)$/;
const ROUTE_PAGE = /^\/r\/([a-z2-7]{26})\/?$/;
const ROUTE_DOMAIN = "tend relay route v1\0";
const ROUTE_ID_LENGTH = 26;
const CONTROL_STRING_BOUND = 4096;
const PIPE_ID_LIMIT = 2 ** 32;

export const isRouteId = (value: unknown): value is string =>
  typeof value === "string" && ROUTE_ID.test(value);

export const isRouteNonce = (value: unknown): value is string =>
  typeof value === "string" && ROUTE_NONCE.test(value);

export type RouteDoor = "endpoint" | "pipe";

export type RoutePlace = {
  readonly route: string;
  readonly door: RouteDoor | "page";
};

export const routePath = (route: string, door: RouteDoor): string =>
  `/r/${route}/${door}`;

export const routeBase = (route: string): string => `/r/${route}`;

export const parseRoutePath = (pathname: string): RoutePlace | null => {
  const door = ROUTE_DOOR.exec(pathname);
  if (door !== null)
    return {
      route: door[1]!,
      door: door[2] === "endpoint" ? "endpoint" : "pipe",
    };
  const page = ROUTE_PAGE.exec(pathname);
  return page === null ? null : { route: page[1]!, door: "page" };
};

export type RouteClaim = {
  readonly t: "claim";
  readonly publicKey: string;
  readonly signature: string;
};

export type RouteControl =
  | { readonly t: "challenge"; readonly nonce: string }
  | RouteClaim
  | { readonly t: "hello"; readonly origin: string; readonly base: string }
  | { readonly t: "ping"; readonly nonce: number }
  | { readonly t: "pong"; readonly nonce: number }
  | { readonly t: "pipe-open"; readonly id: number }
  | {
      readonly t: "pipe-close";
      readonly id: number;
      readonly code: number;
      readonly reason: string;
    }
  | { readonly t: "pipe-ack"; readonly id: number; readonly bytes: number }
  | { readonly t: "pipe-admitted"; readonly id: number }
  | { readonly t: "refused"; readonly reason: string };

const isBoundedString = (value: unknown): value is string =>
  typeof value === "string" && value.length <= CONTROL_STRING_BOUND;

const isSafeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value);

const isPipeId = (value: unknown): value is number =>
  isSafeInteger(value) && value >= 0 && value < PIPE_ID_LIMIT;

const isAckBytes = (value: unknown): value is number =>
  isSafeInteger(value) && value > 0 && value <= ROUTE_PIPE_BACKLOG_BOUND;

const isCloseCode = (value: unknown): value is number =>
  isSafeInteger(value) && value >= 1000 && value <= 4999;

export const routeIdOf = async (
  crypto: Verifying,
  publicKey: Uint8Array,
): Promise<string> => {
  const domain = new TextEncoder().encode(ROUTE_DOMAIN);
  const material = new Uint8Array(domain.length + publicKey.length);
  material.set(domain);
  material.set(publicKey, domain.length);
  return base32Of(await crypto.digest(material)).slice(0, ROUTE_ID_LENGTH);
};

const isClaimHost = (host: string): boolean =>
  host.length > 0 && !host.includes("/");

export const claimMessage = (
  host: string,
  nonce: string,
  route: string,
): string => `tend-route-claim/3.${host}.${nonce}.${route}`;

export const signClaim = async (
  crypto: Cryptography,
  key: KeyPair,
  host: string,
  nonce: string,
  route: string,
): Promise<RouteClaim> => {
  if (!isRouteNonce(nonce))
    throw new Error("A route claim needs a nonce of the relay's shape.");
  const signature = await crypto.sign(
    key.secret,
    new TextEncoder().encode(claimMessage(host, nonce, route)),
  );
  return {
    t: "claim",
    publicKey: base64UrlOf(key.public),
    signature: base64UrlOf(signature),
  };
};

export const verifyClaim = async (
  crypto: Verifying,
  host: string,
  route: string,
  nonce: string,
  claim: RouteClaim,
): Promise<boolean> => {
  const publicKey = bytesOf(claim.publicKey, SIGN_PUBLIC_BYTES);
  const signature = bytesOf(claim.signature, SIGNATURE_BYTES);
  if (
    !isClaimHost(host) ||
    !isRouteNonce(nonce) ||
    publicKey === null ||
    signature === null
  )
    return false;
  if ((await routeIdOf(crypto, publicKey)) !== route) return false;
  return crypto.verify(
    publicKey,
    new TextEncoder().encode(claimMessage(host, nonce, route)),
    signature,
  );
};

export const encodeRouteControl = (control: RouteControl): string =>
  JSON.stringify(control);

const boundedRecordOf = (text: string): Record<string, unknown> | null => {
  if (text.length > ROUTE_CONTROL_FRAME_BOUND) return null;
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
};

const controlOf = (control: Record<string, unknown>): RouteControl | null => {
  switch (control.t) {
    case "challenge":
      return hasExactKeys(control, ["t", "nonce"]) &&
        isRouteNonce(control.nonce)
        ? { t: "challenge", nonce: control.nonce }
        : null;
    case "claim":
      return hasExactKeys(control, ["t", "publicKey", "signature"]) &&
        isBase64UrlOf(control.publicKey, SIGN_PUBLIC_BYTES) &&
        isBase64UrlOf(control.signature, SIGNATURE_BYTES)
        ? {
            t: "claim",
            publicKey: control.publicKey,
            signature: control.signature,
          }
        : null;
    case "hello":
      return hasExactKeys(control, ["t", "origin", "base"]) &&
        isBoundedString(control.origin) &&
        isBoundedString(control.base)
        ? { t: "hello", origin: control.origin, base: control.base }
        : null;
    case "ping":
    case "pong":
      return hasExactKeys(control, ["t", "nonce"]) &&
        isSafeInteger(control.nonce)
        ? { t: control.t, nonce: control.nonce }
        : null;
    case "pipe-open":
    case "pipe-admitted":
      return hasExactKeys(control, ["t", "id"]) && isPipeId(control.id)
        ? { t: control.t, id: control.id }
        : null;
    case "pipe-close":
      return hasExactKeys(control, ["t", "id", "code", "reason"]) &&
        isPipeId(control.id) &&
        isCloseCode(control.code) &&
        isBoundedString(control.reason)
        ? {
            t: "pipe-close",
            id: control.id,
            code: control.code,
            reason: control.reason,
          }
        : null;
    case "pipe-ack":
      return hasExactKeys(control, ["t", "id", "bytes"]) &&
        isPipeId(control.id) &&
        isAckBytes(control.bytes)
        ? { t: "pipe-ack", id: control.id, bytes: control.bytes }
        : null;
    case "refused":
      return hasExactKeys(control, ["t", "reason"]) &&
        isBoundedString(control.reason)
        ? { t: "refused", reason: control.reason }
        : null;
    default:
      return null;
  }
};

export const parseRouteControl = (text: string): RouteControl | null => {
  const record = boundedRecordOf(text);
  return record === null ? null : controlOf(record);
};

export const encodePipeAck = (bytes: number): string =>
  JSON.stringify({ t: "ack", bytes });

export const parsePipeAck = (text: string): number | null => {
  const value = boundedRecordOf(text);
  if (
    value === null ||
    !hasExactKeys(value, ["t", "bytes"]) ||
    value.t !== "ack" ||
    !isAckBytes(value.bytes)
  )
    return null;
  return value.bytes;
};

export const ackBatcher = (
  acknowledge: (bytes: number) => void,
): ((bytes: number) => void) => {
  let unacknowledged = 0;
  return (bytes) => {
    unacknowledged += bytes;
    if (unacknowledged < ROUTE_PIPE_ACK_BYTES) return;
    acknowledge(unacknowledged);
    unacknowledged = 0;
  };
};

export const encodeChunk = (
  id: number,
  data: Uint8Array,
): Uint8Array<ArrayBuffer> => {
  const frame = new Uint8Array(ROUTE_CHUNK_HEADER_BYTES + data.length);
  new DataView(frame.buffer).setUint32(0, id);
  frame.set(data, ROUTE_CHUNK_HEADER_BYTES);
  return frame;
};

export const decodeChunk = (
  frame: Uint8Array,
): { readonly id: number; readonly data: Uint8Array } | null => {
  if (frame.length < ROUTE_CHUNK_HEADER_BYTES) return null;
  return {
    id: new DataView(
      frame.buffer,
      frame.byteOffset,
      ROUTE_CHUNK_HEADER_BYTES,
    ).getUint32(0),
    data: frame.subarray(ROUTE_CHUNK_HEADER_BYTES),
  };
};
