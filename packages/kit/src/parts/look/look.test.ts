import { expect, test } from "bun:test";

import { pressesIn } from "../../presses";
import { said } from "../../said";
import { inStack } from "../../test-support/stack";
import { Look } from "./look";

const diagram = (...more: readonly string[]): string =>
  inStack(
    `Diagram("Change", "map", [Node("a", "Alpha", [], "", "changed"), Node("b", "Beta", [], "", "same"), TendyNode("t-fern", ""), Edge("a", "b", "calls", "solid", "", "same")${more.map((one) => `, ${one}`).join("")}])`,
  );

test("a Look on a box in a Diagram reads, and its sentence is a press the Tendy is told", () => {
  expect(said(Look.sample.text)).toEqual([]);
  expect(
    pressesIn(diagram('Look("a", @Do("Show the person src/a.ts:10-20."))')).map(
      ({ word, what }) => [word, what],
    ),
  ).toEqual([["Look", "Show the person src/a.ts:10-20."]]);
});

test("a Look on no box, on a Tendy, or a second Look on one box is refused", () => {
  const problems = said(
    diagram(
      'Look("ghost", @Do("x."))',
      'Look("t-fern", @Do("y."))',
      'Look("b", @Do("one."))',
      'Look("b", @Do("two."))',
    ),
  ).join("\n");
  expect(problems).toContain(
    'Look targets "ghost", which matches no Node or Entity',
  );
  expect(problems).toContain(
    'Look targets "t-fern", which matches no Node or Entity',
  );
  expect(problems).toContain('"b" has two Looks');
});

test("a Look inside a Group is left out, since Looks sit beside the boxes in the Diagram", () => {
  const text = inStack(
    'Diagram("Change", "map", [Group("g", "Daemon", "same", [Node("a", "Alpha", [], "", "same"), Look("a", @Do("x."))])])',
  );
  expect(said(text).join("\n")).toContain("Look put in it is left out");
});
