import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import ts from "typescript"

export async function prepareGoalBehavior(directory: string) {
  const file = join(directory, "tend.station.ts")
  const text = await readFile(file, "utf8")
  if (text.includes("qaGoalBehavior:")) return
  const parsed = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  let actions: ts.ObjectLiteralExpression | undefined
  const find = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node) && node.name.getText(parsed) === "actions" && ts.isObjectLiteralExpression(node.initializer)) actions = node.initializer
    ts.forEachChild(node, find)
  }
  find(parsed)
  assert.ok(actions)
  const create = actions.properties.find(property => property.name?.getText(parsed) === "createGoal")
  assert.ok(create && ts.isPropertyAssignment(create) && ts.isObjectLiteralExpression(create.initializer))
  const run = create.initializer.properties.find(property => property.name?.getText(parsed) === "run")
  assert.ok(run && ts.isMethodDeclaration(run) && run.body)
  const inserts = [
    { at: run.body.getStart(parsed) + 1, text: " await qaGoalWait(tend); " },
    { at: actions.getEnd() - 1, text: `${actions.properties.hasTrailingComma ? "" : ","}\nqaGoalBehavior: { description: "Choose a bounded local Goal action fixture; no provider runs.", access: "user", delegable: true, input: { mode: { type: "string", enum: ["accept", "refuse", "delayed"] } }, async run(tend, input) { qaGoalMode = input.mode; return { mode: qaGoalMode }; } }\n` },
  ].sort((a, b) => b.at - a.at)
  let next = text
  for (const insert of inserts) next = next.slice(0, insert.at) + insert.text + next.slice(insert.at)
  next = `let qaGoalMode = "accept";\nasync function qaGoalWait(tend) { if (qaGoalMode === "refuse") throw new Error("Fixture refuses this Goal. Keep the draft and try again."); if (qaGoalMode === "delayed") await tend.manage(() => { let timer; const result = new Promise(done => { timer = setTimeout(done, 1200); }); return { result, teardown() { clearTimeout(timer); } }; }); }\n` + next
  new Bun.Transpiler({ loader: "ts" }).transformSync(next)
  await writeFile(file, next)
}
