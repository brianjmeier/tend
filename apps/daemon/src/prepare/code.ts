import { dirname, relative, resolve } from "node:path";

import {
  isRecord,
  type BuildId,
} from "../../../../packages/protocol/src/index";
import {
  outputWords,
  thrownWords,
  type Files,
  type Output,
  type World,
} from "../../../../packages/world/src/index";
import { SDK_CONFIG, TSC, runtimeOf } from "../../../pack/src/index";
import type { Itself } from "../itself";
import {
  carriedBeside,
  isHeldWhole,
  treeAbove,
  type HeldSdk,
} from "../loader/sdk";
import { decoder, movedSource } from "../porting/sdk-moves";
import { entries, holdsCode } from "../registry/index";

export type Compiler = {
  readonly sdk: HeldSdk;
  readonly program: string;
  readonly env: readonly (readonly [string, string])[];
};

export type Against =
  | { readonly kind: "against"; readonly code: string }
  | { readonly kind: "previous"; readonly under: string };

type Diagnostic = {
  readonly file: string;
  readonly at: string;
  readonly code: string;
  readonly message: string;
};

// The two ways the compiler says that the SDK has no such export.
const NO_EXPORT =
  /^(?:Module )?'"tend(?:\/testing)?"' has no exported member (?:named )?'([^']+)'\./;

/** One error in the words a person reads, where the compiler's are cut by `short`. */
export const errorWords = (
  { at, code, message }: Diagnostic,
  short: (message: string) => string,
): string => {
  const missing = NO_EXPORT.exec(message)?.[1];
  return missing === undefined
    ? `${code} at ${at}: ${short(message)}`
    : `at ${at}: it imports ${missing}, which the new SDK does not have`;
};

export type Broken = {
  readonly file: string;
  readonly count: number;
  readonly first: Diagnostic;
};

export type Under =
  | { readonly kind: "compared" }
  | { readonly kind: "unknown"; readonly why: string };

export type CodeChecked =
  | { readonly kind: "fits" }
  | { readonly kind: "empty" }
  | { readonly kind: "kept"; readonly kept: number }
  | {
      readonly kind: "breaks";
      readonly broken: readonly Broken[];
      readonly under: Under;
    }
  | { readonly kind: "unknown"; readonly why: string };

export type Checking = {
  readonly moves: "apply" | "none";
  readonly compiler: Compiler;
  readonly against: Against;
  readonly build: BuildId;
  readonly folder: string;
  readonly work: string;
};

type Place = Pick<World, "files" | "processes" | "clock">;

type Unknown = Extract<CodeChecked, { readonly kind: "unknown" }>;

type Ran =
  | { readonly kind: "clean" }
  | { readonly kind: "errors"; readonly found: readonly Diagnostic[] }
  | Unknown;

type Baseline =
  { readonly kind: "found"; readonly found: readonly Diagnostic[] } | Unknown;

type Alias = { readonly pattern: string; readonly targets: readonly string[] };

export const BE_BUN = "BUN_BE_BUN";

export const CANDIDATE_WITHIN_MS = 3 * 60_000;

export const RUNNING_WITHIN_MS = 3 * 60_000;

export const PREVIOUS_CODE: readonly string[] = [
  "installs",
  "previous",
  "Tend.app",
  "Contents",
  "Resources",
  "code",
];

export const compilerOf = (itself: Itself): Compiler =>
  itself.kind === "compiled"
    ? {
        sdk: carriedBeside(itself.file, itself.sdk),
        program: runtimeOf(itself.file),
        env: [[BE_BUN, "1"]],
      }
    : { sdk: treeAbove(itself.entry), program: itself.runtime, env: [] };

const MOST_FILES = 5_000;

const MOST_BYTES = 16 * 1024 * 1024;

const MOST_WORDS = 300;

const MOST_UNSEEN = 3;

const MOST_MESSAGE = 160;

const SDK_TOKEN = "<the SDK>";

const OPTIONS = {
  noEmit: true,
  incremental: false,
  allowJs: true,
  checkJs: false,
  resolveJsonModule: true,
  allowImportingTsExtensions: true,
};

const SUPPORTED = /\.(tsx?|mts|cts|jsx?|mjs|cjs|json)$/;

const SCANNED = /\.(tsx?|mts|cts|jsx?|mjs|cjs)$/;

const EXTENSIONS = [
  ".ts",
  ".tsx",
  ".d.ts",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
];

const SWAPS: readonly (readonly [RegExp, readonly string[]])[] = [
  [/\.js$/, [".ts", ".tsx"]],
  [/\.jsx$/, [".tsx"]],
  [/\.mjs$/, [".mts"]],
  [/\.cjs$/, [".cts"]],
];

const CONDITIONS = ["types", "bun", "import", "default"];

const UNSEEN = new Set(["TS2307", "TS2792", "TS7016", "TS6053"]);

const IMPORTED = /\b(?:from|import|require)\s*\(?\s*["']([^"'\n]+)["']/g;

const REFERENCED = /<reference\s+path\s*=\s*["']([^"'\n]+)["']/g;

const HEAD = /^(.+)\((\d+),(\d+)\): error (TS\d+): (.*)$/;

const GLOBAL = /^error (TS\d+): (.*)$/;

const ELABORATION = /^\s+\S/;

class Unread extends Error {}

const unknown = (why: string): Unknown => ({ kind: "unknown", why });

export const clipped = (text: string, most: number): string =>
  text.length > most ? `${text.slice(0, most - 1)}…` : text;

const isOutside = (rel: string): boolean =>
  rel === ".." || rel.startsWith("../") || rel.startsWith("/");

const isRelative = (specifier: string): boolean =>
  specifier.startsWith("./") || specifier.startsWith("../");

const isSdkOwned = (pattern: string): boolean =>
  pattern === "tend" || pattern.startsWith("tend/");

const jsoncIn = (text: string, name: string): unknown => {
  try {
    return Bun.JSONC.parse(text);
  } catch {
    throw new Unread(`${name} does not read as JSON`);
  }
};

const specifiersIn = (text: string): readonly string[] => [
  ...[...text.matchAll(IMPORTED)].map((found) => found[1]!),
  ...[...text.matchAll(REFERENCED)].map((found) =>
    found[1]!.startsWith(".") ? found[1]! : `./${found[1]!}`,
  ),
];

const candidatesOf = (target: string): readonly string[] => [
  ...SWAPS.flatMap(([ending, into]) =>
    ending.test(target)
      ? into.map((extension) => target.replace(ending, extension))
      : [],
  ),
  ...(SUPPORTED.test(target) ? [target] : []),
  ...EXTENSIONS.map((extension) => `${target}${extension}`),
  ...EXTENSIONS.map((extension) => `${target}/index${extension}`),
];

const matchOf = (
  aliases: readonly Alias[],
  specifier: string,
): { readonly alias: Alias; readonly capture: string } | null => {
  const exact = aliases.find((alias) => alias.pattern === specifier);
  if (exact !== undefined) return { alias: exact, capture: "" };
  const starred = aliases.flatMap((alias) => {
    const parts = alias.pattern.split("*");
    if (parts.length !== 2) return [];
    const [prefix, suffix] = parts as [string, string];
    const fits =
      specifier.startsWith(prefix) &&
      specifier.endsWith(suffix) &&
      specifier.length >= prefix.length + suffix.length;
    return fits
      ? [
          {
            alias,
            prefix,
            capture: specifier.slice(
              prefix.length,
              specifier.length - suffix.length,
            ),
          },
        ]
      : [];
  });
  const longest = starred.sort(
    (one, other) => other.prefix.length - one.prefix.length,
  )[0];
  return longest === undefined
    ? null
    : { alias: longest.alias, capture: longest.capture };
};

const importTargetOf = (pattern: string, value: unknown): string => {
  const condition = isRecord(value)
    ? CONDITIONS.find((name) => typeof value[name] === "string")
    : undefined;
  const target =
    condition === undefined || !isRecord(value) ? value : value[condition];
  if (typeof target !== "string" || !target.startsWith("./"))
    throw new Unread(
      `package.json imports ${pattern} in a form this check does not read`,
    );
  return target;
};

type Folder = {
  readonly path: string;
  readonly root: string;
  readonly files: Files;
};

const inside = (folder: Folder, words: string, rel: string): string => {
  if (isOutside(rel)) throw new Unread(`${words}, outside ${folder.path}`);
  return rel;
};

const isPlain = async (folder: Folder, rel: string): Promise<boolean> => {
  const path = `${folder.path}/${rel}`;
  const found = await folder.files.kind(path);
  if (found.kind === "symlink")
    throw new Unread(`${rel} is a link, and this check follows none`);
  if (found.kind !== "file") return false;
  if ((await folder.files.canonicalize(path)) !== `${folder.root}/${rel}`)
    throw new Unread(
      `${rel} is reached through a link, and this check follows none`,
    );
  return true;
};

const textIn = async (folder: Folder, rel: string): Promise<string | null> =>
  (await isPlain(folder, rel))
    ? new TextDecoder().decode(await folder.files.read(`${folder.path}/${rel}`))
    : null;

const pathsIn = (folder: Folder, parsed: unknown): readonly Alias[] => {
  const options =
    isRecord(parsed) && isRecord(parsed.compilerOptions)
      ? parsed.compilerOptions
      : {};
  const base = typeof options.baseUrl === "string" ? options.baseUrl : ".";
  const paths = isRecord(options.paths) ? options.paths : {};
  return Object.entries(paths)
    .filter(([pattern]) => !isSdkOwned(pattern))
    .map(([pattern, targets]) => {
      if (
        !Array.isArray(targets) ||
        !targets.every((target) => typeof target === "string")
      )
        throw new Unread(
          `tsconfig.json maps ${pattern} in a form this check does not read`,
        );
      return {
        pattern,
        targets: targets.map((target: string) =>
          inside(
            folder,
            `tsconfig.json maps ${pattern} to ${target}`,
            relative(folder.path, resolve(folder.path, base, target)),
          ),
        ),
      };
    });
};

const importsIn = (folder: Folder, parsed: unknown): readonly Alias[] => {
  const imports =
    isRecord(parsed) && isRecord(parsed.imports) ? parsed.imports : {};
  return Object.entries(imports).map(([pattern, value]) => {
    const target = importTargetOf(pattern, value);
    return {
      pattern,
      targets: [
        inside(
          folder,
          `package.json imports ${pattern} as ${target}`,
          relative(folder.path, resolve(folder.path, target)),
        ),
      ],
    };
  });
};

const aliasesIn = async (folder: Folder): Promise<readonly Alias[]> => {
  const config = await textIn(folder, "tsconfig.json");
  const manifest = await textIn(folder, "package.json");
  return [
    ...(config === null
      ? []
      : pathsIn(folder, jsoncIn(config, "tsconfig.json"))),
    ...(manifest === null
      ? []
      : importsIn(folder, jsoncIn(manifest, "package.json"))),
  ];
};

const snapshot = async (
  folder: Folder,
  aliases: readonly Alias[],
  code: string | null,
  from: readonly string[],
): Promise<readonly string[]> => {
  const over = `${folder.path} reaches more than this check reads (${MOST_FILES} files or ${MOST_BYTES / 1024 / 1024} MB)`;
  const taken = new Set<string>();
  let needsPackages = false;
  let bytes = 0;
  const firstPlain = async (
    importer: string,
    specifier: string,
    target: string,
  ): Promise<string | null> => {
    if (isOutside(target))
      throw new Unread(
        `${importer} imports ${specifier}, which is outside ${folder.path}`,
      );
    for (const candidate of candidatesOf(target))
      if (await isPlain(folder, candidate)) return candidate;
    return null;
  };
  const resolved = async (
    importer: string,
    specifier: string,
  ): Promise<string | null> => {
    if (isRelative(specifier))
      return firstPlain(
        importer,
        specifier,
        relative(
          folder.path,
          resolve(folder.path, dirname(importer), specifier),
        ),
      );
    const match = matchOf(aliases, specifier);
    if (match === null) {
      if (
        !isSdkOwned(specifier) &&
        !specifier.includes(":") &&
        !specifier.startsWith("#")
      )
        needsPackages = true;
      return null;
    }
    for (const template of match.alias.targets) {
      const found = await firstPlain(
        importer,
        specifier,
        relative(
          folder.path,
          resolve(folder.path, template.replace("*", match.capture)),
        ),
      );
      if (found !== null) return found;
    }
    return null;
  };
  const take = async (rel: string): Promise<void> => {
    if (taken.has(rel)) return;
    taken.add(rel);
    if (taken.size > MOST_FILES) throw new Unread(over);
    const read = code === null ? `${folder.path}/${rel}` : `${code}/${rel}`;
    if (code !== null) {
      const copied = await folder.files.copyPrivate(
        `${folder.path}/${rel}`,
        read,
        MOST_BYTES - bytes,
      );
      if (copied.kind === "over") throw new Unread(over);
      bytes += copied.bytes;
    }
    if (!SCANNED.test(rel)) return;
    for (const specifier of specifiersIn(
      new TextDecoder().decode(await folder.files.read(read)),
    )) {
      const found = await resolved(rel, specifier);
      if (found !== null) await take(found);
    }
  };
  for (const rel of from) if (await isPlain(folder, rel)) await take(rel);
  const reached = [...taken].filter((rel) => SCANNED.test(rel));
  if (!needsPackages || code === null) return reached;
  const modules = `${folder.root}/node_modules`;
  if ((await folder.files.kind(modules)).kind !== "folder") return reached;
  // Keep package resolution outside the copy destination so a source path can never write through this link.
  await folder.files.symlink(modules, `${dirname(code)}/node_modules`);
  return reached;
};

type Snapped =
  | {
      readonly kind: "snapped";
      readonly entries: readonly string[];
      readonly reached: readonly string[];
      readonly aliases: readonly Alias[];
    }
  | Extract<CodeChecked, { readonly kind: "empty" | "unknown" }>;

const snapped = async (
  files: Files,
  path: string,
  code: string | null,
): Promise<Snapped> => {
  try {
    if (!(await holdsCode(files, path))) return { kind: "empty" };
    const found = (await entries(files, { kind: "yours", path })).map((entry) =>
      relative(path, entry),
    );
    if (found.length === 0) return { kind: "empty" };
    const folder = { path, root: await files.canonicalize(path), files };
    const aliases = await aliasesIn(folder);
    const reached = await snapshot(folder, aliases, code, found);
    return {
      kind: "snapped",
      entries: found.map((entry) => `${code}/${entry}`),
      reached,
      aliases,
    };
  } catch (error) {
    return unknown(
      error instanceof Unread ? error.message : thrownWords(error),
    );
  }
};

const sdkPathsOf = async (
  files: Files,
  root: string,
): Promise<Record<string, readonly string[]>> => {
  const parsed = jsoncIn(
    new TextDecoder().decode(await files.read(`${root}/${SDK_CONFIG}`)),
    `${root}/${SDK_CONFIG}`,
  );
  const options =
    isRecord(parsed) && isRecord(parsed.compilerOptions)
      ? parsed.compilerOptions
      : {};
  const base = resolve(
    root,
    typeof options.baseUrl === "string" ? options.baseUrl : ".",
  );
  const paths = isRecord(options.paths) ? options.paths : {};
  return Object.fromEntries(
    Object.entries(paths).map(([pattern, targets]) => [
      pattern,
      Array.isArray(targets)
        ? targets.map((target) => resolve(base, String(target)))
        : [],
    ]),
  );
};

const configOf = async (
  files: Files,
  root: string,
  snap: Extract<Snapped, { readonly kind: "snapped" }>,
  code: string,
): Promise<Uint8Array | Unknown> => {
  try {
    const aliased = snap.aliases.map(
      (alias) =>
        [
          alias.pattern,
          alias.targets.map((target) => `${code}/${target}`),
        ] as const,
    );
    const paths =
      aliased.length === 0
        ? {}
        : {
            paths: {
              ...(await sdkPathsOf(files, root)),
              ...Object.fromEntries(aliased),
            },
          };
    return new TextEncoder().encode(
      `${JSON.stringify({ extends: `${root}/${SDK_CONFIG}`, compilerOptions: { ...OPTIONS, ...paths }, files: snap.entries, include: [] }, null, 2)}\n`,
    );
  } catch (error) {
    return unknown(
      error instanceof Unread ? error.message : thrownWords(error),
    );
  }
};

const normalized = (message: string, root: string): string =>
  message.replaceAll(root, SDK_TOKEN);

const diagnosticsIn = (said: string, root: string): readonly Diagnostic[] => {
  const found: Diagnostic[] = [];
  for (const line of said.split("\n")) {
    const head = HEAD.exec(line);
    const global = GLOBAL.exec(line);
    const last = found.at(-1);
    if (head !== null)
      found.push({
        file: head[1]!,
        at: `${head[2]!}:${head[3]!}`,
        code: head[4]!,
        message: normalized(head[5]!, root),
      });
    else if (global !== null)
      found.push({
        file: "",
        at: "",
        code: global[1]!,
        message: normalized(global[2]!, root),
      });
    else if (last !== undefined && ELABORATION.test(line))
      found[found.length - 1] = {
        ...last,
        message: `${last.message}\n${normalized(line.trimEnd(), root)}`,
      };
  }
  return found;
};

const ranOf = (output: Output, code: string, root: string): Ran => {
  const found = diagnosticsIn(new TextDecoder().decode(output.stdout), root);
  const words = clipped(outputWords(output), MOST_WORDS);
  if (output.exit.kind !== "code")
    return unknown(`tsc did not finish: ${words}`);
  if (output.exit.code === 0 && found.length === 0) return { kind: "clean" };
  if (output.exit.code !== 1 && output.exit.code !== 2)
    return unknown(`tsc ended with exit ${output.exit.code}: ${words}`);
  if (found.length === 0)
    return unknown(`tsc found errors and named none: ${words}`);
  const outside = found.find(
    (one) =>
      one.file === "" || isOutside(relative(code, resolve(code, one.file))),
  );
  if (outside !== undefined)
    return unknown(
      `tsc found an error outside your folder, in ${clipped(outside.file || outside.code, MOST_WORDS)}`,
    );
  return {
    kind: "errors",
    found: found.map((one) => ({
      ...one,
      file: relative(code, resolve(code, one.file)),
    })),
  };
};

type Run = {
  readonly config: string;
  readonly bytes: Uint8Array;
  readonly code: string;
  readonly root: string;
  readonly within: number;
};

const ran = async (
  world: Place,
  compiler: Compiler,
  run: Run,
): Promise<Ran> => {
  await world.files.writePrivate(run.config, run.bytes);
  const stop = new AbortController();
  const timer = world.clock.setTimeout(() => stop.abort(), run.within);
  try {
    const output = await world.processes.run(
      {
        program: compiler.program,
        args: [
          `${compiler.sdk.root}/${TSC}`,
          "--project",
          run.config,
          "--pretty",
          "false",
        ],
        cwd: run.code,
        env: compiler.env,
        stdin: new Uint8Array(),
      },
      stop.signal,
    );
    if (stop.signal.aborted)
      return unknown(
        `tsc did not finish within ${run.within / 60_000} minutes`,
      );
    return ranOf(output, run.code, run.root);
  } finally {
    world.clock.clearTimeout(timer);
  }
};

const isPlainFile = async (files: Files, path: string): Promise<boolean> =>
  (await files.kind(path)).kind === "file";

const runningRootOf = async (
  files: Files,
  against: Against,
): Promise<{ readonly kind: "root"; readonly root: string } | Unknown> => {
  if (against.kind === "against") return { kind: "root", root: against.code };
  let at = against.under;
  for (const part of PREVIOUS_CODE) {
    at = `${at}/${part}`;
    const found = await files.kind(at);
    if (found.kind !== "folder")
      return unknown(
        `no running SDK was named, and ${at} is ${found.kind === "missing" ? "missing" : "not a plain folder"}`,
      );
  }
  return { kind: "root", root: at };
};

const baselineOf = async (
  world: Place,
  checking: Checking,
  snap: Extract<Snapped, { readonly kind: "snapped" }>,
  code: string,
): Promise<Baseline> => {
  const running = await runningRootOf(world.files, checking.against);
  if (running.kind === "unknown") return running;
  const { root } = running;
  if (resolve(root) === resolve(checking.compiler.sdk.root))
    return unknown(
      `${root} is the SDK this build carries, not the running build's`,
    );
  for (const path of [
    `${root}/${SDK_CONFIG}`,
    `${root}/packages/tend/src/index.ts`,
  ])
    if (!(await isPlainFile(world.files, path)))
      return unknown(`${path} is not a plain file`);
  const bytes = await configOf(world.files, root, snap, code);
  if (!(bytes instanceof Uint8Array)) return bytes;
  const found = await ran(world, checking.compiler, {
    config: `${checking.work}/running.tsconfig.json`,
    bytes,
    code,
    root,
    within: RUNNING_WITHIN_MS,
  });
  if (found.kind === "unknown") return found;
  return { kind: "found", found: found.kind === "errors" ? found.found : [] };
};

const keyOf = (one: Diagnostic): string =>
  JSON.stringify([one.file, one.code, one.message]);

const freshIn = (
  candidate: readonly Diagnostic[],
  running: readonly Diagnostic[],
): readonly Diagnostic[] => {
  const left = new Map<string, number>();
  for (const one of running)
    left.set(keyOf(one), (left.get(keyOf(one)) ?? 0) + 1);
  return candidate.filter((one) => {
    const held = left.get(keyOf(one)) ?? 0;
    if (held === 0) return true;
    left.set(keyOf(one), held - 1);
    return false;
  });
};

const brokenIn = (found: readonly Diagnostic[]): readonly Broken[] => {
  const byFile = new Map<string, Broken>();
  for (const one of found) {
    const was = byFile.get(one.file);
    byFile.set(
      one.file,
      was === undefined
        ? { file: one.file, count: 1, first: one }
        : { ...was, count: was.count + 1 },
    );
  }
  return [...byFile.values()];
};

const compared = (
  candidate: readonly Diagnostic[],
  baseline: Baseline,
): CodeChecked => {
  if (baseline.kind === "unknown")
    return { kind: "breaks", broken: brokenIn(candidate), under: baseline };
  const fresh = freshIn(candidate, baseline.found);
  if (fresh.length === 0) return { kind: "kept", kept: candidate.length };
  return {
    kind: "breaks",
    broken: brokenIn(fresh),
    under: { kind: "compared" },
  };
};

const unseenWords = (unseen: readonly Diagnostic[]): string => {
  const named = unseen
    .slice(0, MOST_UNSEEN)
    .map(
      (one) =>
        `${one.file} (${one.code} at ${one.at}: ${clipped(one.message, MOST_MESSAGE)})`,
    )
    .join("; ");
  const more =
    unseen.length > MOST_UNSEEN
      ? `; and ${unseen.length - MOST_UNSEEN} more`
      : "";
  const one = unseen.length === 1;
  return `${unseen.length} ${one ? "import" : "imports"} this check cannot see the types of, so errors that depend on ${one ? "it" : "them"} would stay hidden: ${named}${more}`;
};

export const reachedFrom = async (
  files: Files,
  folder: string,
): Promise<readonly string[] | null> => {
  const snap = await snapped(files, folder, null);
  return snap.kind === "snapped" ? snap.reached : null;
};

export const checkedCode = async (
  world: Place,
  checking: Checking,
): Promise<CodeChecked> => {
  const { compiler, build, folder, work } = checking;
  const code = `${work}/code`;
  const snap = await snapped(world.files, folder, code);
  if (snap.kind !== "snapped") return snap;
  if (!(await isHeldWhole(world.files, compiler.sdk)))
    return unknown(
      `the SDK in ${compiler.sdk.root} is not the one build ${build} was made with`,
    );
  if (checking.moves === "apply")
    for (const rel of snap.reached) {
      const copy = `${code}/${rel}`;
      const moved = movedSource(decoder.decode(await world.files.read(copy)));
      if (moved.moves.length > 0)
        await world.files.writePrivate(
          copy,
          new TextEncoder().encode(moved.text),
        );
    }
  const bytes = await configOf(world.files, compiler.sdk.root, snap, code);
  if (!(bytes instanceof Uint8Array)) return bytes;
  const candidate = await ran(world, compiler, {
    config: `${work}/candidate.tsconfig.json`,
    bytes,
    code,
    root: compiler.sdk.root,
    within: CANDIDATE_WITHIN_MS,
  });
  if (candidate.kind === "clean") return { kind: "fits" };
  if (candidate.kind === "unknown") return candidate;
  const unseen = candidate.found.filter((one) => UNSEEN.has(one.code));
  if (unseen.length > 0) return unknown(unseenWords(unseen));
  return compared(
    candidate.found,
    await baselineOf(world, checking, snap, code),
  );
};
