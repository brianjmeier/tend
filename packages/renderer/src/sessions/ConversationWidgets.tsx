import { useState, type ComponentType } from "react"
import { ConversationPart, DefaultConversationWidget, type ConversationWidgetProps } from "../../../kit/src/conversation"
import { LinkButton, Plate, readWidgetHeading } from "../../../kit/src/index"
import type { ConversationContentRef, ConversationWidget } from "../../../protocol/src/conversation-pages"

export const hasConversationWidgets = (widgets: readonly ConversationWidget[], placement: "aboveEditor" | "belowEditor", deferred: ConversationContentRef | undefined): boolean =>
  widgets.some(widget => widget.placement === placement) || (placement === "aboveEditor" && deferred !== undefined)

/** Placement and the fold — one Plate per widget, named by the heading the
 *  extension printed or else by the key it chose, folded by key so a
 *  revived epoch keeps the reader's choice. The existing host owns
 *  snapshots and full-content reads; the component under the fold is the
 *  authored one, default or overridden. */
export function ConversationWidgets({ widgets, placement, component, sessionId, epoch, deferred, onOpen }: {
  readonly widgets: readonly ConversationWidget[]
  readonly placement: "aboveEditor" | "belowEditor"
  readonly component: ComponentType<ConversationWidgetProps> | null
  readonly sessionId: string
  readonly epoch: number | null
  readonly deferred?: ConversationContentRef | undefined
  readonly onOpen: (content: ConversationContentRef) => void
}) {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  if (component === null || !hasConversationWidgets(widgets, placement, deferred)) return null
  const toggle = (key: string) => setFolded(held => {
    const next = new Set(held)
    if (!next.delete(key)) next.add(key)
    return next
  })
  return <div data-widget-placement={placement} className="max-h-[40vh] min-w-0 overflow-auto">
    {placement === "aboveEditor" && deferred ? <p className="text-meta text-muted">
      Extension widgets exceed this view's preview budget. <LinkButton onClick={() => onOpen(deferred)}>Open complete widgets</LinkButton>
    </p> : null}
    {widgets.filter(widget => widget.placement === placement).map(widget => {
      const facts = { widget, sessionId, epoch }
      const { heading } = readWidgetHeading(widget.lines)
      const open = !folded.has(widget.key)
      return <section key={widget.key} className="[&+&]:mt-1" data-widget-fold={open ? "open" : "folded"}>
        <Plate label={heading?.title ?? widget.key} facts={heading?.facts} open={open} onToggle={() => toggle(widget.key)} className="first:mt-0" />
        {open ? <ConversationPart key={`${epoch}:${widget.key}`} component={component} facts={facts} fallback={<DefaultConversationWidget {...facts} />} label="widget" /> : null}
      </section>
    })}
  </div>
}
