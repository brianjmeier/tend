
import type { BuildOptions } from "vite"

type Output = NonNullable<NonNullable<BuildOptions["rolldownOptions"]>["output"]>
type CodeSplitting = NonNullable<Extract<Output, { codeSplitting?: unknown }>["codeSplitting"]>

export const codeSplitting: CodeSplitting = {
  groups: [
    { name: "preload", test: /^\0vite\/preload-helper/, priority: 3 },
    { name: "mermaid", test: /[\\/]node_modules[\\/](mermaid|@mermaid-js)[\\/]/, priority: 2 },
  ],
}
