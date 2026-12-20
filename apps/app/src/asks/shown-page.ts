import type { ShownPage } from "../../../../packages/view/src/index";
import { useDrawingNamer } from "../descriptions/drawing-name";

export type ShowWords = { readonly word: string; readonly sentence: string };

export const useShowWords = (shown: ShownPage, asker: string): ShowWords => {
  const name = useDrawingNamer()(shown.title, {
    kind: "page",
    tendy: shown.page.tendy,
    page: shown.page.page,
  });
  return {
    word: `Show ${name}`,
    sentence: `Bring ${name} into view on ${asker}'s canvas`,
  };
};
