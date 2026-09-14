import React from "react"
import { createRoot, type Root } from "react-dom/client"
import { Row, SidebarRow, SubagentCard, PaneTab, PaneTabs, SessionHeader, useScreen } from "../../packages/kit/src/index"
import { installScreenMark } from "../../packages/kit/src/screen"
import { TendApp } from "../../packages/renderer/src/app/App"
import { BoardCanvas } from "../../packages/renderer/src/boards/BoardCanvas"
import { presentContext } from "../../packages/renderer/src/contexts/context-presentation"
import { setWorkspaceTree } from "../../packages/renderer/src/boards/board-preferences"
import { createFakeTendClient, type TendBoardSession, type TendClientState } from "../../packages/protocol/src/client"
import "../../packages/kit/src/design-system.css"

installScreenMark()
localStorage.clear()
const subtitle = "A separately authored description that stays readable in a narrow pane"
const session: TendBoardSession = { id: "qa-session", displayName: "worker:kept · Literal name", subtitle, alive: false, machine: "local", terminal: "fixture", mail: { revision: 0, count: 0 }, card: { context: null, agent: null } }
const context = presentContext({ id: "work", title: "Subtitle proof", updatedRevision: 0, draw: null, view: null, pendingVersion: null, frame: null, sessions: [session, { ...session, id: "plain", displayName: "Plain session", subtitle: undefined }] }, () => ({ navigation: { label: "Authored navigation", rows: [{ id: "authored", title: "Authored label", subtitle: "Authored navigation takes precedence", target: { session: session.id } }, { id: "plain", title: "Plain session", target: { session: "plain" } }] } }))
const state: TendClientState = { status: "ready", settings: { appearance: "light", contextsDirectory: "/tmp/subtitle-qa/contexts" }, snapshot: { revision: 1, machinePins: [], contexts: [context] } }
const client = createFakeTendClient(state)
const boardOwner = { ...session, id: "owner", conversation: { program: "fixture", status: "idle" as const, revision: 1, epoch: 1, pendingRequests: 0, boards: { plan: { name: "plan", revision: 1, selection: [], shapes: [
  { id: "normal", kind: "rect" as const, x: 0, y: 0, w: 260, h: 150, text: "Authored title", link: { session: session.id } },
  { id: "small", kind: "rect" as const, x: 285, y: 0, w: 100, h: 60, text: "Small", link: { session: session.id } },
] } } } }
function Lab() {
  const phone = useScreen().kind === "phone"
  return <main className="min-h-screen bg-paper p-3 text-ink">
    <h1 className="mb-3 text-pane-title">Session subtitles</h1>
    <section data-qa="header" style={{maxWidth: 640}} className="mb-3 max-w-[640px] border border-line"><SessionHeader name={session.displayName} subtitle={subtitle} meta="Work · local · 2m" state="resting" word="resting" phone={phone} sheet={false} /></section>
    <section data-qa="tabs" style={{maxWidth: 440}} className="mb-3 max-w-[440px]"><PaneTabs><PaneTab label={session.displayName} subtitle={subtitle} kind="session" active /><PaneTab label="Plain tab" kind="session" /></PaneTabs></section>
    <section data-qa="rows" style={{maxWidth: 440}} className="mb-3 max-w-[440px] border border-line"><Row name={session.displayName} subtitle={subtitle} state="working" word="working" age="2m" hand="Agent status remains independent" /><Row name="Plain row" state="resting" word="resting" age="" /></section>
    <section data-qa="sidebar" style={{maxWidth: 290}} className="mb-3 max-w-[290px] border border-line"><SidebarRow name="Authored label" subtitle="Authored navigation takes precedence" state="resting" phone={phone} /><SidebarRow name="Plain sidebar" state="resting" phone={phone} /></section>
    <section data-qa="child" style={{maxWidth: 440}} className="mb-3 max-w-[440px]"><SubagentCard name="Child session" subtitle={subtitle} state="working" word="working" age="2m" chips={["model", "effort"]} last="Child response remains independent" /></section>
    <section data-qa="board" style={{height: 300, maxWidth: 640}} className="h-[230px] max-w-[640px] border border-line"><BoardCanvas client={client} session={boardOwner} resolveSession={() => session} initialCamera={{ x: 12, y: 50, scale: phone ? 0.85 : 1 }} /></section>
  </main>
}
const app = new URLSearchParams(location.search).has("app")
if (app) setWorkspaceTree({ kind: "tile", tabs: ["s:qa-session", "s:plain"], active: "s:qa-session" })
const qaWindow = window as typeof window & { subtitleQARoot?: Root }
qaWindow.subtitleQARoot ??= createRoot(document.getElementById("root")!)
qaWindow.subtitleQARoot.render(app ? <TendApp client={client} /> : <Lab />)
