import { expect } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { ProgramMark } from "../src/kit/program-mark";

export const THREE_KINDS = ["claude-code", "pi", "opencode"] as const;

const shapesIn = (markup: string): string =>
  [...markup.matchAll(/ d="([^"]+)"/g)].map((found) => found[1]).join("|");

export const markOf = (kind: string | null): string =>
  shapesIn(renderToStaticMarkup(<ProgramMark kind={kind} size={14} />));

export const PLAIN = markOf(null);

export const markBeside = (place: Element): string => {
  const drawn = place.querySelector("svg");
  if (drawn === null)
    throw new Error(`nothing is drawn next to ${place.textContent}`);
  expect(drawn.getAttribute("aria-hidden")).toBe("true");
  return shapesIn(drawn.outerHTML);
};
