const CLICKABLE_TAGS = new Set([
  "A",
  "BUTTON",
  "INPUT",
  "SELECT",
  "TEXTAREA",
  "LABEL",
  "SUMMARY",
]);

const INTERACTIVE_ROLES = new Set([
  "button",
  "link",
  "menuitem",
  "tab",
  "checkbox",
  "radio",
  "switch",
  "option",
]);

const clickable = (element: HTMLElement): boolean =>
  CLICKABLE_TAGS.has(element.tagName) ||
  (element.hasAttribute("contenteditable") &&
    element.getAttribute("contenteditable") !== "false") ||
  (element.hasAttribute("tabindex") &&
    element.getAttribute("tabindex") !== "-1") ||
  INTERACTIVE_ROLES.has(element.getAttribute("role") ?? "");

const pathOf = (target: Element): readonly Element[] => {
  const path: Element[] = [];
  for (let at: Element | null = target; at !== null; at = at.parentElement)
    path.push(at);
  return path;
};

type Step = "drags" | "blocks" | "walks on";

const stepAt = (element: Element, target: Element): Step => {
  if (!(element instanceof HTMLElement)) return "walks on";
  const mark = element.getAttribute("data-tauri-drag-region");
  if (mark === null) return clickable(element) ? "blocks" : "walks on";
  if (mark === "false") return "blocks";
  if (mark === "deep") return "drags";
  return mark === "" || mark === "true"
    ? element === target
      ? "drags"
      : "blocks"
    : "walks on";
};

export const shellDragsFrom = (target: Element): boolean => {
  const decided = pathOf(target)
    .map((element) => stepAt(element, target))
    .find((step) => step !== "walks on");
  return decided === "drags";
};
