import { browserRendererIO, createRendererRoot } from "../../packages/renderer/src/platform/renderer-io"

import "../../packages/kit/src/design-system.css"
import { Row } from "../../packages/kit/src/rows"

createRendererRoot(document.getElementById("root")!, browserRendererIO()).render(
  <main className="min-h-screen bg-paper p-8 text-ink">
    <section className="w-[560px] rounded-menu border border-line bg-surface p-3">
      <h1 className="m-0 px-3 pb-2 text-ui font-semibold">Nested session connectors</h1>
      <Row name="Parent session" state="working" word="working" age="1h" />
      <Row name="Resting child one" state="resting" word="resting" age="2h" depth={1} />
      <Row name="Working child one" state="working" word="working" age="2h" depth={1} />
      <Row name="Resting child two" state="resting" word="resting" age="3h" depth={2} />
      <Row name="Working child two" state="working" word="working" age="3h" depth={2} />
    </section>
  </main>,
)
