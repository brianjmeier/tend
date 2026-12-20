import { fireEvent } from "@testing-library/react";
import { Window } from "happy-dom";

import { FOCUS_RING } from "../src/kit/primitives";

if (Reflect.get(globalThis, "document") === undefined) {
  const window = new Window({ url: "http://localhost" });
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    Node: window.Node,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    MutationObserver: window.MutationObserver,
    ResizeObserver: window.ResizeObserver,
    PointerEvent: window.PointerEvent,
    CSS: window.CSS,
    getComputedStyle: window.getComputedStyle.bind(window),
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  });
}

if (Reflect.get(globalThis, "DOMRect") === undefined)
  Reflect.set(
    globalThis,
    "DOMRect",
    Reflect.get(Reflect.get(globalThis, "window") as object, "DOMRect"),
  );

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

export const openMenu = (trigger: Element): void => {
  fireEvent.pointerDown(trigger, { pointerType: "mouse", button: 0 });
  fireEvent.mouseDown(trigger, { button: 0 });
};

export const frame = (): Promise<void> =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

export const ringOf = (
  field: Element,
): readonly [readonly string[], boolean] => [
  FOCUS_RING.split(" ").filter((one) => !field.classList.contains(one)),
  field.classList.contains("outline-none"),
];

export const tipSaid = (tip: Element): readonly [string, string | null] => [
  [...tip.childNodes]
    .filter((one) => one.nodeType === 3)
    .map((one) => one.textContent)
    .join(""),
  tip.querySelector("kbd")?.textContent ?? null,
];
