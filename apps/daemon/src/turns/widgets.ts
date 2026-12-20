import type { ProgramWidget } from "../../../../packages/protocol/src/index";

export const WIDGET_KEY_BYTES = 128;

export const WIDGET_COUNT = 64;

export const WIDGET_LINE_BYTES = 64 * 1024;

export const WIDGET_BYTES = 64 * 1024;

export const WIDGET_KEY_TOO_LONG =
  "A program widget was ignored because its key exceeded 128 UTF-8 bytes.";

export const WIDGET_LINE_TOO_LONG =
  "A program widget was ignored because a line exceeded 64 KiB.";

export const WIDGETS_TOO_MANY =
  "A program widget was ignored because the conversation already has 64 widgets.";

export const WIDGETS_TOO_LARGE =
  "A program widget was ignored because all of its program's widgets together exceeded 64 KiB.";

export type Said = {
  readonly key: string;
  readonly placement: ProgramWidget["placement"];
  readonly lines: readonly string[] | null;
};

export type WidgetKept =
  | { readonly kind: "kept"; readonly widgets: readonly ProgramWidget[] }
  | { readonly kind: "same" }
  | { readonly kind: "refused"; readonly why: string };

const bytesOf = (text: string): number =>
  new TextEncoder().encode(text).byteLength;

const same = (one: ProgramWidget, other: ProgramWidget): boolean =>
  one.placement === other.placement &&
  one.lines.length === other.lines.length &&
  one.lines.every((line, at) => line === other.lines[at]);

export const keptWidget = (
  widgets: readonly ProgramWidget[],
  said: Said,
): WidgetKept => {
  if (bytesOf(said.key) > WIDGET_KEY_BYTES)
    return { kind: "refused", why: WIDGET_KEY_TOO_LONG };
  const at = widgets.findIndex((widget) => widget.key === said.key);
  const without = widgets.filter((widget) => widget.key !== said.key);
  if (said.lines === null)
    return at < 0 ? { kind: "same" } : { kind: "kept", widgets: without };
  if (said.lines.some((line) => bytesOf(line) > WIDGET_LINE_BYTES))
    return { kind: "refused", why: WIDGET_LINE_TOO_LONG };
  if (at < 0 && without.length >= WIDGET_COUNT)
    return { kind: "refused", why: WIDGETS_TOO_MANY };
  const widget: ProgramWidget = {
    key: said.key,
    placement: said.placement,
    lines: [...said.lines],
  };
  const next = [...without];
  next.splice(at < 0 ? next.length : at, 0, widget);
  if (bytesOf(JSON.stringify(next)) > WIDGET_BYTES)
    return { kind: "refused", why: WIDGETS_TOO_LARGE };
  if (at >= 0 && same(widgets[at]!, widget)) return { kind: "same" };
  return { kind: "kept", widgets: next };
};
