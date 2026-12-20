import ts from "typescript";

const FIELD_TAGS = new Set(["input", "textarea", "BaseNumberField.Input"]);

const OUTLINE_OFF = /\boutline-(none|hidden|0)\b/;

type Ring = "its own" | "its line" | "its box" | "none";

const constsOf = (file: ts.SourceFile): ReadonlyMap<string, string> =>
  new Map(
    file.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => [...statement.declarationList.declarations])
      .filter(
        (one) => ts.isIdentifier(one.name) && one.initializer !== undefined,
      )
      .map(
        (one) =>
          [
            (one.name as ts.Identifier).text,
            one.initializer!.getText(file),
          ] as const,
      ),
  );

const expanded = (
  text: string,
  consts: ReadonlyMap<string, string>,
  seen: ReadonlySet<string>,
): string => {
  const names = [...new Set(text.match(/\b[A-Z][A-Z_]+\b/g) ?? [])].filter(
    (name) => !seen.has(name),
  );
  return [
    text,
    ...names.map((name) =>
      expanded(consts.get(name) ?? "", consts, new Set([...seen, ...names])),
    ),
  ].join(" ");
};

const classOf = (
  attributes: ts.JsxAttributes,
  file: ts.SourceFile,
  consts: ReadonlyMap<string, string>,
): string => {
  const named = attributes.properties.find(
    (one) => ts.isJsxAttribute(one) && one.name.getText(file) === "className",
  );
  if (
    named === undefined ||
    !ts.isJsxAttribute(named) ||
    named.initializer === undefined
  )
    return "";
  return expanded(named.initializer.getText(file), consts, new Set());
};

const openingOf = (
  node: ts.Node,
): ts.JsxOpeningElement | ts.JsxSelfClosingElement | null => {
  if (ts.isJsxElement(node)) return node.openingElement;
  if (ts.isJsxSelfClosingElement(node)) return node;
  return null;
};

const boxed = (
  node: ts.Node,
  file: ts.SourceFile,
  consts: ReadonlyMap<string, string>,
): boolean => {
  const above = node.parent;
  if (above === undefined || ts.isSourceFile(above) || ts.isFunctionLike(above))
    return false;
  const opening = openingOf(above);
  if (
    opening !== null &&
    /\b(BOX|UNDERLINE)_FOCUS_RING\b/.test(
      classOf(opening.attributes, file, consts),
    )
  )
    return true;
  return boxed(above, file, consts);
};

const ringOf = (look: string, inBox: boolean): Ring => {
  if (/\bFIELD_LINE_FOCUS\b/.test(look)) return "its line";
  if (/\bFOCUS_RING\b/.test(look)) return "its own";
  if (inBox) return "its box";
  return "none";
};

const parsed = (path: string, text: string): ts.SourceFile =>
  ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );

const problemsIn = (
  path: string,
  text: string,
  shared: ReadonlyMap<string, string>,
): readonly string[] => {
  const file = parsed(path, text);
  const consts = new Map([...shared, ...constsOf(file)]);
  const found: string[] = [];
  const where = (node: ts.Node): string =>
    `${path}:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1}`;
  const visit = (node: ts.Node): void => {
    const opening = openingOf(node);
    const look =
      opening === null ? "" : classOf(opening.attributes, file, consts);
    if (
      opening !== null &&
      FIELD_TAGS.has(opening.tagName.getText(file)) &&
      OUTLINE_OFF.test(look)
    ) {
      const ring = ringOf(look, boxed(node, file, consts));
      if (ring === "none" || ring === "its own")
        found.push(`${where(opening)}: the field has no visible focus line`);
      else if (path.startsWith("apps/app/src/comments/") && ring !== "its line")
        found.push(`${where(opening)}: comment fields use FIELD_LINE_FOCUS`);
    }
    if (ts.isCallExpression(node) && node.expression.getText(file) === "cx") {
      const call = node.getText(file);
      if (/\bBOX_FOCUS_RING\b/.test(call) && !/\bborder\b(?!-)/.test(call))
        found.push(`${where(node)}: the focus box needs a border`);
      if (/\bUNDERLINE_FOCUS_RING\b/.test(call) && !/\bborder-b\b/.test(call))
        found.push(`${where(node)}: the focus underline needs a bottom border`);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
};

export const focusProblems = (
  sources: ReadonlyMap<string, string>,
): string[] => {
  const shared = new Map(
    ["apps/app/src/kit/primitives.tsx", "apps/app/src/kit/field.ts"].flatMap(
      (path) => [...constsOf(parsed(path, sources.get(path) ?? ""))],
    ),
  );
  const problems: string[] = [];
  for (const [path, text] of sources) {
    if (
      !path.startsWith("apps/app/src/") ||
      !path.endsWith(".tsx") ||
      path.includes(".test.")
    )
      continue;
    problems.push(...problemsIn(path, text, shared));
  }
  return problems;
};
