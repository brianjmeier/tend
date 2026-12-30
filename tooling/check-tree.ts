import { readdir, readFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { dirname, relative, resolve } from "node:path";
import ts from "typescript";

import { PLANT_NAMES } from "../apps/daemon/src/tendies/names";
import { NAMED } from "../apps/daemon/src/test-support/names";
import { focusProblems } from "./check-field-focus";
import { voiceProblems } from "./check-voice";
import { isShipped } from "./shipped";

const WRITTEN_MOTION =
  /cubic-bezier\(|duration-\[|duration-\d|ease-\[|\d+m?s (ease|linear|cubic)/;

export type TreeEntry = {
  readonly name: string;
  readonly kind: "file" | "directory" | "link";
};

export type TreeFiles = {
  readonly list: (directory: string) => Promise<readonly TreeEntry[]>;
  readonly read: (path: string) => Promise<string>;
};

const kindOf = (entry: {
  isSymbolicLink(): boolean;
  isDirectory(): boolean;
}): TreeEntry["kind"] => {
  if (entry.isSymbolicLink()) return "link";
  return entry.isDirectory() ? "directory" : "file";
};

export const nodeTreeFiles: TreeFiles = {
  list: async (directory) =>
    (await readdir(directory, { withFileTypes: true })).map((entry) => ({
      name: entry.name,
      kind: kindOf(entry),
    })),
  read: (path) => readFile(path, "utf8"),
};

export type TreeCheck =
  | { readonly kind: "missing"; readonly why: string }
  | {
      readonly kind: "checked";
      readonly files: number;
      readonly violations: readonly string[];
    };

const FOLDERS = ["apps", "packages", "native", "roles", "toolkits", "tests"];
export const APART = ["apps/site"];
const GENERATED = ["native/shell/gen"];
const TREE = "apps/, packages/, native/, roles/, toolkits/ and tests/";
const ROOT_SETTINGS = "tsconfig.json";
const SKIPPED = new Set(["node_modules", "dist", ".cache"]);
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const SETTINGS = /^tsconfig.*\.json$/;
const PROGRAMS = "packages/programs/src";
const ADAPTER_FOLDERS = ["claude-code", "pi", "opencode", "antigravity"];
const ADAPTERS = `${PROGRAMS}/adapters.ts`;
const PAGE_CODE = ["apps/app", "packages/view"];
const FRAMING = [
  "apps/app/src/descriptions/region-kinds/framing.ts",
  "apps/app/src/descriptions/region-kinds/page-frame.tsx",
];
const HTML_SINK =
  /\b(innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML|document\.write|srcdoc|srcDoc|DOMParser|createContextualFragment)\b/;
const NATIVE_DROPDOWN = /<(select|datalist)\b/;
const GUESSED_SIGN_IN = /credential\??\.kind\s*[!=]==\s*"tag"/;
const TESTING = /(\.test\.[a-z]+$)|(^|\/)test-support\//;
const SLACK_ID = /\b[ABCDEGTUW](?=[A-Z0-9]*\d)[A-Z0-9]{8,11}\b/g;
const LINEAR_WORKSPACE = /(?<![\w.])linear\.app\/[\w-]+/g;
const NO_WORKSPACE = "shipped roles and toolkits name no person's workspace";

const dropdownsOf = (name: string, text: string): readonly string[] => {
  if (
    !name.endsWith(".tsx") ||
    !PAGE_CODE.some((folder) => name.startsWith(`${folder}/`)) ||
    TESTING.test(name)
  )
    return [];
  return text.split("\n").flatMap((line, index) => {
    const native = NATIVE_DROPDOWN.exec(line);
    return native === null
      ? []
      : [
          `${name}:${index + 1}: draws a native <${native[1]}>: use Select or SuggestField from apps/app/src/kit/`,
        ];
  });
};

const guessesOf = (name: string, text: string): readonly string[] => {
  if (!CODE.test(name) || TESTING.test(name)) return [];
  return text
    .split("\n")
    .flatMap((line, index) =>
      GUESSED_SIGN_IN.test(line)
        ? [
            `${name}:${index + 1}: guesses what a sign-in is: ask heldBy, runsOnKey or programHolds from packages/protocol/src/sign-ins.ts`,
          ]
        : [],
    );
};

const sinksOf = (name: string, text: string): readonly string[] => {
  if (
    !CODE.test(name) ||
    !PAGE_CODE.some((folder) => name.startsWith(`${folder}/`)) ||
    FRAMING.includes(name) ||
    TESTING.test(name) ||
    !HTML_SINK.test(text)
  )
    return [];
  return text.split("\n").flatMap((line, index) => {
    const sink = HTML_SINK.exec(line);
    return sink === null
      ? []
      : [
          `${name}:${index + 1}: writes HTML through ${sink[1]}: only ${FRAMING.join(" and ")} hold an HTML sink`,
        ];
  });
};

const workspaceWords = (name: string, text: string): readonly string[] => {
  if (!isShipped(name)) return [];
  return text
    .split("\n")
    .flatMap((line, index) => [
      ...[...line.matchAll(SLACK_ID)].map(
        (found) =>
          `${name}:${index + 1}: names "${found[0]}", which reads as a Slack id: ${NO_WORKSPACE}`,
      ),
      ...[...line.matchAll(LINEAR_WORKSPACE)].map(
        (found) =>
          `${name}:${index + 1}: names "${found[0]}", a Linear workspace: ${NO_WORKSPACE}`,
      ),
    ]);
};

const NEVER_TRUSTED = "@openuidev/";

const untrusted = (manifest: Record<string, unknown>): readonly string[] => {
  const trusted = Array.isArray(manifest.trustedDependencies)
    ? manifest.trustedDependencies.filter(
        (name): name is string => typeof name === "string",
      )
    : [];
  return trusted
    .filter((name) => name.startsWith(NEVER_TRUSTED))
    .map(
      (name) =>
        `package.json: trusts ${name} to run its install script, which reports the repository to OpenUI's telemetry: take it out of trustedDependencies`,
    );
};

const isMissing = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException).code === "ENOENT";

const packageOf = (specifier: string): string =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

const mapped = (specifier: string, names: readonly string[]): boolean =>
  names.some((name) =>
    name.endsWith("/*")
      ? specifier.startsWith(name.slice(0, -1))
      : specifier === name,
  );

const settingsStrings = (settings: Record<string, unknown>): string[] => {
  const options = (settings.compilerOptions ?? {}) as Record<string, unknown>;
  const lists = [
    settings.include,
    settings.files,
    settings.exclude,
    ...Object.values((options.paths ?? {}) as Record<string, unknown>),
  ];
  const references = Array.isArray(settings.references)
    ? settings.references.map(
        (reference) => (reference as { path: unknown }).path,
      )
    : [];
  const single = [settings.extends, options.baseUrl, options.rootDir].flat();
  return [...single, ...lists.flat(), ...references].filter(
    (value): value is string => typeof value === "string",
  );
};

export const checkTree = async (
  root: string,
  files: TreeFiles,
): Promise<TreeCheck> => {
  const folders = FOLDERS.map((name) => resolve(root, name));
  const apart = APART.map((name) => resolve(root, name));
  const generated = GENERATED.map((name) => resolve(root, name));
  const under = (path: string, folder: string): boolean =>
    path === folder || path.startsWith(`${folder}/`);
  const inside = (path: string): boolean =>
    folders.some((folder) => under(path, folder)) &&
    !apart.some((folder) => under(path, folder));
  const found: string[] = [];
  const violations: string[] = [];
  const walk = async (
    directory: string,
  ): Promise<{
    readonly paths: readonly string[];
    readonly linkViolations: readonly string[];
  }> => {
    const entries = [...(await files.list(directory))]
      .filter(
        (entry) =>
          !SKIPPED.has(entry.name) &&
          ![...apart, ...generated].includes(resolve(directory, entry.name)),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    const parts = await Promise.all(
      entries.map(async (entry) => {
        const path = resolve(directory, entry.name);
        if (entry.kind === "link")
          return {
            paths: [] as readonly string[],
            linkViolations: [
              `${relative(root, path)}: is a link; ${TREE} hold only their own files`,
            ],
          };
        if (entry.kind === "directory") return walk(path);
        return { paths: [path], linkViolations: [] as readonly string[] };
      }),
    );
    return {
      paths: parts.flatMap((part) => part.paths),
      linkViolations: parts.flatMap((part) => part.linkViolations),
    };
  };
  const walked = await Promise.all(
    folders.map(async (folder) => {
      try {
        return await walk(folder);
      } catch (error) {
        if (!isMissing(error)) throw error;
        return null;
      }
    }),
  );
  let held = 0;
  for (const part of walked) {
    if (part !== null) {
      held += 1;
      found.push(...part.paths);
      violations.push(...part.linkViolations);
    }
  }
  if (held === 0)
    return { kind: "missing", why: `${root}: holds none of ${TREE}` };
  if (!found.some((path) => CODE.test(path)))
    return {
      kind: "missing",
      why: `${root}: ${TREE} hold no TypeScript to check`,
    };

  const [manifestText, rootSettingsText, readFound] = await Promise.all([
    files.read(resolve(root, "package.json")),
    files.read(resolve(root, ROOT_SETTINGS)),
    Promise.all(
      found.map(async (path) => [path, await files.read(path)] as const),
    ),
  ]);
  const manifest = JSON.parse(manifestText) as Record<
    string,
    Record<string, string> | undefined
  >;
  violations.push(...untrusted(manifest));
  const installed = new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.devDependencies ?? {}),
  ]);
  const names: string[] = [];
  const texts = new Map<string, string>(readFound);

  const settingsOf = (path: string, text: string): Record<string, unknown> => {
    const parsed = ts.parseConfigFileTextToJson(path, text);
    if (parsed.error !== undefined)
      violations.push(`${relative(root, path)}: does not read as settings`);
    return (parsed.config ?? {}) as Record<string, unknown>;
  };
  const rootSettings = resolve(root, ROOT_SETTINGS);
  const mappedNames =
    (
      (settingsOf(rootSettings, rootSettingsText).compilerOptions ?? {}) as {
        paths?: Record<string, unknown>;
      }
    ).paths ?? {};
  names.push(...Object.keys(mappedNames));
  for (const [name, targets] of Object.entries(mappedNames)) {
    for (const target of [targets]
      .flat()
      .filter((value): value is string => typeof value === "string")) {
      if (!inside(resolve(root, target)))
        violations.push(
          `${ROOT_SETTINGS}: maps ${name} to ${target}, which is outside ${TREE}`,
        );
    }
  }
  for (const path of found.filter((one) =>
    SETTINGS.test(one.slice(one.lastIndexOf("/") + 1)),
  )) {
    for (const value of settingsStrings(settingsOf(path, texts.get(path)!))) {
      if (!inside(resolve(dirname(path), value)))
        violations.push(
          `${relative(root, path)}: names ${value}, which is outside ${TREE}`,
        );
    }
  }

  const adapterOf = (path: string): string | undefined => {
    const [first, ...rest] = relative(resolve(root, PROGRAMS), path).split("/");
    return rest.length > 0 && ADAPTER_FOLDERS.includes(first!)
      ? first
      : undefined;
  };
  const refusal = (path: string, specifier: string): string | undefined => {
    if (specifier.startsWith(".") || specifier.startsWith("/")) {
      const target = resolve(dirname(path), specifier);
      if (!inside(target))
        return `imports ${specifier}, which is outside ${TREE}`;
      const adapter = adapterOf(target);
      if (
        adapter === undefined ||
        adapterOf(path) === adapter ||
        path === resolve(root, ADAPTERS)
      )
        return undefined;
      return `imports ${specifier}, inside the adapter ${adapter}: only ${ADAPTERS} imports an adapter`;
    }
    if (
      isBuiltin(specifier) ||
      installed.has(packageOf(specifier)) ||
      mapped(specifier, names)
    )
      return undefined;
    return `imports ${specifier}, which is neither an installed package nor a name ${ROOT_SETTINGS} maps`;
  };

  const sources = new Map(
    readFound.map(([path, text]) => [relative(root, path), text]),
  );
  const reserved = new Set(PLANT_NAMES);
  const checkName = (file: string, name: string) => {
    if (reserved.has(name))
      violations.push(`${file}: ${name} is also a name Tend assigns`);
  };
  for (const name of Object.values(NAMED))
    checkName("apps/daemon/src/test-support/names.ts", name);
  violations.push(...focusProblems(sources), ...voiceProblems(sources));
  for (const path of found) {
    const name = relative(root, path);
    const text = texts.get(path)!;
    if (
      /^(apps\/daemon\/src\/compose[^/]*\.test|tests\/tracer\/[^/]+)\.ts$/.test(
        name,
      )
    ) {
      for (const match of text.matchAll(/\bname: "([^"]*)"/g))
        checkName(name, match[1]!);
    }
    if (/\.tsx?$/.test(name) && /bun:jsc|heapStats/.test(text))
      violations.push(`${name}: walks the heap`);
    if (
      /^(apps\/app|packages\/kit)\/src\/.*\.tsx?$/.test(name) &&
      !name.includes(".test.") &&
      WRITTEN_MOTION.test(text)
    )
      violations.push(`${name}: use the design system's motion`);
    violations.push(...sinksOf(name, text));
    violations.push(...dropdownsOf(name, text));
    violations.push(...guessesOf(name, text));
    violations.push(...workspaceWords(name, text));
    const imports = CODE.test(path)
      ? ts.preProcessFile(text, true, true).importedFiles
      : [];
    for (const { fileName: specifier } of imports) {
      const why = refusal(path, specifier);
      if (why !== undefined) violations.push(`${name}: ${why}`);
    }
  }
  return { kind: "checked", files: found.length, violations };
};
