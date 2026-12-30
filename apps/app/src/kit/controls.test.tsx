import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Timed } from "../../test-support/descriptions/seen";
import { computedStyleOf, DESKTOP_LIGHT } from "../../test-support/drawn-style";
import { NumberField } from "./number-field";
import { pressClass, StateDot } from "./primitives";
import { Segmented } from "./segmented";
import { Switch } from "./switch";
import { WAITS } from "./waits";
import { GlyphPress, glyphPressClass } from "./glyph-press";

afterEach(cleanup);

describe("the settings controls", () => {
  test("a Segmented is a radio group named by its label, with the value checked", () => {
    const chosen: string[] = [];
    const view = render(
      <Segmented
        label="Appearance"
        value="light"
        options={[
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" },
        ]}
        onChange={(value) => chosen.push(value)}
      />,
    );
    expect(view.getByRole("radiogroup", { name: "Appearance" })).toBeDefined();
    expect(
      view.getByRole("radio", { name: "Light" }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(view.getByRole("radio", { name: "Dark" }));
    expect(chosen).toEqual(["dark"]);
  });

  test("a Switch says whether it is on and flips to the other side", () => {
    const flips: boolean[] = [];
    const view = render(
      <Switch label="Sound" on={false} onFlip={(on) => flips.push(on)} />,
    );
    const track = view.getByRole("switch", { name: "Sound" });
    expect(track.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(track);
    expect(flips).toEqual([true]);
  });

  test("on a phone a Switch has a touch target at least as tall as the foot's presses while keeping its desktop size", () => {
    const view = render(<Switch label="Sound" on={false} onFlip={() => {}} />);
    const tokens = view
      .getByRole("switch", { name: "Sound" })
      .className.split(/\s+/);
    expect([
      tokens.includes("h-7"),
      tokens.includes("touch:min-h-11"),
      tokens.includes("touch:min-w-11"),
    ]).toEqual([true, true, true]);
  });

  test("on a phone a NumberField's input is at least as tall as the foot's presses", () => {
    const view = render(
      <NumberField
        label="Hours"
        value={2}
        least={0}
        most={24}
        digits={2}
        unit="hours"
        steppers
        onCommit={() => {}}
      />,
      { wrapper: Timed },
    );
    const tokens = view
      .getByRole("textbox", { name: "Hours" })
      .className.split(/\s+/);
    expect(tokens).toContain("touch:min-h-11");
  });
});

describe("a glyph press on a row", () => {
  test("a row's remove press and a NumberField's steppers say their name in the kit's tip on keyboard focus, with no native title, at one size", async () => {
    const view = render(
      <>
        <GlyphPress
          glyph="trash"
          words="Remove north"
          keys={null}
          look="row"
          current={false}
          disabled={false}
          onPress={() => {}}
        />
        <NumberField
          label="Tendies running at once"
          value={2}
          least={1}
          most={8}
          digits={1}
          unit={null}
          steppers
          onCommit={() => {}}
        />
      </>,
      { wrapper: Timed },
    );
    const names = [
      "Remove north",
      "Less: Tendies running at once",
      "More: Tendies running at once",
    ];
    const tips: (string | null)[] = [];
    for (const name of names) {
      const press = view.getByRole("button", { name });
      fireEvent.focus(press);
      tips.push((await view.findByRole("tooltip")).textContent);
      fireEvent.blur(press);
    }
    const presses = names.map((name) => view.getByRole("button", { name }));
    expect([
      tips,
      presses.map((press) => press.hasAttribute("title")),
      presses.map((press) => press.querySelector("svg")?.getAttribute("width")),
    ]).toEqual([names, [false, false, false], ["14", "14", "14"]]);
  });
});

describe("the state dot", () => {
  test("a dot that says it needs you is drawn in the one colour that means waits on you, never in amber", () => {
    const view = render(<StateDot state="needs" size={8} className="" />);
    const dot = view.container.querySelector("[data-state=needs]")!;
    expect([
      dot.className.includes("bg-waits"),
      dot.className.includes("border-waits"),
      dot.className.includes("amber"),
    ]).toEqual([true, true, false]);
  });

  test("only a dot that needs you is drawn: work and rest leave its place empty, and the waiting dot wears all of the one look for what waits on you, its fill in forced colours too", () => {
    const drawn = (["working", "resting", "needs"] as const).map((state) => {
      const view = render(<StateDot state={state} size={8} className="" />);
      const dot = view.container.querySelector(`[data-state=${state}]`)!;
      const seen = [
        computedStyleOf(dot, DESKTOP_LIGHT).get("visibility") ?? "visible",
        dot.className.includes(WAITS.dot),
      ];
      view.unmount();
      return seen;
    });
    expect(drawn).toEqual([
      ["hidden", false],
      ["hidden", false],
      ["visible", true],
    ]);
  });
});

describe("the primary press", () => {
  test("filled icons share the primary press feedback but stay centered, and quiet labels stay flat", () => {
    const filled = glyphPressClass("filled").split(" ");
    const primary = pressClass("primary").split(" ");
    const quiet = pressClass("quiet").split(" ");
    expect(
      [filled, primary, quiet].map((look) => [
        look.includes("press-primary"),
        look.includes("press-label"),
      ]),
    ).toEqual([
      [true, false],
      [true, true],
      [false, true],
    ]);
  });

  test("it is leaf, the accent, with the accent's own word colour, and its focus ring stands off its edge so it shows on the leaf", () => {
    const look = pressClass("primary").split(" ");
    expect([
      look.includes("bg-accent"),
      look.includes("text-accent-foreground"),
      look.includes("bg-ink"),
      look.includes("focus-visible:outline-offset-2"),
      look.includes("focus-visible:outline-offset-0"),
    ]).toEqual([true, true, false, true, false]);
  });

  test("a quiet press keeps its ring on its edge", () => {
    expect(
      pressClass("quiet").split(" ").includes("focus-visible:outline-offset-0"),
    ).toBe(true);
  });
});

test("labelled actions use a soft surface, reserve the accent for the primary action and leave danger legible", () => {
  for (const kind of ["primary", "quiet", "danger", "ghost", "well"] as const) {
    const look = pressClass(kind).split(" ");
    expect(look).toEqual(
      expect.arrayContaining([
        "min-h-8",
        "touch:min-h-11",
        "rounded-press",
        "font-medium",
        "border-0",
      ]),
    );
    expect(look).not.toContain("border-line-strong");
  }
  expect(pressClass("quiet").split(" ")).toContain("bg-control");
  expect(pressClass("danger").split(" ")).toContain("bg-red/10");
});
