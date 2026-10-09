import { writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"

export async function writeAuditBootstrap(evidence: string, repo: string, sourceRoot = repo, platformFixture?: string) {
  const source = (path: string) => JSON.stringify("/@fs" + join(sourceRoot, path))
  await writeFile(join(evidence, "preamble.js"), `import { injectIntoGlobalHook } from "/@react-refresh";\nif (!window.$RefreshReg$) { injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true; }\n`)
  const bootstrap = `import "./preamble.js";
import { createElement } from "react";
import { TendApp } from ${source("packages/renderer/src/app/App.tsx")};
import { browserRendererIO, createRendererRoot } from ${source("packages/renderer/src/platform/renderer-io.tsx")};
import { createPageTendClient } from ${source("packages/renderer/src/client/page-client.ts")};
import { randomLeaseId } from ${source("packages/renderer/src/client/page-attachments.ts")};
import { realTimers } from ${source("packages/protocol/src/timers.ts")};
import { sameBuild } from ${source("packages/protocol/src/build-version.ts")};
import { installScreenMark } from ${source("packages/kit/src/screen.ts")};
import ${source("packages/kit/src/design-system.css")};
installScreenMark();
${platformFixture ? `import { adaptAuditPlatform } from ${JSON.stringify("/@fs" + join(repo, "tooling/verification/ui-audit/platform-fixture.ts"))};\nimport platformMetadata from ${JSON.stringify("/@fs" + platformFixture)};\n` : ""}const pageClient = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, fetch: (input, init) => fetch(input, init), timers: realTimers, now: Date.now, leaseId: randomLeaseId });
const client = ${platformFixture ? "adaptAuditPlatform(pageClient, platformMetadata)" : "pageClient"};
createRendererRoot(document.getElementById("root"), browserRendererIO()).render(createElement(TendApp, { client }));
`
  const entry = "bootstrap-" + new Bun.CryptoHasher("sha256").update(bootstrap).digest("hex").slice(0, 12) + ".js"
  await writeFile(join(evidence, "bootstrap.js"), bootstrap)
  await writeFile(join(evidence, entry), bootstrap)
  const html = `<!doctype html><html lang="en"><head><base href="/"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tend isolated audit</title></head><body><div id="root"></div><script type="module" src=${JSON.stringify("/@fs" + join(evidence, entry))}></script></body></html>`
  await writeFile(join(evidence, "audit.html"), html)
  await writeFile(join(evidence, "index.html"), html)
  await writeFile(join(evidence, "renderer-boundary.json"), JSON.stringify({ entry, adapter: "trusted-owned-local-views", isolatedViews: null, productionModules: ["TendApp", "createPageTendClient", "browserRendererIO", "createRendererRoot"], boundary: "Ordinary trusted local-view renderer proof; sealed remote-frame isolation is not covered.", existingHelperEdited: false }, null, 2) + "\n")
}

if (import.meta.main) {
  const [evidence] = Bun.argv.slice(2)
  if (!evidence) throw new Error("Usage: bootstrap.ts /absolute/owned-evidence-directory")
  await writeAuditBootstrap(resolve(evidence), resolve(import.meta.dir, "../../.."))
}
