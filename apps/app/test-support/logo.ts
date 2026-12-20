export const LOGO_PATH =
  "M750 385 C753 341 741 336 700 332 C600 328 500 303 445 215 C394 132 463 47 580 53 C693 59 807 145 804 283 C860 139 1040 112 1140 208 C1248 312 1148 395 1019 397 C934 399 898 361 853 360 C832 360 826 374 822 398 Q785 396 750 385Z";

const hidden = (node: Node): boolean =>
  node instanceof Element &&
  (node.getAttribute("aria-hidden") === "true" ||
    node.tagName.toLowerCase() === "svg");

export const heard = (node: Node): string => {
  if (hidden(node)) return "";
  if (node.nodeType === node.TEXT_NODE) return node.textContent ?? "";
  return [...node.childNodes].map(heard).join("");
};

export const seen = (node: Node): string => {
  if (node instanceof Element && node.classList.contains("sr-only")) return "";
  if (node instanceof Element && node.tagName.toLowerCase() === "svg")
    return node.querySelector("path")?.getAttribute("d") === LOGO_PATH
      ? "[sprout]"
      : "[svg]";
  if (node.nodeType === node.TEXT_NODE) return node.textContent ?? "";
  return [...node.childNodes].map(seen).join("");
};
