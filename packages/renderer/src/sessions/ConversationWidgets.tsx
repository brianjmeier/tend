import type { ComponentType } from "react"
import { ConversationPart, DefaultConversationWidget, type ConversationWidgetProps } from "../../../kit/src/conversation"
import { LinkButton } from "../../../kit/src/index"
import type { ConversationContentRef, ConversationWidget } from "../../../protocol/src/conversation-pages"

/** Placement only. The existing host owns snapshots and full-content reads. */
export function ConversationWidgets({ widgets, placement, component, sessionId, epoch, deferred, onOpen }: {
  readonly widgets: readonly ConversationWidget[]
  readonly placement: "aboveEditor" | "belowEditor"
  readonly component: ComponentType<ConversationWidgetProps> | null
  readonly sessionId: string
  readonly epoch: number | null
  readonly deferred?: ConversationContentRef | undefined
  readonly onOpen: (content: ConversationContentRef) => void
}) {
  if (component === null) return null
  const shown = widgets.filter(widget => widget.placement === placement)
  if (shown.length === 0 && (placement !== "aboveEditor" || !deferred)) return null
  return <div data-widget-placement={placement} className="max-h-[25vh] min-w-0 overflow-auto phone:px-4">
    {placement === "aboveEditor" && deferred ? <p className="text-meta text-muted">
      Extension widgets exceed this view's preview budget. <LinkButton onClick={() => onOpen(deferred)}>Open complete widgets</LinkButton>
    </p> : null}
    {shown.map(widget => {
      const facts = { widget, sessionId, epoch }
      return <ConversationPart key={`${epoch}:${widget.key}`} component={component} facts={facts} fallback={<DefaultConversationWidget {...facts} />} label="widget" />
    })}
  </div>
}
