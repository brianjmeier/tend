import { mkdir, readdir, realpath, rm, stat } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

import { isRecord } from "../../../../packages/protocol/src/index";
import { thrownWords } from "../../../../packages/world/src/index";
import { entryName } from "../registry/index";
import { goneMethodNotes } from "../settings/old-calls";
import type { Build, BuiltEntry } from "./index";
import type { Point } from "./sdk";

export type Sdk = {
  readonly modules: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  readonly point: Point;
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

export const realBuild = (outdir: string, sdk: Sdk): Build => {
  const roots = new Map<string, string>();
  const sources = new Map(
    Object.entries(sdk.modules).map(([specifier, module]) => [
      specifier,
      sourceOf(specifier, module),
    ]),
  );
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
    roots.set(name, root);
    await pruned(outdir, roots);
    await mkdir(placed, { recursive: true, mode: 0o700 });
    const into = await realpath(placed);
    const within = [root, await realpath(root)];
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
        for (const [file, info] of Object.entries(output.metafile.outputs)) {
          if (info.entryPoint)
            origins.set(
              resolve(into, file),
              await physicalOf(resolve(info.entryPoint)),
            );
        }
      }
      for (const one of output.outputs.filter(
        (artifact) => artifact.kind === "entry-point",
      )) {
        const origin = origins.get(one.path);
        for (const entry of built.filter(
          (asked) => physical.get(asked) === origin,
        )) {
          const same = plain.get(physical.get(entry)!);
          if (same !== undefined && same !== entry) {
            found.set(entry, {
              kind: "refused",
              why: `is a link to ${entryName(root, same)}, which Tend already reads: remove the link`,
              needs: [],
            });
            continue;
          }
          const read = await imported(one.path, needs(entry));
          found.set(entry, read);
          if (folder.kind === "yours" && read.kind === "built")
            gone.push(
              ...goneMethodNotes(
                calledIn(read.module, relative(root, entry)),
                await one.text(),
              ),
            );
        }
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
      reads:
        folder.kind === "yours" && together.success
          ? readsOf(root, within, asked, together)
          : undefined,
      dependencies: [...dependencies],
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
