import { isRemovedPageAttribute, PAGE_REMOVED_ELEMENTS } from "../../../boards/src/page-policy"
import type { PageDrawn } from "./page-bridge"

export type PagePictureInput = {
  readonly html: string
  readonly title: string
  readonly width: number
  readonly height: number
  readonly theme: string
  readonly style: string
  readonly tokens: Readonly<Record<string, string>>
  readonly draw: (id: string, source: string) => Promise<PageDrawn>
}

const PICTURES_HELD = 64

export const PICTURE_PIXELS_MAX = 8_000_000

export const pictureScaleOf = (width: number, height: number, density: number): number =>
  Math.min(density, Math.sqrt(PICTURE_PIXELS_MAX / (width * height)))

const pictures = new Map<string, Promise<string>>()

const keyOf = (input: PagePictureInput): string => JSON.stringify([input.theme, input.width, input.height, input.html])

const stripped = (doc: Document): void => {
  const removed = PAGE_REMOVED_ELEMENTS.flatMap((name) => [name, name.toLowerCase()])
  doc.querySelectorAll(removed.join(",")).forEach((node) => node.remove())
  for (const element of doc.querySelectorAll("*")) {
    for (const attribute of [...element.attributes]) if (isRemovedPageAttribute(attribute.name)) element.removeAttributeNode(attribute)
  }
  doc.documentElement.removeAttribute("style")
  doc.body.removeAttribute("style")
}

const drawDiagrams = async (doc: Document, input: PagePictureInput): Promise<void> => {
  const blocks = [...doc.querySelectorAll("pre.mermaid")]
  const drawn = await Promise.all(blocks.map((block, index) => input.draw(`page-${input.title}-${index}`, block.textContent ?? "")))
  blocks.forEach((block, index) => {
    const figure = doc.createElement("figure")
    figure.className = "tend-diagram"
    if (block.id !== "") figure.id = block.id
    const result = drawn[index]!
    if ("svg" in result) figure.append(doc.importNode(new window.DOMParser().parseFromString(result.svg, "image/svg+xml").documentElement, true))
    else figure.textContent = `${result.reason}\n${block.textContent ?? ""}`
    block.replaceWith(figure)
  })
}

const drawPicture = async (input: PagePictureInput): Promise<string> => {
  const doc = new window.DOMParser().parseFromString(input.html, "text/html")
  stripped(doc)
  await drawDiagrams(doc, input)
  const style = doc.createElement("style")
  style.textContent = input.style
  doc.head.prepend(style)
  doc.documentElement.setAttribute("style", Object.entries(input.tokens).map(([name, value]) => `--tend-${name}:${value}`).join(";"))
  doc.documentElement.removeAttribute("xmlns")
  const page = new window.XMLSerializer().serializeToString(doc.documentElement)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${input.width}" height="${input.height}"><foreignObject x="0" y="0" width="${input.width}" height="${input.height}">${page}</foreignObject></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export const pagePictureOf = (input: PagePictureInput): Promise<string> => {
  const key = keyOf(input)
  const held = pictures.get(key)
  if (held !== undefined) {
    pictures.delete(key)
    pictures.set(key, held)
    return held
  }
  const drawing = drawPicture(input)
  drawing.catch(() => pictures.delete(key))
  if (pictures.size >= PICTURES_HELD) pictures.delete(pictures.keys().next().value!)
  pictures.set(key, drawing)
  return drawing
}
