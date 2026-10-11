import { browserRendererIO, createRendererRoot } from "../../packages/renderer/src/platform/renderer-io"

import "../../packages/kit/src/design-system.css"
import { Grip } from "../../packages/kit/src/carry"
import { Row } from "../../packages/kit/src/rows"

const grip = <Grip label="Move" held={false} onPointerDown={() => undefined} onKeyDown={() => undefined} />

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
    <section data-folder="" className="mt-6 w-[760px] rounded-menu border border-line bg-surface p-3">
      <h1 className="m-0 px-3 pb-2 text-ui font-semibold">Folder with a family</h1>
      <Row
        name="Spec project tickets"
        state="resting"
        word="resting"
        age="4d"
        grip={grip}
        actionLayout="visible"
        open
        onToggle={() => undefined}
        inside={[
          { id: "a", name: "Spec app_user role", state: "returned", word: "returned", age: "4d", actionLayout: "visible" },
          { id: "b", name: "Verify caller identity", state: "returned", word: "returned", age: "4d", actionLayout: "visible" },
          {
            id: "c",
            name: "Build admin check",
            state: "returned",
            word: "returned",
            age: "3d",
            actionLayout: "visible",
            open: true,
            onToggle: () => undefined,
            inside: [{ id: "c1", name: "Review admin authorization", state: "cancelled", word: "cancelled", age: "3d", actionLayout: "visible" }],
          },
          { id: "d", name: "Audit work without a workspace", state: "returned", word: "returned", age: "3d", actionLayout: "visible" },
        ]}
      />
      <Row name="Lone worker" state="resting" word="resting" age="2d" grip={grip} actionLayout="visible" />
    </section>
  </main>,
)
