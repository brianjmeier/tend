import { expect, test } from "bun:test"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, relative, resolve } from "node:path"

const ROOT = resolve(import.meta.dir, "../../../..")

const PHONE_SPEAKS = ["apps/app/src/phone/phone-app.tsx", "apps/app/src/garden-app.tsx", "apps/daemon/src/compose.ts"]

const ABOUT_A_MAC = [
  "packages/kit/src/parts/folderfield/folderfield.ts: sample: { text: 'root = Stack(\"stack\", [FolderField(\"Where code lives on the Mac\", \"~/work/shop\", @Do(\"Use the folder the person chose as where code lives on the Mac.\")), FolderField(\"Your folder of toolkits\", \"\", @Do(\"Use the folder the person chose as their folder of toolkits.\"))])', narrow: true },",
  "packages/kit/src/parts/menunote/menunote.ts: sample: { text: 'root = Stack(\"stack\", [Menu(\"Machine\", @Do(\"Close the machine menu and change nothing.\"), [Press(\"The Mac\", \"home\", @Do(\"Run this Tendy on the Mac from now on.\")), MenuNote(\"The devbox is not linked yet, so it is not offered.\")])])', narrow: false },",
  "packages/kit/src/parts/picker/picker.ts: sample: { text: 'root = Stack(\"stack\", [Picker(\"Role\", \"Builder\", [\"Builder\", \"Reviewer\", \"Reader\", \"Gardener\"], @Do(\"Give this Tendy the role the person picked.\")), Picker(\"Machine\", \"\", [\"This Mac\", \"devbox\", \"old-mini\"], @Do(\"Run this Tendy on the machine the person picked.\"))])', narrow: false },",
  "packages/protocol/src/overlay.ts: return SPELLED_OWN.has(spelled) ? `${spelled} is the Mac's own, so Tend will not take it from every app: pick a combination with another modifier or key` : null",
  "apps/app/src/overlay/overlay-settings.tsx: <h3 className=\"m-0 text-row-title font-semibold text-ink\">On the Mac</h3>",
]

const SCANNERS = { ts: new Bun.Transpiler({ loader: "ts" }), tsx: new Bun.Transpiler({ loader: "tsx" }) }

const fileAt = (path: string): string | null => [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`, `${path}/index.tsx`].find((one) => /\.tsx?$/.test(one) && existsSync(one) && statSync(one).isFile()) ?? null

const reachedFrom = (starts: readonly string[]): readonly string[] => {
  const seen = new Set<string>()
  const walk = (file: string): void => {
    if (seen.has(file)) return
    seen.add(file)
    const scanner = file.endsWith(".tsx") ? SCANNERS.tsx : SCANNERS.ts
    const near = scanner.scanImports(readFileSync(file, "utf8")).filter((one) => one.path.startsWith("."))
    for (const one of near) {
      const found = fileAt(resolve(dirname(file), one.path))
      if (found !== null) walk(found)
    }
  }
  for (const start of starts) walk(resolve(ROOT, start))
  return [...seen]
}

test("no sentence the phone shows, nor any the computer says to it, calls the paired machine the Mac", () => {
  const saying = reachedFrom(PHONE_SPEAKS).flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .flatMap((line) => (/\bMac\b/.test(line) ? [`${relative(ROOT, file)}: ${line.trim()}`] : [])),
  )
  expect([...saying].sort()).toEqual([...ABOUT_A_MAC].sort())
})
