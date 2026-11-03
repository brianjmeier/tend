import ts from "typescript"
import { expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"

const directory = resolve(import.meta.dir, "../../examples/stations/brian/lib/pr-station")

test("PR policy and view can be imported without a dependency cycle", async () => {
  const imports = async (file: string) => {
    const source = ts.createSourceFile(file, await readFile(resolve(directory, file), "utf8"), ts.ScriptTarget.Latest)
    return source.statements.flatMap(statement => {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) return []
      if (statement.moduleSpecifier === undefined || !ts.isStringLiteral(statement.moduleSpecifier)) return []
      if (ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly) return []
      if (ts.isExportDeclaration(statement) && statement.isTypeOnly) return []
      const path = statement.moduleSpecifier.text
      return /^\.\/(?!lib\/)[^/.]+$/.test(path) ? [`${path.slice(2)}.ts`] : []
    })
  }
  const cycles = async (file: string, path: readonly string[]): Promise<string[][]> => {
    if (path.includes(file)) return [[...path, file]]
    const next = [...path, file]
    const dependencies = await imports(file)
    const found = await Promise.all(dependencies.map(dependency => cycles(dependency, next)))
    return found.flat()
  }
  expect(await cycles("policy.ts", [])).toEqual([])
})
