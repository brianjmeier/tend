import {
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

import { isRecord } from "../../../../packages/protocol/src/index";
import { SDK_INTERFACE } from "../../../../packages/tend/src/version";
import { thrownWords } from "../../../../packages/world/src/index";
import { entryName } from "../registry/index";
import { oldNameNotes } from "../settings/old-calls";
import type { Build, BuiltEntry } from "./index";
import type { Point } from "./sdk";

export type Sdk = {
  readonly modules: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  readonly point: Point;
  readonly runtime?: string;
};

const HELD = "tend.sdk";

const NAMESPACE = "tend-sdk";

const NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const unheld = (specifier: string): string =>
  `${specifier} is not loaded with a toolkit or a role: they import from "tend", and "tend/testing" is for their tests`;

const sourceOf = (
  specifier: string,
  module: Readonly<Record<string, unknown>>,
): string =>
  [
    `const held = globalThis[Symbol.for(${JSON.stringify(HELD)})]?.[${JSON.stringify(specifier)}]`,
    `if (held === undefined) throw new Error(${JSON.stringify(`the running program holds no ${specifier}`)})`,
    ...Object.keys(module)
      .filter((name) => NAME.test(name))
      .map((name) => `export const ${name} = held[${JSON.stringify(name)}]`),
  ].join("\n");

// What Bun says of an import that the SDK's module does not export.
const NO_EXPORT = new RegExp(
  `^No matching export in "${NAMESPACE}:[^"]+" for import "([^"]+)"$`,
);

const messageOf = (log: BuildMessage | ResolveMessage): string => {
  const at =
    log.position === null ? "" : `${log.position.file}:${log.position.line}: `;
  const missing = NO_EXPORT.exec(log.message)?.[1];
  return `${at}${missing === undefined ? log.message : `it imports ${missing}, which Tend's SDK does not have`}`;
};

const sweep = async (
  outdir: string,
  kept: ReadonlySet<string>,
): Promise<void> => {
  const found = await readdir(outdir, {
    recursive: true,
    withFileTypes: true,
  }).catch(() => []);
  const stale = found.filter(
    (entry) => entry.isFile() && !kept.has(join(entry.parentPath, entry.name)),
  );
  await Promise.all(
    stale.map((entry) =>
      rm(join(entry.parentPath, entry.name), { force: true }),
    ),
  );
};

const there = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

// A dangling link has no real file: the build refuses it by its own name.
const physicalOf = (path: string): Promise<string> =>
  realpath(path).catch(() => path);

const pruned = async (
  outdir: string,
  roots: Map<string, string>,
): Promise<void> => {
  const placed = (
    await readdir(outdir, { withFileTypes: true }).catch(() => [])
  )
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  await Promise.all(
    placed.map(async (name) => {
      const root = roots.get(name);
      if (root !== undefined && (await there(root))) return;
      roots.delete(name);
      await rm(join(outdir, name), { recursive: true, force: true });
      await rm(join(`${outdir}-cache`, `${name}.json`), { force: true });
    }),
  );
};

const imported = (
  output: string,
  needs: readonly string[],
): Promise<BuiltEntry> =>
  import(output).then(
    (module: unknown): BuiltEntry => ({ kind: "built", module, needs }),
    (error: unknown): BuiltEntry => ({
      kind: "refused",
      why: thrownWords(error),
      needs,
    }),
  );

const calledIn = (module: unknown, file: string): string => {
  const held = isRecord(module) ? module.default : null;
  return isRecord(held) && typeof held.name === "string"
    ? `${held.name} (${file})`
    : file;
};

const RELATIVE = /^\.\.?\//;

const TS = /\.ts$/;

type Imports = Map<string, Set<string>>;

const childIn = (roots: readonly string[], path: string): string | null => {
  const inside = roots
    .map((root) => relative(root, path))
    .find((rel) => !rel.startsWith(".."));
  return inside === undefined
    ? null
    : inside.split("/").slice(0, 2).join("/").replace(TS, "");
};

const reached = (imports: Imports, from: string): ReadonlySet<string> => {
  const seen = new Set<string>();
  const walk = (child: string): void => {
    if (seen.has(child)) return;
    seen.add(child);
    for (const next of imports.get(child) ?? []) walk(next);
  };
  walk(from);
  return seen;
};

const needsOf = (
  imports: Imports,
  roots: readonly string[],
  entries: readonly string[],
): ((entry: string) => readonly string[]) => {
  const byChild = new Map(
    entries.map((entry) => [childIn(roots, entry), entry]),
  );
  return (entry) => {
    const own = childIn(roots, entry);
    if (own === null) return [];
    return [...reached(imports, own)].flatMap((child) => {
      const other = byChild.get(child);
      return other === undefined || other === entry ? [] : [other];
    });
  };
};

// Bun reports real files in the metafile. Keep the spelling used by the
// importer as well, so changing a link or repairing a failed resolution
// wakes the loader. Limit the search to imports outside the watched tree.
const importPaths = async (
  specifiers: Set<string> | null,
  output: Bun.BuildOutput,
  root: string,
) => {
  const dependencies = new Set<string>();
  for (const file of Object.keys(output.metafile?.inputs ?? {})) {
    if (file.startsWith(NAMESPACE + ":")) continue;
    const path = resolve(file);
    if (!path.startsWith(root + "/")) dependencies.add(path);
  }
  if (!specifiers?.size) return dependencies;
  const suffixes = [
    ".tsx",
    ".ts",
    ".jsx",
    ".js",
    ".mjs",
    ".cjs",
    ".mts",
    ".cts",
    ".json",
  ];
  // TypeScript sources commonly use the eventual JS extension in imports.
  const replacements: Readonly<Record<string, readonly string[]>> = {
    ".js": [".ts", ".tsx"],
    ".jsx": [".tsx"],
    ".mjs": [".mts"],
    ".cjs": [".cts"],
  };
  for (const path of specifiers) {
    const extension = path.slice(path.lastIndexOf("."));
    const paths = [
      path,
      ...(replacements[extension] ?? []).map(
        (ext) => path.slice(0, -extension.length) + ext,
      ),
      ...suffixes.map((ext) => path + ext),
      ...suffixes.map((ext) => path + "/index" + ext),
    ];
    // An ordinary import is already covered by the physical inputs.
    if (paths.some((file) => dependencies.has(file))) continue;
    let found = false;
    for (const file of paths) {
      if (
        !(await stat(file).then(
          (item) => item.isFile(),
          () => false,
        ))
      )
        continue;
      dependencies.add(file);
      found = true;
      break;
    }
    // There is no metafile for a failed resolution. Keep the possible
    // spellings until one appears, then replace them with the actual graph.
    if (!found && !output.success)
      for (const file of paths) dependencies.add(file);
  }
  return dependencies;
};

const pluginOf = (
  sources: ReadonlyMap<string, string>,
  imports: Imports,
  roots: readonly string[],
  external: Set<string> | null,
  asked: Set<string>,
): Bun.BunPlugin => ({
  name: "tend-sdk",
  setup(build) {
    build.onResolve({ filter: /^tend(\/.*)?$/ }, (args) => {
      if (!sources.has(args.path)) throw new Error(unheld(args.path));
      return { namespace: NAMESPACE, path: args.path };
    });
    build.onResolve({ filter: RELATIVE }, (args) => {
      const from = childIn(roots, args.importer);
      const path = resolve(dirname(args.importer), args.path);
      const to = childIn(roots, path);
      asked.add(path);
      if (to === null) external?.add(path);
      if (from !== null && to !== null && from !== to)
        imports.set(from, new Set([...(imports.get(from) ?? []), to]));
      return undefined;
    });
    build.onLoad({ filter: /.*/, namespace: NAMESPACE }, (args) => ({
      contents: sources.get(args.path) ?? "",
      loader: "js",
    }));
  },
});

const readsOf = (
  root: string,
  within: readonly string[],
  asked: ReadonlySet<string>,
  output: Bun.BuildOutput,
): readonly string[] => {
  const files = Object.keys(output.metafile?.inputs ?? {})
    .filter((file) => !file.startsWith(`${NAMESPACE}:`))
    .map((file) => resolve(file));
  return [...asked, ...files].flatMap((path) =>
    within
      .map((one) => relative(one, path))
      .filter((inside) => !inside.startsWith(".."))
      .map((inside) => `${root}/${inside}`),
  );
};

type Bundled = {
  readonly entries: readonly string[];
  readonly built: Bun.BuildOutput;
};

const CACHE_VERSION = 2;

const CANDIDATE_SUFFIXES = [
  ".tsx",
  ".ts",
  ".jsx",
  ".js",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
  ".json",
];

const CANDIDATE_REPLACEMENTS: Readonly<Record<string, readonly string[]>> = {
  ".js": [".ts", ".tsx"],
  ".jsx": [".tsx"],
  ".mjs": [".mts"],
  ".cjs": [".cts"],
};

const candidatePathsFor = (path: string): readonly string[] => {
  const dot = path.lastIndexOf(".");
  const extension = dot >= 0 ? path.slice(dot) : "";
  return [
    path,
    ...(CANDIDATE_REPLACEMENTS[extension] ?? []).map(
      (ext) => path.slice(0, -extension.length) + ext,
    ),
    ...CANDIDATE_SUFFIXES.map((ext) => path + ext),
    ...CANDIDATE_SUFFIXES.map((ext) => `${path}/index${ext}`),
  ];
};

type CachedOutput = {
  readonly entry: string;
  readonly output: string;
  readonly needs: readonly string[];
};

type BuildCache = {
  readonly version: number;
  readonly bunVersion: string;
  readonly bunRevision: string;
  readonly sdkInterface: number;
  readonly runtime: string;
  readonly sdkHash: string;
  readonly root: string;
  readonly realRoot: string;
  readonly entries: readonly string[];
  readonly inputs: readonly (readonly [string, string, string])[];
  readonly missing: readonly string[];
  readonly files: readonly (readonly [string, string])[];
  readonly outputs: readonly CachedOutput[];
  readonly duplicates: readonly (readonly [string, string])[];
  readonly gone: readonly string[];
  readonly reads: readonly string[];
  readonly dependencies: readonly string[];
};

const hashBytes = async (path: string): Promise<string | null> => {
  try {
    const info = await stat(path);
    if (!info.isFile()) return null;
    const bytes = await readFile(path);
    return Bun.hash(bytes).toString(36);
  } catch {
    return null;
  }
};

const writeJsonAtomic = async (path: string, value: unknown): Promise<void> => {
  const tmp = `${path}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(value));
    await rename(tmp, path);
  } catch {
    await rm(tmp, { force: true }).catch(() => {});
  }
};

const hashFile = async (
  path: string,
): Promise<readonly [string, string] | null> => {
  try {
    const info = await stat(path);
    if (!info.isFile()) return null;
    const [real, bytes] = await Promise.all([physicalOf(path), readFile(path)]);
    return [real, Bun.hash(bytes).toString(36)];
  } catch {
    return null;
  }
};

/** When the build starts, by the clock that stamps files, or null when that cannot be read. */
const stampIn = async (folder: string): Promise<number | null> => {
  const stamp = join(folder, ".started");
  try {
    await writeFile(stamp, "");
    return (await stat(stamp)).ctimeMs;
  } catch {
    return null;
  } finally {
    await rm(stamp, { force: true }).catch(() => {});
  }
};

// A file system stamps a file up to one step of the system's clock too early.
const CLOCK_STEP_MS = 10;

const SECOND_MS = 1_000;

// Some file systems stamp whole seconds, so what was saved within the second of the start may look older than it.
const isBefore = (stamped: number, at: number): boolean =>
  stamped <
  (stamped % SECOND_MS === 0
    ? Math.floor(at / SECOND_MS) * SECOND_MS
    : at - CLOCK_STEP_MS);

/** Whether nothing was written or put there since: the file, the link to it, and each folder from it up to this root. */
const untouchedSince = async (
  path: string,
  root: string,
  at: number,
): Promise<boolean> => {
  const folders: string[] = [];
  for (
    let folder = dirname(path);
    folder === root || folder.startsWith(`${root}/`);
    folder = dirname(folder)
  )
    folders.push(folder);
  try {
    const found = await Promise.all([
      stat(path),
      ...[path, ...folders].map((one) => lstat(one)),
    ]);
    return found.every((one) => isBefore(one.ctimeMs, at));
  } catch {
    return false;
  }
};

const sameStrings = (
  one: readonly string[],
  other: readonly string[],
): boolean =>
  one.length === other.length && one.every((item, at) => other[at] === item);

const readCache = async (
  cachePath: string,
  runtime: string,
  sdkHash: string,
  root: string,
  realRoot: string,
  entries: readonly string[],
): Promise<BuildCache | null> => {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(cachePath, "utf8"));
  } catch {
    return null;
  }
  if (!isRecord(raw) || raw.version !== CACHE_VERSION) return null;
  if (
    raw.bunVersion !== Bun.version ||
    raw.bunRevision !== Bun.revision ||
    raw.sdkInterface !== SDK_INTERFACE ||
    raw.runtime !== runtime ||
    raw.sdkHash !== sdkHash ||
    raw.root !== root ||
    raw.realRoot !== realRoot ||
    !Array.isArray(raw.entries) ||
    !sameStrings(raw.entries as string[], entries)
  )
    return null;
  if (
    !Array.isArray(raw.inputs) ||
    !Array.isArray(raw.missing) ||
    !Array.isArray(raw.files) ||
    !Array.isArray(raw.outputs) ||
    !Array.isArray(raw.duplicates) ||
    !Array.isArray(raw.gone) ||
    !Array.isArray(raw.reads) ||
    !Array.isArray(raw.dependencies)
  )
    return null;
  const cache = raw as unknown as BuildCache;
  const hashedOutputs = new Set<string>();
  for (const item of cache.files) {
    if (
      !Array.isArray(item) ||
      item.length !== 2 ||
      typeof item[0] !== "string" ||
      typeof item[1] !== "string"
    )
      return null;
    hashedOutputs.add(item[0]);
  }
  if (cache.outputs.some((one) => !hashedOutputs.has(one.output))) return null;
  const outputChecks = await Promise.all(
    cache.files.map(
      async ([file, expectedHash]) => (await hashBytes(file)) === expectedHash,
    ),
  );
  if (outputChecks.some((ok) => !ok)) return null;
  const missingChecks = await Promise.all(
    cache.missing.map((file) =>
      stat(file).then(
        (info) => info.isFile(),
        () => false,
      ),
    ),
  );
  if (missingChecks.some((appeared) => appeared)) return null;
  const inputChecks = await Promise.all(
    cache.inputs.map(async ([file, expectedReal, expectedHash]) => {
      const actual = await hashFile(file);
      return (
        actual !== null &&
        actual[0] === expectedReal &&
        actual[1] === expectedHash
      );
    }),
  );
  if (inputChecks.some((ok) => !ok)) return null;
  return cache;
};

export const realBuild = (outdir: string, sdk: Sdk): Build => {
  const roots = new Map<string, string>();
  const runtime = sdk.runtime ?? "";
  const sources = new Map(
    Object.entries(sdk.modules).map(([specifier, module]) => [
      specifier,
      sourceOf(specifier, module),
    ]),
  );
  const sdkHash = Bun.hash(
    [
      Bun.version,
      Bun.revision,
      String(SDK_INTERFACE),
      runtime,
      ...[...sources]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([specifier, text]) => `${specifier}\0${text}`),
    ].join("\0"),
  ).toString(36);
  return async (folder, entries, signal) => {
    const notes = folder.kind === "yours" ? await sdk.point(folder.path) : [];
    if (entries.length === 0)
      return {
        kind: "built",
        entries: new Map(),
        reads: folder.kind === "yours" ? [] : undefined,
        notes,
      };
    const root = folder.path;
    Reflect.set(globalThis, Symbol.for(HELD), sdk.modules);
    const name = Bun.hash(root).toString(36);
    const placed = join(outdir, name);
    const cacheDir = `${outdir}-cache`;
    roots.set(name, root);
    await pruned(outdir, roots);
    await mkdir(placed, { recursive: true, mode: 0o700 });
    const into = await realpath(placed);
    const realRoot = await realpath(root);
    const within = [root, realRoot];
    const cachePath = join(cacheDir, `${name}.json`);

    // Only the shipped folder is kept: a start builds it before it knows of the person's own.
    const keeps = folder.kind === "shipped";
    const cached = keeps
      ? await readCache(cachePath, runtime, sdkHash, root, realRoot, entries)
      : null;
    if (cached !== null) {
      if (signal.aborted)
        return { kind: "refused", why: "the build was cancelled" };
      const loaded = await Promise.all(
        cached.outputs.map(
          async (one) =>
            [one.entry, await imported(one.output, one.needs)] as const,
        ),
      );
      if (loaded.every(([, built]) => built.kind === "built")) {
        const found = new Map<string, BuiltEntry>();
        for (const [entry, same] of cached.duplicates) {
          found.set(entry, {
            kind: "refused",
            why: `is a link to ${entryName(root, same)}, which Tend already reads: remove the link`,
            needs: [],
          });
        }
        for (const [entry, built] of loaded) found.set(entry, built);
        return {
          kind: "built",
          entries: found,
          notes: [...notes, ...cached.gone],
          reads: cached.reads,
          dependencies: cached.dependencies,
        };
      }
      await rm(cachePath, { force: true }).catch(() => {});
    }

    const imports: Imports = new Map();
    const external = folder.kind === "shipped" ? new Set<string>() : null;
    const asked = new Set<string>();
    const plugin = pluginOf(sources, imports, within, external, asked);
    const bundled = (
      entrypoints: readonly string[],
    ): Promise<Bun.BuildOutput> =>
      Bun.build({
        entrypoints: [...entrypoints],
        root,
        // Let Bun resolve imports relative to the physical source. The metadata
        // maps each emitted file back to the entry registered by the loader.
        metafile: true,
        outdir: into,
        naming: "[dir]/[name]-[hash].[ext]",
        target: "bun",
        format: "esm",
        plugins: [plugin],
        throw: false,
      });
    const startedAt = keeps ? await stampIn(into) : null;
    const together = await bundled(entries);
    const dependencies = await importPaths(external, together, within[1]!);
    if (!together.success && folder.kind === "shipped")
      return {
        kind: "refused",
        why: together.logs.map(messageOf).join("; "),
        dependencies: [...dependencies],
      };
    const builds = together.success
      ? [{ entries, built: together }]
      : await aloneEach(bundled, entries);
    if (signal.aborted)
      return { kind: "refused", why: "the build was cancelled" };
    const physical = new Map(
      await Promise.all(
        entries.map(async (entry) => [entry, await physicalOf(entry)] as const),
      ),
    );
    for (const [entry, path] of physical) {
      const link = childIn(within, entry);
      const file = childIn(within, path);
      if (link !== null && file !== null && link !== file)
        imports.set(link, new Set([...(imports.get(link) ?? []), file]));
    }
    const plain = new Map(
      entries.flatMap((entry) => {
        const file = join(within[1]!, relative(root, entry));
        return physical.get(entry) === file ? [[file, entry] as const] : [];
      }),
    );
    const needs = needsOf(imports, within, entries);
    const found = new Map<string, BuiltEntry>();
    const gone: string[] = [];
    const cachedOutputs: CachedOutput[] = [];
    const duplicates: (readonly [string, string])[] = [];
    let allImported = true;
    for (const { entries: built, built: output } of builds) {
      if (!output.success)
        for (const entry of built)
          found.set(entry, {
            kind: "refused",
            why: output.logs.map(messageOf).join("; "),
            needs: needs(entry),
          });
      const origins = new Map<string, string>();
      if (output.metafile) {
        const entriesMeta = Object.entries(output.metafile.outputs).filter(
          ([, info]) => Boolean(info.entryPoint),
        );
        const resolvedOrigins = await Promise.all(
          entriesMeta.map(
            async ([file, info]) =>
              [
                resolve(into, file),
                await physicalOf(resolve(info.entryPoint!)),
              ] as const,
          ),
        );
        for (const [outFile, origin] of resolvedOrigins)
          origins.set(outFile, origin);
      }
      const work: {
        readonly entry: string;
        readonly artifact: Bun.BuildArtifact;
        readonly entryNeeds: readonly string[];
      }[] = [];
      for (const one of output.outputs.filter(
        (artifact) => artifact.kind === "entry-point",
      )) {
        const origin = origins.get(one.path);
        for (const entry of built.filter(
          (askedEntry) => physical.get(askedEntry) === origin,
        )) {
          const same = plain.get(physical.get(entry)!);
          if (same !== undefined && same !== entry) {
            duplicates.push([entry, same]);
            found.set(entry, {
              kind: "refused",
              why: `is a link to ${entryName(root, same)}, which Tend already reads: remove the link`,
              needs: [],
            });
            continue;
          }
          work.push({ entry, artifact: one, entryNeeds: needs(entry) });
        }
      }
      const importedEntries = await Promise.all(
        work.map(async ({ entry, artifact, entryNeeds }) => {
          const read = await imported(artifact.path, entryNeeds);
          const extra =
            folder.kind === "yours" && read.kind === "built"
              ? oldNameNotes(
                  calledIn(read.module, relative(root, entry)),
                  await artifact.text(),
                )
              : [];
          return { entry, output: artifact.path, entryNeeds, read, extra };
        }),
      );
      for (const item of importedEntries) {
        found.set(item.entry, item.read);
        if (item.read.kind !== "built") allImported = false;
        gone.push(...item.extra);
        cachedOutputs.push({
          entry: item.entry,
          output: item.output,
          needs: item.entryNeeds,
        });
      }
    }
    const reads = together.success
      ? readsOf(root, within, asked, together)
      : undefined;
    const deps = [...dependencies];
    if (
      startedAt !== null &&
      together.success &&
      reads !== undefined &&
      allImported
    ) {
      const inputSet = new Set<string>([
        ...entries,
        ...deps,
        ...Object.keys(together.metafile?.inputs ?? {})
          .filter((file) => !file.startsWith(`${NAMESPACE}:`))
          .map((file) => resolve(file)),
      ]);
      const probeSet = new Set<string>([join(root, "tsconfig.json")]);
      for (const spec of asked) {
        for (const candidate of candidatePathsFor(spec))
          probeSet.add(candidate);
      }
      const missing: string[] = [];
      const probed = await Promise.all(
        [...probeSet].map(async (file) => {
          if (inputSet.has(file)) return null;
          const hashed = await hashFile(file);
          return { file, hashed };
        }),
      );
      const extraInputs: (readonly [string, string, string])[] = [];
      for (const one of probed) {
        if (one === null) continue;
        if (one.hashed === null) missing.push(one.file);
        else extraInputs.push([one.file, one.hashed[0], one.hashed[1]]);
      }
      const [hashed, hashedFiles] = await Promise.all([
        Promise.all(
          [...inputSet].map(async (file) => {
            const result = await hashFile(file);
            return result === null
              ? null
              : ([file, result[0], result[1]] as const);
          }),
        ),
        Promise.all(
          together.outputs.map(async (artifact) => {
            const hash = await hashBytes(artifact.path);
            return hash === null ? null : ([artifact.path, hash] as const);
          }),
        ),
      ]);
      // What was saved since the build started may not be what it read, so the next start builds again.
      const untouched = await Promise.all(
        [...inputSet, ...extraInputs.map(([file]) => file)].map((file) =>
          untouchedSince(
            file,
            file.startsWith(`${root}/`) ? root : realRoot,
            startedAt,
          ),
        ),
      );
      if (
        untouched.every((one) => one) &&
        hashed.every((one) => one !== null) &&
        hashedFiles.every((one) => one !== null)
      ) {
        const cache: BuildCache = {
          version: CACHE_VERSION,
          bunVersion: Bun.version,
          bunRevision: Bun.revision,
          sdkInterface: SDK_INTERFACE,
          runtime,
          sdkHash,
          root,
          realRoot,
          entries,
          inputs: [
            ...(hashed as (readonly [string, string, string])[]),
            ...extraInputs,
          ],
          missing,
          files: hashedFiles as (readonly [string, string])[],
          outputs: cachedOutputs,
          duplicates,
          gone,
          reads,
          dependencies: deps,
        };
        await mkdir(cacheDir, { recursive: true, mode: 0o700 }).catch(() => {});
        await writeJsonAtomic(cachePath, cache);
      }
    }
    await sweep(
      into,
      new Set(
        builds.flatMap(({ built }) =>
          built.outputs.map((output) => output.path),
        ),
      ),
    );
    return {
      kind: "built",
      entries: found,
      notes: [...notes, ...gone],
      reads,
      dependencies: deps,
    };
  };
};

const aloneEach = async (
  bundled: (entrypoints: readonly string[]) => Promise<Bun.BuildOutput>,
  entries: readonly string[],
): Promise<readonly Bundled[]> => {
  const each: Bundled[] = [];
  for (const entry of entries)
    each.push({ entries: [entry], built: await bundled([entry]) });
  return each;
};
