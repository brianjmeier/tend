import type { BoardFormat } from "../../../tend/src/tend"
import type { WebView, World } from "../../../world/src/index"
import type { Block } from "./content"
import { documentOf, htmlOf, staticPages } from "./html"
import { flowchart } from "./mermaid"
import { mermaidRenderer, openRenderer } from "./mermaid-render"

type Export = { format: "html" | "mermaid"; source: string; image: string }

const WIDTH = 900
const HEIGHT = 1280

const preview = async (view: WebView, html: string): Promise<string> => {
  const height = await view.evaluate(`(async () => {
    const page = new DOMParser().parseFromString(${JSON.stringify(html)}, "text/html")
    document.documentElement.replaceWith(page.documentElement)
    await document.fonts.ready
    const main = document.querySelector("main")
    const scale = Math.min(1, ${HEIGHT} / main.scrollHeight, innerWidth / main.scrollWidth)
    main.style.width = main.offsetWidth + "px"
    main.style.transformOrigin = "top left"
    main.style.transform = "scale(" + scale + ")"
    main.style.marginLeft = ((innerWidth - main.scrollWidth * scale) / 2) + "px"
    document.body.style.overflow = "hidden"
    return Math.ceil(main.scrollHeight * scale)
  })()`)
  if (typeof height !== "number" || !Number.isFinite(height) || height <= 0) throw new Error("The preview has no visible content.")
  await view.resize(WIDTH, Math.max(100, Math.min(HEIGHT, height)))
  return view.screenshot({ format: "jpeg", quality: 85, encoding: "base64" })
}

export const render = async (world: Pick<World, "openWebView">, title: string, blocks: readonly Block[], format: BoardFormat, signal: AbortSignal): Promise<Export[]> => {
  signal.throwIfAborted()
  const view = world.openWebView(WIDTH, HEIGHT)
  const close = () => view.close()
  signal.addEventListener("abort", close, { once: true })
  try {
    await openRenderer(view)
    const content = await staticPages(view, blocks)
    const diagram = mermaidRenderer(view)
    const html = format === "mermaid" ? null : await htmlOf(title, content, diagram)
    const exports: Export[] = []
    if (format !== "html") {
      const source = flowchart(content)
      const picture = documentOf(title, `<figure>${await diagram(source)}</figure>`)
      exports.push({ format: "mermaid", source, image: await preview(view, picture) })
    }
    if (html !== null) exports.unshift({ format: "html", source: html, image: await preview(view, html) })
    return exports
  } finally {
    signal.removeEventListener("abort", close)
    if (!signal.aborted) close()
  }
}
