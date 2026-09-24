/**
 * How the screens' bundles are cut (BD-53): Mermaid, with its parser and
 * everything under their packages, goes to chunks of its own, reached only
 * through the lazy import in `packages/renderer/src/boards/mermaid-render.ts`.
 * The entry chunk holds none of it, so a screen with no diagram on it never
 * fetches it — `tooling/visual/mermaid-types.gate.ts` holds both screens
 * to that.
 *
 * Vite's own preload helper gets a chunk too: it serves every lazy import
 * on the page, and left to the bundler it lands in the biggest chunk that
 * uses it — Mermaid's — which the entry would then import to reach it.
 */

import type { BuildOptions } from "vite"

type Output = NonNullable<NonNullable<BuildOptions["rolldownOptions"]>["output"]>
type CodeSplitting = NonNullable<Extract<Output, { codeSplitting?: unknown }>["codeSplitting"]>

export const codeSplitting: CodeSplitting = {
  groups: [
    { name: "preload", test: /^\0vite\/preload-helper/, priority: 3 },
    { name: "mermaid", test: /[\\/]node_modules[\\/](mermaid|@mermaid-js)[\\/]/, priority: 2 },
  ],
}
