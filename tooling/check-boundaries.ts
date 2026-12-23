import type { Dirent } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { resolve, relative, dirname } from "node:path";
import ts from "typescript";

import { checkRoles, type RoleFilesystem } from "./check-boundaries-roles";

export type BoundaryFilesystem = RoleFilesystem;
const nodeFilesystem: BoundaryFilesystem = {
  readdir: (path, options) => readdir(path, options),
  readFile: (path, encoding) => readFile(path, encoding),
};

export type BoundaryCheck = {
  readonly missing?: string;
  readonly violations: readonly string[];
  readonly modules: number;
};

export type ImportOf = {
  readonly specifier: string;
  readonly typeOnly: boolean;
};

export const importsOf = (syntax: ts.SourceFile): ImportOf[] => {
  const found: ImportOf[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const typeOnly = ts.isImportDeclaration(node)
        ? node.importClause?.isTypeOnly === true
        : node.isTypeOnly;
      found.push({ specifier: node.moduleSpecifier.text, typeOnly });
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      found.push({ specifier: node.argument.literal.text, typeOnly: true });
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]!)
    ) {
      found.push({
        specifier: (node.arguments[0] as ts.StringLiteral).text,
        typeOnly: false,
      });
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "require" &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]!)
    ) {
      found.push({
        specifier: (node.arguments[0] as ts.StringLiteral).text,
        typeOnly: false,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(syntax);
  return found;
};

const bindingsOf = (node: ts.ImportDeclaration): readonly string[] => {
  const clause = node.importClause;
  if (clause === undefined) return [];
  const own = clause.name === undefined ? [] : [clause.name.text];
  const bindings = clause.namedBindings;
  if (bindings === undefined) return own;
  if (ts.isNamespaceImport(bindings)) return [...own, bindings.name.text];
  return [...own, ...bindings.elements.map((element) => element.name.text)];
};

const madeFrom = (
  node: ts.Expression,
  bound: (binding: string) => readonly string[],
): readonly string[] => {
  const from = (inner: ts.Expression) => madeFrom(inner, bound);
  if (ts.isIdentifier(node)) return bound(node.text);
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isPropertyAccessExpression(node)
  )
    return from(node.expression);
  if (ts.isCallExpression(node) || ts.isNewExpression(node))
    return (node.arguments ?? []).flatMap(from);
  if (ts.isArrayLiteralExpression(node))
    return node.elements.flatMap((element) =>
      from(ts.isSpreadElement(element) ? element.expression : element),
    );
  if (ts.isConditionalExpression(node))
    return [...from(node.whenTrue), ...from(node.whenFalse)];
  if (!ts.isObjectLiteralExpression(node)) return [];
  return node.properties.flatMap((property): readonly string[] => {
    if (ts.isPropertyAssignment(property)) return from(property.initializer);
    if (ts.isShorthandPropertyAssignment(property))
      return bound(property.name.text);
    if (ts.isSpreadAssignment(property)) return from(property.expression);
    return [];
  });
};

export const reexportsOf = (syntax: ts.SourceFile): readonly string[] => {
  const kept = new Map<string, readonly string[]>(
    syntax.statements.flatMap((node) =>
      ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)
        ? bindingsOf(node).map(
            (binding) =>
              [
                binding,
                [(node.moduleSpecifier as ts.StringLiteral).text],
              ] as const,
          )
        : [],
    ),
  );
  const fromBinding = (binding: string): readonly string[] =>
    kept.get(binding) ?? [];
  return syntax.statements.flatMap((node): readonly string[] => {
    if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier)
    )
      return [node.moduleSpecifier.text];
    if (
      ts.isExportDeclaration(node) &&
      node.exportClause !== undefined &&
      ts.isNamedExports(node.exportClause)
    )
      return node.exportClause.elements.flatMap((element) =>
        fromBinding((element.propertyName ?? element.name).text),
      );
    if (ts.isExportAssignment(node))
      return madeFrom(node.expression, fromBinding);
    if (!ts.isVariableStatement(node)) return [];
    const made = node.declarationList.declarations.flatMap(
      (declaration): readonly string[] => {
        if (
          !ts.isIdentifier(declaration.name) ||
          declaration.initializer === undefined
        )
          return [];
        const specifiers = madeFrom(declaration.initializer, fromBinding);
        kept.set(declaration.name.text, specifiers);
        return specifiers;
      },
    );
    return node.modifiers?.some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    ) === true
      ? made
      : [];
  });
};

const THE_REPOSITORY = resolve(import.meta.dir, "..");

export type RenderRule = "drawings" | "host";
export type RenderCarried = Readonly<Record<RenderRule, readonly string[]>>;
export const RENDER_CARRIED_FILE = "tooling/render-carried.json";

const RENDER_RULES: readonly RenderRule[] = ["drawings", "host"];
const DESCRIPTIONS = "apps/app/src/descriptions/";
const SHIPPED = "apps/app/src/shipped/";
const isHost = (name: string): boolean =>
  name === "apps/app/src/garden-app.tsx" || name.startsWith(SHIPPED);
const SCREEN_FOLDERS = [
  "kit",
  "settings",
  "health",
  "archive",
  "spawn",
  "rename",
  "palette",
  "kit-page",
];
const RENDER_BREAKS: Readonly<
  Record<RenderRule, (name: string, target: string) => boolean>
> = {
  drawings: (name, target) =>
    (target.startsWith(`${DESCRIPTIONS}parts/`) ||
      target.startsWith(`${DESCRIPTIONS}region-kinds/`)) &&
    !name.startsWith(DESCRIPTIONS),
  host: (name, target) =>
    isHost(name) &&
    SCREEN_FOLDERS.some((folder) =>
      target.startsWith(`apps/app/src/${folder}/`),
    ),
};
const relaysPart = (name: string, target: string): boolean =>
  target.startsWith(`${DESCRIPTIONS}parts/`) &&
  name !== `${DESCRIPTIONS}drawn.tsx`;
const relaysKind = (name: string, target: string): boolean =>
  target.startsWith(`${DESCRIPTIONS}region-kinds/`) &&
  !name.startsWith(`${DESCRIPTIONS}region-kinds/`);
const relaysDrawing = (name: string, target: string): boolean =>
  name.startsWith(DESCRIPTIONS) &&
  !name.startsWith(`${DESCRIPTIONS}parts/`) &&
  (relaysPart(name, target) || relaysKind(name, target));
const RENDER_SAYS: Readonly<Record<RenderRule, string>> = {
  drawings: `a part's drawing is reached through ${DESCRIPTIONS}drawn.tsx alone, and a region kind only from inside ${DESCRIPTIONS}, where a part alone re-exports one; what something else needs too moves down to apps/app/src/kit/, and is never copied to get past this`,
  host: `the host and the descriptions Tend ships (${SHIPPED}) import no primitive (apps/app/src/kit/) and no screen's folder (${SCREEN_FOLDERS.filter((folder) => folder !== "kit").join(", ")})`,
};

const renderCarriedIn = async (
  root: string,
  files: BoundaryFilesystem,
): Promise<RenderCarried> => {
  const described = await files
    .readdir(resolve(root, DESCRIPTIONS), { withFileTypes: true })
    .then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return false;
        throw error;
      },
    );
  if (!described) return { drawings: [], host: [] };
  const text = await files
    .readFile(resolve(root, RENDER_CARRIED_FILE), "utf8")
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT")
        throw new Error(
          `${RENDER_CARRIED_FILE} is missing, and the repository carries its render layer's crossings there`,
        );
      throw error;
    });
  const read: unknown = JSON.parse(text);
  const shaped =
    typeof read === "object" &&
    read !== null &&
    Object.keys(read).sort().join() === [...RENDER_RULES].sort().join() &&
    RENDER_RULES.every((rule) => {
      const list: unknown = (read as Record<string, unknown>)[rule];
      return (
        Array.isArray(list) && list.every((one) => typeof one === "string")
      );
    });
  if (!shaped)
    throw new Error(
      `${RENDER_CARRIED_FILE} holds { ${RENDER_RULES.map((rule) => `"${rule}": ["from -> to", ...]`).join(", ")} } and nothing else`,
    );
  return read as RenderCarried;
};

const PROGRAM_VOCABULARY =
  /\b(extension_ui_request|extension_ui_response|agent_settled|agent_start|message_update|message_end|tool_execution_start|tool_execution_update|tool_execution_end|get_entries|get_messages|get_session_stats|get_available_models|get_available_thinking_levels|set_thinking_level|set_model|compaction_start|compaction_end|followUp|follow_up|steeringMessages|followUpMessages|assistantMessageEvent|toolcall_end|control_request|control_response|control_cancel_request|can_use_tool|set_permission_mode|compact_boundary|content_block_start|content_block_delta|content_block_stop|input_json_delta|stream_event|command_lifecycle|CLAUDE_CONFIG_DIR|session\/prompt|session\/update|session\/load|session\/request_permission|session\/set_config_option|agent_message_chunk|agent_thought_chunk|user_message_chunk|tool_call_update|available_commands_update|config_option_update|usage_update|OPENCODE_CONFIG_CONTENT)\b/g;
const PROGRAM_FREE_ROOTS = [
  "apps/daemon/src/conversations/",
  "apps/daemon/src/state/",
  "packages/protocol/src/",
];
const programWordsIn = (text: string): readonly string[] => [
  ...new Set([...text.matchAll(PROGRAM_VOCABULARY)].map((match) => match[1]!)),
];

const CLOUDFLARE_GLOBAL =
  /^(WebSocketPair|HTMLRewriter|caches|DurableObject\w*)$/;
const CLOUDFLARE_GLOBAL_TEXT =
  /\b(WebSocketPair|HTMLRewriter|caches|DurableObject\w*)\b/;

const isMemberName = (node: ts.Node): boolean => {
  const { parent } = node;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node)
    return !(
      ts.isIdentifier(parent.expression) &&
      parent.expression.text === "globalThis"
    );
  return (
    (ts.isPropertyAssignment(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isMethodDeclaration(parent)) &&
    parent.name === node
  );
};

const cloudflareGlobalsIn = (
  syntax: ts.SourceFile,
): { readonly word: string; readonly line: number }[] => {
  const found: { readonly word: string; readonly line: number }[] = [];
  const visit = (node: ts.Node): void => {
    const named = ts.isIdentifier(node) && !isMemberName(node);
    const indexed =
      ts.isStringLiteral(node) &&
      ts.isElementAccessExpression(node.parent) &&
      node.parent.argumentExpression === node;
    if ((named || indexed) && CLOUDFLARE_GLOBAL.test(node.text))
      found.push({
        word: node.text,
        line:
          syntax.getLineAndCharacterOfPosition(node.getStart(syntax)).line + 1,
      });
    ts.forEachChild(node, visit);
  };
  visit(syntax);
  return found;
};

export const checkBoundaries = async (
  root: string,
  files: BoundaryFilesystem = nodeFilesystem,
): Promise<BoundaryCheck> => {
  const sources: string[] = [];
  const skipped = (name: string) =>
    name.startsWith(".") ||
    ["node_modules", "dist", "gen", "target"].includes(name);
  const isSource = (name: string, path: string) =>
    /\.(ts|tsx)$/.test(name) &&
    !/\.test\.|\.gate\.|\.d\.ts$/.test(name) &&
    !path.includes("test-support");
  const visit = async (
    directory: string,
    entries: readonly Dirent[],
  ): Promise<readonly string[]> => {
    const nested = await Promise.all(
      entries
        .filter((one) => !skipped(one.name))
        .map(async (entry): Promise<readonly string[]> => {
          const path = resolve(directory, entry.name);
          if (entry.isDirectory())
            return visit(
              path,
              await files.readdir(path, { withFileTypes: true }),
            );
          return isSource(entry.name, path) ? [path] : [];
        }),
    );
    return nested.flat();
  };
  const walkRoot = async (
    name: string,
  ): Promise<{
    readonly exists: boolean;
    readonly paths: readonly string[];
  }> => {
    const directory = resolve(root, name);
    let entries: Dirent[];
    try {
      entries = await files.readdir(directory, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        return { exists: false, paths: [] };
      throw error;
    }
    return { exists: true, paths: await visit(directory, entries) };
  };
  const [
    appsWalk,
    packagesWalk,
    examplesWalk,
    toolingWalk,
    carried,
    roleViolationsPromise,
  ] = await Promise.all([
    walkRoot("apps"),
    walkRoot("packages"),
    walkRoot("examples"),
    walkRoot("tooling"),
    renderCarriedIn(root, files),
    Promise.resolve().then(() => checkRoles(root, files)),
  ]);
  const hasApps = appsWalk.exists;
  const hasPackages = packagesWalk.exists;
  sources.push(...appsWalk.paths, ...packagesWalk.paths);
  const runtimeOnly = [...examplesWalk.paths, ...toolingWalk.paths];
  if (!hasApps && !hasPackages)
    return {
      missing: `${root}: no apps/ or packages/ tree to check`,
      violations: [],
      modules: 0,
    };
  if (sources.length + runtimeOnly.length === 0)
    return {
      missing: `${root}: no source modules found under apps/, packages/, examples/ or tooling/`,
      violations: [],
      modules: 0,
    };
  const sourceSet = new Set(sources);
  const mermaidLoader = "packages/renderer/src/boards/mermaid-render.ts";
  const isMermaid = (specifier: string) =>
    specifier === "mermaid" ||
    specifier.startsWith("mermaid/") ||
    specifier.startsWith("@mermaid-js/");
  const graphLayout = "apps/app/src/descriptions/parts/graph/layout.ts";
  const isDagre = (specifier: string) => specifier.startsWith("@dagrejs/");
  const isReact = (specifier: string) =>
    ["react", "react-dom", "@openuidev/react-lang"].some(
      (name) => specifier === name || specifier.startsWith(`${name}/`),
    );
  const languageAdapter = "packages/kit/src/language.ts";
  const drawingAdapter = [
    "description.tsx",
    "drawn.tsx",
    "parts/drawing.tsx",
  ].map((file) => `apps/app/src/descriptions/${file}`);
  const isOpenUi = (specifier: string) => specifier.startsWith("@openuidev/");
  const readsOpenUi = (name: string) =>
    name === languageAdapter || drawingAdapter.includes(name);
  const openUiAlone = `OpenUI is read by ${languageAdapter} and drawn by apps/app/src/descriptions/description.tsx, drawn.tsx and parts/drawing.tsx alone, and this imports`;
  const isDrawing = (name: string) =>
    /^apps\/app\/src\/descriptions\/parts\/[^/]+\//.test(name);
  const kitInside = (target: string) =>
    target.startsWith("packages/kit/src/") &&
    target !== "packages/kit/src/index.ts" &&
    !target.startsWith("packages/kit/src/parts/");
  const drawingTakes = (name: string, imported: string) =>
    `${name}: a part's drawing takes what it needs from drawn() and the kit's index, and this imports ${imported}`;
  const carriedSdk = (name: string) =>
    [
      "packages/tend/src/",
      "packages/protocol/src/",
      "packages/world/src/",
    ].some((folder) => name.startsWith(folder));
  const leftBehind = (specifier: string) =>
    isOpenUi(specifier) || specifier === "zod" || specifier.startsWith("zod/");
  const sdkCarries = (name: string, imported: string) =>
    `${name}: the SDK is carried into a person's folder without the kit, OpenUI or zod, and this imports ${imported}`;
  const cloudflareAdapter = [
    "apps/relay/src/worker.ts",
    "apps/relay/src/alarm.ts",
  ];
  const theAdapter = `the relay's Cloudflare adapter (${cloudflareAdapter.join(", ")})`;
  const isCloudflare = (specifier: string) =>
    /^(cloudflare:|@cloudflare\/|wrangler(\/|$)|miniflare(\/|$))/.test(
      specifier,
    );
  const namesTheAdapter = (specifier: string) =>
    /(^|\/)apps\/relay\/src\/(worker|alarm)(\.ts)?$/.test(specifier);
  const violations: string[] = [];
  const graph = new Map<string, string[]>();
  const crossed: Record<RenderRule, Set<string>> = {
    drawings: new Set(),
    host: new Set(),
  };
  const spoken: string[] = [];
  const allFiles = [...sources, ...runtimeOnly];
  const readAll = await Promise.all(
    allFiles.map(
      async (file) => [file, await files.readFile(file, "utf8")] as const,
    ),
  );
  for (const [file, text] of readAll) {
    const name = relative(root, file);
    const words = PROGRAM_FREE_ROOTS.some((prefix) => name.startsWith(prefix))
      ? programWordsIn(text)
      : [];
    if (words.length > 0)
      spoken.push(
        `${name}: names an agent program's vocabulary (${words.join(", ")}); a program's words belong in its transport adapter`,
      );
    const needsCloudflare =
      !cloudflareAdapter.includes(name) && CLOUDFLARE_GLOBAL_TEXT.test(text);
    const syntax = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      needsCloudflare,
    );
    const edges: string[] = [];
    const needsReexports =
      name.startsWith(DESCRIPTIONS) &&
      !name.startsWith(`${DESCRIPTIONS}parts/`);
    const reexported = needsReexports
      ? new Set(reexportsOf(syntax))
      : new Set<string>();
    const check = (specifier: string, typeOnly: boolean) => {
      if (name.startsWith("packages/kit/") && isReact(specifier))
        violations.push(
          `${name}: the kit is read without React, and this imports ${specifier}`,
        );
      if (isOpenUi(specifier) && !readsOpenUi(name))
        violations.push(`${name}: ${openUiAlone} ${specifier}`);
      if (
        isDrawing(name) &&
        !isOpenUi(specifier) &&
        (specifier === "zod" || specifier.startsWith("zod/"))
      )
        violations.push(drawingTakes(name, specifier));
      if (carriedSdk(name) && leftBehind(specifier))
        violations.push(sdkCarries(name, specifier));
      if (isMermaid(specifier) && name !== mermaidLoader)
        violations.push(
          `${name}: only ${mermaidLoader} may import ${specifier}`,
        );
      if (isDagre(specifier) && name !== graphLayout)
        violations.push(`${name}: only ${graphLayout} may import ${specifier}`);
      const inAdapter = cloudflareAdapter.includes(name);
      if (isCloudflare(specifier) && !inAdapter)
        violations.push(`${name}: only ${theAdapter} may import ${specifier}`);
      if (
        !specifier.startsWith(".") &&
        namesTheAdapter(specifier) &&
        !inAdapter
      )
        violations.push(
          `${name}: imports ${specifier}, which only Cloudflare runs`,
        );
      if (!sourceSet.has(file)) return;
      if (
        specifier.startsWith("@tauri-apps/") &&
        !name.startsWith("apps/desktop/") &&
        !name.startsWith("apps/mobile/")
      )
        violations.push(`${name}: native implementation imports ${specifier}`);
      if (!specifier.startsWith(".")) return;
      const base = resolve(dirname(file), specifier);
      const target = [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        `${base}/index.ts`,
        `${base}/index.tsx`,
      ].find((path) => sourceSet.has(path));
      if (target === undefined) return;
      const targetName = relative(root, target);
      if (!typeOnly) edges.push(target);
      if (
        cloudflareAdapter.includes(targetName) &&
        !cloudflareAdapter.includes(name)
      )
        violations.push(
          `${name}: imports ${targetName}, which only Cloudflare runs`,
        );
      if (carriedSdk(name) && targetName.startsWith("packages/kit/"))
        violations.push(sdkCarries(name, targetName));
      if (isDrawing(name) && kitInside(targetName))
        violations.push(drawingTakes(name, targetName));
      for (const rule of RENDER_RULES)
        if (RENDER_BREAKS[rule](name, targetName))
          crossed[rule].add(`${name} -> ${targetName}`);
      if (reexported.has(specifier) && relaysDrawing(name, targetName))
        crossed.drawings.add(`${name} -> ${targetName}`);
      if (name.startsWith("packages/") && targetName.startsWith("apps/"))
        violations.push(
          `${name}: shared code imports application ${targetName}`,
        );
      if (
        name.startsWith("packages/kit/") &&
        targetName.startsWith("packages/renderer/")
      )
        violations.push(
          `${name}: public kit imports application renderer ${targetName}`,
        );
      if (
        name.startsWith("apps/daemon/") &&
        /^apps\/(desktop|mobile|relay)\//.test(targetName)
      )
        violations.push(
          `${name}: daemon imports another runtime ${targetName}`,
        );
      if (
        targetName.startsWith("packages/gardens/") &&
        /^(apps\/daemon|packages\/(protocol|tend|kit|boards))\//.test(name)
      )
        violations.push(
          `${name}: only the renderer draws the garden views, and this imports ${targetName}`,
        );
    };
    for (const { specifier, typeOnly } of importsOf(syntax))
      check(specifier, typeOnly);
    if (needsCloudflare)
      for (const { word, line } of cloudflareGlobalsIn(syntax))
        violations.push(
          `${name}:${line}: uses ${word}, a Cloudflare global only ${theAdapter} may use`,
        );
    if (sourceSet.has(file)) graph.set(file, edges);
  }
  violations.push(...spoken);
  for (const rule of RENDER_RULES) {
    const listed = new Set(carried[rule]);
    for (const [from, to] of [...crossed[rule]]
      .filter((one) => !listed.has(one))
      .map((one) => one.split(" -> ")))
      violations.push(`${from}: ${RENDER_SAYS[rule]}, and this imports ${to}`);
    for (const crossing of [...listed].filter((one) => !crossed[rule].has(one)))
      violations.push(
        `${RENDER_CARRIED_FILE}: ${rule} lists ${crossing}, which no longer crosses; take it off the list`,
      );
  }
  const phone = new Set(
    [
      "apps/app/src/phone/phone-app.tsx",
      "apps/app/src/garden-app.tsx",
      "apps/daemon/src/compose.ts",
    ].map((name) => resolve(root, name)),
  );
  for (const file of phone)
    for (const target of graph.get(file) ?? []) phone.add(target);
  for (const [file, text] of readAll) {
    if (!phone.has(file) || !/\bMac\b/.test(text)) continue;
    const name = relative(root, file);
    text.split("\n").forEach((line, index) => {
      const words =
        name === "packages/protocol/src/overlay.ts"
          ? line.replace("is the Mac's own", "")
          : line;
      if (/\bMac\b/.test(words))
        violations.push(
          `${name}:${index + 1}: phone-facing words call the computer a Mac`,
        );
    });
  }
  const complete = new Set<string>(),
    active = new Set<string>(),
    trail: string[] = [];
  const visitGraph = (file: string): void => {
    if (active.has(file)) {
      violations.push(
        `Runtime cycle: ${[...trail.slice(trail.indexOf(file)), file].map((path) => relative(root, path)).join(" -> ")}`,
      );
      return;
    }
    if (complete.has(file)) return;
    active.add(file);
    trail.push(file);
    for (const target of graph.get(file) ?? []) visitGraph(target);
    trail.pop();
    active.delete(file);
    complete.add(file);
  };
  for (const source of sources) visitGraph(source);
  violations.push(...roleViolationsPromise);
  return { violations, modules: sources.length + runtimeOnly.length };
};

if (import.meta.main) {
  const result = await checkBoundaries(
    resolve(process.argv[2] ?? THE_REPOSITORY),
  );
  if (result.missing !== undefined) {
    console.error(result.missing);
    process.exit(1);
  }
  if (result.violations.length) {
    console.error(result.violations.join("\n"));
    process.exitCode = 1;
  } else {
    console.log(
      `Architecture boundaries checked across ${result.modules} source modules.`,
    );
  }
}
