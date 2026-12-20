import type {
  Arrived,
  Files,
  Serve,
  Served,
} from "../../../packages/world/src/index";
import { realLoopback } from "../../../packages/world/src/real-socket";
import { MANIFEST_NAME } from "./index";

const SERVED_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;

const PARTIAL = ".partial";

const LOOPBACK = new Set(["127.0.0.1", "::1"]);

const notFound: Served = {
  kind: "whole",
  status: 404,
  headers: [["content-type", "text/plain"]],
  body: new TextEncoder().encode("Not found"),
};

const servedName = (path: string): string | null => {
  try {
    const name = decodeURIComponent(path.split("?")[0]!.slice(1));
    return SERVED_NAME.test(name) &&
      !name.endsWith(PARTIAL) &&
      !name.startsWith(".")
      ? name
      : null;
  } catch {
    return null;
  }
};

export const updatesServed =
  (files: Files, folder: string): Serve =>
  async (arrived: Arrived) => {
    const name = servedName(arrived.path);
    if (
      name === null ||
      (arrived.method !== "GET" && arrived.method !== "HEAD")
    )
      return notFound;
    const path = `${folder}/${name}`;
    const { kind } = await files.kind(path);
    if (name === MANIFEST_NAME && kind === "missing")
      return {
        kind: "whole",
        status: 204,
        headers: [],
        body: new Uint8Array(),
      };
    if (kind !== "file") return notFound;
    const body = await files.read(path);
    return {
      kind: "whole",
      status: 200,
      headers: [
        [
          "content-type",
          name.endsWith(".json")
            ? "application/json"
            : "application/octet-stream",
        ],
      ],
      body: arrived.method === "HEAD" ? new Uint8Array() : body,
    };
  };

export type Bound =
  | { readonly kind: "bound"; readonly port: number; close(): Promise<void> }
  | { readonly kind: "refused"; readonly why: string };

export const listenLoopback = (
  hostname: string,
  port: number,
  serve: Serve,
): Bound => {
  if (!LOOPBACK.has(hostname))
    return {
      kind: "refused",
      why: `The local update channel serves loopback only, not ${hostname}`,
    };
  return { kind: "bound", ...realLoopback(hostname, port, serve) };
};
