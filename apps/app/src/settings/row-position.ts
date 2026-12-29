import type { Scroll } from "../transcript/scroll";

export type Kept = { readonly row: HTMLElement; readonly offset: number };

export const shownRow = (scroll: Scroll, row: HTMLElement): boolean =>
  row.isConnected && scroll.place(row).height > 0;

export const keptAt = (scroll: Scroll, page: HTMLElement): Kept | null => {
  const at = scroll.position(page);
  if (at <= 0) return null;
  // Anchor the setting the person is editing, even if its top is offscreen.
  // Anchoring the next row instead moves the page by the height of every
  // control that opens or closes inside the editor.
  for (const row of page.querySelectorAll<HTMLElement>(
    "[data-settings-section], [data-setting]",
  )) {
    if (!shownRow(scroll, row)) continue;
    const { y, height } = scroll.box(row, page);
    if (y >= at || (row.hasAttribute("data-setting") && y + height > at))
      return { row, offset: y - at };
  }
  return null;
};
