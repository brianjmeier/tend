import { decodeWith, PAGE_CONTRACT, struct, text, union, whole, words, type Decoder, type PageFraming } from "../../../../../packages/protocol/src/index"

export const NONCE_NAME = "tend-page-nonce"

const NONCE = /^[0-9]{1,20}$/

export type Framing = { readonly sandbox: string; readonly srcdoc: string }

export type Asked = { readonly kind: "press"; readonly label: string } | { readonly kind: "tell"; readonly words: string }

export type PageAsks = { readonly kind: "asks"; readonly id: number; readonly asked: Asked }

export type PageAnswer = { readonly kind: "answer"; readonly id: number; readonly refused: string | null }

const asked: Decoder<Asked> = union<Asked>({ press: { label: text }, tell: { words: text } })

const pageAsks: Decoder<PageAsks> = struct<PageAsks>({ kind: words<"asks">(["asks"]), id: whole, asked })

export const asksOf = (data: unknown): PageAsks | null => {
  const read = decodeWith(pageAsks, data)
  return read.kind === "decoded" ? read.value : null
}

export const windowNonce = (document: Document): string | null => {
  const content = document.querySelector(`meta[name="${NONCE_NAME}"]`)?.getAttribute("content") ?? null
  return content !== null && NONCE.test(content) ? content : null
}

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
})()`

const policyOf = (framing: PageFraming): string => `<meta http-equiv="Content-Security-Policy" content="${framing.policy}">`

const scriptedDoc = (html: string, nonce: string, parser: DOMParser): string => {
  const doc = parser.parseFromString(html, "text/html")
  doc.querySelectorAll("script").forEach((script) => script.setAttribute("nonce", nonce))
  const policy = doc.createElement("meta")
  policy.setAttribute("http-equiv", "Content-Security-Policy")
  policy.setAttribute("content", PAGE_CONTRACT.scripted.policy)
  const base = doc.createElement("base")
  base.setAttribute("target", PAGE_CONTRACT.target)
  const object = doc.createElement("script")
  object.setAttribute("nonce", nonce)
  object.textContent = OBJECT
  doc.head.prepend(policy, base, object)
  return `<!doctype html>${doc.documentElement.outerHTML}`
}

export const wordsFraming = (html: string): Framing => ({ sandbox: PAGE_CONTRACT.words.sandbox, srcdoc: `${policyOf(PAGE_CONTRACT.words)}<base target="${PAGE_CONTRACT.target}">${html}` })

export const scriptedFraming = (html: string, nonce: string, parser: DOMParser): Framing => ({ sandbox: PAGE_CONTRACT.scripted.sandbox, srcdoc: scriptedDoc(html, nonce, parser) })
