import type { Dirent } from "node:fs"
import { dirname, relative, resolve, sep } from "node:path"
import ts from "typescript"

export type RoleFilesystem = {
  readonly readdir: (path: string, options: { withFileTypes: true }) => Promise<Dirent[]>
  readonly readFile: (path: string, encoding: "utf8") => Promise<string>
}

const ROLE_ROOTS = ["roles", "tests/own/roles"]

const TOOLKIT_ROOTS = ["toolkits", "tests/own/toolkits"]

const CALL_NAMED = /\\?`([a-z][a-z0-9-]*)\.([a-zA-Z][a-zA-Z0-9]*)\\?`/g

const isSource = (name: string): boolean => /\.tsx?$/.test(name) && !/\.test\.|\.d\.ts$/.test(name)

const sourcesUnder = async (files: RoleFilesystem, directory: string): Promise<readonly string[]> => {
  const entries = await files.readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return [] as Dirent[]
    throw error
  })
  const nested = await Promise.all(
    entries.map(async (entry): Promise<readonly string[]> => {
      const path = resolve(directory, entry.name)
      if (entry.isDirectory()) return entry.name === "node_modules" || entry.name.startsWith(".") ? [] : sourcesUnder(files, path)
      return isSource(entry.name) ? [path] : []
    }),
  )
  return nested.flat()
}

type Role = { readonly id: string; readonly home: string }

const roleOf = (root: string, rolesRoot: string, file: string): Role => {
  const [first] = relative(resolve(root, rolesRoot), file).split(sep)
  const id = (first ?? "").replace(/\.tsx?$/, "")
  const home = first !== undefined && /\.tsx?$/.test(first) ? file : resolve(root, rolesRoot, first ?? "")
  return { id, home }
}

const inside = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}${sep}`)

type Declared = { readonly tools: readonly string[]; readonly carries: readonly string[]; readonly words: readonly ts.Node[] }

const propertyOf = (literal: ts.ObjectLiteralExpression, name: string): ts.Expression | null => {
  const found = literal.properties.find((one) => ts.isPropertyAssignment(one) && ts.isIdentifier(one.name) && one.name.text === name)
  return found !== undefined && ts.isPropertyAssignment(found) ? found.initializer : null
}

const stringsOf = (node: ts.Expression | null): readonly string[] => (node !== null && ts.isArrayLiteralExpression(node) ? node.elements.flatMap((one) => (ts.isStringLiteral(one) ? [one.text] : [])) : [])

const declarationOf = (syntax: ts.SourceFile, name: string): ts.Expression | null => {
  let found: ts.Expression | null = null
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer !== undefined) found = node.initializer
    ts.forEachChild(node, visit)
  }
  visit(syntax)
  return found
}

const wordsOf = (syntax: ts.SourceFile, node: ts.Expression): readonly ts.Node[] => {
  if (ts.isIdentifier(node)) {
    const declared = declarationOf(syntax, node.text)
    return declared === null ? [] : wordsOf(syntax, declared)
  }
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node) ? [node] : []
}

const declaredRole = (syntax: ts.SourceFile): Declared | null => {
  let found: Declared | null = null
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "defineRole" && node.arguments[0] !== undefined && ts.isObjectLiteralExpression(node.arguments[0])) {
      const literal = node.arguments[0]
      const skills = propertyOf(literal, "skills")
      const said = skills !== null && ts.isArrayLiteralExpression(skills) ? skills.elements.flatMap((skill) => (ts.isObjectLiteralExpression(skill) ? ["description", "body"].flatMap((field) => {
        const value = propertyOf(skill, field)
        return value === null ? [] : wordsOf(syntax, value)
      }) : [])) : []
      found = { tools: stringsOf(propertyOf(literal, "tools")), carries: stringsOf(propertyOf(literal, "carries")), words: said }
    }
    ts.forEachChild(node, visit)
  }
  visit(syntax)
  return found
}

const baseToolkits = async (files: RoleFilesystem, root: string): Promise<readonly string[]> => {
  const sources = (await Promise.all(TOOLKIT_ROOTS.map((folder) => sourcesUnder(files, resolve(root, folder))))).flat()
  const found = await Promise.all(
    sources.map(async (file): Promise<readonly string[]> => {
      const syntax = ts.createSourceFile(file, await files.readFile(file, "utf8"), ts.ScriptTarget.Latest, true)
      const ids: string[] = []
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "defineToolkit" && node.arguments[0] !== undefined && ts.isObjectLiteralExpression(node.arguments[0])) {
          const id = propertyOf(node.arguments[0], "id")
          const base = propertyOf(node.arguments[0], "base")
          if (id !== null && ts.isStringLiteral(id) && base !== null && base.kind === ts.SyntaxKind.TrueKeyword) ids.push(id.text)
        }
        ts.forEachChild(node, visit)
      }
      visit(syntax)
      return ids
    }),
  )
  return found.flat()
}

const lineAt = (syntax: ts.SourceFile, position: number): number => syntax.getLineAndCharacterOfPosition(position).line + 1

const ROLE_NAMES_NO_ROLE = "a role's words name no other role: what it hands on and who receives it is a toolkit's to say"

const ROLE_IMPORTS_NO_ROLE = "a role's file imports no other role's file: only a toolkit's file names two roles together"

const ROLE_IMPORTS_NO_TOOLKIT = "a role's file imports no toolkit's file, where its parts and code are: a role names tools by their call"

const unpickedWords = (call: string): string => `names ${call}, which the role does not pick, carry or hold from a toolkit every role holds: a role's words name only the tools it is listed`

const importsIn = (syntax: ts.SourceFile): readonly { readonly specifier: string; readonly at: number }[] => {
  const found: { specifier: string; at: number }[] = []
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) found.push({ specifier: node.moduleSpecifier.text, at: node.getStart(syntax) })
    ts.forEachChild(node, visit)
  }
  visit(syntax)
  return found
}

export const checkRoles = async (root: string, files: RoleFilesystem): Promise<readonly string[]> => {
  const roleFiles = (await Promise.all(ROLE_ROOTS.map(async (folder) => (await sourcesUnder(files, resolve(root, folder))).map((file) => ({ folder, file }))))).flat()
  const roles = roleFiles.map(({ folder, file }) => ({ file, role: roleOf(root, folder, file) }))
  const ids = [...new Set(roles.map((one) => one.role.id))]
  const toolkitFolders = TOOLKIT_ROOTS.map((folder) => resolve(root, folder))
  const bases = await baseToolkits(files, root)
  const violations: string[] = []
  for (const { file, role } of roles) {
    const name = relative(root, file)
    const text = await files.readFile(file, "utf8")
    const syntax = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    for (const { specifier, at } of importsIn(syntax)) {
      if (!specifier.startsWith(".")) continue
      const target = resolve(dirname(file), specifier)
      const otherRole = roles.some((other) => other.role.id !== role.id && (inside(target, other.role.home) || inside(target.replace(/\.tsx?$/, ""), other.role.home.replace(/\.tsx?$/, ""))))
      if (otherRole) violations.push(`${name}:${lineAt(syntax, at)}: imports ${specifier}: ${ROLE_IMPORTS_NO_ROLE}`)
      if (toolkitFolders.some((folder) => inside(target, folder))) violations.push(`${name}:${lineAt(syntax, at)}: imports ${specifier}: ${ROLE_IMPORTS_NO_TOOLKIT}`)
    }
    const declared = declaredRole(syntax)
    if (declared === null) continue
    const held = (call: string): boolean => declared.tools.includes(call) || [...declared.carries, ...bases].some((toolkit) => call.startsWith(`${toolkit}.`))
    const others = ids.filter((id) => id !== role.id)
    for (const words of declared.words) {
      const raw = words.getText(syntax)
      const start = words.getStart(syntax)
      for (const found of raw.matchAll(CALL_NAMED)) {
        const call = `${found[1]}.${found[2]}`
        if (!held(call)) violations.push(`${name}:${lineAt(syntax, start + (found.index ?? 0))}: ${unpickedWords(call)}`)
      }
      for (const other of others) {
        const naming = new RegExp(`(?<![\\w-])${other.replace(/[-]/g, "\\-")}s?(?![\\w-])`, "gi")
        for (const found of raw.matchAll(naming)) violations.push(`${name}:${lineAt(syntax, start + (found.index ?? 0))}: names the role ${other}: ${ROLE_NAMES_NO_ROLE}`)
      }
    }
  }
  return violations
}
