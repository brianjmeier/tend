import { describe, expect, test } from "bun:test";

import type { ProgramWidget } from "../../../../packages/protocol/src/index";
import {
  keptWidget,
  WIDGET_BYTES,
  WIDGET_COUNT,
  WIDGET_KEY_BYTES,
  WIDGET_LINE_BYTES,
  WIDGETS_TOO_LARGE,
  WIDGET_KEY_TOO_LONG,
  WIDGET_LINE_TOO_LONG,
  WIDGETS_TOO_MANY,
  type Said,
} from "./widgets";

const said = (
  key: string,
  lines: readonly string[] | null,
  placement: "above" | "below",
): Said => ({ key, placement, lines });

const kept = (
  widgets: readonly ProgramWidget[],
  ...events: readonly Said[]
): readonly ProgramWidget[] =>
  events.reduce<readonly ProgramWidget[]>((now, event) => {
    const next = keptWidget(now, event);
    return next.kind === "kept" ? next.widgets : now;
  }, widgets);

describe("a Tendy's widgets, kept as the old conversation state kept them", () => {
  test("they keep the order they first came in, a replaced one keeps its place, and one said with no lines is gone", () => {
    const widgets = kept(
      [],
      said("plan", ["one"], "above"),
      said("clock", ["09:00"], "below"),
      said("todo", ["a"], "above"),
      said("plan", ["two"], "below"),
      said("clock", null, "above"),
    );
    expect(widgets).toEqual([
      { key: "plan", placement: "below", lines: ["two"] },
      { key: "todo", placement: "above", lines: ["a"] },
    ]);
  });

  test("the same widget said again, and the removal of one never kept, change nothing", () => {
    const widgets = kept([], said("plan", ["one"], "above"));
    expect([
      keptWidget(widgets, said("plan", ["one"], "above")),
      keptWidget(widgets, said("gone", null, "above")),
    ]).toEqual([{ kind: "same" }, { kind: "same" }]);
  });

  test("each bound is refused past with one reason, and what was kept stays", () => {
    const one = kept([], said("plan", ["one"], "above"));
    const full = kept(
      [],
      ...Array.from({ length: WIDGET_COUNT }, (_, at) =>
        said(`w-${at}`, [], "above"),
      ),
    );
    const big = "x".repeat(WIDGET_LINE_BYTES);
    expect([
      keptWidget(one, said("k".repeat(WIDGET_KEY_BYTES + 1), ["x"], "above")),
      keptWidget(
        one,
        said("plan", ["x".repeat(WIDGET_LINE_BYTES + 1)], "above"),
      ),
      keptWidget(full, said("one-more", [], "above")),
      keptWidget(one, said("big", [big], "above")),
    ]).toEqual([
      { kind: "refused", why: WIDGET_KEY_TOO_LONG },
      { kind: "refused", why: WIDGET_LINE_TOO_LONG },
      { kind: "refused", why: WIDGETS_TOO_MANY },
      { kind: "refused", why: WIDGETS_TOO_LARGE },
    ]);
    expect([
      full.length,
      keptWidget(full, said("w-3", ["again"], "above")).kind,
    ]).toEqual([WIDGET_COUNT, "kept"]);
  });

  test("a key and a line are measured in UTF-8 bytes, and all of a Tendy's widgets together at most 64 KiB", () => {
    const wide = "é".repeat(WIDGET_KEY_BYTES / 2);
    expect([
      keptWidget([], said(wide, [], "above")).kind,
      keptWidget([], said(`${wide}é`, [], "above")).kind,
      WIDGET_BYTES,
    ]).toEqual(["kept", "refused", 64 * 1024]);
    expect(WIDGET_KEY_TOO_LONG).toBe(
      "A program widget was ignored because its key exceeded 128 UTF-8 bytes.",
    );
    expect(WIDGETS_TOO_LARGE).toBe(
      "A program widget was ignored because all of its program's widgets together exceeded 64 KiB.",
    );
  });
});
