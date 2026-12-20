export { MissingPageElement } from "./html";
import type { BoardFormat } from "../../../tend/src/tend";
import type { WebView, World } from "../../../world/src/index";
import type { Block } from "./content";
import { documentOf, htmlOf, staticPages } from "./html";
import { flowchart } from "./mermaid";
import { mermaidRenderer, openRenderer } from "./mermaid-render";

type Preview = { images: string[]; pages: number };
type Export = Preview & { format: "html" | "mermaid"; source: string };

const WIDTH = 900;
const HEIGHT = 1280;
const OVERLAP = 48;
const MAX_IMAGES = 6;

const preview = async (view: WebView, html: string): Promise<Preview> => {
  const size = await view.evaluate(`(async () => {
    const page = new DOMParser().parseFromString(${JSON.stringify(html)}, "text/html")
    document.documentElement.replaceWith(page.documentElement)
    const main = document.querySelector("main")
    document.body.style.overflow = "hidden"
    main.style.width = innerWidth + "px"
    main.style.margin = "0"
    main.style.transformOrigin = "top left"
    for (const chart of main.querySelectorAll("figure > svg")) {
      chart.style.width = chart.viewBox.baseVal.width + "px"
    }
    await document.fonts.ready
    return [main.scrollWidth, main.scrollHeight]
  })()`);
  if (
    !Array.isArray(size) ||
    size.length !== 2 ||
    !size.every((n) => Number.isSafeInteger(n) && n > 0)
  )
    throw new Error("The preview has no visible content.");
  const [wide, tall] = size as [number, number];
  const scale = Math.max(0.8, Math.min(1, WIDTH / wide, HEIGHT / tall));
  const width = Math.round(wide * scale);
  const height = Math.round(tall * scale);
  const columns = Math.max(1, Math.ceil((width - OVERLAP) / (WIDTH - OVERLAP)));
  const rows = Math.max(1, Math.ceil((height - OVERLAP) / (HEIGHT - OVERLAP)));
  const pages = rows * columns;
  const images: string[] = [];
  for (let i = 0; i < Math.min(pages, MAX_IMAGES); i++) {
    const left = (i % columns) * (WIDTH - OVERLAP);
    const top = Math.floor(i / columns) * (HEIGHT - OVERLAP);
    await view.resize(WIDTH, Math.max(100, Math.min(HEIGHT, height - top)));
    await view.evaluate(
      `document.querySelector("main").style.transform = "translate(${Math.max(WIDTH - width, 0) / 2 - left}px, -${top}px) scale(${scale})"`,
    );
    images.push(
      await view.screenshot({
        format: "jpeg",
        quality: 85,
        encoding: "base64",
      }),
    );
  }
  return { images, pages };
};

export const render = async (
  world: Pick<World, "openWebView">,
  title: string,
  blocks: readonly Block[],
  format: BoardFormat,
  signal: AbortSignal,
): Promise<Export[]> => {
  signal.throwIfAborted();
  const view = world.openWebView(WIDTH, HEIGHT);
  const close = () => view.close();
  signal.addEventListener("abort", close, { once: true });
  try {
    await openRenderer(view);
    const content = await staticPages(view, blocks);
    const diagram = mermaidRenderer(view);
    const html =
      format === "mermaid" ? null : await htmlOf(title, content, diagram);
    const exports: Export[] = [];
    if (format !== "html") {
      const source = flowchart(content);
      const picture = documentOf(
        title,
        `<figure>${await diagram(source)}</figure>`,
      );
      exports.push({
        format: "mermaid",
        source,
        ...(await preview(view, picture)),
      });
    }
    if (html !== null)
      exports.unshift({
        format: "html",
        source: html,
        ...(await preview(view, html)),
      });
    return exports;
  } finally {
    signal.removeEventListener("abort", close);
    if (!signal.aborted) close();
  }
};
