import { useContext, useEffect, useMemo, useReducer } from "react";

import {
  roleNameOf,
  type PageBody,
  type PageId,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { htmlTitleOf } from "./region-kinds/framing";
import { blocksOf, headOf } from "../comments/blocks";
import type { PageShown } from "../pages/book";
import { PagesContext } from "../pages/context";

export type Named =
  | { readonly kind: "view"; readonly on: { readonly region: string } }
  | { readonly kind: "page"; readonly tendy: TendyId; readonly page: PageId }
  | { readonly kind: "unheld"; readonly page: PageId };

export type DrawingNamer = (title: string | null, drawing: Named) => string;

const headingOf = (markdown: string): string =>
  headOf(blocksOf(markdown))?.words ?? "";

const ownTitleOf = (body: PageBody): string =>
  body.kind === "markdown"
    ? headingOf(body.markdown).trim()
    : htmlTitleOf(body.html);

const bodyOf = (shown: PageShown): PageBody | null =>
  shown.kind === "shown" ? shown.body : null;

export const useDrawingNamer = (): DrawingNamer => {
  const book = useContext(PagesContext);
  const [heardCount, heard] = useReducer((count: number) => count + 1, 0);
  useEffect(() => (book === null ? undefined : book.subscribe(heard)), [book]);
  const titles = useMemo(() => new WeakMap<PageBody, string>(), []);
  const ownTitle = (body: PageBody): string => {
    const held = titles.get(body) ?? ownTitleOf(body);
    titles.set(body, held);
    return held;
  };
  return useMemo(
    () => (title, drawing) => {
      const titled = title === null ? "" : title.trim();
      if (titled !== "") return titled;
      if (drawing.kind === "view") return roleNameOf(drawing.on.region);
      const body =
        drawing.kind === "page" && book !== null
          ? bodyOf(book.shown(drawing.tendy, drawing.page))
          : null;
      const own = body === null ? "" : ownTitle(body);
      return own === "" ? roleNameOf(drawing.page) : own;
    },
    [book, heardCount, titles],
  );
};
