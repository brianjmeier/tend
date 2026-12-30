import "../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";

import { gardenerInsideFixture } from "../../../packages/view/src/fake";
import { EVERY_CALL, offeredBy } from "../../../packages/view/src/offered";
import { drawnShipped } from "../test-support/descriptions/seen-live";
import {
  groundBedOf,
  ratioOf,
  type Appearance,
  type GroundBed,
} from "../test-support/ground-bed";
import { Kbd } from "./kit/primitives";
import { frameFor } from "./shipped/frame";

afterEach(cleanup);

const APPEARANCES: readonly Appearance[] = ["light", "dark"];

const drawnFrame = async (): Promise<string> => {
  const { view } = drawnShipped(
    frameFor(offeredBy(EVERY_CALL), true),
    gardenerInsideFixture(),
  );
  await act(async () => {});
  const shell = view.container.querySelector("[data-shell]")!;
  for (const row of shell.querySelectorAll(
    "[role=treeitem]:not([aria-current])",
  )) {
    const hovered = row.cloneNode(true) as HTMLElement;
    hovered.dataset.hovered = "";
    hovered.className = `${hovered.className} bg-hover`;
    row.after(hovered);
  }
  const accent = view.container.ownerDocument.createElement("span");
  accent.dataset.accentProbe = "";
  accent.className = "text-accent";
  accent.textContent = "focus";
  shell.querySelector("[data-side-jump]")!.append(accent);
  shell
    .querySelector("[data-side-jump]")!
    .insertAdjacentHTML("beforeend", renderToStaticMarkup(<Kbd>⌘K</Kbd>));
  return shell.outerHTML;
};

const rowsOf = (
  bed: GroundBed,
  kind: "row" | "hovered" | "selected",
): readonly Element[] =>
  [...bed.root.querySelectorAll("[role=treeitem]")].filter((row) => {
    if (row.hasAttribute("aria-current")) return kind === "selected";
    return row.hasAttribute("data-hovered")
      ? kind === "hovered"
      : kind === "row";
  });

const wordsOf = (row: Element): Element => row.querySelector("span.flex-1")!;

const leafOf = (row: Element): Element =>
  row.querySelector('[data-leaf] > [data-part="sprout"]')!;

describe("what is drawn on the chrome ground", () => {
  test("in the light appearance a keyboard chip set on the chrome reads at 4.5:1 on what it draws", async () => {
    const bed = groundBedOf(await drawnFrame(), "light");
    const chips = [...bed.root.querySelectorAll("[data-ground=chrome] kbd")];
    expect([
      chips.length > 0,
      chips
        .filter((chip) => bed.contrast(chip) < 4.5)
        .map((chip) => chip.textContent),
    ]).toEqual([true, []]);
  });

  test("a row's words, on its own, hovered and selected, read at 4.5:1 in both appearances", async () => {
    const html = await drawnFrame();
    const short = APPEARANCES.flatMap((appearance) => {
      const bed = groundBedOf(html, appearance);
      return (["row", "hovered", "selected"] as const).flatMap((kind) =>
        rowsOf(bed, kind)
          .filter((row) => bed.contrast(wordsOf(row)) < 4.5)
          .map(
            (row) => `${appearance} ${kind} ${row.getAttribute("aria-label")}`,
          ),
      );
    });
    expect(short).toEqual([]);
  });

  test("quiet words on the chrome, a row's waiting count, the machines line and the foot's glyph presses, read at 4.5:1 in both appearances", async () => {
    const html = await drawnFrame();
    const short = APPEARANCES.flatMap((appearance) => {
      const bed = groundBedOf(html, appearance);
      const quiet = [
        ...bed.root.querySelectorAll(
          "[role=treeitem] .text-muted, [data-side-foot] p span, [data-side-foot] button, [data-side-head] button span.min-w-0",
        ),
      ].filter(
        (one) =>
          (one.getAttribute("aria-label") ?? one.textContent ?? "") !== "",
      );
      return quiet.length < 5
        ? [`${appearance}: only ${quiet.length} quiet words drawn`]
        : quiet
            .filter((one) => bed.contrast(one) < 4.5)
            .map(
              (one) =>
                `${appearance} "${one.getAttribute("aria-label") ?? one.textContent}" ${bed.contrast(one)}`,
            );
    });
    expect(short).toEqual([]);
  });

  test("a leaf's colour, which inks a glyph and outlines a sprout that stands still, stands out at 3:1 from what it sits on at full strength, a resting one fades but keeps 2:1 in light and 3:1 in dark, and the focus colour stands out from the chrome, in both appearances", async () => {
    const html = await drawnFrame();
    const FLOOR: Readonly<Record<Appearance, number>> = { light: 2, dark: 3 };
    const short = APPEARANCES.flatMap((appearance) => {
      const bed = groundBedOf(html, appearance);
      const leaves = [...rowsOf(bed, "row"), ...rowsOf(bed, "selected")].map(
        (row) => ({ row, leaf: leafOf(row) }),
      );
      const looks = new Set(
        leaves.map(
          ({ leaf }) => leaf.closest<HTMLElement>("[data-leaf]")!.dataset.look,
        ),
      );
      const faint = leaves
        .filter(({ leaf }) => {
          const ratio = bed.contrast(leaf);
          return !(
            ratio >=
            (leaf.closest<HTMLElement>("[data-leaf]")!.dataset.look ===
            "resting"
              ? FLOOR[appearance]
              : 3)
          );
        })
        .map(
          ({ row, leaf }) =>
            `${appearance} ${row.getAttribute("aria-label")} ${bed.contrast(leaf)}`,
        );
      const accent = bed.root.querySelector("[data-accent-probe]")!;
      return [
        ...(["working", "waits", "stuck", "resting"].every((look) =>
          looks.has(look),
        )
          ? []
          : [`${appearance}: not every look is drawn`]),
        ...faint,
        ...(bed.contrast(accent) < 3 ? [`${appearance} focus`] : []),
      ];
    });
    expect(short).toEqual([]);
  });

  test("the dot of a sprout that waits on you stands out at 3:1 from its row, on its own, hovered and selected, in both appearances", async () => {
    const html = await drawnFrame();
    const faint = APPEARANCES.flatMap((appearance) => {
      const bed = groundBedOf(html, appearance);
      const waiting = (["row", "hovered", "selected"] as const).flatMap(
        (kind) =>
          rowsOf(bed, kind).flatMap((row) => {
            const dot = row.querySelector('[data-leaf] > [data-mark="waits"]');
            return dot === null ? [] : [{ kind, row, dot }];
          }),
      );
      return waiting.length === 0
        ? [`${appearance}: no waiting dot drawn`]
        : waiting
            .filter(
              ({ row, dot }) => ratioOf(bed.ground(dot), bed.ground(row)) < 3,
            )
            .map(
              ({ kind, row, dot }) =>
                `${appearance} ${kind} ${row.getAttribute("aria-label")} ${ratioOf(bed.ground(dot), bed.ground(row))}`,
            );
    });
    expect(faint).toEqual([]);
  });

  test("in the light appearance the band above the pane is told from the pane: the pane is the lightest, the band a step deeper, and the pane's edge deeper than both", async () => {
    const bed = groundBedOf(await drawnFrame(), "light");
    const pane = bed.root.querySelector("[data-shell-pane]")!;
    const band = bed.ground(bed.root.querySelector("[data-shell-top]")!);
    const paper = bed.ground(pane);
    const edge = bed.outline(pane);
    expect([
      ratioOf(paper, band) > 1,
      ratioOf(edge, paper) > ratioOf(band, paper),
      ratioOf(edge, paper) > ratioOf(edge, band),
    ]).toEqual([true, true, true]);
  });
});
