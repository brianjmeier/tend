import { answered, type Script } from "../../../packages/client/src/fake";
import type {
  Appended,
  Begun,
  Completed,
  Discarded,
  FileFacts,
  KeptFile,
} from "../../../packages/protocol/src/index";

type Held = {
  readonly facts: FileFacts;
  readonly bytes: number[];
  done: boolean;
};

const refused = (kind: "gone" | "invalid", why: string) =>
  ({ kind: "refused", refusal: { kind: { kind }, why } }) as const;

/** A machine that keeps uploads as Tend's does: by their id, each call safe to repeat. */
export type UploadsKeeper = {
  readonly script: Script;
  /** File names the machine refuses, for want of room. */
  readonly refuse: Set<string>;
  readonly held: () => readonly string[];
  readonly bytesOf: (upload: string) => Uint8Array;
  readonly fileOf: (file: string) => {
    readonly name: string;
    readonly mimeType: string;
    readonly text: string;
  };
  readonly holds: (file: string) => boolean;
  /** How many bytes were ever added, over every upload. */
  readonly taken: () => number;
  readonly forget: () => void;
  readonly discarded: string[];
};

export const NO_ROOM_ON_MACHINE =
  "This machine is too low on free storage to accept another attachment.";

export const uploadsKeeper = (): UploadsKeeper => {
  const uploads = new Map<string, Held>();
  const refuse = new Set<string>();
  const discarded: string[] = [];
  let taken = 0;

  const fileIdOf = (upload: string, { facts }: Held): string => {
    const dot = facts.name.lastIndexOf(".");
    return `${upload}${dot > 0 ? facts.name.slice(dot).toLowerCase() : ".bin"}`;
  };

  const begin = ({
    upload,
    name,
    mimeType,
    sizeBytes,
  }: FileFacts & { readonly upload: string }): Begun => {
    if (refuse.has(name)) return refused("invalid", NO_ROOM_ON_MACHINE);
    const known = uploads.get(upload);
    if (known !== undefined)
      return { kind: "begun", received: known.bytes.length };
    uploads.set(upload, {
      facts: { name, mimeType, sizeBytes },
      bytes: [],
      done: false,
    });
    return { kind: "begun", received: 0 };
  };

  const append = (input: {
    readonly upload: string;
    readonly offset: number;
    readonly data: string;
  }): Appended => {
    const into = uploads.get(input.upload);
    if (into === undefined) return refused("gone", "No such upload.");
    if (!into.done && input.offset === into.bytes.length) {
      const bytes = Buffer.from(input.data, "base64");
      for (const byte of bytes) into.bytes.push(byte);
      taken += bytes.length;
    }
    return { kind: "appended", received: into.bytes.length };
  };

  const complete = (input: { readonly upload: string }): Completed => {
    const held = uploads.get(input.upload);
    if (held === undefined) return refused("gone", "No such upload.");
    if (held.bytes.length !== held.facts.sizeBytes)
      return refused("invalid", "The bytes do not match.");
    held.done = true;
    const file: KeptFile = {
      id: fileIdOf(input.upload, held) as KeptFile["id"],
      ...held.facts,
    };
    return { kind: "kept", file };
  };

  const drop = (upload: string): Discarded => {
    const held = uploads.get(upload);
    if (held !== undefined) discarded.push(held.facts.name);
    uploads.delete(upload);
    return { kind: "discarded" };
  };

  const heldAs = (file: string): string =>
    [...uploads].find(
      ([upload, held]) => fileIdOf(upload, held) === file,
    )?.[0] ?? file;

  return {
    refuse,
    discarded,
    holds: (file) => uploads.has(heldAs(file)),
    taken: () => taken,
    forget: () => uploads.clear(),
    held: () => [...uploads.keys()],
    bytesOf: (upload) => Uint8Array.from(uploads.get(upload)!.bytes),
    fileOf: (file) => {
      const held = uploads.get(heldAs(file))!;
      return {
        name: held.facts.name,
        mimeType: held.facts.mimeType,
        text: Buffer.from(held.bytes).toString(),
      };
    },
    script: {
      "files.begin": (input) => answered(begin(input)),
      "files.append": (input) => answered(append(input)),
      "files.complete": (input) => answered(complete(input)),
      "files.stop": (input) => answered(drop(input.upload)),
      "files.discard": (input) => answered(drop(heldAs(input.file))),
      "shares.begin": (input) => answered(begin(input)),
      "shares.append": (input) => answered(append(input)),
      "shares.complete": (input) => answered(complete(input)),
      "shares.stop": (input) => answered(drop(input.upload)),
    },
  };
};
