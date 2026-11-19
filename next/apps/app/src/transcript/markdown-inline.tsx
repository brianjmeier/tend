import type { ReactNode } from "react"

import { AUTOLINK_PATTERN, hrefOf, resolveAutolink, startsAutolink } from "./markdown-links"
import { TendyChip, withTendyChips, type TendyRefs } from "./tendy-refs"

export type OpenLink = (href: string) => void

export type Links = { readonly web: OpenLink; readonly tendies: TendyRefs }

const INLINE_PATTERN = new RegExp(
  ["(`[^`\\n]*`)", "(\\*\\*[^*\\n]+\\*\\*)", "(\\*[^*\\n]+\\*)", "(\\[[^\\]\\n]+\\]\\((?:<[^>\\n]+>|[^)\\s]+)\\))", `(${AUTOLINK_PATTERN})`].join("|"),
)

const WEB = /^https?:/i

function WebLink({ href, words, open }: { readonly href: string; readonly words: string; readonly open: OpenLink }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-accent-text"
      onAuxClick={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        if (!WEB.test(href)) return
        event.preventDefault()
        open(event.currentTarget.href)
      }}
    >
      {words}
    </a>
  )
}

type Step = { readonly nodes: readonly ReactNode[]; readonly last: number; readonly resume: number }

const markOf = (token: string, key: string, links: Links): ReactNode => {
  const named = token.startsWith("`") ? links.tendies.find(token.slice(1, -1)) : null
  if (named !== null) return <TendyChip key={key} tendy={named} refs={links.tendies} />
  if (token.startsWith("`"))
    return (
      <code key={key} className="rounded-chip bg-hover px-1 py-px font-mono text-[0.9em]">
        {token.slice(1, -1)}
      </code>
    )
  if (token.startsWith("**")) return <strong key={key}>{renderMarkdownInline(token.slice(2, -2), key, links)}</strong>
  if (token.startsWith("*")) return <em key={key}>{renderMarkdownInline(token.slice(1, -1), key, links)}</em>
  const split = token.indexOf("](")
  return <WebLink key={key} href={hrefOf(token.slice(split + 2, -1))} words={token.slice(1, split)} open={links.web} />
}

const gap = (text: string, from: number, to: number, key: string, links: Links): readonly ReactNode[] => (to > from ? withTendyChips(text.slice(from, to), `${key}-g`, links.tendies) : [])

const stepAt = (text: string, match: RegExpExecArray, last: number, key: string, links: Links): Step => {
  const token = match[0]
  const before = gap(text, last, match.index, key, links)
  const marked = token.startsWith("`") || token.startsWith("*") || token.startsWith("[")
  if (marked) return { nodes: [...before, markOf(token, key, links)], last: match.index + token.length, resume: match.index + token.length }
  const auto = startsAutolink(text, match.index, token) ? resolveAutolink(token) : null
  if (auto === null) return { nodes: [], last, resume: match.index + 1 }
  const end = match.index + auto.consumed.length
  return { nodes: [...before, <WebLink key={key} href={auto.href} words={auto.text} open={links.web} />], last: end, resume: end }
}

export const renderMarkdownInline = (text: string, keyPrefix: string, links: Links): ReactNode[] => {
  const nodes: ReactNode[] = []
  const pattern = new RegExp(INLINE_PATTERN.source, "g")
  let last = 0
  let count = 0
  let match = pattern.exec(text)
  while (match !== null) {
    count += 1
    const step = stepAt(text, match, last, `${keyPrefix}-i${count}`, links)
    nodes.push(...step.nodes)
    last = step.last
    pattern.lastIndex = step.resume
    match = pattern.exec(text)
  }
  nodes.push(...gap(text, last, text.length, `${keyPrefix}-end`, links))
  return nodes
}

export const renderProseAutolinks = (text: string, keyPrefix: string, links: Links): ReactNode[] => {
  const nodes: ReactNode[] = []
  const pattern = new RegExp(AUTOLINK_PATTERN, "g")
  let last = 0
  let count = 0
  let match = pattern.exec(text)
  while (match !== null) {
    count += 1
    const auto = startsAutolink(text, match.index, match[0]) ? resolveAutolink(match[0]) : null
    if (auto === null) pattern.lastIndex = match.index + 1
    else {
      nodes.push(...gap(text, last, match.index, `${keyPrefix}-a${count}`, links))
      nodes.push(<WebLink key={`${keyPrefix}-a${count}`} href={auto.href} words={auto.text} open={links.web} />)
      last = match.index + auto.consumed.length
      pattern.lastIndex = last
    }
    match = pattern.exec(text)
  }
  nodes.push(...gap(text, last, text.length, `${keyPrefix}-end`, links))
  return nodes
}
