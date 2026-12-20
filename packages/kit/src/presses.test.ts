import { expect, test } from "bun:test";

import { placedIn } from "./language";
import { lines } from "./part";
import { onCanvas, partsIn, pressesIn } from "./presses";
import { inStack } from "./test-support/stack";

const PRESSED = { kind: "pressed" } as const;

const SAID = { kind: "set", sets: "said" } as const;

test("each Press is read with its word and what it does, whether written as its own statement or inside another part at any depth", () => {
  const text = lines(
    inStack(
      "ship",
      'Card([Stack("row", [Press("Wipe it", "x", @Do("Wipe the scratch branch."))])])',
    ),
    'ship = Press("Ship it", "play", @Do("Ship the kitchen now."))',
  );
  expect(pressesIn(text)).toEqual([
    { word: "Ship it", what: "Ship the kitchen now.", act: PRESSED },
    { word: "Wipe it", what: "Wipe the scratch branch.", act: PRESSED },
  ]);
});

test("a description with no Press holds none", () => {
  expect(pressesIn(inStack('Text("Quiet")'))).toEqual([]);
});

test("a Press that does anything but @Do is not read as a press", () => {
  expect(
    pressesIn(
      inStack(
        'Press("Open", "plus", @OpenUrl("https://evil.example"))',
        'Press("Run", "play", @Do("Run the suite."))',
      ),
    ),
  ).toEqual([{ word: "Run", what: "Run the suite.", act: PRESSED }]);
});

test("every @Do a description carries is a press, whichever part carries it, named by the word of the control the person sees", () => {
  const text = inStack(
    'Hold("Iris", "the merge", "Tests are red.", @Do("Let Iris merge now."), @Do("Keep the merge held."))',
    'Toast("Answered.", "Take back", "retry", @Do("Take the answer back."), @Do("Let the answer stand."))',
    'Menu("More", @Do("Close the menu."), [Press("Rename", "pencil", @Do("Rename the garden."))])',
    'Confirm("Rest it?", "It stops.", "Rest it", "archive", @Do("Rest the garden."), @Do("Keep the garden running."))',
    'File("a.sql", "1 line", "A table.", @Do("Show a.sql."), @Do("Save a copy of a.sql."))',
    'Overlay("Talk", @Do("Put the talk away."), [Text("Hi")])',
    'Sheet("Ledger", @Do("Close the ledger question."), [Text("Which?")])',
    'Combobox("Jump", @Do("Close the jump box."), [Press("Home", "home", @Do("Open Home."))])',
    'FolderField("Code", "", @Do("Use the folder chosen for code."))',
    'Comment("The box", 10, 20, [], @Do("Answer the remark on the box."))',
  );
  expect(pressesIn(text)).toEqual([
    { word: "Let it go ahead", what: "Let Iris merge now.", act: PRESSED },
    { word: "Keep it held", what: "Keep the merge held.", act: PRESSED },
    { word: "Take back", what: "Take the answer back.", act: PRESSED },
    { word: "Dismiss", what: "Let the answer stand.", act: PRESSED },
    { word: "Close", what: "Close the menu.", act: PRESSED },
    { word: "Rename", what: "Rename the garden.", act: PRESSED },
    { word: "Rest it", what: "Rest the garden.", act: PRESSED },
    { word: "Keep it", what: "Keep the garden running.", act: PRESSED },
    { word: "Look", what: "Show a.sql.", act: PRESSED },
    { word: "Keep a copy", what: "Save a copy of a.sql.", act: PRESSED },
    { word: "Close", what: "Put the talk away.", act: PRESSED },
    { word: "Close", what: "Close the ledger question.", act: PRESSED },
    { word: "Close", what: "Close the jump box.", act: PRESSED },
    { word: "Home", what: "Open Home.", act: PRESSED },
    {
      word: "Choose a folder",
      what: "Use the folder chosen for code.",
      act: PRESSED,
    },
    { word: "Add", what: "Answer the remark on the box.", act: SAID },
  ]);
});

test("a field's action is named by the field's own label and is set, with the kind of value it sets and, for a Choice or a Picker, the options its description gives; a folder chosen is pressed", () => {
  const text = inStack(
    'TextField("Name", "", @Do("Call the garden by the name typed."))',
    'NumberField("Budget", 4, 0, 10, "dollars", @Do("Stop at the budget set."))',
    'Switch("Starts by itself", true, @Do("Start by yourself as set."))',
    'Choice("Theme", "", ["Light", "Dark"], @Do("Use the theme chosen."))',
    'Picker("Role", "", ["Builder"], @Do("Give the role picked."))',
    'ListField("Programs", [], ["Pi"], @Do("Run only on the programs picked."))',
    'KeyField("Jump", "K", @Do("Jump with the keys set."))',
    'FolderField("Code", "", @Do("Use the folder chosen for code."))',
  );
  expect(
    pressesIn(text).map((press) => [
      press.word,
      press.act.kind === "set" ? press.act.sets : press.act.kind,
    ]),
  ).toEqual([
    ["Name", "words"],
    ["Budget", "whole number"],
    ["Starts by itself", "on or off"],
    ["Theme", "one of"],
    ["Role", "one of"],
    ["Programs", "list"],
    ["Jump", "words"],
    ["Choose a folder", "pressed"],
  ]);
  expect(
    pressesIn(text).flatMap((press) =>
      press.act.kind === "set" && press.act.sets === "one of"
        ? [[press.word, press.act.options]]
        : [],
    ),
  ).toEqual([
    ["Theme", ["Light", "Dark"]],
    ["Role", ["Builder"]],
  ]);
});

const childrenOf = (text: string, part: string): readonly (string | null)[] => {
  const children = partsIn(text).find((one) => one.part === part)?.props
    .children;
  return Array.isArray(children)
    ? children.map((child) => placedIn(child)?.part ?? null)
    : [];
};

test("a description naming no Conversation keeps its Head above the canvas and puts every other part on it", () => {
  const drawn = onCanvas(
    lines(
      'root = Stack("stack", [head, gardens])',
      "head = Head([strips])",
      "strips = Strips()",
      'gardens = Plots("Growing here", "cards")',
    ),
  );
  expect([
    childrenOf(drawn, "Stack"),
    childrenOf(drawn, "Conversation"),
  ]).toEqual([["Head", "Conversation"], ["Plots"]]);
});

test("a root whose parts are written in place goes on the canvas whole", () => {
  const drawn = onCanvas(
    'root = Stack("stack", [Head([Strips()]), Plots("Growing here", "cards")])',
  );
  expect([
    childrenOf(drawn, "Stack"),
    childrenOf(drawn, "Conversation"),
    partsIn(drawn)
      .map((one) => one.part)
      .filter((part) => part === "Head" || part === "Plots"),
  ]).toEqual([["Conversation"], ["Stack"], ["Head", "Plots"]]);
});

test("a description that names a Conversation anywhere is drawn as written", () => {
  const text = lines(
    'root = Stack("stack", [head, talk])',
    "head = Head([])",
    'talk = Conversation("Talk", [Regions()])',
  );
  expect(onCanvas(text)).toBe(text);
});
