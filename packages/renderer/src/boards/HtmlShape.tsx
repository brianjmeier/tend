import { useEffect, useMemo, useRef } from "react"

export type HtmlElementTarget = { selector: string; text: string }

/** Keep authored HTML in a scriptless document with no network or navigation.
 * The parent installs picking handlers directly; authored code never runs. */
export function htmlDocument(source: string): string {
  const doc = new window.DOMParser().parseFromString(source, "text/html")
  doc.querySelectorAll("script,iframe,frame,object,embed,base,meta,link").forEach((node) => node.remove())
  for (const node of doc.querySelectorAll("*")) {
    for (const attr of [...node.attributes]) {
      if (/^on/i.test(attr.name) || ["href", "action", "formaction", "target", "srcdoc", "autofocus"].includes(attr.name)) node.removeAttribute(attr.name)
    }
  }
  const policy = doc.createElement("meta")
  policy.httpEquiv = "Content-Security-Policy"
  policy.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'"
  const defaults = doc.createElement("style")
  defaults.textContent = "html{color-scheme:light}body{margin:0}*{cursor:crosshair!important}"
  doc.head.prepend(policy, defaults)
  return `<!doctype html>${doc.documentElement.outerHTML}`
}

export function elementTarget(element: Element): HtmlElementTarget {
  const parts: string[] = []
  let current: Element | null = element
  while (current && current.localName !== "html") {
    const parent: Element | null = current.parentElement
    if (/^[a-zA-Z][\w-]*$/.test(current.id) && current.ownerDocument.querySelectorAll(`#${current.id}`).length === 1) {
      parts.unshift(`#${current.id}`)
      return { selector: parts.join(" > "), text: (element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 300) }
    }
    const siblings = parent ? [...parent.children].filter((node) => node.localName === current!.localName) : [current]
    parts.unshift(`${current.localName}:nth-of-type(${siblings.indexOf(current) + 1})`)
    current = parent
  }
  return { selector: `html > ${parts.join(" > ")}`, text: (element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 300) }
}

export function HtmlShape({ html, title, picking, onPick, selectedSelector }: {
  html: string; title: string; picking: boolean; selectedSelector?: string; onPick?: (target: HtmlElementTarget, at: { x: number; y: number }) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const source = useMemo(() => htmlDocument(html), [html])
  const cleanup = useRef<(() => void) | undefined>(undefined)
  const install = () => {
    cleanup.current?.()
    const doc = frame.current?.contentDocument
    if (!doc) return
    let selected: HTMLElement | null = null
    try { selected = selectedSelector ? doc.querySelector<HTMLElement>(selectedSelector) : null } catch { /* A stale selector has no highlight. */ }
    const selectedOutline = selected?.style.outline ?? ""
    if (selected) selected.style.outline = "2px solid Highlight"
    let highlighted: HTMLElement | undefined
    let outline = ""
    const clear = () => { if (highlighted) highlighted.style.outline = outline; highlighted = undefined }
    const move = (event: MouseEvent) => {
      clear()
      if (!picking || !event.target || (event.target as Element).nodeType !== 1) return
      if (event.target === selected) return
      highlighted = event.target as HTMLElement
      outline = highlighted.style.outline
      highlighted.style.outline = "2px solid Highlight"
    }
    const click = (event: MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (picking && event.target && (event.target as Element).nodeType === 1) onPick?.(elementTarget(event.target as Element), { x: event.clientX, y: event.clientY })
    }
    doc.addEventListener("mousemove", move)
    doc.addEventListener("click", click, true)
    doc.addEventListener("mouseleave", clear)
    cleanup.current = () => { clear(); if (selected) selected.style.outline = selectedOutline; doc.removeEventListener("mousemove", move); doc.removeEventListener("click", click, true); doc.removeEventListener("mouseleave", clear) }
  }
  useEffect(() => { install(); return () => cleanup.current?.() }, [picking, onPick, source, selectedSelector])
  return <iframe ref={frame} title={`HTML ${title}`} sandbox="allow-same-origin" srcDoc={source} onLoad={install}
    className={`h-full w-full border-0 bg-white ${picking ? "" : "pointer-events-none"}`} />
}
