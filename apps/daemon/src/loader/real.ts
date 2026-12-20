import { mkdir, readdir, realpath, rm, stat } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

import { thrownWords } from "../../../../packages/world/src/index";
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

const HASHED = /-[a-z0-9]+\.js$/;

const messageOf = (log: BuildMessage | ResolveMessage): string => {
  const at =
    log.position === null ? "" : `${log.position.file}:${log.position.line}: `;
  return `${at}${log.message}`;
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

const pluginOf = (
  sources: ReadonlyMap<string, string>,
  imports: Imports,
  roots: readonly string[],
): Bun.BunPlugin => ({
  name: "tend-sdk",
  setup(build) {
    build.onResolve({ filter: /^tend(\/.*)?$/ }, (args) => {
      if (!sources.has(args.path)) throw new Error(unheld(args.path));
      return { namespace: NAMESPACE, path: args.path };
    });
    build.onResolve({ filter: RELATIVE }, (args) => {
      const from = childIn(roots, args.importer);
      const to = childIn(roots, resolve(dirname(args.importer), args.path));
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
      return { kind: "built", entries: new Map(), notes };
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
    const plugin = pluginOf(sources, imports, within);
    const bundled = (
      entrypoints: readonly string[],
    ): Promise<Bun.BuildOutput> =>
      Bun.build({
        entrypoints: [...entrypoints],
        root,
        outdir: into,
        naming: "[dir]/[name]-[hash].[ext]",
        target: "bun",
        format: "esm",
        plugins: [plugin],
        throw: false,
      });
    const together = await bundled(entries);
    if (!together.success && folder.kind === "shipped")
      return { kind: "refused", why: together.logs.map(messageOf).join("; ") };
    const builds = together.success
      ? [{ entries, built: together }]
      : await aloneEach(bundled, entries);
    if (signal.aborted)
      return { kind: "refused", why: "the build was cancelled" };
    const needs = needsOf(imports, within, entries);
    const found = new Map<string, BuiltEntry>();
    for (const { entries: built, built: output } of builds) {
      if (!output.success)
        for (const entry of built)
          found.set(entry, {
            kind: "refused",
            why: output.logs.map(messageOf).join("; "),
            needs: needs(entry),
          });
      for (const one of output.outputs.filter(
        (artifact) => artifact.kind === "entry-point",
      )) {
        const entry = join(
          root,
          relative(into, one.path).replace(HASHED, ".ts"),
        );
        found.set(entry, await imported(one.path, needs(entry)));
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
    return { kind: "built", entries: found, notes };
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
