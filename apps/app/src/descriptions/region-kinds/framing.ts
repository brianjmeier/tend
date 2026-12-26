import {
  decodeWith,
  PAGE_CONTRACT,
  real,
  struct,
  text,
  union,
  whole,
  words,
  type Decoder,
  type PageFraming,
} from "../../../../../packages/protocol/src/index";
import type { Timers } from "../../../../../packages/world/src/index";
import type { Face } from "../../settings/appearance";

export const NONCE_NAME = "tend-page-nonce";

const NONCE = /^[0-9]{1,20}$/;

export type Framing = { readonly sandbox: string; readonly srcdoc: string };

export type Asked =
  | { readonly kind: "press"; readonly label: string }
  | { readonly kind: "tell"; readonly words: string };

export type PageAsks = {
  readonly kind: "asks";
  readonly id: number;
  readonly asked: Asked;
};

export type PageAnswer = {
  readonly kind: "answer";
  readonly id: number;
  readonly refused: string | null;
};

export type PageSize = {
  readonly kind: "size";
  readonly width: number;
  readonly height: number;
};

const pageSize: Decoder<PageSize> = struct<PageSize>({
  kind: words<"size">(["size"]),
  width: real,
  height: real,
});

export const sizeOf = (data: unknown): PageSize | null => {
  const read = decodeWith(pageSize, data);
  return read.kind === "decoded" ? read.value : null;
};

const asked: Decoder<Asked> = union<Asked>({
  press: { label: text },
  tell: { words: text },
});

const pageAsks: Decoder<PageAsks> = struct<PageAsks>({
  kind: words<"asks">(["asks"]),
  id: whole,
  asked,
});

export const asksOf = (data: unknown): PageAsks | null => {
  const read = decodeWith(pageAsks, data);
  return read.kind === "decoded" ? read.value : null;
};

export const windowNonce = (document: Document): string | null => {
  const content =
    document
      .querySelector(`meta[name="${NONCE_NAME}"]`)
      ?.getAttribute("content") ?? null;
  return content !== null && NONCE.test(content) ? content : null;
};

const OBJECT = `(() => {
  const waiting = new Map()
  let next = 0
  addEventListener("message", (event) => {
    if (event.source !== parent || event.data === null || typeof event.data !== "object" || event.data.kind !== "answer") return
    const held = waiting.get(event.data.id)
    if (held === undefined) return
    waiting.delete(event.data.id)
    if (event.data.refused === null) held.resolve()
    else held.reject(new Error(String(event.data.refused)))
  })
  const asks = (asked) =>
    new Promise((resolve, reject) => {
      next += 1
      waiting.set(next, { resolve, reject })
      parent.postMessage({ kind: "asks", id: next, asked }, "*")
    })
  const object = Object.freeze({ press: (label) => asks({ kind: "press", label: String(label) }), tell: (words) => asks({ kind: "tell", words: String(words) }) })
  Object.defineProperty(window, ${JSON.stringify(PAGE_CONTRACT.object)}, { value: object, enumerable: true })
  const up = parent
  const root = document.documentElement
  new ResizeObserver(() => {
    up.postMessage({ kind: "size", width: root.scrollWidth > root.clientWidth ? root.scrollWidth : 0, height: root.getBoundingClientRect().height }, "*")
  }).observe(root)
})()`;

const FIT = "html{width:fit-content}";

const viewWidthOf = (box: string): number =>
  Number(box.trim().split(/[\s,]+/)[2]);

export const atOwnWidth = (root: ParentNode): void =>
  root.querySelectorAll("svg[viewBox]").forEach((svg) => {
    const width = svg.getAttribute("width");
    const own = viewWidthOf(svg.getAttribute("viewBox") ?? "");
    if (
      svg.parentElement?.closest("svg") !== null ||
      (width !== null && !width.trim().endsWith("%")) ||
      !(own > 0)
    )
      return;
    svg.setAttribute("width", String(own));
  });

const policyOf = (framing: PageFraming): string =>
  `<meta http-equiv="Content-Security-Policy" content="${framing.policy}">`;

const scriptedDoc = (
  html: string,
  nonce: string,
  parser: DOMParser,
  face: Face,
  look: string,
): string => {
  const doc = parser.parseFromString(html, "text/html");
  doc
    .querySelectorAll("script")
    .forEach((script) => script.setAttribute("nonce", nonce));
  atOwnWidth(doc);
  const policy = doc.createElement("meta");
  policy.setAttribute("http-equiv", "Content-Security-Policy");
  policy.setAttribute("content", PAGE_CONTRACT.scripted.policy);
  const scheme = doc.createElement("meta");
  scheme.setAttribute("name", "color-scheme");
  scheme.setAttribute("content", face);
  const base = doc.createElement("base");
  base.setAttribute("target", PAGE_CONTRACT.target);
  const fit = doc.createElement("style");
  fit.textContent = `${FIT}${look}`;
  const object = doc.createElement("script");
  object.setAttribute("nonce", nonce);
  object.textContent = OBJECT;
  doc.head.prepend(policy, scheme, base, fit, object);
  return `<!doctype html>${doc.documentElement.outerHTML}`;
};

export const wordsFraming = (
  html: string,
  face: Face,
  look: string,
): Framing => ({
  sandbox: PAGE_CONTRACT.words.sandbox,
  srcdoc: `${policyOf(PAGE_CONTRACT.words)}<meta name="color-scheme" content="${face}"><base target="${PAGE_CONTRACT.target}"><style>${FIT}${look}</style>${html}`,
});

export const scriptedFraming = (
  html: string,
  nonce: string,
  parser: DOMParser,
  face: Face,
  look: string,
): Framing => ({
  sandbox: PAGE_CONTRACT.scripted.sandbox,
  srcdoc: scriptedDoc(html, nonce, parser, face, look),
});

const OWN_DOCUMENT = "about:srcdoc";

export const HANDLER_MARK = "data-tend-on";

const HANDLER = /^on[a-z]+$/;

const SCRIPT_LINK = /^\s*javascript:/i;

const WINDOW_HOSTS = new Set(["body", "frameset"]);

const LINKS = new Set(["a", "area"]);

const unescapedLink = (code: string): string => {
  try {
    return decodeURIComponent(code);
  } catch {
    return code;
  }
};

const ATTACH = `const tendOn = (mark, type, onWindow, handler) => {
  const element = document.querySelector('[${HANDLER_MARK}="' + mark + '"]');
  if (element === null) return;
  (onWindow ? window : element).addEventListener(type, function (event) {
    if (handler.call(element, event) === false) event.preventDefault();
  });
};`;

const handled = (code: string): string =>
  `function (event) {\n${code.replace(/<\/(script)/gi, "<\\/$1")}\n}`;

const handlersMoved = (doc: Document, nonce: string): void => {
  const lines: string[] = [];
  doc.querySelectorAll("*").forEach((element) => {
    const handlers = [...element.attributes].filter((one) =>
      HANDLER.test(one.name),
    );
    const linking = LINKS.has(element.localName)
      ? (["href", "xlink:href"].find((name) =>
          SCRIPT_LINK.test(element.getAttribute(name) ?? ""),
        ) ?? null)
      : null;
    const linked = linking === null ? null : element.getAttribute(linking);
    if (handlers.length === 0 && linked === null) return;
    const mark = String(lines.length);
    element.setAttribute(HANDLER_MARK, mark);
    const onWindow = WINDOW_HOSTS.has(element.localName);
    handlers.forEach(({ name, value }) => {
      element.removeAttribute(name);
      lines.push(
        `tendOn(${mark}, ${JSON.stringify(name.slice(2))}, ${onWindow}, ${handled(value)});`,
      );
    });
    if (linking !== null && linked !== null) {
      element.setAttribute(linking, "#");
      lines.push(
        `tendOn(${mark}, "click", false, ${handled(`event.preventDefault();\n${unescapedLink(linked.replace(SCRIPT_LINK, ""))}`)});`,
      );
    }
  });
  if (lines.length === 0) return;
  const script = doc.createElement("script");
  script.setAttribute("nonce", nonce);
  script.textContent = [ATTACH, ...lines].join("\n");
  doc.body.append(script);
};

const fileDoc = (
  html: string,
  nonce: string | null,
  parser: DOMParser,
): string => {
  const doc = parser.parseFromString(html, "text/html");
  doc
    .querySelectorAll("script")
    .forEach((script) =>
      nonce === null ? script.remove() : script.setAttribute("nonce", nonce),
    );
  doc.querySelectorAll("base").forEach((base) => base.remove());
  if (nonce !== null) handlersMoved(doc, nonce);
  const policy = doc.createElement("meta");
  policy.setAttribute("http-equiv", "Content-Security-Policy");
  policy.setAttribute("content", PAGE_CONTRACT.file.policy);
  const base = doc.createElement("base");
  base.setAttribute("href", OWN_DOCUMENT);
  doc.head.prepend(policy, base);
  return `<!doctype html>${doc.documentElement.outerHTML}`;
};

export const fileFraming = (
  html: string,
  nonce: string | null,
  parser: DOMParser,
): Framing => ({
  sandbox: nonce === null ? "" : PAGE_CONTRACT.file.sandbox,
  srcdoc: fileDoc(html, nonce, parser),
});

export const htmlTitleOf = (html: string): string =>
  new window.DOMParser().parseFromString(html, "text/html").title.trim();

export type FramesHere = "sealed" | "open" | "silent";

export const FRAMES_ANSWER_MS = 10_000;

const FRAMES_PROBE = `<script>parent.postMessage({ kind: "tend-frames", ipc: typeof window.ipc, rtc: typeof RTCPeerConnection, transport: typeof WebTransport }, "*");</script>`;

const framesSealed = (data: unknown): boolean => {
  const heard = data as Record<string, unknown> | null;
  return (
    heard?.["ipc"] === "undefined" &&
    heard["rtc"] === "undefined" &&
    heard["transport"] === "undefined"
  );
};

const probed = (
  page: Window,
  nonce: string,
  parser: DOMParser,
  timers: Timers,
): Promise<FramesHere> => {
  const framing = fileFraming(FRAMES_PROBE, nonce, parser);
  const frame = page.document.createElement("iframe");
  frame.hidden = true;
  frame.sandbox.value = framing.sandbox;
  frame.srcdoc = framing.srcdoc;
  const heard = new Promise<FramesHere>((resolve) => {
    const ended = (found: FramesHere): void => {
      page.removeEventListener("message", listened);
      timers.clearTimeout(late);
      frame.remove();
      resolve(found);
    };
    const listened = (event: MessageEvent): void => {
      if (
        event.source === frame.contentWindow &&
        (event.data as { kind?: unknown } | null)?.kind === "tend-frames"
      )
        ended(framesSealed(event.data) ? "sealed" : "open");
    };
    const late = timers.setTimeout(() => ended("silent"), FRAMES_ANSWER_MS);
    page.addEventListener("message", listened);
  });
  page.document.body.append(frame);
  return heard;
};

const answered = new WeakMap<Element, Promise<FramesHere>>();

export const framesChecked = (
  page: Window,
  nonce: string,
  parser: DOMParser,
  timers: Timers,
): Promise<FramesHere> => {
  const meta = page.document.querySelector(`meta[name="${NONCE_NAME}"]`);
  const kept = meta === null ? undefined : answered.get(meta);
  if (kept !== undefined) return kept;
  const answer = probed(page, nonce, parser, timers);
  if (meta !== null) {
    answered.set(meta, answer);
    void answer.then((found) => {
      if (found === "silent") answered.delete(meta);
    });
  }
  return answer;
};
