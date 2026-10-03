import { browserRendererIO, createRendererRoot } from "../../packages/renderer/src/platform/renderer-io"

import "../../packages/kit/src/design-system.css"
import { ModelMenu } from "../../packages/renderer/src/sessions/model-menu"
import type { ModelChoice } from "../../packages/renderer/src/sessions/use-chat"

const rows: ModelChoice[] = [
  { value: "litellm/fireworks/global/deepseek-v4-1-flash", provider: "litellm", id: "fireworks/global/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", cost: { input: 0.22, output: 0.66 } },
  { value: "litellm/venice/us/deepseek-v4-1-flash", provider: "litellm", id: "venice/us/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", cost: { input: 0.375, output: 1.5 } },
]

declare global {
  interface Window { modelMenuProof?: { chosen?: string; default?: string } }
}
window.modelMenuProof = {}

createRendererRoot(document.getElementById("root")!, browserRendererIO()).render(
  <div className="flex flex-col gap-8 bg-paper p-2">
    {[320, 280].map(width => <div key={width} data-case={String(width)} style={{ width }}>
      <ModelMenu rows={rows} current={rows[0]!.value} defaultKey={null}
        onChoose={choice => { window.modelMenuProof!.chosen = choice.value }}
        onDefault={choice => { window.modelMenuProof!.default = choice?.value }} />
    </div>)}
  </div>,
)
