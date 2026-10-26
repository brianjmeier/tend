import { Row, DefaultConversationFooter, type ConversationPresentation, type ConversationFooterProps, type ConversationToolBodyProps, type DeskProps, type RegionProps } from "tend/kit"
function Footer(props: ConversationFooterProps) {
  const modelValue: string | null = props.modelValue
  const effort: string | null = props.effort
  const chips: readonly { readonly id?: string; readonly label: string; readonly value: string }[] = props.chips
  const statusLine: string | null = props.statusLine
  void modelValue; void effort; void chips; void statusLine
  return <DefaultConversationFooter {...props} />
}
function ToolBody({ tool, fallback, Diff }: ConversationToolBodyProps) {
  const raw: unknown = tool.call?.arguments; void raw
  return <>{fallback}<Diff file="sample.ts" lines={[{ text: "+sample", tone: "added", anchor: "1" }]} /></>
}
export const conversation = { Footer, ToolBody, Activity: null } satisfies ConversationPresentation
export function Desk({ Conversation }: DeskProps) { return <Conversation sessionId="sample" presentation={{ InitialLoading: null }} /> }

type Region = { headline: string }

export default function View(props: RegionProps<Region>) {
  return (
    <div>
      <h3>{props.draw?.headline ?? "quiet"}</h3>
      <Row name="one" state="settled" word="settled" age="" />
      <button onClick={() => void props.dispatch("plan", { url: "x" })}>
        Plan
      </button>
    </div>
  )
}
