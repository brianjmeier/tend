import {
  decodeWith,
  isRecord,
  json,
  list,
  SettingId,
  struct,
  TendyId,
  text,
  whole,
  type Json,
  type MachineEntry,
  type InputOf,
  type PageId,
  type PageRead,
  type ProcedureName,
  type Unreached,
} from "../../../../packages/protocol/src/index";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import type { Clock, Files } from "../../../../packages/world/src/index";
import type { Asks } from "../asks/index";
import { drawsKey, pagesInPart } from "../draws/index";
import type { CopiedStand } from "../machines/live";
import { answered } from "../serve/answers";
import type { Read } from "../serve/index";
import { DRAFT_FILE, readDraft } from "../turns/draft";
import { transcript, WHOLES_BYTES, type Transcript } from "../turns/transcript";
import { KEPT_AUTOMATIONS } from "../settings/kept-automations";
import { KEPT_TOOLKITS } from "../settings/kept-toolkits";
import { HOME_PART, type SecretGiven } from "../settings/index";
import { parsePartKey, type PartKey, type Writer } from "../state/index";
import { above, actsHome, sameStamp, type Stamp } from "./home-rule";
import type { Tendies } from "./index";

export const crossesHome = (
  tendy: TendyId,
  key: string,
  value: Json | null,
): boolean => {
  if (key === HOME_PART || key === KEPT_TOOLKITS || key === KEPT_AUTOMATIONS)
    return true;
  if (key.startsWith("asks/"))
    return isRecord(value) && isRecord(value.ask) && value.ask.from === tendy;
  return (
    key.split("/").includes(tendy) &&
    !key.startsWith("roster/") &&
    !key.startsWith("models/tendies/") &&
    !key.startsWith("moved/")
  );
};

export type SentPart = { readonly key: string; readonly value: Json };

export type SentFile = { readonly path: string; readonly bytes: string };

export type Sent = {
  readonly record: Json;
  readonly from: string;
  readonly at: Stamp;
  readonly parts: readonly SentPart[];
  readonly files: readonly SentFile[];
  readonly secrets: readonly SecretGiven[];
};

export const stampCodec = struct<Stamp>({
  epoch: whole,
  by: text,
  generation: whole,
});

export const sentCodec = struct<Sent>({
  record: json,
  from: text,
  at: stampCodec,
  parts: list(struct<SentPart>({ key: text, value: json })),
  files: list(struct<SentFile>({ path: text, bytes: text })),
  secrets: list(struct<SecretGiven>({ id: SettingId, label: text })),
});

export type Copy = { readonly revision: string; readonly home: Sent };

const copyCodec = struct<Copy>({ revision: text, home: sentCodec });

export const asideFolderOf = (at: Stamp): string =>
  `home-aside/${at.epoch}-${Bun.hash(at.by).toString(36)}`;

const walkedIn = async <T>(
  files: Pick<Files, "kind" | "list">,
  folder: string,
  at: string,
  each: (path: string, at: string) => Promise<T>,
): Promise<readonly T[]> => {
  const kind = await files.kind(at);
  if (kind.kind === "file")
    return [await each(at.slice(folder.length + 1), at)];
  if (kind.kind !== "folder") return [];
  return (
    await Promise.all(
      (await files.list(at)).map((path) => walkedIn(files, folder, path, each)),
    )
  ).flat();
};

export const climbs = (path: string): boolean =>
  path.includes("\\") ||
  path
    .split("/")
    .some((segment) => segment === "" || segment === "." || segment === "..");

const cleared = async (
  files: Pick<Files, "kind" | "list" | "remove">,
  at: string,
): Promise<void> => {
  const kind = await files.kind(at);
  if (kind.kind === "folder")
    for (const path of await files.list(at)) await cleared(files, path);
  if (kind.kind !== "missing") await files.remove(at);
};

export const unpacked = async (
  files: Pick<
    Files,
    "kind" | "list" | "remove" | "createDirAll" | "writePrivate"
  >,
  folder: string,
  sent: readonly SentFile[],
): Promise<void> => {
  await cleared(files, folder);
  await files.createDirAll(folder);
  for (const file of sent) {
    const at = `${folder}/${file.path}`;
    await files.createDirAll(at.slice(0, at.lastIndexOf("/")));
    await files.writePrivate(
      at,
      new Uint8Array(Buffer.from(file.bytes, "base64")),
    );
  }
};

const homeIn = (copy: Copy): TendyId | null => {
  const named = decodeWith(
    TendyId,
    isRecord(copy.home.record) ? copy.home.record.id : null,
  );
  return named.kind === "decoded" ? named.value : null;
};

const unsoundWhy = (copy: Copy): string | null => {
  if (homeIn(copy) === null) return "the copy of Home names no Home";
  const climbing = copy.home.files.find((file) => climbs(file.path));
  return climbing === undefined
    ? null
    : `the conversation sent with Home names ${climbing.path}, which is not a path inside its folder`;
};

type CopyRead = {
  readonly home: TendyId;
  readonly revision: string;
  readonly transcript: Pick<Transcript, "page" | "whole">;
  readonly pages: ReadonlyMap<PageId, PageRead>;
  draft(): Promise<string>;
};

type CopiedName =
  | "tendies.transcript"
  | "tendies.above"
  | "tendies.whole"
  | "tendies.draft"
  | "boards.page";

const COPIED: {
  readonly [N in CopiedName]: (
    input: InputOf<N>,
    copy: CopyRead,
  ) => Promise<Read<unknown>>;
} = {
  "tendies.transcript": async (input, copy) =>
    answered(await copy.transcript.page(input.at)),
  "tendies.above": async () => answered({ kind: "none" }),
  "tendies.draft": async (_input, copy) => answered(await copy.draft()),
  "tendies.whole": async (input, copy) => {
    const read = await copy.transcript.whole(input.row, input.part, input.from);
    return read.kind === "read"
      ? answered(read.segment)
      : { kind: "refused", error: "invalid", why: read.why };
  },
  "boards.page": async (input, copy) => {
    const held = copy.pages.get(input.page);
    return held === undefined
      ? {
          kind: "refused",
          error: "unknown",
          why: `the copy of Home kept here shows no page "${input.page}"`,
        }
      : answered(held);
  },
};

const copiedOf = (
  name: ProcedureName,
):
  | ((
      input: { readonly tendy: TendyId },
      copy: CopyRead,
    ) => Promise<Read<unknown>>)
  | null =>
  Object.hasOwn(COPIED, name)
    ? (COPIED[name as CopiedName] as (
        input: { readonly tendy: TendyId },
        copy: CopyRead,
      ) => Promise<Read<unknown>>)
    : null;

export type HomeCopyOptions = {
  readonly machine: string;
  readonly roster: Pick<Tendies, "homeMoving" | "homeHeld" | "homes" | "root">;
  readonly entries: () => readonly RosterEntry[];
  readonly writer: Writer;
  readonly asks: () => Pick<Asks, "keysOf"> | null;
  readonly files: Files;
  readonly clock: Clock;
  readonly conversations: string;
  readonly state: string;
  readonly secrets: () => readonly SecretGiven[];
};

export type HomeCopy = {
  keysOf(tendy: TendyId): readonly PartKey[];
  payloadOf(at: Stamp): Promise<Sent | null>;
  keep(input: Json): Promise<string>;
  read(): Promise<Copy | null>;
  reads(name: ProcedureName, input: unknown): Promise<Read<unknown> | null>;
  stand(tendy: TendyId): Promise<CopiedStand | null>;
  unreached(others: readonly MachineEntry[]): Unreached | null;
  setAside(tendy: TendyId, by: Stamp): Promise<void>;
  send(
    peers: readonly string[],
    ask: (peer: string, input: Json) => Promise<Json | null>,
  ): Promise<void>;
};

type Held = {
  readonly tendy: TendyId;
  readonly at: Stamp;
  readonly keys: readonly string[];
  readonly record: Json;
};

export const homeCopy = (options: HomeCopyOptions): HomeCopy => {
  const { machine, roster, writer, files, conversations } = options;

  const keysOf = (tendy: TendyId): readonly PartKey[] => {
    const doc = writer.doc();
    const own = doc
      .keys()
      .filter(
        (key) => key !== HOME_PART && crossesHome(tendy, key, doc.part(key)),
      );
    const home = doc.part(HOME_PART) === null ? [] : [HOME_PART];
    return [
      ...new Set([...own, ...home, ...(options.asks()?.keysOf(tendy) ?? [])]),
    ];
  };

  const conversationOf = (tendy: TendyId): string =>
    `${conversations}/${tendy}`;

  const partsOf = (keys: readonly string[]): readonly SentPart[] => {
    const doc = writer.doc();
    return keys.flatMap((key) => {
      const parsed = parsePartKey(key);
      const value = typeof parsed === "string" ? doc.part(parsed) : null;
      return value === null ? [] : [{ key, value }];
    });
  };

  const heldNow = (): Held | null => {
    const moving = roster.homeMoving();
    if (moving !== null) return moving;
    const held = roster.homeHeld();
    return held === null ? null : { ...held, keys: keysOf(held.tendy) };
  };

  const payloadOf = async (at: Stamp): Promise<Sent | null> => {
    const held = heldNow();
    if (held === null || !sameStamp(held.at, at)) return null;
    const folder = conversationOf(held.tendy);
    const sent = await walkedIn(
      files,
      folder,
      folder,
      async (path, at): Promise<SentFile> => ({
        path,
        bytes: Buffer.from(await files.read(at)).toString("base64"),
      }),
    );
    return {
      record: held.record,
      from: machine,
      at,
      parts: partsOf(held.keys),
      files: sent,
      secrets: options.secrets(),
    };
  };

  const kept = `${options.state}/home-copy.json`;

  type Known = {
    readonly revision: string;
    readonly at: Stamp;
    readonly home: TendyId;
  };

  let known: Known | null = null;

  const read = async (): Promise<Copy | null> => {
    if ((await files.kind(kept)).kind !== "file") return null;
    const decoded = decodeWith(
      copyCodec,
      JSON.parse(new TextDecoder().decode(await files.read(kept))) as Json,
    );
    const copy =
      decoded.kind === "decoded" && unsoundWhy(decoded.value) === null
        ? decoded.value
        : null;
    const home = copy === null ? null : homeIn(copy);
    known =
      copy === null || home === null
        ? null
        : { revision: copy.revision, at: copy.home.at, home };
    return copy;
  };

  const keep = async (input: Json): Promise<string> => {
    const decoded = decodeWith(copyCodec, input);
    if (decoded.kind === "refused")
      throw new Error(`the copy of Home does not read: ${decoded.why}`);
    const copy = decoded.value;
    const unsound = unsoundWhy(copy);
    const home = homeIn(copy);
    if (unsound !== null || home === null)
      throw new Error(unsound ?? "the copy of Home names no Home");
    if (known === null) await read();
    const was = known;
    if (
      was !== null &&
      (was.revision === copy.revision || above(was.at, copy.home.at))
    )
      return was.revision;
    await files.writeDurable(
      kept,
      new TextEncoder().encode(JSON.stringify(copy)),
    );
    await files.flushFolder(options.state);
    known = { revision: copy.revision, at: copy.home.at, home };
    return copy.revision;
  };

  const acked = new Map<string, string>();

  const send = async (
    peers: readonly string[],
    ask: (peer: string, input: Json) => Promise<Json | null>,
  ): Promise<void> => {
    const held = roster.homeHeld();
    const here = held === null ? undefined : roster.homes()[held.tendy];
    if (held === null || here === undefined || !actsHome(here)) return;
    const folder = conversationOf(held.tendy);
    const stamps = await walkedIn(files, folder, folder, async (path, at) => [
      path,
      await files.stamp(at),
    ]);
    const revision = Bun.hash(
      JSON.stringify([held.record, partsOf(keysOf(held.tendy)), stamps]),
    ).toString(36);
    const due = peers.filter((peer) => acked.get(peer) !== revision);
    const home = due.length === 0 ? null : await payloadOf(held.at);
    if (home === null) return;
    const copy: Copy = { revision, home };
    for (const peer of due)
      if ((await ask(peer, copy as unknown as Json)) === revision)
        acked.set(peer, revision);
  };

  const setAside = async (tendy: TendyId, by: Stamp): Promise<void> => {
    const aside = `${options.state}/${asideFolderOf(by)}`;
    const folder = conversationOf(tendy);
    const parts = `${aside}/parts.json`;
    const now = partsOf(keysOf(tendy));
    const was =
      (await files.kind(parts)).kind === "file"
        ? (JSON.parse(
            new TextDecoder().decode(await files.read(parts)),
          ) as readonly SentPart[])
        : [];
    await files.createDirAll(aside);
    await files.writeDurable(
      parts,
      new TextEncoder().encode(
        JSON.stringify([
          ...was.filter((one) => !now.some((part) => part.key === one.key)),
          ...now,
        ]),
      ),
    );
    await walkedIn(files, folder, folder, async (path, at) => {
      const to = `${aside}/conversation/${path}`;
      await files.createDirAll(to.slice(0, to.lastIndexOf("/")));
      await files.writeDurable(to, await files.read(at));
    });
  };

  const unpackedUnder = `${options.state}/home-copy`;

  let opened: {
    readonly revision: string;
    readonly read: Promise<CopyRead | null>;
  } | null = null;

  const openedOf = async (
    revision: string,
    home: TendyId,
  ): Promise<CopyRead | null> => {
    const copy = await read();
    if (copy === null || copy.revision !== revision) return null;
    const folder = `${unpackedUnder}/${Bun.hash(revision).toString(36)}`;
    await unpacked(files, folder, copy.home.files);
    if ((await files.kind(unpackedUnder)).kind === "folder")
      for (const other of await files.list(unpackedUnder))
        if (other !== folder) await cleared(files, other);
    const board = copy.home.parts.find((part) => part.key === drawsKey(home));
    return {
      home,
      revision,
      transcript: transcript(
        files,
        options.clock,
        `${folder}/rows.ndjson`,
        WHOLES_BYTES,
      ),
      pages: board === undefined ? new Map() : pagesInPart(board.value),
      draft: () => readDraft(files, `${folder}/${DRAFT_FILE}`),
    };
  };

  const reader = async (): Promise<CopyRead | null> => {
    if (known === null) return null;
    if (opened === null || opened.revision !== known.revision) {
      const opening = {
        revision: known.revision,
        read: openedOf(known.revision, known.home),
      };
      opened = opening;
      opening.read.catch(() => {
        if (opened === opening) opened = null;
      });
    }
    return opened.read;
  };

  const reads = async (
    name: ProcedureName,
    input: unknown,
  ): Promise<Read<unknown> | null> => {
    const answering = copiedOf(name);
    if (answering === null || !isRecord(input) || input.tendy !== known?.home)
      return null;
    const copy = await reader();
    return copy === null
      ? null
      : answering(input as { readonly tendy: TendyId }, copy);
  };

  const stand = async (tendy: TendyId): Promise<CopiedStand | null> => {
    const copy = tendy === known?.home ? await reader() : null;
    return copy === null
      ? null
      : {
          epoch: `copy-${copy.revision}`,
          page: await copy.transcript.page(null),
        };
  };

  const unreached = (others: readonly MachineEntry[]): Unreached | null => {
    const listed = options.entries();
    const home = roster.root();
    const on = listed.find((one) => one.id === home)?.machine ?? machine;
    const entry = others.find((one) => one.machine === on);
    if (entry?.kind !== "notConnected" || entry.reach.kind === "trying")
      return null;
    const gardens = listed
      .filter((one) => one.parent === home)
      .map((one) => ({
        id: one.id,
        name: one.name,
        role: one.role,
        stands:
          one.machine === machine ? ("here" as const) : ("faint" as const),
      }));
    return { on, gardens, movable: known !== null };
  };

  return {
    keysOf,
    payloadOf,
    keep,
    read,
    reads,
    stand,
    unreached,
    send,
    setAside,
  };
};
