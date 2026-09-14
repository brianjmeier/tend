/** Proposal only: mount in the existing visual harness after agreement.
 * Imports REAL components and tokens; no mocked Tend client or daemon writes.
 * The wrapper's inline layout is documentation-only, not a second product sheet.
 */
import { useEffect, useState } from "react"
import { KitSheet } from "../../../../packages/kit/src/KitSheet"
import { Press, Segmented, StateWord, S2_TYPE } from "../../../../packages/kit/src/index"
import { catalog } from "./catalog"

export default function Reference() {
  const [appearance, setAppearance] = useState<"light" | "dark">("light")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const previous = document.documentElement.dataset.appearance
    document.documentElement.dataset.appearance = appearance
    return () => { if (previous) document.documentElement.dataset.appearance = previous; else delete document.documentElement.dataset.appearance }
  }, [appearance])
  useEffect(() => {
    if (!busy) return
    const timer = setTimeout(() => setBusy(false), 2400)
    return () => clearTimeout(timer)
  }, [busy])
  return <main style={{ height: "100vh", overflow: "auto", padding: 24 }}>
    <header>
      <h1>Tend · living reference proposal</h1>
      <p>Existing kit, unchanged. Agree on intent, states and exceptions before the first-party sweep.</p>
      <Segmented label="Reference appearance" value={appearance} onChange={setAppearance} options={[{value:"light", label:"Light"}, {value:"dark", label:"Dark"}]} />
    </header>
    <section aria-label="Action behavior" style={{marginBlock:24}}>
      <h2>Busy and disabled are separate truths</h2>
      <Press busy={busy} disabled={busy} onClick={() => setBusy(true)}>{busy ? "Working…" : "Run local example"}</Press>
      <span role="status" style={{marginLeft:12}}>{busy ? "Example in progress" : "Example ready"}</span>
      <p><StateWord state="resting">resting · a process fact, not failure</StateWord></p>
    </section>
    <section aria-label="Component usage catalog">
      <h2>Usage and verification</h2>
      {catalog.map(item => <details key={item.name}><summary>{item.name}</summary><p>{item.use}</p><p>States: {item.states}</p><p>Check: {item.check}</p><code>packages/kit/src/{item.source}</code></details>)}
    </section>
    <section><h2>Type source</h2><pre>{JSON.stringify(S2_TYPE, null, 2)}</pre></section>
    <section aria-label="Production kit specimens" style={{overflowX:"auto"}}>
      <h2>Production specimens · existing KitSheet</h2>
      <p>The existing artboard is 1240px wide. Keep it as a visual baseline; add responsive focused stories separately.</p>
      <KitSheet appearance={appearance} />
    </section>
  </main>
}
