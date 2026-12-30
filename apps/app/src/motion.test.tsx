import "../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { fixture } from "../../../packages/view/src/fake";
import { drawnLive } from "../test-support/descriptions/seen-live";
import { Confirm } from "./kit/confirm";
import { Fold } from "./kit/fold";
import { Switch } from "./kit/switch";
import { POPUP } from "./kit/menu";
import { pressClass } from "./kit/primitives";
import { WAITS } from "./kit/waits";
import { SURFACE } from "./descriptions/parts/overlay/covering";
import {
  bedAsking,
  bedWith,
  curveOf,
  lengthsOf,
  MOVES,
  read,
  type Asked,
  type Bed,
  type Motion,
} from "../test-support/motion-bed";
import { compile } from "tailwindcss";
import { millisecondsOf } from "./browser-window";
import { movedByIn } from "./screen/moved-by";

afterEach(cleanup);

const stylesheet = (
  await Bun.file(new URL("./design-system.css", import.meta.url)).text()
).replaceAll(/\s+/g, " ");

describe("motion has one set of curves and durations", () => {
  test("the design system holds every curve, duration and starting offset, and every movement a part names", () => {
    for (const token of [
      "--ease-out:",
      "--ease-in-out:",
      "--ease-drawer:",
      "--duration-press:",
      "--duration-pop:",
      "--duration-cover:",
      "--duration-glide:",
      "--duration-sheet:",
      "--duration-theme:",
      "--press-scale:",
      "--pop-scale:",
      "--sheet-from:",
      "--turn-from:",
      "--turn-scale:",
    ])
      expect(stylesheet).toContain(token);
    for (const move of MOVES)
      expect(stylesheet).toContain(`@utility ${move} {`);
  });
});

describe("what moves", () => {
  test("switch and fold transitions run for pointer use only and stop under reduced motion", () => {
    const view = render(
      <>
        <Fold
          voice="row"
          summary="Advanced"
          marks={{}}
          opens={false}
          className=""
        >
          Details
        </Fold>
        <Switch label="Notifications" on={false} onFlip={() => {}} />
      </>,
    );
    const elements =
      view.container.querySelectorAll<HTMLElement>(".toggle-motion");
    expect(elements).toHaveLength(3);
    const normal = bedWith("no-preference");
    const reduced = bedWith("reduce");
    movedByIn(normal.view, normal.root);
    for (const element of elements) {
      const target = normal.drawn(element.className);
      normal.happens("pointerdown");
      expect(lengthsOf(target)).toEqual([150]);
      normal.happens("keydown");
      expect(lengthsOf(target)).toEqual([0]);
      expect(lengthsOf(reduced.drawn(element.className))).toEqual([0]);
    }
  });
  test("every press answers a press: the kit's and a description's", () => {
    expect(pressClass("quiet")).toContain("press-feedback");
    const { view } = drawnLive(
      'root = Stack("stack", [Open("Settings", "settings", "settings")])',
      fixture(),
    );
    expect(view.getByRole("button", { name: "Settings" }).className).toContain(
      "press-feedback",
    );
  });

  test("a menu grows out of its opener, and a cover's surface and scrim come in together", () => {
    expect(POPUP).toContain("pops-in");
    expect(SURFACE).toContain("covers-in");
    const confirm = render(
      <Confirm
        title="Archive Moss?"
        verb="Archive"
        icon="archive"
        press="danger"
        onConfirm={() => {}}
        onCancel={() => {}}
      >
        Moss is put away.
      </Confirm>,
    );
    const dialog = confirm.getByRole("alertdialog");
    expect([
      dialog.className.includes("covers-in"),
      dialog.parentElement!.className.includes("dims-in"),
    ]).toEqual([true, true]);
  });

  test("where the frame is narrow the sidebar's sheet slides in from its edge over a dim that fades in", () => {
    const { view } = drawnLive(
      'root = Stack("stack", [Shell([Sidebar("Gardens", [Text("A row")]), Text("Body")])])',
      fixture(),
    );
    fireEvent.click(view.getByRole("button", { name: "Gardens" }));
    expect(
      within(view.container).getByRole("navigation", { name: "Gardens" })
        .className,
    ).toContain("@max-[720px]/shell:slides-in");
    expect(
      view.container.querySelector<HTMLElement>("[data-side-dim]")!.className,
    ).toContain("dims-in");
  });
});

describe("reduced motion, proved by what happens", () => {
  test("a repeat start has a single short entrance and skips it under reduced motion", () => {
    const arrival = (motion: Motion) => {
      const bed = bedWith(motion);
      return millisecondsOf(
        bed.view
          .getComputedStyle(bed.root)
          .getPropertyValue("--duration-arrival"),
      );
    };
    expect([arrival("no-preference"), arrival("reduce")]).toEqual([180, 0]);
  });

  for (const move of MOVES)
    test(`${move} ends in one step when a person asks for reduced motion, and moves when they do not`, () => {
      expect(
        lengthsOf(bedWith("reduce").drawn(move)).every(
          (length) => length === 0,
        ),
      ).toBe(true);
      expect(
        lengthsOf(bedWith("no-preference").drawn(move)).some(
          (length) => length > 0,
        ),
      ).toBe(true);
    });
});

describe("the sidebar's peek", () => {
  const peekOf = (motion: Motion, peek: "in" | "out"): CSSStyleDeclaration => {
    const element = bedWith(motion).drawn("peeks");
    element.dataset.peek = peek;
    return element.ownerDocument.defaultView!.getComputedStyle(element);
  };

  test("comes in and leaves on the curve for something entering or leaving", () => {
    const tokens = bedWith("no-preference");
    const easeOut = tokens.view
      .getComputedStyle(tokens.root)
      .getPropertyValue("--ease-out")
      .trim()
      .replaceAll(" ", "");
    expect(
      [peekOf("no-preference", "in"), peekOf("no-preference", "out")].map(
        (style) =>
          style.transitionTimingFunction.replaceAll(" ", "").includes(easeOut),
      ),
    ).toEqual([true, true]);
  });

  test("fades in place when a person asks for reduced motion: it never slides, and the fade takes time both ways", () => {
    const moved = [peekOf("reduce", "in"), peekOf("reduce", "out")];
    expect(
      moved.map((style) => [
        style.getPropertyValue("translate"),
        style.opacity,
        style.transitionProperty.includes("opacity"),
        style.transitionDuration
          .split(",")
          .some((length) => millisecondsOf(length) > 0),
      ]),
    ).toEqual([
      ["0 0", "1", true, true],
      ["0 0", "0", true, true],
    ]);
  });
});

describe("the sidebar's sprout", () => {
  const named = (style: CSSStyleDeclaration): string =>
    (style.animationName || "none").replaceAll(" ", "");
  const firstDelay = (style: CSSStyleDeclaration): number =>
    millisecondsOf(style.transitionDelay.split(",")[0]!);
  const leafOn = (
    bed: Bed,
    look: string,
    blowing: boolean,
    around: HTMLElement = bed.view.document.body,
  ): HTMLElement => {
    const leaf = bed.view.document.createElement("span");
    leaf.className = "leaf";
    around.append(leaf);
    leaf.dataset.look = look;
    leaf.style.color = "rgb(10, 20, 30)";
    if (blowing) leaf.dataset.blowing = "";
    leaf.innerHTML =
      '<span data-part="sprout"></span><span data-mark="waits"></span>';
    return leaf;
  };
  const leafIn = (
    bed: Bed,
    look: string,
    blowing: boolean,
    around: HTMLElement = bed.view.document.body,
  ): ((part: string) => CSSStyleDeclaration) => {
    const leaf = leafOn(bed, look, blowing, around);
    return (part) =>
      bed.view.getComputedStyle(leaf.querySelector(`[data-part="${part}"]`)!);
  };
  const ASKED: Asked = {
    motion: "no-preference",
    contrast: "no-preference",
    colours: "none",
  };
  const dark = (bed: Bed): Bed => {
    bed.root.dataset.appearance = "dark";
    return bed;
  };
  const LOOKS = ["waits", "working", "stuck", "resting"] as const;
  const strengthsIn = (bed: () => Bed): readonly string[] =>
    LOOKS.map((look) => leafIn(bed(), look, false)("sprout").opacity);

  test("sways in a breeze while it works, selected or not, the selected one also blowing, and holds still at the top of its lean, tilted, when a person asks for reduced motion", () => {
    const moving = leafIn(bedWith("no-preference"), "working", true)("sprout");
    const aside = leafIn(bedWith("no-preference"), "working", false)("sprout");
    const still = leafIn(bedWith("reduce"), "working", true)("sprout");
    const stillAside = leafIn(bedWith("reduce"), "working", false)("sprout");
    expect([
      named(moving),
      named(aside),
      named(still),
      named(stillAside),
      still.backgroundPositionX.replaceAll(" ", ""),
      stillAside.getPropertyValue("rotate"),
    ]).toEqual([
      "tend-breeze,tend-flutter,tend-blowing",
      "tend-breeze,tend-flutter",
      "none",
      "none",
      "calc(800%/47)",
      "10deg",
    ]);
  });

  test("each gust is 48 frames over 1.6 seconds, each frame two refreshes long, the same wind as the loader", () => {
    const moving = leafIn(bedWith("no-preference"), "working", true)("sprout");
    expect([
      millisecondsOf(moving.animationDuration.split(",").at(-1)!),
      moving.animationTimingFunction
        .replaceAll(" ", "")
        .endsWith("steps(48,jump-none)"),
    ]).toEqual([1600, true]);
  });

  test("the breeze has four rhythms, and a sprout starts into it as far along as its own lead says", () => {
    const sproutWith = (wind: string, lead: string): CSSStyleDeclaration => {
      const bed = bedWith("no-preference");
      const leaf = leafOn(bed, "working", false);
      leaf.dataset.wind = wind;
      leaf.style.setProperty("--wind-lead", lead);
      return bed.view.getComputedStyle(leaf.firstElementChild!);
    };
    expect([
      new Set(
        ["0", "1", "2", "3"].map(
          (wind) => sproutWith(wind, "0ms").animationDuration,
        ),
      ).size,
      sproutWith("0", "-700ms").animationDelay.replaceAll(" ", ""),
      /@keyframes tend-breeze \{[^@]*rotate: /.test(stylesheet),
      /@keyframes tend-flutter \{[^@]*transform: skewX\(/.test(stylesheet),
    ]).toEqual([4, "-700ms,-700ms,-4ms", true, true]);
  });

  test("where the web view knows spring easing each push of the breeze lands on a spring, and elsewhere it glides on the breeze's own curve", () => {
    expect([
      /--ease-sway: var\(--ease-breeze\);/.test(stylesheet),
      /@supports \(animation-timing-function: linear\(0, 1\)\) \{ :root \{ --ease-sway: linear\(/.test(
        stylesheet,
      ),
      /animation-timing-function: var\(--ease-sway\), var\(--ease-breeze\), var\(--blow-steps\);/.test(
        stylesheet,
      ),
    ]).toEqual([true, true, true]);
  });

  test("never blows while it rests, waits on you or stands still", () => {
    expect(
      ["resting", "waits", "stuck"].map((look) =>
        named(leafIn(bedWith("no-preference"), look, false)("sprout")),
      ),
    ).toEqual(["none", "none", "none"]);
  });

  test("raises its leaves while it waits on you, and every other look stands as it grew", () => {
    expect(
      LOOKS.map(
        (look) =>
          leafIn(bedWith("no-preference"), look, false)("sprout")
            .backgroundPositionY,
      ),
    ).toEqual(["100%", "0%", "0%", "0%"]);
  });

  test("a resting sprout is dimmed in both appearances while every other look stands at full strength", () => {
    expect([
      strengthsIn(() => bedAsking(ASKED)),
      strengthsIn(() => dark(bedAsking(ASKED))),
    ]).toEqual([
      ["1", "1", "1", "0.75"],
      ["1", "1", "1", "0.6"],
    ]);
  });

  test("no look draws a halo or a ring around the sprout, and the dot of a sprout that waits on you sits at its top right", () => {
    const bed = bedAsking(ASKED);
    const shadows = LOOKS.map(
      (look) => bed.view.getComputedStyle(leafOn(bed, look, false)).boxShadow,
    );
    const dot = bed.view.getComputedStyle(
      leafOn(bed, "waits", false).querySelector('[data-mark="waits"]')!,
    );
    expect(shadows).toEqual(["", "", "", ""]);
    expect([
      dot.position,
      dot.top,
      dot.right,
      dot.width,
      dot.height,
      dot.borderRadius,
    ]).toEqual(["absolute", "-3px", "-4px", "6px", "6px", "50%"]);
  });

  test("Increase Contrast lifts a resting sprout to full strength in both appearances, and outlines a sprout that stands still, so the two still differ", () => {
    const more: Asked = { ...ASKED, contrast: "more" };
    expect([
      strengthsIn(() => bedAsking(more)),
      strengthsIn(() => dark(bedAsking(more))),
    ]).toEqual([
      ["1", "1", "1", "1"],
      ["1", "1", "1", "1"],
    ]);
    expect(
      ["stuck", "resting"].map(
        (look) => leafIn(bedAsking(more), look, false)("sprout").filter,
      ),
    ).toEqual(["drop-shadow(0 0 1px currentColor)", ""]);
  });

  test("in forced colours the sprout is still drawn, so its sway still says it works, and the dot of a sprout that waits on you is the system's highlight, which stands out on the page where the waiting amber may not", async () => {
    const sheet = (
      await compile(
        await Bun.file(new URL("./design-system.css", import.meta.url)).text(),
        {
          base: fileURLToPath(new URL("./", import.meta.url)),
          loadStylesheet: read,
        },
      )
    )
      .build(["leaf", ...WAITS.dot.split(" ")])
      .replaceAll(/\s+/g, " ");
    const forced = sheet.slice(
      sheet.indexOf(
        '@media (forced-colors: active) { & > [data-part="sprout"]',
      ),
    );
    expect([
      /@media \(forced-colors: active\) \{[^@]*\\\[Highlight\\\] \{ background-color: Highlight; \}[^@]*-none \{ forced-color-adjust: none; \}/.test(
        sheet,
      ),
      /^@media \(forced-colors: active\) \{[^@]*> \[data-part="sprout"\] \{ forced-color-adjust: none; \}/.test(
        forced,
      ),
    ]).toEqual([true, true]);
  });

  test("brightens slowly a second after work starts and dims two seconds after it ends, so a short turn never flickers, but shows at once that it waits on you or stopped", () => {
    const delays = LOOKS.map((look) =>
      firstDelay(leafIn(bedWith("no-preference"), look, false)("sprout")),
    );
    expect(delays).toEqual([0, 1000, 0, 2000]);
  });

  test("keeps the active sprout running when the floating sidebar slides away", () => {
    const bed = bedWith("no-preference");
    const side = bed.drawn("peeks");
    side.dataset.peek = "out";
    expect(
      leafIn(bed, "working", true, side)("sprout").animationPlayState ||
        "running",
    ).toBe("running");
  });

  test("the Increase Contrast rule stands outside every layer, after the dark values, so the dark theme cannot win over it", async () => {
    const sheet = (
      await compile(
        await Bun.file(new URL("./design-system.css", import.meta.url)).text(),
        {
          base: fileURLToPath(new URL("./", import.meta.url)),
          loadStylesheet: read,
        },
      )
    ).build(["leaf"]);
    const lifted = sheet.lastIndexOf("@media (prefers-contrast: more)");
    const above = sheet.slice(0, lifted);
    expect([
      lifted > sheet.indexOf("--leaf-rest: 0.6"),
      (above.match(/\{/g) ?? []).length - (above.match(/\}/g) ?? []).length,
      sheet.slice(lifted).includes("--leaf-rest: 1"),
    ]).toEqual([true, 0, true]);
  });
});

describe("transitions this branch does not name", () => {
  const tailwind = readFileSync(
    Bun.resolveSync("tailwindcss/theme.css", import.meta.dir),
    "utf8",
  );
  const said = (token: string): string =>
    new RegExp(`${token}:\\s*([^;]+);`).exec(tailwind)![1]!.trim();

  test("keep the curve and the length they had before: Tailwind's own", () => {
    const bed = bedWith("no-preference");
    for (const kept of ["transition-colors", "transition-transform"]) {
      const element = bed.drawn(kept);
      expect([
        curveOf(element)
          .replaceAll(" ", "")
          .includes(
            said("--default-transition-timing-function").replaceAll(" ", ""),
          ),
        lengthsOf(element),
      ]).toEqual([
        true,
        [millisecondsOf(said("--default-transition-duration"))],
      ]);
    }
  });
});

describe("a key gives no movement", () => {
  const keyed = (): Bed => {
    const bed = bedWith("no-preference");
    movedByIn(bed.view, bed.root);
    return bed;
  };

  for (const move of MOVES)
    test(`${move} appears at once after a key, and moves as built after a pointer press`, () => {
      const bed = keyed();
      const element = bed.drawn(move);
      bed.happens("keydown");
      expect(lengthsOf(element).every((length) => length === 0)).toBe(true);
      bed.happens("pointerdown");
      expect(lengthsOf(element).some((length) => length > 0)).toBe(true);
    });

  test("a pointer that moves after a key gives movement back, since what it brings in, as the sidebar at the window's edge, is the pointer's", () => {
    const bed = keyed();
    const element = bed.drawn("dims-in");
    bed.happens("keydown");
    bed.happens("pointermove");
    expect(lengthsOf(element).some((length) => length > 0)).toBe(true);
  });
});
