import { lookedUp } from "../turns/look-up";
import {
  decodeWith,
  filledSince,
  keptPlace,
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
  PAGE_PIECE_BYTES,
  type ProcedureName,
  type Unreached,
} from "../../../../packages/protocol/src/index";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import type { Clock, Files } from "../../../../packages/world/src/index";
import type { Asks } from "../asks/index";
import { drawsKey, pagesInPart } from "../draws/index";
import type { CopiedStand } from "../machines/live";
import { serially } from "../scope/serial";
import { answered } from "../serve/answers";
import type { Read } from "../serve/index";
import { DRAFT_FILE, readDraft } from "../turns/draft";
import { HELD_FILE } from "../turns/held";
import { transcript, WHOLES_BYTES, type Transcript } from "../turns/transcript";
import { heldToSend } from "../turns/unscreened";
import { KEPT_AUTOMATIONS } from "../settings/kept-automations";
import { KEPT_TOOLKITS } from "../settings/kept-toolkits";
import { HOME_PART, type SecretGiven } from "../settings/index";
import { parsePartKey, type PartKey, type Writer } from "../state/index";
import { above, actsHome, sameStamp, type Stamp } from "./home-rule";
import type { HomeHeld, HomeGarden, Tendies } from "./index";

export const crossesHome = (
  tendy: TendyId,
  key: string,
  value: Json | null,
  withHome?: (id: string) => boolean,
): boolean => {
  if (key === HOME_PART || key === KEPT_TOOLKITS || key === KEPT_AUTOMATIONS)
    return true;
  const owns = (id: string) => id === tendy || withHome?.(id) === true;
  if (key.startsWith("asks/"))
    return (
      isRecord(value) &&
      value.stays !== true &&
      isRecord(value.ask) &&
      typeof value.ask.from === "string" &&
      owns(value.ask.from)
    );
  return (
    !key.startsWith("roster/") &&
    !key.startsWith("models/tendies/") &&
    !key.startsWith("moved/") &&
    // Message receipts describe the person at this machine, even when
    // the recipient is a garden on the other side of the link.
    !key.startsWith("written-messages/") &&
    key.split("/").some(owns)
  );
};

export type SentPart = { readonly key: string; readonly value: Json };

export type SentFile = { readonly path: string; readonly bytes: string };

export type SentGarden = HomeGarden & { readonly files: readonly SentFile[] };

export type Sent = {
  readonly gardens: readonly SentGarden[];
  readonly record: Json;
  readonly from: string;
  readonly at: Stamp;
  readonly parts: readonly SentPart[];
  readonly files: readonly SentFile[];
  readonly pages: readonly SentFile[];
  readonly secrets: readonly SecretGiven[];
};

export const stampCodec = struct<Stamp>({
  epoch: whole,
  by: text,
  generation: whole,
});

const sentFiles = list(struct<SentFile>({ path: text, bytes: text }));
export const sentCodec = filledSince(
  { gardens: [], pages: [] },
  struct<Sent>({
    gardens: list(
      struct<SentGarden>({
        id: TendyId,
        record: json,
        kept: keptPlace,
        files: sentFiles,
      }),
    ),
    record: json,
    from: text,
    at: stampCodec,
    parts: list(struct<SentPart>({ key: text, value: json })),
    files: sentFiles,
    pages: sentFiles,
    secrets: list(struct<SecretGiven>({ id: SettingId, label: text })),
  }),
);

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

export const KEPT_PAGE = /^[0-9a-f]{64}\.html$/;

export const PAGE_FILES_LACKING = "page files lacking";

const hashOfPage = (path: string): string => path.slice(0, -".html".length);

export const pageHolds = (page: SentFile): boolean =>
  KEPT_PAGE.test(page.path) &&
  new Bun.CryptoHasher("sha256")
    .update(Buffer.from(page.bytes, "base64"))
    .digest("hex") === hashOfPage(page.path);

export const sentOnWire = (sent: Sent): Json => {
  const { pages, ...rest } = sent;
  return (pages.length === 0 ? rest : sent) as unknown as Json;
};

const keptPagesOf = (parts: readonly SentPart[]): readonly string[] => [
  ...new Set(
    parts.flatMap((part) =>
      part.key.startsWith("draws/")
        ? [...pagesInPart(part.value).values()].flatMap((read) =>
            read.body.kind === "file" ? [read.body.hash] : [],
          )
        : [],
    ),
  ),
];

export const climbs = (path: string): boolean =>
  path.includes("\0") ||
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
  const home = homeIn(copy);
  if (home === null) return "the copy of Home names no Home";
  const ids = new Set([home]);
  for (const garden of copy.home.gardens) {
    if (
      ids.has(garden.id) ||
      !isRecord(garden.record) ||
      garden.record.id !== garden.id ||
      garden.kept.kind === "none"
    )
      return "the copy names an invalid Settings garden";
    ids.add(garden.id);
  }
  if (copy.home.pages.some((page) => !pageHolds(page)))
    return "the copy names a page file that is not one Tend keeps, or whose bytes are not its hash";
  const climbing = [
    ...copy.home.files,
    ...copy.home.gardens.flatMap((garden) => garden.files),
  ].find((file) => climbs(file.path));
  return climbing === undefined
    ? null
    : `the conversation sent with Home names ${climbing.path}, which is not a path inside its folder`;
};

type CopyRead = {
  readonly home: TendyId;
  readonly revision: string;
  readonly transcript: Pick<Transcript, "page" | "saying" | "near" | "whole">;
  readonly pages: ReadonlyMap<PageId, PageRead>;
  readonly pageFiles: ReadonlyMap<string, string>;
  draft(): Promise<string>;
};

type CopiedName =
  | "tendies.transcript"
  | "tendies.above"
  | "tendies.find"
  | "tendies.whole"
  | "tendies.draft"
  | "boards.page"
  | "boards.pageFile";

const COPIED: {
  readonly [N in CopiedName]: (
    input: InputOf<N>,
    copy: CopyRead,
  ) => Promise<Read<unknown>>;
} = {
  "tendies.transcript": async (input, copy) =>
    answered(await copy.transcript.page(input.at)),
  "tendies.above": async () => answered({ kind: "none" }),
  "tendies.find": async (input, copy) =>
    answered(
      await lookedUp(input.words, [
        { tendy: input.tendy, pages: copy.transcript, point: null },
      ]),
    ),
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
  "boards.pageFile": async (input, copy) => {
    const body = copy.pages.get(input.page)?.body;
    const kept =
      body?.kind === "file" && body.hash === input.hash
        ? copy.pageFiles.get(input.hash)
        : undefined;
    if (kept === undefined)
      return {
        kind: "refused",
        error: "unknown",
        why: `the copy of Home kept here keeps no file for page "${input.page}"`,
      };
    const bytes = Buffer.from(kept, "base64");
    return answered({
      data: bytes
        .subarray(input.at, input.at + PAGE_PIECE_BYTES)
        .toString("base64"),
      total: bytes.length,
    });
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
  readonly pages: string;
  readonly state: string;
  readonly secrets: () => readonly SecretGiven[];
  readonly drain: (tendy: TendyId) => Promise<void>;
};

export type HomeCopy = {
  keysOf(tendy: TendyId): readonly PartKey[];
  payloadOf(at: Stamp): Promise<Sent | null>;
  keep(input: Json, sender: string): Promise<string>;
  read(): Promise<Copy | null>;
  reads(name: ProcedureName, input: unknown): Promise<Read<unknown> | null>;
  stand(tendy: TendyId): Promise<CopiedStand | null>;
  unreached(others: readonly MachineEntry[]): Unreached | null;
  setAside(
    tendy: TendyId,
    by: Stamp,
    gardens: readonly TendyId[],
  ): Promise<void>;
  send(
    peers: readonly string[],
    ask: (peer: string, input: Json) => Promise<Json | null>,
  ): Promise<void>;
};

type Held = HomeHeld & { readonly keys: readonly string[] };

export const homeCopy = (options: HomeCopyOptions): HomeCopy => {
  const { machine, roster, writer, files, conversations } = options;

  const membersOf = (tendy: TendyId) => {
    const held = roster.homeHeld();
    return held?.tendy === tendy
      ? [tendy, ...held.gardens.map((one) => one.id)]
      : [tendy];
  };

  const keysOf = (tendy: TendyId): readonly PartKey[] => {
    const doc = writer.doc();
    const members = membersOf(tendy);
    const own = doc
      .keys()
      .filter((key) =>
        members.some((id) => crossesHome(id, key, doc.part(key))),
      );
    return [
      ...new Set([
        ...own,
        ...members.flatMap((id) => options.asks()?.keysOf(id) ?? []),
      ]),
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

  const filesOf = async (id: TendyId): Promise<readonly SentFile[]> => {
    await options.drain(id);
    const folder = conversationOf(id);
    return walkedIn(files, folder, folder, async (path, at) => {
      const read = await files.read(at);
      const bytes = path === HELD_FILE ? heldToSend(read) : read;
      return { path, bytes: Buffer.from(bytes).toString("base64") };
    });
  };

  const pageFilesOf = async (
    parts: readonly SentPart[],
  ): Promise<readonly SentFile[]> =>
    (
      await Promise.all(
        keptPagesOf(parts).map(async (hash) => {
          const at = `${options.pages}/${hash}.html`;
          return (await files.kind(at)).kind === "file"
            ? [
                {
                  path: `${hash}.html`,
                  bytes: Buffer.from(await files.read(at)).toString("base64"),
                },
              ]
            : [];
        }),
      )
    ).flat();

  const payloadOf = async (at: Stamp): Promise<Sent | null> => {
    const held = heldNow();
    if (held === null || !sameStamp(held.at, at)) return null;
    const gardens = await Promise.all(
      held.gardens.map(async (garden) => ({
        ...garden,
        files: await filesOf(garden.id),
      })),
    );
    const sent = await filesOf(held.tendy);
    const parts = partsOf(held.keys);
    const pages = await pageFilesOf(parts);
    const current = heldNow();
    if (current === null || !sameStamp(current.at, at)) return null;
    return {
      record: held.record,
      gardens,
      from: machine,
      at,
      parts,
      files: sent,
      pages,
      secrets: options.secrets(),
    };
  };

  const kept = `${options.state}/home-copy.json`;

  type Known = {
    readonly revision: string;
    readonly at: Stamp;
    readonly home: TendyId;
    readonly gardens: readonly TendyId[];
  };

  let known: Known | null = null;
  // Keeping a copy and reading one take turns, so what is known here is what stands on disk.
  const inTurn = serially();

  const readNow = async (): Promise<Copy | null> => {
    if ((await files.kind(kept)).kind !== "file") {
      known = null;
      return null;
    }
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
        : {
            revision: copy.revision,
            at: copy.home.at,
            home,
            gardens: copy.home.gardens.map((g) => g.id),
          };
    return copy;
  };
  const read = (): Promise<Copy | null> => inTurn(readNow);

  const keepNow = async (input: Json, sender: string): Promise<string> => {
    const decoded = decodeWith(copyCodec, input);
    if (decoded.kind === "refused")
      throw new Error(`the copy of Home does not read: ${decoded.why}`);
    const copy = decoded.value;
    if (sender !== copy.home.from)
      throw new Error("The copy of Home names a different sender.");
    const unsound = unsoundWhy(copy);
    const home = homeIn(copy);
    if (unsound !== null || home === null)
      throw new Error(unsound ?? "the copy of Home names no Home");
    if (known === null) await readNow();
    const was = known;
    if (
      was !== null &&
      (was.revision === copy.revision || above(was.at, copy.home.at))
    )
      return was.revision;
    const present = new Set(
      copy.home.pages.map((page) => hashOfPage(page.path)),
    );
    const lacking = keptPagesOf(copy.home.parts).filter(
      (hash) => !present.has(hash),
    );
    const carried =
      lacking.length === 0
        ? []
        : ((await readNow())?.home.pages ?? []).filter((page) =>
            lacking.includes(hashOfPage(page.path)),
          );
    const whole: Copy = {
      ...copy,
      home: { ...copy.home, pages: [...copy.home.pages, ...carried] },
    };
    await files.writeDurable(
      kept,
      new TextEncoder().encode(JSON.stringify(whole)),
    );
    await files.flushFolder(options.state);
    known = {
      revision: copy.revision,
      at: copy.home.at,
      home,
      gardens: copy.home.gardens.map((g) => g.id),
    };
    return carried.length < lacking.length ? PAGE_FILES_LACKING : copy.revision;
  };
  const keep = (input: Json, sender: string): Promise<string> =>
    inTurn(() => keepNow(input, sender));

  const acked = new Map<string, string>();
  const pagesHeldBy = new Map<string, ReadonlySet<string>>();

  const send = async (
    peers: readonly string[],
    ask: (peer: string, input: Json) => Promise<Json | null>,
  ): Promise<void> => {
    const held = roster.homeHeld();
    const here = held === null ? undefined : roster.homes()[held.tendy];
    if (held === null || here === undefined || !actsHome(here)) return;
    const stamps = await Promise.all(
      membersOf(held.tendy).map(async (id) => {
        const folder = conversationOf(id);
        return walkedIn(files, folder, folder, async (path, at) => [
          path,
          await files.stamp(at),
        ]);
      }),
    );
    const revision = Bun.hash(
      JSON.stringify([
        held.record,
        held.gardens,
        partsOf(keysOf(held.tendy)),
        stamps,
      ]),
    ).toString(36);
    const due = peers.filter((peer) => acked.get(peer) !== revision);
    const home = due.length === 0 ? null : await payloadOf(held.at);
    if (home === null) return;
    for (const peer of due) {
      const held = pagesHeldBy.get(peer) ?? new Set<string>();
      const pages = home.pages.filter(
        (page) => !held.has(hashOfPage(page.path)),
      );
      const answer = await ask(peer, {
        revision,
        home: sentOnWire({ ...home, pages }),
      });
      if (answer === revision) {
        acked.set(peer, revision);
        pagesHeldBy.set(
          peer,
          new Set(home.pages.map((page) => hashOfPage(page.path))),
        );
      } else pagesHeldBy.delete(peer);
    }
  };

  const setAside = async (
    tendy: TendyId,
    by: Stamp,
    gardens: readonly TendyId[],
  ): Promise<void> => {
    const aside = `${options.state}/${asideFolderOf(by)}`;
    const members = [tendy, ...gardens];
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
    for (const id of members) {
      await options.drain(id);
      const folder = conversationOf(id);
      const dest =
        id === tendy ? `${aside}/conversation` : `${aside}/gardens/${id}`;
      await walkedIn(files, folder, folder, async (path, at) => {
        const to = `${dest}/${path}`;
        await files.createDirAll(to.slice(0, to.lastIndexOf("/")));
        await files.writeDurable(to, await files.read(at));
      });
    }
  };

  const unpackedUnder = `${options.state}/home-copy`;

  let opened: {
    readonly revision: string;
    readonly views: ReadonlyMap<TendyId, CopyRead>;
  } | null = null;

  const openedOf = async (
    revision: string,
    home: TendyId,
  ): Promise<ReadonlyMap<TendyId, CopyRead> | null> => {
    const copy = await readNow();
    if (copy === null || copy.revision !== revision) return null;
    const views = new Map<TendyId, CopyRead>();
    const root = `${unpackedUnder}/${Bun.hash(revision).toString(36)}`;
    for (const member of [
      { id: home, files: copy.home.files },
      ...copy.home.gardens,
    ]) {
      const folder = `${root}/${member.id}`;
      await unpacked(files, folder, member.files);
      const board = copy.home.parts.find(
        (part) => part.key === drawsKey(member.id),
      );
      views.set(member.id, {
        home: member.id,
        revision,
        transcript: transcript(
          files,
          options.clock,
          `${folder}/rows.ndjson`,
          WHOLES_BYTES,
        ),
        pages: board === undefined ? new Map() : pagesInPart(board.value),
        pageFiles: new Map(
          copy.home.pages.map((page) => [
            page.path.slice(0, -".html".length),
            page.bytes,
          ]),
        ),
        draft: () => readDraft(files, `${folder}/${DRAFT_FILE}`),
      });
    }
    if ((await files.kind(unpackedUnder)).kind === "folder")
      for (const other of await files.list(unpackedUnder))
        if (other !== root) await cleared(files, other);
    return views;
  };

  const viewOf = async (id: TendyId): Promise<CopyRead | null> => {
    if (known === null || (known.home !== id && !known.gardens.includes(id)))
      return null;
    if (opened?.revision !== known.revision) {
      const { revision, home } = known;
      opened = null;
      const views = await openedOf(revision, home);
      if (views === null) return null;
      opened = { revision, views };
    }
    return opened?.views.get(id) ?? null;
  };

  // The answer is read in the same turn, since the next copy clears this one's folder.
  const fromCopy = <A>(
    id: TendyId,
    work: (copy: CopyRead) => Promise<A>,
  ): Promise<A | null> =>
    inTurn(async () => {
      const copy = await viewOf(id);
      return copy === null ? null : work(copy);
    });

  const reads = async (
    name: ProcedureName,
    input: unknown,
  ): Promise<Read<unknown> | null> => {
    const answering = copiedOf(name);
    if (
      answering === null ||
      !isRecord(input) ||
      typeof input.tendy !== "string"
    )
      return null;
    return fromCopy(input.tendy as TendyId, (copy) =>
      answering(input as { readonly tendy: TendyId }, copy),
    );
  };

  const stand = (tendy: TendyId): Promise<CopiedStand | null> =>
    fromCopy(tendy, async (copy) => ({
      epoch: `copy-${copy.revision}`,
      page: await copy.transcript.page(null),
    }));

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
