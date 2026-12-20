import { createHash } from "node:crypto";
import ts from "typescript";

import type { ShapesNow } from "./signature";

const PRINTED =
  ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias;

const named = /import\("([^"]+)"\)\.(\w+)|\b([A-Za-z_]\w*)\b/g;

export const exportedShapes = (
  root: string,
  entries: readonly string[],
): readonly ShapesNow[] => {
  const program = ts.createProgram([...entries], {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    skipLibCheck: true,
    types: [],
  });
  const checker = program.getTypeChecker();
  const own = (symbol: ts.Symbol): ts.Symbol =>
    symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;
  const ours = (symbol: ts.Symbol): boolean =>
    (symbol.declarations ?? []).some(
      (declaration) =>
        !program.isSourceFileDefaultLibrary(declaration.getSourceFile()) &&
        !declaration.getSourceFile().fileName.includes("/node_modules/"),
    );
  return entries.map((entry) => {
    const file = program.getSourceFile(entry);
    const module =
      file === undefined ? undefined : checker.getSymbolAtLocation(file);
    if (file === undefined || module === undefined)
      throw new Error(`${entry} has no module to read types from`);
    const exported = checker
      .getExportsOfModule(module)
      .map((symbol) => [symbol.name, own(symbol)] as const)
      .filter(([, symbol]) => (symbol.flags & ts.SymbolFlags.Type) !== 0);
    const shown = new Set(exported.map(([, symbol]) => symbol));
    const printed = (symbol: ts.Symbol): string => {
      const declaration = symbol.declarations?.find(
        (one) =>
          ts.isTypeAliasDeclaration(one) || ts.isInterfaceDeclaration(one),
      );
      const parameters =
        declaration?.typeParameters
          ?.map((parameter) => parameter.getText())
          .join(", ") ?? "";
      return `<${parameters}> ${checker.typeToString(checker.getDeclaredTypeOfSymbol(symbol), file, PRINTED)}`
        .replaceAll(`${root}/`, "")
        .replace(/\s+/g, " ");
    };
    const referenced = (text: string): readonly ts.Symbol[] =>
      [...text.matchAll(named)].flatMap(([, path, member, bare]) => {
        const source =
          path === undefined
            ? undefined
            : program.getSourceFile(`${root}/${path}.ts`);
        const from =
          source === undefined
            ? undefined
            : checker.getSymbolAtLocation(source);
        const found =
          bare !== undefined
            ? checker.resolveName(bare, file, ts.SymbolFlags.Type, false)
            : from === undefined || member === undefined
              ? undefined
              : checker
                  .getExportsOfModule(from)
                  .find((symbol) => symbol.name === member);
        return found === undefined ? [] : [own(found)];
      });
    const shapeOf = (symbol: ts.Symbol): string => {
      const seen = new Map<ts.Symbol, string>();
      const visit = (one: ts.Symbol): void => {
        if (
          seen.has(one) ||
          (one !== symbol && shown.has(one)) ||
          !ours(one) ||
          (one.flags & ts.SymbolFlags.Type) === 0
        )
          return;
        const text = printed(one);
        seen.set(one, text);
        referenced(text).forEach(visit);
      };
      visit(symbol);
      return createHash("sha256")
        .update([...seen.values()].join("\n"))
        .digest("hex")
        .slice(0, 16);
    };
    return exported
      .map(([name, symbol]) => [name, shapeOf(symbol)] as const)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  });
};
