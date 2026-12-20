import {
  decodeWith,
  list,
  refined,
  struct,
  text,
} from "../../../../packages/protocol/src/index";
import type { Pipe } from "../../../../packages/pipe/src/index";
import { sshPipe } from "../../../../packages/pipe/src/ssh";
import type { World } from "../../../../packages/world/src/index";
import type { FarCommand } from "./start";

export type FarFile = FarCommand & { readonly socket: string };

export const FAR_FLAG = "--far";

const word = refined(text, (value) =>
  value === "" ? "must not be empty" : null,
);

const command = refined(list(word), (value) =>
  value.length === 0 ? "must name a program" : null,
);

const farFileCodec = struct<FarFile>({
  helper: command,
  daemon: command,
  log: word,
  socket: word,
});

const SHAPE = `the ${FAR_FLAG} file is JSON naming how a linked machine runs Tend, as { "helper": ["<folder>/tend-daemon", "helper"], "daemon": ["<folder>/tend-daemon", "--under", "<folder>", ...], "log": "<file>", "socket": "<folder>/link.sock" }`;

export type ReadFar =
  | { readonly kind: "read"; readonly far: FarFile }
  | { readonly kind: "refused"; readonly why: string };

const parsed = (bytes: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
};

export const readFarFile = (bytes: Uint8Array): ReadFar => {
  const read = decodeWith(farFileCodec, parsed(bytes));
  return read.kind === "decoded"
    ? { kind: "read", far: read.value }
    : { kind: "refused", why: `${SHAPE}: ${read.why}` };
};

export const reachOver =
  (
    world: Pick<World, "processes" | "clock" | "env">,
    ssh: string,
    far: FarFile,
  ): ((alias: string) => Pipe) =>
  (alias) =>
    sshPipe(world, {
      ssh,
      host: () => alias,
      remote: [...far.helper, "lane", "--socket", far.socket],
    });

export const shellOver =
  (
    world: Pick<World, "processes" | "clock" | "env">,
    ssh: string,
  ): ((alias: string) => Pipe) =>
  (alias) =>
    sshPipe(world, { ssh, host: () => alias, remote: [] });
