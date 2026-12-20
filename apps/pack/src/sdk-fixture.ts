import type { Files } from "../../../packages/world/src/index";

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
  ...["post-quantum", "curves", "hashes"].flatMap((name) =>
    ["package.json", "index.d.ts", "index.js"].map(
      (file) => `node_modules/@noble/${name}/${file}`,
    ),
  ),
  "node_modules/leasehold/package.json",
  "node_modules/leasehold/src/core/managed.ts",
  "node_modules/leasehold/src/core/policy.ts",
  "node_modules/leasehold/src/core/chrome.ts",
  "node_modules/leasehold/src/contracts/tend.ts",
  "node_modules/leasehold/THIRD_PARTY.md",
  "node_modules/typescript/package.json",
  "node_modules/typescript/LICENSE.txt",
  "node_modules/typescript/lib/tsc.js",
  "node_modules/typescript/lib/_tsc.js",
  "node_modules/typescript/lib/lib.d.ts",
  "tests/own/README.md",
  "tests/own/tsconfig.json",
  "tests/own/toolkits/greeting/index.ts",
];

export const wholeSdk = async (files: Files, root: string): Promise<void> => {
  for (const path of SDK_FIXTURE)
    await files.writeAtomic(
      `${root}/${path}`,
      new TextEncoder().encode(`${path}\n`),
    );
};

export const RELAY_CARRIED: readonly (readonly [string, string])[] = [
  [
    "apps/relay/src/core.ts",
    'import { decode } from "../../../packages/protocol/src/index"\nexport const core = decode\n',
  ],
  [
    "apps/relay/src/main.ts",
    'import { realWorld } from "../../../packages/world/src/index"\nimport { startRelay } from "./program"\n',
  ],
  [
    "apps/relay/src/program.ts",
    'import { core } from "./core.ts"\nimport { sleep } from "node:timers/promises"\nexport const startRelay = core\n',
  ],
];

const RELAY_LEFT: readonly (readonly [string, string])[] = [
  [
    "apps/relay/src/worker.ts",
    'import { core } from "./core"\nexport default core\n',
  ],
  ["apps/relay/src/core.test.ts", 'import { core } from "./core"\n'],
  ["apps/relay/README.md", "# The Tend relay\n"],
];

export const wholeRelay = async (files: Files, root: string): Promise<void> => {
  for (const [path, text] of [...RELAY_CARRIED, ...RELAY_LEFT])
    await files.writeAtomic(`${root}/${path}`, new TextEncoder().encode(text));
};
