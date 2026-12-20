import {
  markSelector,
  QUOTE_CHARS,
  WHOLE,
  type On,
} from "../../../../packages/protocol/src/index";

export const BLOCKS =
  "p, li, tr, dt, dd, h1, h2, h3, h4, h5, h6, blockquote, pre, figcaption, caption";

const ELEMENT = `[data-comment-element], ${BLOCKS}`;

const LABEL = "span, strong, em, small, code, time, label";

const APART = "[data-card-comments], [data-card-bar], [data-composer]";

export const WORDS_CHANGED = "The words it was on have changed.";

export const single = (words: string): string =>
  words.replace(/\s+/g, " ").trim();

const bare = (words: string): string => words.replace(/\s+/g, "");

export const quoteOf = (words: string, selected: string): string => {
  const chosen = single(selected);
  return (chosen === "" ? single(words) : chosen).slice(0, QUOTE_CHARS);
};

export type Candidate = { readonly selector: string; readonly words: string };

type Placed =
  | { readonly kind: "element"; readonly index: number }
  | { readonly kind: "whole"; readonly changed: boolean };

const holds = (one: Candidate, quote: string): boolean =>
  bare(one.words).includes(bare(quote));

export const placeOn = (on: On, candidates: readonly Candidate[]): Placed => {
  if (on.kind !== "element") return { kind: "whole", changed: false };
  const named = candidates.findIndex(
    (one) => one.selector === on.selector && holds(one, on.quote),
  );
  if (named !== -1) return { kind: "element", index: named };
  const holding =
    bare(on.quote) === ""
      ? []
      : candidates.flatMap((one, index) =>
          holds(one, on.quote) ? [index] : [],
        );
  if (holding.length === 0) return { kind: "whole", changed: true };
  const tightest = holding.reduce((best, index) =>
    bare(candidates[index]!.words).length < bare(candidates[best]!.words).length
      ? index
      : best,
  );
  return { kind: "element", index: tightest };
};

export const textsIn = (node: Node): readonly string[] => {
  if (node instanceof Element && node.matches('[aria-hidden="true"] > kbd'))
    return [];
  return node.nodeType === node.TEXT_NODE
    ? [node.nodeValue ?? ""]
    : [...node.childNodes].flatMap(textsIn);
};

const wordsIn = (element: Element): string =>
  single(textsIn(element).join(" "));

const pathOf = (root: Element, element: Element): string => {
  const steps: string[] = [];
  for (
    let at = element;
    at !== root && at.parentElement !== null;
    at = at.parentElement
  ) {
    const tag = at.tagName;
    const place =
      [...at.parentElement.children]
        .filter((one) => one.tagName === tag)
        .indexOf(at) + 1;
    steps.unshift(`${tag.toLowerCase()}:nth-of-type(${place})`);
  }
  return steps.join(" > ");
};

const CARD = ":scope";

const selectorIn = (root: Element, element: Element, under: string): string => {
  const named = element.getAttribute("data-comment-element");
  return named === null
    ? `${under} > ${pathOf(root, element)}`
    : markSelector(named);
};

const elementOf = (root: Element, node: Node): Element | null => {
  const from = node instanceof Element ? node : node.parentElement;
  const found = from?.closest(ELEMENT) ?? from?.closest(LABEL) ?? null;
  return found !== null &&
    found !== root &&
    root.contains(found) &&
    found.closest(APART) === null
    ? found
    : null;
};

type Found = Candidate & { readonly element: Element };

export const elementsIn = (root: Element, under: string): readonly Found[] => {
  const blocks = [...root.querySelectorAll(ELEMENT)];
  const labels =
    under === CARD
      ? [...root.querySelectorAll(LABEL)].filter(
          (element) => element.closest(ELEMENT) === null,
        )
      : [];
  return [...blocks, ...labels]
    .filter((element) => element.closest(APART) === null)
    .map((element) => ({
      element,
      selector: selectorIn(root, element, under),
      words: wordsIn(element),
    }));
};

export const onAt = (
  root: Element,
  node: Node,
  selected: string,
  under: string,
): On => {
  const element = elementOf(root, node);
  const quote = element === null ? "" : quoteOf(wordsIn(element), selected);
  return element === null || quote === ""
    ? WHOLE
    : { kind: "element", selector: selectorIn(root, element, under), quote };
};

const SHOWN = "data-block-shown";

export const onIn = (card: Element, node: Node, selected: string): On => {
  const shown =
    (node instanceof Element ? node : node.parentElement)?.closest(
      `[${SHOWN}]`,
    ) ?? null;
  const root =
    shown !== null && card.contains(shown) ? shown.firstElementChild : null;
  if (shown === null || root === null) return onAt(card, node, selected, CARD);
  const under = shown.getAttribute(SHOWN) ?? "";
  const on = onAt(root, node, selected, under);
  if (on.kind === "element") return on;
  const quote = quoteOf(wordsIn(root), selected);
  return quote === "" ? WHOLE : { kind: "element", selector: under, quote };
};

export const selectedOn = (card: Element): On | null => {
  const selection = card.ownerDocument.getSelection();
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0)
    return null;
  const range = selection.getRangeAt(0);
  if (
    !card.contains(range.startContainer) ||
    !card.contains(range.endContainer) ||
    selection.toString().trim() === ""
  )
    return null;
  const on = onIn(card, range.startContainer, selection.toString());
  return on.kind === "element" ? on : null;
};

export const blockElementAt = (card: Element, on: On): Element | null => {
  if (on.kind !== "element") return null;
  const found = [...card.querySelectorAll(`[${SHOWN}]`)].flatMap((shown) => {
    const root = shown.firstElementChild;
    const under = shown.getAttribute(SHOWN) ?? "";
    if (root === null) return [];
    return under === on.selector
      ? [root]
      : elementsIn(root, under).flatMap((one) =>
          one.selector === on.selector ? [one.element] : [],
        );
  });
  return found[0] ?? null;
};

export type Where =
  | {
      readonly kind: "element";
      readonly element: Element;
      readonly selector: string;
    }
  | { readonly kind: "whole"; readonly changed: boolean };

export const placeIn = (root: Element | null, on: On): Where => {
  if (root === null || on.kind !== "element")
    return { kind: "whole", changed: false };
  const found = elementsIn(root, CARD);
  // Older pins quoted the keyboard shortcut before the option's words.
  const prefix = on.quote.match(/^(?:[A-Z]|[0-9]+) /)?.[0];
  if (prefix && on.selector.startsWith('[data-comment-element="option ')) {
    const option = found.find(
      (one) =>
        one.selector === on.selector &&
        quoteOf(prefix + one.words, "") === on.quote,
    );
    if (option)
      return {
        kind: "element",
        element: option.element,
        selector: option.selector,
      };
  }
  const placed = placeOn(on, found);
  return placed.kind === "element"
    ? {
        kind: "element",
        element: found[placed.index]!.element,
        selector: found[placed.index]!.selector,
      }
    : placed;
};
