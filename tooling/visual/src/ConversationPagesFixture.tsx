import { useMemo } from "react"
import { SessionSurface } from "../../../packages/renderer/src/sessions/SessionSurface"
import { createConversationPagesFixture } from "./conversation-pages-fixture"

export function ConversationPagesFixture() {
  const fixture = useMemo(createConversationPagesFixture, [])
  return <main className="flex h-dvh flex-col bg-paper text-ink">
    <header className="flex flex-wrap items-center gap-4 border-b border-line px-4 py-3 text-meta">
      <strong>Synthetic paging smoke test</strong>
      <span>130 turns · 10 recent · 20 per older page · segmented full content</span>
      <button className="underline" type="button" onClick={fixture.append}>Publish live turn</button>
      <button className="underline" type="button" onClick={fixture.replace}>Replace timeline</button>
      <button className="underline" type="button" onClick={fixture.interrupt}>Interrupt paint</button>
    </header>
    <SessionSurface client={fixture.client} session={fixture.session} station={fixture.station} sessions={new Map([[fixture.session.id, fixture.session]])} now={() => Date.now()} />
  </main>
}
