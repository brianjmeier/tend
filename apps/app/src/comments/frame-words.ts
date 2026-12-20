import { spotWords } from "../../../../packages/protocol/src/index";
import type { Box, Scroll, Spot } from "../transcript/scroll";
import { clamp, type Size } from "../kit/measure";
import type { SpotOn } from "./spots";
import { BLOCKS, quoteOf, textsIn } from "./element";

export type Worded = { readonly words: string; readonly heading: string };

export const NO_WORDS: Worded = { words: "", heading: "" };

const BLOCK = `${BLOCKS}, summary, label, button`;

const HEADING = "h1, h2, h3, h4, h5, h6";

const textOf = (element: Element): string =>
  spotWords(textsIn(element).join(" "));

const headingBefore = (block: Element): string => {
  const before = [...block.ownerDocument.querySelectorAll(HEADING)].filter(
    (one) =>
      one !== block &&
      !one.contains(block) &&
      (one.compareDocumentPosition(block) & one.DOCUMENT_POSITION_FOLLOWING) !==
        0,
  );
  const nearest = before.at(-1);
  return nearest === undefined ? "" : textOf(nearest);
};

export const wordsUnder = (element: Element): Worded => {
  const block = element.closest(BLOCK) ?? element;
  const words = textOf(block);
  return words === ""
    ? NO_WORDS
    : { words, heading: block.matches(HEADING) ? "" : headingBefore(block) };
};

export const wordsAt = (
  frame: HTMLIFrameElement | null,
  at: Spot,
  pointed: (document: Document, at: Spot) => Element | null,
): Worded => {
  const document = frame?.contentDocument ?? null;
  const under = document === null ? null : pointed(document, at);
  return under === null ? NO_WORDS : wordsUnder(under);
};

const drawn = (element: Element): element is HTMLElement =>
  "offsetWidth" in element;

export const boxInFrame = (
  frame: HTMLIFrameElement,
  inner: HTMLElement,
  outer: HTMLElement,
  scroll: Scroll,
): Box | null => {
  const body = frame.contentDocument?.body ?? null;
  if (body === null) return null;
  const inFrame = scroll.box(inner, body);
  const placed = scroll.box(frame, outer);
  return {
    x: placed.x + inFrame.x,
    y: placed.y + inFrame.y,
    width: inFrame.width,
    height: inFrame.height,
  };
};

export const wordsBoxAt = (
  frame: HTMLIFrameElement | null,
  drawing: HTMLElement,
  at: Spot,
  scroll: Scroll,
): Box | null => {
  const document = frame?.contentDocument ?? null;
  const under = document === null ? null : scroll.pointed(document, at);
  const block = under === null ? null : (under.closest(BLOCK) ?? under);
  if (frame === null || block === null || !drawn(block)) return null;
  return boxInFrame(frame, block, drawing, scroll);
};

export const shareOf = (offset: number, length: number): number =>
  length > 0 ? Math.round(clamp((offset / length) * 100, 0, 100) * 10) / 10 : 0;

export const selectedSpot = (
  words: string,
  at: { readonly left: number; readonly bottom: number },
  size: Size,
): SpotOn => ({
  kind: "spot",
  words: quoteOf(words, ""),
  heading: "",
  x: shareOf(at.left, size.width),
  y: shareOf(at.bottom, size.height),
});
