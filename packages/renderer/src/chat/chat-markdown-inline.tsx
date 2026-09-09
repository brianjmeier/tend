/** React rendering for inline marks and already-classified chat links. */

import type { ReactNode } from "react"

import { Icon } from "../../../kit/src/icons"
import { openExternalHref } from "../platform/external-links"
import {
  openMachineFileLink,
  type MachineFileLinkNotice,
} from "../platform/machine-file-links"
import { shortMachine } from "../sessions/names"
import {
  resolveChatLink,
  type ChatLinkMachine,
} from "./chat-markdown-links"

const INLINE_PATTERN =
  /(`[^`\n]*`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\((?:<[^>\n]+>|[^)\s]+)\))/

/* Ledger 297: a file link is not a web link. It keeps the accent and its
   underline on hover — the same anchor the drawings know — and wears the
   mono fact voice behind a file glyph, so the path reads as a path and the
   press reads as "this opens an editor", without a new drawing. */
const FILE_LINK_VOICE = "font-mono text-fact"

export const renderMarkdownInline = (
  text: string,
  keyPrefix: string,
  machine?: ChatLinkMachine,
  notice?: MachineFileLinkNotice,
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
          {renderMarkdownInline(token.slice(2, -2), key, machine, notice)}
        </strong>,
      )
    } else if (token.startsWith("*")) {
      nodes.push(
        <em key={key}>
          {renderMarkdownInline(token.slice(1, -1), key, machine, notice)}
        </em>,
      )
    } else {
      const split = token.indexOf("](")
      const label = token.slice(1, split)
      const authoredHref = token.slice(split + 2, -1)
      const link = resolveChatLink(authoredHref, machine)
      const file = link.file
      nodes.push(
        <a
          key={key}
          href={link.href}
          target="_blank"
          rel="noreferrer noopener"
          {...(file === null ? {} : { "data-file-link": "" })}
          className={
            file === null
              ? "text-accent-text hover:underline"
              : `text-accent-text hover:underline ${FILE_LINK_VOICE}`
          }
          onClick={(event) => {
            if (file !== null) {
              /* A file link is the shell's to open, never the browser's: a
                 renderer without a native port (the phone, the harness)
                 leaves the click inert instead of navigating to the path —
                 and says where the file does open (ledger 299). */
              event.preventDefault()
              if (!openMachineFileLink(file, notice)) {
                notice?.(
                  `Opens on ${shortMachine(file.sshHost ?? file.machine)} from the desktop`,
                )
              }
              return
            }
            /* The anchor's resolved href, not the authored text: the shell
               takes lowercase schemes only, and the DOM normalises them. */
            if (/^https?:/i.test(link.href) && openExternalHref(event.currentTarget.href)) {
              event.preventDefault()
            }
          }}
        >
          {file === null ? null : (
            <span
              aria-hidden="true"
              className="mr-[3px] inline-block translate-y-[1px] align-baseline"
            >
              <Icon name="file" size={11} />
            </span>
          )}
          {label}
        </a>,
      )
    }
    last = match.index + token.length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}
