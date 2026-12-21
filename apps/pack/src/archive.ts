import type { Files } from "../../../packages/world/src/index";

export type ArchiveEntry =
  | { readonly kind: "dir"; readonly path: string; readonly mode: number }
  | {
      readonly kind: "file";
      readonly path: string;
      readonly mode: number;
      readonly bytes: Uint8Array;
    };

const BLOCK = 512;
const NAME_LIMIT = 100;
const PREFIX_LIMIT = 155;
const encoder = new TextEncoder();

const octal = (value: number, width: number): Uint8Array =>
  encoder.encode(`${value.toString(8).padStart(width - 1, "0")}\0`);

const writeField = (
  header: Uint8Array,
  offset: number,
  bytes: Uint8Array,
): void => {
  header.set(bytes, offset);
};

const isAscii = (bytes: Uint8Array): boolean =>
  bytes.every((byte) => byte > 0 && byte < 128);

const splitUstar = (
  path: string,
): { readonly prefix: Uint8Array; readonly name: Uint8Array } | null => {
  const bytes = encoder.encode(path);
  if (!isAscii(bytes)) return null;
  if (bytes.length <= NAME_LIMIT)
    return { prefix: new Uint8Array(), name: bytes };
  let cut = path.lastIndexOf("/", PREFIX_LIMIT);
  while (cut > 0) {
    const prefix = encoder.encode(path.slice(0, cut));
    const name = encoder.encode(path.slice(cut + 1));
    if (
      prefix.length <= PREFIX_LIMIT &&
      name.length > 0 &&
      name.length <= NAME_LIMIT
    )
      return { prefix, name };
    cut = path.lastIndexOf("/", cut - 1);
  }
  return null;
};

const headerBlock = (
  prefix: Uint8Array,
  name: Uint8Array,
  mode: number,
  size: number,
  typeflag: number,
): Uint8Array => {
  const header = new Uint8Array(BLOCK);
  writeField(header, 0, name.subarray(0, NAME_LIMIT));
  writeField(header, 100, octal(mode, 8));
  writeField(header, 108, octal(0, 8));
  writeField(header, 116, octal(0, 8));
  writeField(header, 124, octal(size, 12));
  writeField(header, 136, octal(0, 12));
  header.fill(0x20, 148, 156);
  header[156] = typeflag;
  writeField(header, 257, encoder.encode("ustar\0"));
  writeField(header, 263, encoder.encode("00"));
  writeField(header, 265, encoder.encode("root\0"));
  writeField(header, 297, encoder.encode("root\0"));
  writeField(header, 329, octal(0, 8));
  writeField(header, 337, octal(0, 8));
  writeField(header, 345, prefix.subarray(0, PREFIX_LIMIT));
  let sum = 0;
  for (let index = 0; index < BLOCK; index += 1) sum += header[index]!;
  writeField(
    header,
    148,
    encoder.encode(`${sum.toString(8).padStart(6, "0")}\0 `),
  );
  return header;
};

const paxRecord = (key: string, value: string): Uint8Array => {
  const tail = encoder.encode(` ${key}=${value}\n`);
  let total = tail.length + 1;
  while (total !== String(total).length + tail.length)
    total = String(total).length + tail.length;
  const prefix = encoder.encode(String(total));
  const record = new Uint8Array(prefix.length + tail.length);
  record.set(prefix, 0);
  record.set(tail, prefix.length);
  return record;
};

const padded = (bytes: Uint8Array): Uint8Array => {
  const remainder = bytes.length % BLOCK;
  if (remainder === 0) return bytes;
  const out = new Uint8Array(bytes.length + (BLOCK - remainder));
  out.set(bytes, 0);
  return out;
};

const paxFallbackName = (path: string, index: number): Uint8Array => {
  const clean = path.replace(/[^A-Za-z0-9._/-]/g, "_").slice(-80);
  return encoder.encode(`pax-${index}/${clean}`).subarray(0, NAME_LIMIT);
};

export const tarOf = (entries: readonly ArchiveEntry[]): Uint8Array => {
  const chunks: Uint8Array[] = [];
  entries.forEach((entry, index) => {
    const archivePath =
      entry.kind === "dir" && !entry.path.endsWith("/")
        ? `${entry.path}/`
        : entry.path;
    const split = splitUstar(archivePath);
    const size = entry.kind === "file" ? entry.bytes.length : 0;
    const typeflag = entry.kind === "dir" ? 0x35 : 0x30;
    if (split === null) {
      const pax = paxRecord("path", archivePath);
      chunks.push(
        headerBlock(
          new Uint8Array(),
          encoder.encode(`PaxHeaders.0/${index}`),
          0o644,
          pax.length,
          0x78,
        ),
      );
      chunks.push(padded(pax));
      chunks.push(
        headerBlock(
          new Uint8Array(),
          paxFallbackName(archivePath, index),
          entry.mode,
          size,
          typeflag,
        ),
      );
    } else {
      chunks.push(
        headerBlock(split.prefix, split.name, entry.mode, size, typeflag),
      );
    }
    if (entry.kind === "file" && entry.bytes.length > 0) {
      chunks.push(entry.bytes);
      const remainder = entry.bytes.length % BLOCK;
      if (remainder) chunks.push(new Uint8Array(BLOCK - remainder));
    }
  });
  chunks.push(new Uint8Array(BLOCK * 2));
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
};

export const gzipDeterministic = (bytes: Uint8Array): Uint8Array => {
  const gz = Bun.gzipSync(bytes as Uint8Array<ArrayBuffer>, { level: 9 });
  if (gz.length >= 10) {
    gz[4] = 0;
    gz[5] = 0;
    gz[6] = 0;
    gz[7] = 0;
    gz[9] = 3;
  }
  return gz;
};

const foldersOf = (paths: readonly string[]): readonly string[] => {
  const folders = new Set<string>();
  for (const path of paths) {
    const parts = path.split("/");
    for (let at = 1; at < parts.length; at += 1)
      folders.add(parts.slice(0, at).join("/"));
  }
  return [...folders];
};

const comparePath = (
  one: { readonly path: string },
  other: { readonly path: string },
): number => {
  if (one.path < other.path) return -1;
  if (one.path > other.path) return 1;
  return 0;
};

const codeEntries = async (
  files: Pick<Files, "read">,
  root: string,
  code: readonly string[],
  prefix = "",
): Promise<readonly ArchiveEntry[]> => {
  const items = [
    ...foldersOf(code.map((path) => prefix + path)).map((path) => ({
      path,
      folder: true as const,
    })),
    ...code.map((path) => ({ path: prefix + path, folder: false as const })),
  ].sort(comparePath);
  const entries: ArchiveEntry[] = [];
  for (const item of items) {
    if (item.folder)
      entries.push({ kind: "dir", path: `./${item.path}`, mode: 0o755 });
    else
      entries.push({
        kind: "file",
        path: `./${item.path}`,
        mode: 0o644,
        bytes: await files.read(`${root}/${item.path.slice(prefix.length)}`),
      });
  }
  return entries;
};

export const daemonArchive = async (
  files: Pick<Files, "read">,
  at: string,
  system: string,
  program: string,
  code: readonly string[],
): Promise<Uint8Array> => {
  const binary = await files.read(`${at}/${system}/${program}`);
  const entries: ArchiveEntry[] = [
    { kind: "file", path: `./${program}`, mode: 0o755, bytes: binary },
    ...(await codeEntries(files, at, code)),
  ];
  return gzipDeterministic(tarOf(entries));
};

export const localDaemonArchive = async (
  files: Pick<Files, "read">,
  daemonPath: string,
  program: string,
  codeRoot: string,
  code: readonly string[],
  runtime?: { readonly path: string; readonly name: string },
): Promise<Uint8Array> => {
  const binary = await files.read(daemonPath);
  const entries: ArchiveEntry[] = [
    { kind: "file", path: `./${program}`, mode: 0o755, bytes: binary },
    ...(runtime
      ? [
          {
            kind: "file" as const,
            path: `./${runtime.name}`,
            mode: 0o755,
            bytes: await files.read(runtime.path),
          },
        ]
      : []),
    ...(await codeEntries(files, codeRoot, code, "code/")),
  ];
  return gzipDeterministic(tarOf(entries));
};

export const folderArchive = async (
  files: Pick<Files, "read">,
  folder: string,
  code: readonly string[],
): Promise<Uint8Array> =>
  gzipDeterministic(tarOf(await codeEntries(files, folder, code)));

export type UnpackedFile = {
  readonly path: string;
  readonly bytes: Uint8Array;
};

const fieldText = (block: Uint8Array, offset: number, length: number): string =>
  new TextDecoder()
    .decode(block.subarray(offset, offset + length))
    .split("\0")[0]!;

const paxPathFrom = (bytes: Uint8Array): string | null => {
  const text = new TextDecoder().decode(bytes);
  for (const line of text.split("\n")) {
    const space = line.indexOf(" ");
    if (space > 0 && line.slice(space + 1).startsWith("path="))
      return line.slice(space + 6);
  }
  return null;
};

export const untarGz = (archive: Uint8Array): readonly UnpackedFile[] => {
  const tar = new Uint8Array(Bun.gunzipSync(new Uint8Array(archive)));
  const files: UnpackedFile[] = [];
  let paxPath: string | null = null;
  let offset = 0;
  while (offset + BLOCK <= tar.length) {
    const header = tar.subarray(offset, offset + BLOCK);
    if (header.every((byte) => byte === 0)) break;
    const size = Number.parseInt(fieldText(header, 124, 12).trim(), 8) || 0;
    const kind = String.fromCharCode(header[156]!);
    const name = fieldText(header, 0, 100);
    const prefix = fieldText(header, 345, 155);
    const bodyStart = offset + BLOCK;
    const body = tar.slice(bodyStart, bodyStart + size);
    offset = bodyStart + Math.ceil(size / BLOCK) * BLOCK;
    if (kind === "x") {
      paxPath = paxPathFrom(body);
    } else {
      const raw = paxPath ?? (prefix === "" ? name : `${prefix}/${name}`);
      paxPath = null;
      if (kind === "0" || kind === "\0")
        files.push({ path: raw.replace(/^\.\//, ""), bytes: body });
    }
  }
  return files;
};
