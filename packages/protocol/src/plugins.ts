import { message, type MessageOf } from "./message";
import {
  decodeWith,
  expectNonEmptyString,
  flag,
  list,
  refined,
  shaped,
  struct,
  text,
  union,
  whole,
  words,
  type Decoded,
  type Shaped,
  type Variants,
} from "./decode";
import { RoleId, ToolkitId } from "./ids";
import type { PressGlyph } from "./view";

export const PLUGIN_MANIFEST = "plugin.json";

export const PLUGINS_LOCK = "plugins.lock";

export type PluginManifest = {
  readonly name: string;
  readonly version: string;
  readonly writtenFor: number;
  readonly toolkits: readonly ToolkitId[];
  readonly roles: readonly RoleId[];
};

export type PluginSource =
  | {
      readonly kind: "git";
      readonly address: string;
      readonly revision: string;
      readonly folder: string;
    }
  | { readonly kind: "folder"; readonly path: string };

export type LockLine = {
  readonly name: string;
  readonly version: string;
  readonly writtenFor: number;
  readonly source: PluginSource;
  readonly toolkits: readonly ToolkitId[];
  readonly roles: readonly RoleId[];
  readonly files: readonly string[];
  readonly sha256: string;
};

export type PluginsLock = { readonly plugins: readonly LockLine[] };

export type PlacedState = "as-placed" | "changed";

export type PluginLine = {
  readonly name: string;
  readonly version: string;
  readonly from: string;
  readonly state: PlacedState;
};

export const pluginLine = struct<PluginLine>({
  name: text,
  version: text,
  from: text,
  state: words<PlacedState>(["as-placed", "changed"]),
});

const said: Shaped<string> = shaped("words", expectNonEmptyString);

const COMMIT = /^([0-9a-f]{40}|[0-9a-f]{64})$/;

const SHA256 = /^[0-9a-f]{64}$/;

const segmentsHeld = (path: string): boolean =>
  path
    .split("/")
    .every(
      (segment) =>
        segment !== "" &&
        segment !== "." &&
        segment !== ".." &&
        !segment.includes("\\"),
    );

const inFolder = (path: string): boolean =>
  /^(toolkits|roles)\/./.test(path) && segmentsHeld(path);

const writtenFor = refined(whole, (number) =>
  number >= 1
    ? null
    : "must be the version of Tend's toolkit interface the plugin is written for, a whole number from 1",
);

const sha256 = refined(said, (sha) =>
  SHA256.test(sha) ? null : "must be a sha256, 64 hexadecimal characters",
);

const repositoryFolder = refined(said, (folder) =>
  folder === "." || segmentsHeld(folder)
    ? null
    : "must be a path inside the repository, as plugins/reviewers, or . for its root",
);

const wholePath = refined(said, (path) =>
  path.startsWith("/")
    ? null
    : "must be the whole path of a folder on this machine, starting with /",
);

const source = union<PluginSource>({
  git: {
    address: said,
    revision: refined(said, (revision) =>
      COMMIT.test(revision)
        ? null
        : "must be a whole commit id, 40 or 64 hexadecimal characters, not a branch or a tag",
    ),
    folder: repositoryFolder,
  },
  folder: { path: wholePath },
});

const file = refined(said, (path) =>
  inFolder(path)
    ? null
    : "must be a path inside toolkits/ or roles/ of your folder, as toolkits/reviewers/index.ts",
);

const manifest = struct<PluginManifest>({
  name: said,
  version: said,
  writtenFor,
  toolkits: list(ToolkitId),
  roles: list(RoleId),
});

const lockLine = struct<LockLine>({
  name: said,
  version: said,
  writtenFor,
  source,
  toolkits: list(ToolkitId),
  roles: list(RoleId),
  files: refined(list(file), (files) =>
    files.length > 0 ? null : "must name at least one file the plugin placed",
  ),
  sha256,
});

const lock = struct<PluginsLock>({ plugins: list(lockLine) });

const twice = (all: readonly string[]): string | null =>
  all.find((one, at) => all.indexOf(one) !== at) ?? null;

const manifestWords = (read: PluginManifest): string | null => {
  if (read.toolkits.length === 0 && read.roles.length === 0)
    return "holds no toolkit and no role: name the ids it brings under toolkits and roles";
  const named = twice(read.toolkits) ?? twice(read.roles);
  return named === null ? null : `names ${named} twice`;
};

const placedWords = (lines: readonly LockLine[]): string | null => {
  const owners = new Map<string, string>();
  const clash = lines.flatMap((line) =>
    line.files.flatMap((path) => {
      const owner = owners.get(path);
      owners.set(path, line.name);
      if (owner === undefined) return [];
      return [
        owner === line.name
          ? `places ${path} twice for ${owner}`
          : `places ${path} for both ${owner} and ${line.name}`,
      ];
    }),
  );
  return clash[0] ?? null;
};

const lockWords = (read: PluginsLock): string | null => {
  const named = twice(read.plugins.map((line) => line.name));
  return named === null
    ? placedWords(read.plugins)
    : `names the plugin ${named} twice`;
};

const parsed = (text: string): { readonly value: unknown } | null => {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return null;
  }
};

const readAs =
  <T>(
    name: string,
    example: string,
    decoder: Shaped<T>,
    wrong: (value: T) => string | null,
  ) =>
  (text: string): Decoded<T> => {
    const json = parsed(text);
    if (json === null)
      return {
        kind: "refused",
        why: `${name} is not JSON: write it as one JSON object, as ${example}`,
      };
    const read = decodeWith(
      shaped(decoder.shape, (value, _where, refuse) =>
        decoder.decode(value, name, refuse),
      ),
      json.value,
    );
    if (read.kind === "refused") return read;
    const why = wrong(read.value);
    return why === null ? read : { kind: "refused", why: `${name} ${why}` };
  };

export const writtenForWords = (written: number, has: number): string | null =>
  written > has
    ? `is written for version ${written} of Tend's toolkit interface, and this Tend has version ${has}: update Tend to load it, or use a copy written for version ${has}`
    : null;

export const pluginManifestOf = readAs(
  PLUGIN_MANIFEST,
  '{"name": "Reviewers", "version": "1.0.0", "writtenFor": 1, "toolkits": ["reviewers"], "roles": []}',
  manifest,
  manifestWords,
);

export const pluginsLockOf = readAs(
  PLUGINS_LOCK,
  '{"plugins": []}',
  lock,
  lockWords,
);

export const placeable = inFolder;

export type Wanted =
  | { readonly kind: "git"; readonly address: string; readonly folder: string }
  | { readonly kind: "folder"; readonly path: string };

export const wanted = union<Wanted>({
  git: { address: said, folder: repositoryFolder },
  folder: { path: wholePath },
});

export const wantedOf = (plugin: string): Wanted =>
  plugin.startsWith("/")
    ? { kind: "folder", path: plugin }
    : { kind: "git", address: plugin, folder: "." };

export type PluginAsking =
  | { readonly kind: "install"; readonly wanted: Wanted }
  | { readonly kind: "update"; readonly name: string }
  | { readonly kind: "remove"; readonly name: string };

export const pluginAsking = union<PluginAsking>({
  install: { wanted },
  update: { name: said },
  remove: { name: said },
});

export const askingOf = (
  what: PluginAsking["kind"],
  plugin: string,
): PluginAsking =>
  what === "install"
    ? { kind: what, wanted: wantedOf(plugin) }
    : { kind: what, name: plugin };

export type PluginPressing =
  | {
      readonly kind: "install";
      readonly source: PluginSource;
      readonly sha256: string;
    }
  | {
      readonly kind: "update";
      readonly name: string;
      readonly source: PluginSource;
      readonly sha256: string;
    }
  | { readonly kind: "remove"; readonly name: string; readonly sha256: string };

type PressOf<K extends PluginPressing["kind"]> = Extract<
  PluginPressing,
  { readonly kind: K }
>;

const PRESSING = {
  install: { source, sha256 },
  update: { name: said, source, sha256 },
  remove: { name: said, sha256 },
} as const satisfies Variants<PluginPressing>;

export const pluginPressing = union<PluginPressing>(PRESSING);

export type FileChange = "added" | "changed" | "removed";

export type PlacedChange = MessageOf<typeof placedChange>;
const placedChange = message({
  file: said,
  change: words<FileChange>(["added", "changed", "removed"]),
});

export type PluginSheet =
  | {
      readonly kind: "install";
      readonly name: string;
      readonly version: string;
      readonly from: string;
      readonly files: readonly string[];
      readonly toolkits: readonly ToolkitId[];
      readonly roles: readonly RoleId[];
      readonly press: PressOf<"install">;
    }
  | {
      readonly kind: "update";
      readonly name: string;
      readonly was: string;
      readonly version: string;
      readonly from: string;
      readonly changes: readonly PlacedChange[];
      readonly press: PressOf<"update">;
    }
  | {
      readonly kind: "remove";
      readonly name: string;
      readonly version: string;
      readonly files: readonly string[];
      readonly carried: readonly string[];
      readonly changed: boolean;
      readonly press: PressOf<"remove">;
    };

export const pluginSheet = union<PluginSheet>({
  install: {
    name: said,
    version: said,
    from: said,
    files: list(said),
    toolkits: list(ToolkitId),
    roles: list(RoleId),
    press: union<PressOf<"install">>({ install: PRESSING.install }),
  },
  update: {
    name: said,
    was: said,
    version: said,
    from: said,
    changes: list(placedChange),
    press: union<PressOf<"update">>({ update: PRESSING.update }),
  },
  remove: {
    name: said,
    version: said,
    files: list(said),
    carried: list(said),
    changed: flag,
    press: union<PressOf<"remove">>({ remove: PRESSING.remove }),
  },
});

export const PLUGIN_GLYPH = {
  install: "play",
  update: "play",
  remove: "trash",
} as const satisfies Readonly<Record<PluginSheet["kind"], PressGlyph>>;

export const RUNS_WITH_ALL =
  "Its code runs inside Tend with everything you can do: it can read and change your files, run programs, reach the network and call every tool.";

export const LOADED_AFTER =
  "Once its files are placed, Tend loads them, and if its code defines other toolkits or roles than these or one of yours stops loading, Tend takes out what it placed and says why.";

export type SheetWords = {
  readonly title: string;
  readonly said: readonly string[];
  readonly listed: string;
  readonly files: readonly string[];
  readonly press: string;
  readonly pressed: string;
};

const idsWords = (kind: string, ids: readonly string[]): readonly string[] =>
  ids.length === 0
    ? []
    : [`the ${kind}${ids.length === 1 ? "" : "s"} ${ids.join(", ")}`];

const versionWords = (was: string, version: string): string =>
  was === version ? `at ${version}` : `from ${was} to ${version}`;

const removedWords = (
  sheet: Extract<PluginSheet, { readonly kind: "remove" }>,
): readonly string[] => [
  ...(sheet.carried.length === 0
    ? ["No role carries its toolkits, and no Tendy runs on its roles."]
    : sheet.carried),
  ...(sheet.changed
    ? [
        "You changed its files by hand since it was placed, and removing it deletes your changes too.",
      ]
    : []),
];

export const sheetWords = (sheet: PluginSheet): SheetWords => {
  if (sheet.kind === "update")
    return {
      title: `Update ${sheet.name} ${versionWords(sheet.was, sheet.version)}`,
      said: [`From ${sheet.from}.`, RUNS_WITH_ALL],
      listed: "What changes in your folder:",
      files: sheet.changes.map((one) => `${one.file}, ${one.change}`),
      press: "Update",
      pressed: `Updated ${sheet.name} to ${sheet.version}.`,
    };
  if (sheet.kind === "remove")
    return {
      title: `Remove ${sheet.name} ${sheet.version}`,
      said: removedWords(sheet),
      listed: "It deletes these files from your folder:",
      files: sheet.files,
      press: "Remove",
      pressed: `Removed ${sheet.name} from your folder.`,
    };
  return {
    title: `Install ${sheet.name} ${sheet.version}`,
    said: [
      `From ${sheet.from}.`,
      `It says it brings ${[...idsWords("toolkit", sheet.toolkits), ...idsWords("role", sheet.roles)].join(", and ")}.`,
      LOADED_AFTER,
      RUNS_WITH_ALL,
    ],
    listed: "It places these files in your folder:",
    files: sheet.files,
    press: "Install",
    pressed: `Installed ${sheet.name} ${sheet.version} in your folder.`,
  };
};
