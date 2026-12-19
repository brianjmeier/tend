import { expect, test } from "bun:test"
import ts from "typescript"

import { BOX_FOCUS_RING, FIELD_LINE_FOCUS } from "./primitives"

const SOURCE = new URL("../", import.meta.url).pathname

const FIELD_TAGS = new Set(["input", "textarea", "BaseNumberField.Input"])

const OUTLINE_OFF = /\boutline-(none|hidden|0)\b/

type Ring = "its own" | "its line" | "its box" | "none"

type Field = { readonly where: string; readonly ring: Ring }

const constsOf = (file: ts.SourceFile): ReadonlyMap<string, string> =>
  new Map(
    file.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => [...statement.declarationList.declarations])
      .filter((one) => ts.isIdentifier(one.name) && one.initializer !== undefined)
      .map((one) => [(one.name as ts.Identifier).text, one.initializer!.getText(file)] as const),
  )

const expanded = (text: string, consts: ReadonlyMap<string, string>, seen: ReadonlySet<string>): string => {
  const names = [...new Set(text.match(/\b[A-Z][A-Z_]+\b/g) ?? [])].filter((name) => !seen.has(name))
  return [text, ...names.map((name) => expanded(consts.get(name) ?? "", consts, new Set([...seen, ...names])))].join(" ")
}

const classOf = (attributes: ts.JsxAttributes, file: ts.SourceFile, consts: ReadonlyMap<string, string>): string => {
  const named = attributes.properties.find((one) => ts.isJsxAttribute(one) && one.name.getText(file) === "className")
  if (named === undefined || !ts.isJsxAttribute(named) || named.initializer === undefined) return ""
  return expanded(named.initializer.getText(file), consts, new Set())
}

const openingOf = (node: ts.Node): ts.JsxOpeningElement | ts.JsxSelfClosingElement | null => {
  if (ts.isJsxElement(node)) return node.openingElement
  if (ts.isJsxSelfClosingElement(node)) return node
  return null
}

const boxed = (node: ts.Node, file: ts.SourceFile, consts: ReadonlyMap<string, string>): boolean => {
  const above = node.parent
  if (above === undefined || ts.isSourceFile(above) || ts.isFunctionLike(above)) return false
  const opening = openingOf(above)
  if (opening !== null && /\b(BOX|UNDERLINE)_FOCUS_RING\b/.test(classOf(opening.attributes, file, consts))) return true
  return boxed(above, file, consts)
}

const ringOf = (look: string, inBox: boolean): Ring => {
  if (/\bFIELD_LINE_FOCUS\b/.test(look)) return "its line"
  if (/\bFOCUS_RING\b/.test(look)) return "its own"
  if (inBox) return "its box"
  return "none"
}

const parsed = (path: string, text: string): ts.SourceFile => ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

const fieldsIn = (path: string, text: string, shared: ReadonlyMap<string, string>): readonly Field[] => {
  const file = parsed(path, text)
  const consts = new Map([...shared, ...constsOf(file)])
  const found: Field[] = []
  const visit = (node: ts.Node): void => {
    const opening = openingOf(node)
    const look = opening === null ? "" : classOf(opening.attributes, file, consts)
    if (opening !== null && FIELD_TAGS.has(opening.tagName.getText(file)) && OUTLINE_OFF.test(look)) {
      const line = file.getLineAndCharacterOfPosition(opening.getStart(file)).line + 1
      found.push({ where: `${path.slice(SOURCE.length)}:${line}`, ring: ringOf(look, boxed(node, file, consts)) })
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

const fields = async (): Promise<readonly Field[]> => {
  const paths = [...new Bun.Glob("**/*.tsx").scanSync(SOURCE)].filter((path) => !path.includes(".test.")).map((path) => `${SOURCE}${path}`)
  const texts = await Promise.all(paths.map(async (path) => [path, await Bun.file(path).text()] as const))
  const kitField = `${SOURCE}kit/field.ts`
  const kitPrimitives = `${SOURCE}kit/primitives.tsx`
  const shared = new Map([...constsOf(parsed(kitPrimitives, await Bun.file(kitPrimitives).text())), ...constsOf(parsed(kitField, await Bun.file(kitField).text()))])
  return texts.flatMap(([path, text]) => fieldsIn(path, text, shared))
}

test("a box shows its field's focus by its own one-pixel line turning the accent colour, following its corners, with no outline of its own", () => {
  expect(BOX_FOCUS_RING).toBe("has-[:is(input,textarea):focus-visible]:border-accent")
})

test("a field standing alone shows focus by its own one-pixel line turning the accent colour on its rounded corners, with no outline; every comment field does", async () => {
  const found = await fields()
  expect([FIELD_LINE_FOCUS, [...new Set(found.filter((one) => one.ring === "its line").map((one) => one.where.split(":")[0]))].sort()]).toEqual([
    "outline-none focus-visible:border-accent",
    ["comments/composer.tsx", "comments/panel.tsx", "comments/thread.tsx"],
  ])
})

const ringed = async (ring: string): Promise<readonly (readonly [string, string])[]> => {
  const paths = [...new Bun.Glob("**/*.tsx").scanSync(SOURCE)].filter((path) => !path.includes(".test."))
  const texts = await Promise.all(paths.map(async (path) => [path, await Bun.file(`${SOURCE}${path}`).text()] as const))
  return texts.flatMap(([path, text]) => text.split("\n").filter((line) => new RegExp(`cx\\([^)]*\\b${ring}\\b`).test(line)).map((line) => [path, line] as const))
}

test("every box that shows its field's focus draws a line all round for it to colour", async () => {
  const boxes = await ringed("BOX_FOCUS_RING")
  expect(boxes.filter(([, line]) => !/\bborder\b(?!-)/.test(line)).map(([path]) => path)).toEqual([])
})

test("a field with only a line under it shows keyboard focus by that line becoming two pixels of the accent, with no rectangle", async () => {
  const kit = `${SOURCE}kit/primitives.tsx`
  const ring = constsOf(parsed(kit, await Bun.file(kit).text())).get("UNDERLINE_FOCUS_RING")
  const underlined = await ringed("UNDERLINE_FOCUS_RING")
  expect(ring).toBe('"has-[:is(input,textarea):focus-visible]:border-accent has-[:is(input,textarea):focus-visible]:shadow-[inset_0_-1px_0_var(--color-accent)]"')
  expect(underlined.map(([path, line]) => [path, /\bborder-b\b/.test(line)]).sort()).toEqual([
    ["descriptions/parts/combobox/combobox.tsx", true],
    ["kit/folder-picker.tsx", true],
    ["kit/palette.tsx", true],
    ["kit/route-picker.tsx", true],
    ["settings/item-entry.tsx", true],
  ])
})

test("no field that draws its own focus ring turns its outline off, for the ring takes its style from where outline-none writes none", async () => {
  const found = await fields()
  expect(found.filter((one) => one.ring === "its own").map((one) => one.where)).toEqual([])
})

test("every field that turns its own outline off sits in a box that draws the kit's focus ring", async () => {
  const found = await fields()
  const boxes = [...new Set(found.filter((one) => one.ring === "its box").map((one) => one.where.split(":")[0]))].sort()
  expect({ unringed: found.filter((one) => one.ring === "none").map((one) => one.where), boxes }).toEqual({
    unringed: [],
    boxes: [
      "composer/composer.tsx",
      "descriptions/parts/combobox/combobox.tsx",
      "kit/folder-picker.tsx",
      "kit/number-field.tsx",
      "kit/palette.tsx",
      "kit/route-picker.tsx",
      "kit/search-box.tsx",
      "phone/pairing-screen.tsx",
      "settings/item-entry.tsx",
      "spawn/spawn.tsx",
      "transcript/diff.tsx",
    ],
  })
})
