import ts from "typescript";

const FIELD_TAGS = new Set(["input", "textarea", "BaseNumberField.Input"]);

const OUTLINE_OFF = /\boutline-(none|hidden|0)\b/;

type Ring = "its own" | "its line" | "its box" | "none";

type Field = { readonly where: string; readonly ring: Ring };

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

const fieldsIn = (
  path: string,
  text: string,
  shared: ReadonlyMap<string, string>,
): readonly Field[] => {
  const file = parsed(path, text);
  const consts = new Map([...shared, ...constsOf(file)]);
  const found: Field[] = [];
  const visit = (node: ts.Node): void => {
    const opening = openingOf(node);
    const look =
      opening === null ? "" : classOf(opening.attributes, file, consts);
    if (
      opening !== null &&
      FIELD_TAGS.has(opening.tagName.getText(file)) &&
      OUTLINE_OFF.test(look)
    ) {
      const line =
        file.getLineAndCharacterOfPosition(opening.getStart(file)).line + 1;
      found.push({
        where: `${path}:${line}`,
        ring: ringOf(look, boxed(node, file, consts)),
      });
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
    for (const { where, ring } of fieldsIn(path, text, shared)) {
      if (ring === "none" || ring === "its own")
        problems.push(`${where}: the field has no visible focus line`);
      else if (path.startsWith("apps/app/src/comments/") && ring !== "its line")
        problems.push(`${where}: comment fields use FIELD_LINE_FOCUS`);
    }
    text.split("\n").forEach((line, index) => {
      if (
        /cx\([^)]*\bBOX_FOCUS_RING\b/.test(line) &&
        !/\bborder\b(?!-)/.test(line)
      )
        problems.push(`${path}:${index + 1}: the focus box needs a border`);
      if (
        /cx\([^)]*\bUNDERLINE_FOCUS_RING\b/.test(line) &&
        !/\bborder-b\b/.test(line)
      )
        problems.push(
          `${path}:${index + 1}: the focus underline needs a bottom border`,
        );
    });
  }
  return problems;
};
