import { PropertySymbol, Window } from "happy-dom";
import { configure } from "@testing-library/dom";

const testWindow =
  (Reflect.get(globalThis, "window") as unknown as Window | undefined) ??
  new Window({ url: "http://localhost" });

// A frame never loads a real page: a test fires its load itself, and whatever
// this machine serves on localhost (an app on port 80) must not answer it.
testWindow.happyDOM.settings.disableIframePageLoading = true;

class TestCSSStyleSheet {
  replaceSync(_css: string) {}
}

const cssStyleSheet =
  Reflect.get(testWindow, "CSSStyleSheet") ?? TestCSSStyleSheet;
if (Reflect.get(testWindow.document, "adoptedStyleSheets") === undefined) {
  Reflect.set(testWindow.document, "adoptedStyleSheets", []);
}

if (Reflect.get(testWindow.Element.prototype, "getAnimations") === undefined) {
  Reflect.set(testWindow.Element.prototype, "getAnimations", () => []);
}
Reflect.set(globalThis, "BASE_UI_ANIMATIONS_DISABLED", true);

const typedInto = (page: Document, command: string, text: string): boolean => {
  const active = page.activeElement;
  if (
    command !== "insertText" ||
    active === null ||
    active.tagName !== "TEXTAREA"
  )
    return false;
  const field = active as HTMLTextAreaElement;
  const from = field.selectionStart;
  const next = `${field.value.slice(0, from)}${text}${field.value.slice(field.selectionEnd)}`;
  Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(field),
    "value",
  )!.set!.call(field, next);
  field.setSelectionRange(from + text.length, from + text.length);
  const Input = testWindow.InputEvent as unknown as typeof InputEvent;
  field.dispatchEvent(
    new Input("input", { bubbles: true, inputType: "insertText", data: text }),
  );
  return true;
};
if (Reflect.get(testWindow.document, "execCommand") === undefined) {
  Reflect.set(
    Object.getPrototypeOf(testWindow.document),
    "execCommand",
    function (this: Document, command: string, _ui: boolean, text: string) {
      return typedInto(this, command, text);
    },
  );
}

const list = (query: string, matches: boolean): MediaQueryList =>
  ({
    matches,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }) as unknown as MediaQueryList;

let coarsePointer = false;
export const setCoarsePointer = (coarse: boolean): void => {
  coarsePointer = coarse;
};

export const setScreenWidth = (width: number, height = 900): void => {
  const matchMedia = (query: string): MediaQueryList => {
    if (/\(pointer:\s*coarse\)/.test(query)) return list(query, coarsePointer);
    const max = /\(max-width:\s*(\d+)px\)/.exec(query);
    const min = /\(min-width:\s*(\d+)px\)/.exec(query);
    if (query.includes("orientation"))
      return list(
        query,
        query.includes("portrait") ? height > width : height <= width,
      );
    return list(
      query,
      (max !== null || min !== null) &&
        (max === null || width <= Number(max[1])) &&
        (min === null || width >= Number(min[1])),
    );
  };
  Reflect.set(testWindow, "matchMedia", matchMedia);
};
setScreenWidth(1440);

type WheelInit = MouseEventInit & {
  deltaX?: number;
  deltaY?: number;
  deltaZ?: number;
  deltaMode?: number;
};

export const wheelsAsInBrowsers = (target: object): void => {
  const Mouse = Reflect.get(
    target,
    "MouseEvent",
  ) as unknown as typeof MouseEvent;
  class BrowserWheelEvent extends Mouse {
    readonly deltaX: number;
    readonly deltaY: number;
    readonly deltaZ: number;
    readonly deltaMode: number;
    constructor(type: string, init: WheelInit = {}) {
      super(type, init);
      this.deltaX = init.deltaX ?? 0;
      this.deltaY = init.deltaY ?? 0;
      this.deltaZ = init.deltaZ ?? 0;
      this.deltaMode = init.deltaMode ?? 0;
    }
  }
  Reflect.set(target, "WheelEvent", BrowserWheelEvent);
};
wheelsAsInBrowsers(testWindow);

/** happy-dom holds an observer's callback only weakly, so a garbage collection would make it deaf without a word. */
class HeldMutationObserver extends testWindow.MutationObserver {
  readonly #held: unknown[] = [];
  override observe(
    ...[target, options]: Parameters<
      InstanceType<typeof testWindow.MutationObserver>["observe"]
    >
  ): void {
    super.observe(target, options);
    this.#held.push(
      target[PropertySymbol.mutationListeners].at(-1)?.callback.deref(),
    );
  }
}
Reflect.set(testWindow, "MutationObserver", HeldMutationObserver);

const INSPECT_LIMIT = 160;
const cut = (text: string): string =>
  text.length > INSPECT_LIMIT ? `${text.slice(0, INSPECT_LIMIT)}…` : text;
const describeNode = (node: Node): string => {
  if (node.nodeType === node.ELEMENT_NODE) {
    const element = node as Element;
    const attributes = Array.from(
      element.attributes,
      (attribute) => ` ${attribute.name}="${attribute.value}"`,
    ).join("");
    return cut(`<${element.tagName.toLowerCase()}${attributes}>`);
  }
  if (node.nodeType === node.TEXT_NODE)
    return cut(`#text ${JSON.stringify(node.textContent ?? "")}`);
  return node.nodeName;
};
Object.defineProperty(
  testWindow.Node.prototype,
  Symbol.for("nodejs.util.inspect.custom"),
  {
    configurable: true,
    value: function (this: Node) {
      return describeNode(this);
    },
  },
);

Object.assign(globalThis, {
  CSSStyleSheet: cssStyleSheet,
  CSS: testWindow.CSS,
  document: testWindow.document,
  window: testWindow,
  navigator: testWindow.navigator,
  Element: testWindow.Element,
  HTMLElement: testWindow.HTMLElement,
  HTMLInputElement: testWindow.HTMLInputElement,
  Node: testWindow.Node,
  FormData: testWindow.FormData,
  Window: testWindow.constructor,
  ResizeObserver: testWindow.ResizeObserver,
  MutationObserver: testWindow.MutationObserver,
  PointerEvent: testWindow.PointerEvent,
  getComputedStyle: testWindow.getComputedStyle,
  requestAnimationFrame: testWindow.requestAnimationFrame,
  cancelAnimationFrame: testWindow.cancelAnimationFrame,
});

export const WAIT_FOR_DEADLINE_MS = 20_000;
configure({ asyncUtilTimeout: WAIT_FOR_DEADLINE_MS });
