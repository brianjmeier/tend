import { expect, test } from "bun:test"
import type { BoardOp } from "../../../tend/src/handle"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { scoreDrawing } from "../../../boards/src/drawing-scorecard"
import { isClassMember, readClassDiagram } from "./mermaid-class-reader"
import { mermaidClass } from "./mermaid-class"

const input = () => ({
  destination: { session: "session", board: "board" },
  board: { revision: 7, shapes: [] },
  namespace: "classes",
  origin: { x: 100, y: 200 },
})

const additions = (source: string) => mermaidClass(source, input()).patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
type Shape = Extract<BoardOp, { op: "add" }>["shape"]
type Rect = Extract<Shape, { kind: "rect" | "ellipse" | "diamond" }> & { kind: "rect" }
type Arrow = Extract<Shape, { kind: "arrow" }>
const boxes = (source: string) => additions(source).filter((shape): shape is Rect => shape.kind === "rect")
const arrows = (source: string) => additions(source).filter((shape): shape is Arrow => shape.kind === "arrow")

test("docs' class declarations, labels, generics, annotations and both member forms keep their written lines", () => {
  const source = `classDiagram
    class Animal["Animal with a label"] {
      <<interface>>
      +String name
      +getArea()$ double
      -List~int~ ids
    }
    class Square~Shape~
    Square : +setPoints(List~int~ points)
    Square : +getDistanceMatrix() List~List~int~~
    class BankAccount
    BankAccount : +String owner
    <<abstract>> BankAccount`
  expect(boxes(source).map(box => [box.id, box.text])).toEqual([
    ["classes:0:class:TB:Animal", "Animal with a label\n<<interface>>\n+String name\n+getArea()$ double\n-List~int~ ids"],
    ["classes:0:class:TB:Square", "Square~Shape~\n+setPoints(List~int~ points)\n+getDistanceMatrix() List~List~int~~"],
    ["classes:0:class:TB:BankAccount", "BankAccount\n<<abstract>>\n+String owner"],
  ])
  expect(boxes(source).every(box => box.w >= 96 && box.h >= 44)).toBe(true)
  expect(boxes(source)[0]!.h).toBeGreaterThan(44)
})

test("implicit classes and the eight relation spellings map to explicit ends and dash", () => {
  const cases = [
    ["<|--", "triangle", "none", false],
    ["*--", "filled-diamond", "none", false],
    ["o--", "diamond", "none", false],
    ["-->", "none", "arrow", false],
    ["--", "none", "none", false],
    ["..>", "none", "arrow", true],
    ["..|>", "none", "triangle", true],
    ["..", "none", "none", true],
    ["<|--|>", "triangle", "triangle", false],
    ["*--*", "filled-diamond", "filled-diamond", false],
    ["<-->", "arrow", "arrow", false],
    ["<|..o", "triangle", "diamond", true],
  ] as const
  for (const [relation, fromHead, toHead, dashed] of cases) {
    const arrow = arrows(`classDiagram\n A ${relation} B`)[0]!
    expect([relation, arrow.from, arrow.to, arrow.fromHead, arrow.toHead, arrow.dash === true]).toEqual([
      relation, "classes:0:class:TB:A", "classes:0:class:TB:B", fromHead, toHead, dashed,
    ])
  }
  expect(boxes("classDiagram\n A --> B").map(box => box.text)).toEqual(["A", "B"])
})

test("cardinalities bracket the relation label; ordinary comments are unsaid", () => {
  const plan = mermaidClass(`%% first\nclassDiagram\n A "1" --> "*" B : owns\n A --> "many" C : contains\n A .. D`, input())
  const links = plan.patch.ops.flatMap(op => op.op === "add" && op.shape.kind === "arrow" ? [op.shape] : [])
  expect(links.map(link => link.text)).toEqual(["1 owns *", "contains many", undefined])
  expect(plan.unsaid).toEqual(["not drawn: the comment %% first"])
  expect(plan.basedOnRevision).toBe(7)
})

test("same ordered pair relations have stable occurrence keys across unrelated relation insertions", () => {
  const ids = (source: string) => arrows(source).map(arrow => arrow.id)
  const before = ids("classDiagram\n A --> B : first\n A *-- B : second")
  const after = ids("classDiagram\n X --> Y\n A --> B : renamed\n A *-- B : second")
  expect(after.slice(1)).toEqual(before)
  expect(new Set(after).size).toBe(after.length)
})

test("class names can be redeclared without erasing a label, and relation spacing is optional", () => {
  const source = `classDiagram
    class Animal["Animal with a label"]
    class Animal {
      +String name
    }
    Animal-->Foo-Bar`
  expect(boxes(source).map(box => box.text)).toEqual(["Animal with a label\n+String name", "Foo-Bar"])
  expect(arrows(source)[0]).toMatchObject({ from: "classes:0:class:TB:Animal", to: "classes:0:class:TB:Foo-Bar" })
  expect(isClassMember("+getArea()$ double")).toBe(true)
  expect(isClassMember("-idCard : IdCard")).toBe(true)
  expect(isClassMember("arbitrary prose that is not a member")).toBe(false)
})

test("directions use the shared layered layout and vacant placement", () => {
  const place = (direction: string) => {
    const rows = boxes(`classDiagram\n direction ${direction}\n A --> B`)
    return [rows[0]!, rows[1]!] as const
  }
  expect(place("TB")).toEqual(place("TB"))
  expect(place("TB")[1].y).toBeGreaterThan(place("TB")[0].y)
  expect(place("BT")[1].y).toBeLessThan(place("BT")[0].y)
  expect(place("LR")[1].x).toBeGreaterThan(place("LR")[0].x)
  expect(place("RL")[1].x).toBeLessThan(place("RL")[0].x)
  const occupied = { id: "old", kind: "rect" as const, x: 100, y: 200, w: 200, h: 200 }
  const placed = mermaidClass("classDiagram\n A --> B", { ...input(), board: { revision: 8, shapes: [occupied] } })
  expect(placed.origin.y).toBeGreaterThanOrEqual(470)
})

test("unsupported docs constructs refuse whole source and name the construct", () => {
  const unsupported = [
    ["---\ntitle: Example\n---\nclassDiagram\n class A", "front matter"],
    ["classDiagram\n %%{init: {}}%%\n class A", "directive"],
    ["classDiagram\n A ()-- B", "lollipop"],
    ["classDiagram\n note for A \"hello\"", "note"],
    ["classDiagram\n namespace Shapes {\n class A\n }", "namespace"],
    ["classDiagram\n click A href \"url\"", "click"],
    ["classDiagram\n link A \"url\"", "link"],
    ["classDiagram\n callback A \"fn\"", "callback"],
    ["classDiagram\n style A fill:#fff", "style"],
    ["classDiagram\n classDef red fill:#f00", "classDef"],
    ["classDiagram\n cssClass \"A\" red", "cssClass"],
    ["classDiagram\n class A:::red", ":::"],
    ["classDiagram\n class `A B`", "backtick"],
  ] as const
  for (const [source, name] of unsupported) {
    expect(() => readClassDiagram(source)).toThrow(name)
    expect(() => mermaidClass(source, input())).toThrow(name)
  }
  expect(() => readClassDiagram("classDiagram\n A --x B")).toThrow("relation")
  expect(() => readClassDiagram("classDiagram\n direction XY\n class A")).toThrow("direction")
})

test("HTML and Markdown formatting in native class text refuse before drawing", () => {
  for (const source of [
    'classDiagram\n class A["First<br>Second"]',
    'classDiagram\n class A["**bold**"]',
    'classDiagram\n class A["&lt;tag&gt;"]',
    'classDiagram\n class A {\n +String <b>name</b>\n }',
    'classDiagram\n A --> B : owns<br>many',
    'classDiagram\n A --> B : **owns**',
  ]) expect(() => mermaidClass(source, input())).toThrow("formatting")
  expect(boxes('classDiagram\n class Car["Car with *! symbols"]').map(box => box.text)).toEqual(["Car with *! symbols"])
})

test("an inline Mermaid comment on a relation cannot become part of its visible label", () => {
  const source = "classDiagram\n A --> B : owns %% note for the author"
  expect(() => readClassDiagram(source)).toThrow("inline comment")
  expect(() => mermaidClass(source, input())).toThrow("inline comment")
})

test("board limits, destination, namespace, and finite origin refuse before patching", () => {
  const source = "classDiagram\n class A"
  expect(() => mermaidClass(source, { ...input(), namespace: "bad:namespace" })).toThrow("namespace")
  expect(() => mermaidClass(source, { ...input(), origin: { x: Infinity, y: 0 } })).toThrow("origin")
  expect(() => mermaidClass(source, { ...input(), destination: { session: "", board: "board" } })).toThrow("session")
  expect(() => mermaidClass(source, { ...input(), board: { revision: 0, shapes: [{ id: "classes:0:class:TB:A", kind: "rect", x: 0, y: 0, w: 96, h: 44 }] } })).toThrow("collision")
  expect(() => readClassDiagram("classDiagram\n" + "A".repeat(33_000))).toThrow("32,768")
  expect(() => mermaidClass(`classDiagram\n${Array.from({ length: 201 }, (_, i) => `class A${i}`).join("\n")}`, input())).toThrow("200 operations")
  expect(() => readClassDiagram(`classDiagram\n class A["${"x".repeat(2001)}"]`)).toThrow("2000 characters")
})

test("six-class inheritance and association fixture applies as native shapes without a route through a box", () => {
  const source = `classDiagram
    class Animal
    Animal <|-- Mammal
    Animal <|-- Bird
    Mammal <|-- Dog
    Mammal <|-- Cat
    Bird <|-- Eagle
    Dog --> Cat : knows
    Eagle --> Cat : watches`
  const plan = mermaidClass(source, { ...input(), board: { revision: 0, shapes: [] } })
  const board = applyBoardPatch(undefined, "board", plan.patch.ops, () => true, { artifacts: "agent", create: true })!.board!
  expect(scoreDrawing(board).through).toBe(0)
  expect(board.shapes).toHaveLength(13)
})
