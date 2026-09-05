/** React rendering for inline marks and already-classified chat links. */

import type { ReactNode } from "react"

import { openExternalHref } from "../platform/external-links"
import { openMachineFileLink } from "../platform/machine-file-links"
import {
  resolveChatLink,
  type ChatLinkMachine,
} from "./chat-markdown-links"

const INLINE_PATTERN =
  /(`[^`\n]*`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\((?:<[^>\n]+>|[^)\s]+)\))/

export const renderMarkdownInline = (
  text: string,
  keyPrefix: string,
  machine?: ChatLinkMachine,
): ReactNode[] => {
  const nodes: ReactNode[] = []
  let last = 0
  let match: RegExpExecArray | null
  let count = 0
  /* A local instance: inline rendering recurses for bold/italic, and a
     shared global regex's lastIndex would be clobbered mid-loop. */
  const pattern = new RegExp(INLINE_PATTERN.source, "g")
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index))
    const token = match[0]
    const key = `${keyPrefix}-i${(count += 1)}`
    if (token.startsWith("`")) {
      nodes.push(
        <code key={key} className="rounded-chip bg-hover px-1 py-px font-mono text-[0.9em]">
          {token.slice(1, -1)}
        </code>,
      )
    } else if (token.startsWith("**")) {
      nodes.push(
        <strong key={key}>
          {renderMarkdownInline(token.slice(2, -2), key, machine)}
        </strong>,
      )
    } else if (token.startsWith("*")) {
      nodes.push(
        <em key={key}>
          {renderMarkdownInline(token.slice(1, -1), key, machine)}
        </em>,
      )
    } else {
      const split = token.indexOf("](")
      const label = token.slice(1, split)
      const authoredHref = token.slice(split + 2, -1)
      const link = resolveChatLink(authoredHref, machine)
      nodes.push(
        <a
          key={key}
          href={link.href}
          target="_blank"
          rel="noreferrer noopener"
          className="text-accent-text hover:underline"
          onClick={(event) => {
            if (link.file !== null) {
              /* A file link is the shell's to open, never the browser's: a
                 renderer without a native port (the phone, the harness)
                 leaves the click inert instead of navigating to the path. */
              event.preventDefault()
              openMachineFileLink(link.file)
              return
            }
            /* The anchor's resolved href, not the authored text: the shell
               takes lowercase schemes only, and the DOM normalises them. */
            if (/^https?:/i.test(link.href) && openExternalHref(event.currentTarget.href)) {
              event.preventDefault()
            }
          }}
        >
          {label}
        </a>,
      )
    }
    last = match.index + token.length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}
