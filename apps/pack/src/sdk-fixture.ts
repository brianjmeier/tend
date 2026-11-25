import type { Files } from "../../../packages/world/src/index"

export const SDK_FIXTURE: readonly string[] = [
  "tsconfig.json",
  "packages/tend/src/index.ts",
  "packages/protocol/src/index.ts",
  "packages/world/src/index.ts",
  "node_modules/@types/bun/package.json",
  "node_modules/@types/bun/index.d.ts",
  "node_modules/bun-types/package.json",
  "node_modules/bun-types/index.d.ts",
  "node_modules/@types/node/package.json",
  "node_modules/@types/node/index.d.ts",
  "node_modules/undici-types/package.json",
  "node_modules/undici-types/index.d.ts",
  "node_modules/typescript/package.json",
  "node_modules/typescript/LICENSE.txt",
  "node_modules/typescript/lib/tsc.js",
  "node_modules/typescript/lib/_tsc.js",
  "node_modules/typescript/lib/lib.d.ts",
  "tests/own/README.md",
  "tests/own/tsconfig.json",
  "tests/own/toolkits/greeting/index.ts",
]

export const wholeSdk = async (files: Files, root: string): Promise<void> => {
  for (const path of SDK_FIXTURE) await files.writeAtomic(`${root}/${path}`, new TextEncoder().encode(`${path}\n`))
}
