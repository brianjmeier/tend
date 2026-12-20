import type { WebView } from "../../../world/src/index";
import type { Block } from "./content";
import { flowchart } from "./mermaid";
import { offline } from "./mermaid-render";

const escape = (text: string) => Bun.escapeHTML(text);

const css = `
*{box-sizing:border-box}
body{margin:0;background:#f5f7f9;color:#202938;font:16px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
main{max-width:1000px;margin:auto;padding:clamp(16px,4vw,36px);display:grid;gap:18px}
section,article,div{min-width:0}
article,section{display:grid;align-content:start;gap:12px}
article{background:white;border:1px solid #dce2e9;border-radius:16px;padding:clamp(16px,3vw,28px)}
section+section{border-top:1px solid #e2e7eb;padding-top:14px}
.columns{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr))}
.columns>section{border:1px solid #dce2e9;border-radius:10px;padding:16px}
h1,h2,h3,p,pre,figure,ul,ol{margin:0}
h1,h2,h3{line-height:1.25;letter-spacing:-.02em}
h1{font-size:24px}h2{font-size:19px}h3{font-size:16px}
p,pre{white-space:pre-wrap}
small{justify-self:start;color:#26564f;background:#e6f4ee;border-radius:6px;padding:2px 8px;font-weight:600}
pre{background:#182534;color:#f2f6fc;padding:16px;border-radius:10px;font-size:14px;overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse;text-align:left;font-size:14px}
th,td{padding:8px;border-bottom:1px solid #e2e7eb;vertical-align:top}
th{background:#eff3f7}
figure{display:grid;justify-items:center}
svg{max-width:100%;height:auto}
figure .labelBkg,figure .edgeLabel p{background:var(--edge-label,white)!important}
main>figure{--edge-label:#f7f9fb}
article>section>h2~h2,article>section>h2~section>h2{font-size:16px;color:#46645f}
.page>*+*{margin-top:12px}
@media print{article{break-inside:avoid}body{background:white}}
`;

export const documentOf = (
  title: string,
  content: string,
): string => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${offline}">
<title>${escape(title)}</title><style>${css}</style></head><body><main>${content}</main></body></html>`;

const markdown = (
  Bun as typeof Bun & { markdown: { html(source: string): string } }
).markdown;

export class MissingPageElement extends Error {}

const page = async (
  view: WebView,
  source: string,
  ids: readonly string[],
): Promise<Block> => {
  const safe = await view.evaluate(`(() => {
    const template = document.createElement("template")
    template.innerHTML = ${JSON.stringify(source)}
    const tags = new Set("div span section article header footer main p br hr pre code b strong em i s small h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table thead tbody tfoot tr th td blockquote figure figcaption sub sup mark details summary svg g path rect circle ellipse line polyline polygon text tspan title desc".split(" "))
    const attributes = new Set("colspan rowspan viewBox width height x y x1 x2 y1 y2 cx cy r rx ry d points fill stroke stroke-width transform text-anchor font-size font-weight opacity".split(" "))
    const fragment = template.content
    fragment.querySelectorAll("script,style,iframe,object,embed,template,noscript,form,textarea,select,button,[hidden]").forEach(el => el.remove())
    for (const el of fragment.querySelectorAll("[style]")) {
      const style = el.style
      if (style && (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse" || style.contentVisibility === "hidden" || style.opacity === "0")) el.remove()
    }
    const comments = document.createTreeWalker(fragment, NodeFilter.SHOW_COMMENT)
    const notes = []
    while (comments.nextNode()) notes.push(comments.currentNode)
    for (const note of notes) note.remove()
    const ids = ${JSON.stringify(ids)}
    if (ids.length) {
      const chosen = Array.from(fragment.querySelectorAll("[id]")).filter(el => ids.includes(el.id))
      for (const id of ids) if (chosen.filter(el => el.id === id).length !== 1) return id
      fragment.replaceChildren(...chosen.filter(el => !chosen.some(other => other !== el && other.contains(el))))
    }
    for (const el of Array.from(fragment.querySelectorAll("*"))) {
      if (!tags.has(el.localName)) el.replaceWith(...el.childNodes)
      else for (const attr of Array.from(el.attributes)) {
        if (!attributes.has(attr.name) || /url\\s*\\(/i.test(attr.value)) el.removeAttribute(attr.name)
      }
    }
    const html = template.innerHTML
    fragment.querySelectorAll("p,div,br,li,tr,td,th,h1,h2,h3,h4,h5,h6,text").forEach(el => el.append(" "))
    return [html, fragment.textContent.replace(/\\s+/g, " ").trim()]
  })()`);
  if (typeof safe === "string")
    throw new MissingPageElement(
      `Element ${safe} must appear once in the static page. Scripts and form controls are left out.`,
    );
  if (
    !Array.isArray(safe) ||
    typeof safe[0] !== "string" ||
    typeof safe[1] !== "string"
  )
    throw new Error("The page could not be read.");
  return { kind: "page", html: safe[0], text: safe[1] || "Drawing" };
};

export const staticPages = async (
  view: WebView,
  blocks: readonly Block[],
): Promise<Block[]> => {
  const out: Block[] = [];
  for (const block of blocks) {
    if (block.kind === "group")
      out.push({ ...block, children: await staticPages(view, block.children) });
    else if (block.kind === "markdown")
      out.push(await page(view, markdown.html(block.text), []));
    else if (block.kind === "html") out.push(await page(view, block.text, []));
    else if (block.kind === "fragment")
      out.push(await page(view, block.text, block.ids));
    else out.push(block);
  }
  return out;
};

const heading = (title: string) => (title ? `<h2>${escape(title)}</h2>` : "");

export const htmlOf = async (
  title: string,
  blocks: readonly Block[],
  diagram: (source: string) => Promise<string>,
): Promise<string> => {
  const render = async (block: Block): Promise<string> => {
    switch (block.kind) {
      case "group": {
        const items: string[] = [];
        for (const child of block.children) items.push(await render(child));
        const body = items.join("\n");
        if (!block.title && !block.columns) return body;
        return `<section>${heading(block.title)}${block.columns ? `<div class="columns">${body}</div>` : body}</section>`;
      }
      case "chart":
        return `${heading(block.title)}<figure>${await diagram(flowchart([{ ...block, title: "" }]))}</figure>`;
      case "table": {
        const row = (values: readonly string[], cell: "th" | "td") =>
          `<tr>${values.map((value) => `<${cell}>${escape(value)}</${cell}>`).join("")}</tr>`;
        return `<table><thead>${row(block.columns, "th")}</thead><tbody>${block.rows.map((cells) => row(cells, "td")).join("")}</tbody></table>`;
      }
      case "page":
        return `<div class="page">${block.html}</div>`;
      case "code":
        return `<pre><code>${escape(block.text)}</code></pre>`;
      case "badge":
        return `<small>${escape(block.text)}</small>`;
      case "title":
        return `<h3>${escape(block.text)}</h3>`;
      default:
        return `<p>${escape(block.text)}</p>`;
    }
  };
  const cards: string[] = [];
  for (const block of blocks)
    cards.push(`<article>${await render(block)}</article>`);
  return documentOf(title, cards.join("\n"));
};
