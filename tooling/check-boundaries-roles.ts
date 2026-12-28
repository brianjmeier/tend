import type { Dirent } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import ts from "typescript";

export type RoleFilesystem = {
  readonly readdir: (
    path: string,
    options: { withFileTypes: true },
  ) => Promise<Dirent[]>;
  readonly readFile: (path: string, encoding: "utf8") => Promise<string>;
};

const ROLE_ROOTS = ["roles", "tests/own/roles"];

const TOOLKIT_ROOTS = ["toolkits", "tests/own/toolkits"];

const CALL_NAMED = /\\?`([a-z][a-z0-9-]*)\.([a-zA-Z][a-zA-Z0-9]*)\\?`/g;

const isSource = (name: string): boolean =>
  /\.tsx?$/.test(name) && !/\.test\.|\.d\.ts$/.test(name);

const sourcesUnder = async (
  files: RoleFilesystem,
  directory: string,
): Promise<readonly string[]> => {
  const entries = await files
    .readdir(directory, { withFileTypes: true })
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR")
        return [] as Dirent[];
      throw error;
    });
  const nested = await Promise.all(
    entries.map(async (entry): Promise<readonly string[]> => {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory())
        return entry.name === "node_modules" || entry.name.startsWith(".")
          ? []
          : sourcesUnder(files, path);
      return isSource(entry.name) ? [path] : [];
    }),
  );
  return nested.flat();
};

type Role = { readonly id: string; readonly home: string };

const roleOf = (root: string, rolesRoot: string, file: string): Role => {
  const [first] = relative(resolve(root, rolesRoot), file).split(sep);
  const id = (first ?? "").replace(/\.tsx?$/, "");
  const home =
    first !== undefined && /\.tsx?$/.test(first)
      ? file
      : resolve(root, rolesRoot, first ?? "");
  return { id, home };
};

const inside = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(`${folder}${sep}`);

type Source = { readonly path: string; readonly syntax: ts.SourceFile };

type Said = { readonly source: Source; readonly node: ts.Node };

type Sources = (path: string) => Promise<Source | null>;

const sourcesOf = (files: RoleFilesystem): Sources => {
  const read = new Map<string, Promise<Source | null>>();
  const load = async (path: string): Promise<Source | null> => {
    const text = await files
      .readFile(path, "utf8")
      .catch((error: NodeJS.ErrnoException) => {
        if (
          error.code === "ENOENT" ||
          error.code === "ENOTDIR" ||
          error.code === "EISDIR"
        )
          return null;
        throw error;
      });
    return text === null
      ? null
      : {
          path,
          syntax: ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true),
        };
  };
  return (path) => {
    const known = read.get(path) ?? load(path);
    read.set(path, known);
    return known;
  };
};

const firstOf = async (
  sources: Sources,
  paths: readonly string[],
): Promise<Source | null> => {
  const [path, ...rest] = paths;
  if (path === undefined) return null;
  return (await sources(path)) ?? firstOf(sources, rest);
};

const moduleAt = (
  sources: Sources,
  from: Source,
  specifier: string,
): Promise<Source | null> => {
  const target = resolve(dirname(from.path), specifier);
  return firstOf(
    sources,
    /\.tsx?$/.test(target)
      ? [target]
      : [
          `${target}.ts`,
          `${target}.tsx`,
          resolve(target, "index.ts"),
          resolve(target, "index.tsx"),
        ],
  );
};

type Declared = {
  readonly tools: readonly string[];
  readonly only: boolean;
  readonly carries: readonly string[];
  readonly words: readonly ts.Expression[];
};

const propertyOf = (
  literal: ts.ObjectLiteralExpression,
  name: string,
): ts.Expression | null => {
  const found = literal.properties.find(
    (one) =>
      ts.isPropertyAssignment(one) &&
      ts.isIdentifier(one.name) &&
      one.name.text === name,
  );
  return found !== undefined && ts.isPropertyAssignment(found)
    ? found.initializer
    : null;
};

const stringsOf = (node: ts.Expression | null): readonly string[] =>
  node !== null && ts.isArrayLiteralExpression(node)
    ? node.elements.flatMap((one) =>
        ts.isStringLiteral(one) ? [one.text] : [],
      )
    : [];

const declarationOf = (
  syntax: ts.SourceFile,
  name: string,
): ts.Expression | null => {
  let found: ts.Expression | null = null;
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer !== undefined
    )
      found = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(syntax);
  return found;
};

type Imported = { readonly specifier: string; readonly name: string | null };

const importedAs = (syntax: ts.SourceFile, local: string): Imported | null => {
  const found = syntax.statements.flatMap((statement): readonly Imported[] => {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      !statement.moduleSpecifier.text.startsWith(".")
    )
      return [];
    const specifier = statement.moduleSpecifier.text;
    const bindings = statement.importClause?.namedBindings;
    if (bindings === undefined) return [];
    if (ts.isNamespaceImport(bindings))
      return bindings.name.text === local ? [{ specifier, name: null }] : [];
    return bindings.elements
      .filter((element) => element.name.text === local)
      .map((element) => ({
        specifier,
        name: (element.propertyName ?? element.name).text,
      }));
  });
  return found[0] ?? null;
};

const wordsOf = async (
  sources: Sources,
  source: Source,
  node: ts.Expression,
  seen: Set<string>,
): Promise<readonly Said[]> => {
  if (
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isParenthesizedExpression(node)
  )
    return wordsOf(sources, source, node.expression, seen);
  const key = `${source.path}#${node.pos}`;
  if (seen.has(key)) return [];
  seen.add(key);
  const named = async (
    from: Source,
    name: string,
  ): Promise<readonly Said[]> => {
    const declared = declarationOf(from.syntax, name);
    return declared === null ? [] : wordsOf(sources, from, declared, seen);
  };
  const fromModule = async (
    specifier: string,
    name: string,
  ): Promise<readonly Said[]> => {
    const kept = await moduleAt(sources, source, specifier);
    return kept === null ? [] : named(kept, name);
  };
  if (ts.isIdentifier(node)) {
    if (declarationOf(source.syntax, node.text) !== null)
      return named(source, node.text);
    const imported = importedAs(source.syntax, node.text);
    return imported === null || imported.name === null
      ? []
      : fromModule(imported.specifier, imported.name);
  }
  if (
    ts.isPropertyAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    ts.isIdentifier(node.name)
  ) {
    const imported = importedAs(source.syntax, node.expression.text);
    return imported === null || imported.name !== null
      ? []
      : fromModule(imported.specifier, node.name.text);
  }
  if (ts.isArrayLiteralExpression(node))
    return (
      await Promise.all(
        node.elements.map((element) => wordsOf(sources, source, element, seen)),
      )
    ).flat();
  if (ts.isObjectLiteralExpression(node)) {
    const fields = ["description", "body"]
      .map((field) => propertyOf(node, field))
      .filter((field) => field !== null);
    return (
      await Promise.all(
        fields.map((field) => wordsOf(sources, source, field, seen)),
      )
    ).flat();
  }
  if (ts.isTemplateExpression(node)) {
    const spans = await Promise.all(
      node.templateSpans.map((span) =>
        wordsOf(sources, source, span.expression, seen),
      ),
    );
    return [{ source, node }, ...spans.flat()];
  }
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
    ? [{ source, node }]
    : [];
};

const declaredRole = (syntax: ts.SourceFile): Declared | null => {
  let found: Declared | null = null;
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "defineRole" &&
      node.arguments[0] !== undefined &&
      ts.isObjectLiteralExpression(node.arguments[0])
    ) {
      const literal = node.arguments[0];
      const skills = propertyOf(literal, "skills");
      const tools = propertyOf(literal, "tools");
      const only =
        tools !== null && ts.isObjectLiteralExpression(tools)
          ? propertyOf(tools, "only")
          : null;
      found = {
        tools: stringsOf(only ?? tools),
        only: only !== null,
        carries: stringsOf(propertyOf(literal, "carries")),
        words: skills === null ? [] : [skills],
      };
    }
    ts.forEachChild(node, visit);
  };
  visit(syntax);
  return found;
};

const baseToolkits = async (
  files: RoleFilesystem,
  root: string,
): Promise<readonly string[]> => {
  const sources = (
    await Promise.all(
      TOOLKIT_ROOTS.map((folder) => sourcesUnder(files, resolve(root, folder))),
    )
  ).flat();
  const found = await Promise.all(
    sources.map(async (file): Promise<readonly string[]> => {
      const text = await files.readFile(file, "utf8");
      if (!text.includes("defineToolkit")) return [];
      const syntax = ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        false,
      );
      const ids: string[] = [];
      const visit = (node: ts.Node): void => {
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === "defineToolkit" &&
          node.arguments[0] !== undefined &&
          ts.isObjectLiteralExpression(node.arguments[0])
        ) {
          const id = propertyOf(node.arguments[0], "id");
          const base = propertyOf(node.arguments[0], "base");
          if (
            id !== null &&
            ts.isStringLiteral(id) &&
            base !== null &&
            base.kind === ts.SyntaxKind.TrueKeyword
          )
            ids.push(id.text);
        }
        ts.forEachChild(node, visit);
      };
      visit(syntax);
      return ids;
    }),
  );
  return found.flat();
};

const lineAt = (syntax: ts.SourceFile, position: number): number =>
  syntax.getLineAndCharacterOfPosition(position).line + 1;

const ROLE_NAMES_NO_ROLE =
  "a role's words name no other role: what it hands on and who receives it is a toolkit's to say";

const ROLE_IMPORTS_NO_ROLE =
  "a role's file imports no other role's file: only a toolkit's file names two roles together";

const ROLE_IMPORTS_NO_TOOLKIT =
  "a role's file imports no toolkit's file, where its parts and code are: a role names tools by their call";

const unpickedWords = (call: string): string =>
  `names ${call}, which the role does not pick, carry or hold from a toolkit every role holds: a role's words name only the tools it is listed`;

const importsIn = (
  syntax: ts.SourceFile,
): readonly { readonly specifier: string; readonly at: number }[] => {
  const found: { specifier: string; at: number }[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier)
    )
      found.push({
        specifier: node.moduleSpecifier.text,
        at: node.getStart(syntax),
      });
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteral(node.arguments[0])
    )
      found.push({
        specifier: node.arguments[0].text,
        at: node.getStart(syntax),
      });
    ts.forEachChild(node, visit);
  };
  visit(syntax);
  return found;
};

type Placed = { readonly file: string; readonly role: Role };

export const checkRoles = async (
  root: string,
  files: RoleFilesystem,
): Promise<readonly string[]> => {
  const roleFiles = (
    await Promise.all(
      ROLE_ROOTS.map(async (folder) =>
        (await sourcesUnder(files, resolve(root, folder))).map((file) => ({
          folder,
          file,
        })),
      ),
    )
  ).flat();
  const roles: readonly Placed[] = roleFiles.map(({ folder, file }) => ({
    file,
    role: roleOf(root, folder, file),
  }));
  const ids = [...new Set(roles.map((one) => one.role.id))];
  const toolkitFolders = TOOLKIT_ROOTS.map((folder) => resolve(root, folder));
  const bases = await baseToolkits(files, root);
  const sources = sourcesOf(files);

  const importing = (
    { file, role }: Placed,
    syntax: ts.SourceFile,
  ): readonly string[] => {
    const name = relative(root, file);
    return importsIn(syntax)
      .filter(({ specifier }) => specifier.startsWith("."))
      .flatMap(({ specifier, at }) => {
        const target = resolve(dirname(file), specifier);
        const otherRole = roles.some(
          (other) =>
            other.role.id !== role.id &&
            (inside(target, other.role.home) ||
              inside(
                target.replace(/\.tsx?$/, ""),
                other.role.home.replace(/\.tsx?$/, ""),
              )),
        );
        const toolkit = toolkitFolders.some((folder) => inside(target, folder));
        return [
          ...(otherRole
            ? [
                `${name}:${lineAt(syntax, at)}: imports ${specifier}: ${ROLE_IMPORTS_NO_ROLE}`,
              ]
            : []),
          ...(toolkit
            ? [
                `${name}:${lineAt(syntax, at)}: imports ${specifier}: ${ROLE_IMPORTS_NO_TOOLKIT}`,
              ]
            : []),
        ];
      });
  };

  const saying = async (
    { role }: Placed,
    source: Source,
    declared: Declared,
  ): Promise<readonly string[]> => {
    const held = (call: string): boolean =>
      declared.tools.includes(call) ||
      [...declared.carries, ...(declared.only ? [] : bases)].some((toolkit) =>
        call.startsWith(`${toolkit}.`),
      );
    const others = ids.filter((id) => id !== role.id);
    const seen = new Set<string>();
    const said = (
      await Promise.all(
        declared.words.map((words) => wordsOf(sources, source, words, seen)),
      )
    ).flat();
    return said.flatMap(({ source: kept, node }) => {
      const name = relative(root, kept.path);
      const raw = node.getText(kept.syntax);
      const start = node.getStart(kept.syntax);
      const unpicked = [...raw.matchAll(CALL_NAMED)]
        .map((found) => ({
          call: `${found[1]}.${found[2]}`,
          at: found.index ?? 0,
        }))
        .filter(({ call }) => !held(call))
        .map(
          ({ call, at }) =>
            `${name}:${lineAt(kept.syntax, start + at)}: ${unpickedWords(call)}`,
        );
      const naming = others.flatMap((other) =>
        [
          ...raw.matchAll(
            new RegExp(
              `(?<![\\w-])${other.replace(/[-]/g, "\\-")}s?(?![\\w-]|\\.\\w)`,
              "gi",
            ),
          ),
        ].map(
          (found) =>
            `${name}:${lineAt(kept.syntax, start + (found.index ?? 0))}: names the role ${other}: ${ROLE_NAMES_NO_ROLE}`,
        ),
      );
      return [...unpicked, ...naming];
    });
  };

  const found = await Promise.all(
    roles.map(async (placed): Promise<readonly string[]> => {
      const source = await sources(placed.file);
      if (source === null) return [];
      const declared = declaredRole(source.syntax);
      return [
        ...importing(placed, source.syntax),
        ...(declared === null ? [] : await saying(placed, source, declared)),
      ];
    }),
  );
  return found.flat();
};
