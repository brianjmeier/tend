import React, { useState } from "react"
import { createRoot } from "react-dom/client"
import { TendViewProvider } from "../../packages/kit/src/index"
import WorkersView, { present } from "../../examples/contexts/workers/tend.view"
import "../../packages/kit/src/design-system.css"

const context = { id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null, pendingVersion: null, sessions: [], frame: null }
const shape = { id: "deliver", kind: "rect" as const, x: 0, y: 0, w: 200, h: 96, text: "  Deliver the diff  " }
const prefill = present({ ...context, stage: { key: null, open: () => {}, close: () => {}, openSession: () => {} } } as never).boardIntake!({ session: "owner", board: "plan", shape })
function App() {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const [result, setResult] = useState<object>()
  return <main className="min-h-screen bg-paper p-3 text-ink"><h1>Workers intake proof</h1><TendViewProvider runtime={{context, titleId: "workers", titleActions: host, addsSessions: true, intakeRequest: { id: 1, prefill }, consumeIntake: () => {}}}>
    <div ref={setHost} />
    <WorkersView draw={null} sessions={[]} frame={null} stage={{key:null,open:()=>{},close:()=>{},openSession:()=>{}}} dispatch={async (action,input)=>{setResult({action,input});return {id:"new-session"}}}/>
  </TendViewProvider><pre data-result>{JSON.stringify(result)}</pre></main>
}
createRoot(document.getElementById("root")!).render(<App />)
