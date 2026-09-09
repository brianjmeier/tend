/** Xcode property-list values. Apple's plutil decodes binary containers; XML stays portable. */
import { execFileSync } from "node:child_process"

export type Plist = string | number | boolean | Buffer | Date | Plist[] | { [key: string]: Plist }
const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

export function encodePlist(value: Plist): Buffer {
  const render = (item: Plist): string => {
    if (typeof item === "string") return `<string>${escape(item)}</string>`
    if (typeof item === "boolean") return item ? "<true/>" : "<false/>"
    if (typeof item === "number" && Number.isFinite(item)) {
      const tag = Number.isInteger(item) ? "integer" : "real"
      return `<${tag}>${item}</${tag}>`
    }
    if (Buffer.isBuffer(item)) return `<data>${item.toString("base64")}</data>`
    if (item instanceof Date) return `<date>${item.toISOString().replace(/\.000Z$/, "Z")}</date>`
    if (Array.isArray(item)) return `<array>${item.map(render).join("")}</array>`
    if (item && typeof item === "object") return `<dict>${Object.keys(item).sort().map(key => `<key>${escape(key)}</key>${render(item[key]!)}`).join("")}</dict>`
    throw new Error("Unsupported property-list value")
  }
  return Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">' + render(value) + "</plist>\n")
}

export function decodePlist(input: Buffer | string): Plist {
  let xml = input.toString()
  if (xml.startsWith("bplist")) {
    xml = execFileSync("/usr/bin/plutil", ["-convert", "xml1", "-o", "-", "--", "-"],
      { input, timeout: 5000, maxBuffer: 16 * 1024 * 1024 }).toString()
  }
  // Never expand external entities or accept an internal DTD.
  xml = xml.replace(/^\uFEFF/, "").replace(/<\?xml\s[^?]*\?>/, "").replace(/<!DOCTYPE plist\s[^>[\]]*>/, "").trim()
  let offset = 0
  const invalid = (): never => { throw new Error("Malformed property list") }
  const whitespace = () => { while (/\s/.test(xml[offset] ?? "") && offset < xml.length) offset++ }
  const take = (literal: string) => { whitespace(); if (!xml.startsWith(literal, offset)) invalid(); offset += literal.length }
  const unescape = (text: string) => text.replace(/&([^;]*);/g, (_, entity: string) => {
    const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
    if (Object.hasOwn(named, entity)) return named[entity]!
    if (/^#(?:[0-9]+|x[0-9a-f]+)$/i.test(entity)) {
      const value = entity[1]?.toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1))
      if (value <= 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) invalid()
      return String.fromCodePoint(value)
    }
    return invalid()
  })
  const text = (tag: string, empty: boolean) => {
    if (empty) return ""
    const end = xml.indexOf(`<`, offset)
    if (end < 0) return invalid()
    const raw = xml.slice(offset, end)
    if (/&(?!(?:amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-f]+);)/i.test(raw)) invalid()
    offset = end
    take(`</${tag}>`)
    return unescape(raw)
  }
  const parse = (depth = 0): Plist => {
    if (depth > 128) invalid()
    whitespace()
    const opening = /^<(dict|array|string|integer|real|true|false|data|date)\s*(\/?)>/.exec(xml.slice(offset))
    if (!opening) return invalid()
    offset += opening[0].length
    const tag = opening[1]!, empty = opening[2] === "/"
    if (tag === "dict") {
      const result: { [key: string]: Plist } = {}
      if (empty) return result
      while (true) {
        whitespace()
        if (xml.startsWith("</dict>", offset)) { take("</dict>"); return result }
        const keyOpen = /^<key\s*(\/?)>/.exec(xml.slice(offset))
        if (!keyOpen) return invalid()
        offset += keyOpen[0].length
        const key = text("key", keyOpen[1] === "/")
        if (Object.hasOwn(result, key)) invalid()
        Object.defineProperty(result, key, { value: parse(depth + 1), writable: true, enumerable: true, configurable: true })
      }
    }
    if (tag === "array") {
      const result: Plist[] = []
      if (empty) return result
      while (true) {
        whitespace()
        if (xml.startsWith("</array>", offset)) { take("</array>"); return result }
        result.push(parse(depth + 1))
      }
    }
    if (tag === "true" || tag === "false") { if (!empty) take(`</${tag}>`); return tag === "true" }
    const value = text(tag, empty)
    if (tag === "string") return value
    if (tag === "data") {
      const base64 = value.replace(/\s/g, "")
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)) invalid()
      return Buffer.from(base64, "base64")
    }
    if (tag === "date") { const date = new Date(value); if (!Number.isFinite(date.getTime())) invalid(); return date }
    const number = Number(value)
    if (!value.trim() || !Number.isFinite(number) || (tag === "integer" && !Number.isSafeInteger(number))) invalid()
    return number
  }
  const opening = /^<plist(?:\s+version="1\.0")?\s*>/.exec(xml)
  if (!opening) return invalid()
  offset = opening[0].length
  const value = parse()
  take("</plist>")
  whitespace()
  if (offset !== xml.length) invalid()
  return value
}
