/**
 * How a context's own React view becomes something the renderer can import.
 *
 * A context may ship `tend.view.tsx` beside `tend.context.ts` and own its
 * region's interior. It is bundled here — browser-target, one module — and
 * served over the daemon socket per fingerprint; the renderer imports it inside
 * an error boundary and falls back to the default view when it throws.
 *
 * React, `tend/ui`, and the five lucide icons that design system uses are
 * **external**, in the same idiom `context-module.ts` externalises `effect`
 * and `tend`: the plugin synthesizes each specifier as a module that reads the
 * renderer's own namespace off a global symbol. That is what makes the
 * renderer's React THE React — a second copy would have its own hooks
 * dispatcher and every hook in the view would throw — and it is why there is
 * no import map: a blob module cannot resolve a bare specifier, and an inline
 * import map would cost the webview `script-src 'unsafe-inline'`.
 *
 * The names each specifier provides live in `context-view-surface.ts`, read
 * from there rather than restated, with `ui/src/tend-view-runtime.test.ts`
 * refusing drift between the table and every real renderer namespace.
 */

import {
  CONTEXT_VIEW_MODULES,
  MAXIMUM_CONTEXT_VIEW_BYTES,
} from "./context-view-surface"

const viewRuntimeSymbol = (specifier: string) => `tend.view.${specifier}`

const runtimeModuleSource = (
  specifier: string,
  names: readonly string[],
): string =>
  [
    `const runtime = globalThis[globalThis.Symbol.for(${JSON.stringify(
      viewRuntimeSymbol(specifier),
    )})]`,
    `if (runtime === undefined) throw new Error(${JSON.stringify(
      `The Tend view runtime for "${specifier}" is unavailable.`,
    )})`,
    `export default runtime`,
    ...names.map(
      (name) => `export const ${name} = runtime[${JSON.stringify(name)}]`,
    ),
  ].join("\n")

const contextViewModules = new Map(
  Object.entries(CONTEXT_VIEW_MODULES).map(([specifier, names]) => [
    specifier,
    runtimeModuleSource(specifier, names),
  ]),
)

const externalSpecifierPattern = new RegExp(
  `^(${Object.keys(CONTEXT_VIEW_MODULES)
    .map((specifier) => specifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|")})$`,
)

export const contextViewBuildPlugin: Bun.BunPlugin = {
  name: "tend-context-view-runtime",
  setup(build) {
    build.onResolve({ filter: externalSpecifierPattern }, ({ path }) => ({
      namespace: "tend-context-view-runtime",
      path,
    }))
    build.onLoad(
      { filter: /.*/, namespace: "tend-context-view-runtime" },
      ({ path }) => ({
        contents: contextViewModules.get(path) ?? "",
        loader: "js",
      }),
    )
  },
}

/**
 * Bundles one context view into browser JavaScript, or rejects with what the
 * bundler actually said. Bun names the file, the line and the symbol — a view
 * importing a name `tend/ui` does not export reads that off the failure rather
 * than off a blank region.
 */
export const buildContextViewModule = async (
  viewPath: string,
): Promise<string> => {
  let build: Bun.BuildOutput
  try {
    build = await Bun.build({
      entrypoints: [viewPath],
      format: "esm",
      packages: "bundle",
      plugins: [contextViewBuildPlugin],
      splitting: false,
      sourcemap: "none",
      target: "browser",
    })
  } catch (error) {
    throw new Error(describeViewBuildFailure(error))
  }
  const output = build.outputs[0]
  if (!build.success || output === undefined) {
    throw new Error(describeViewBuildFailure(build.logs))
  }
  const source = await output.text()
  const bytes = new TextEncoder().encode(source).byteLength
  if (bytes > MAXIMUM_CONTEXT_VIEW_BYTES) {
    throw new Error(
      `context view is ${bytes} bytes built, and at most ${MAXIMUM_CONTEXT_VIEW_BYTES} cross the daemon socket`,
    )
  }
  return source
}

const messageTextOf = (value: unknown): string => {
  if (typeof value === "string") return value
  if (
    typeof value === "object" &&
    value !== null &&
    "message" in value &&
    typeof (value as { readonly message: unknown }).message === "string"
  ) {
    return (value as { readonly message: string }).message
  }
  return String(value)
}

const failureMessagesOf = (reason: unknown): readonly unknown[] => {
  if (Array.isArray(reason)) return reason
  if (reason instanceof AggregateError && Array.isArray(reason.errors)) {
    return reason.errors
  }
  return reason === undefined || reason === null ? [] : [reason]
}

const describeViewBuildFailure = (reason: unknown): string => {
  const messages = failureMessagesOf(reason)
    .map((message) => messageTextOf(message).trim())
    .filter((message) => message.length > 0)
  return messages.length === 0
    ? "context view build failed"
    : `context view build failed: ${messages.join("; ")}`
}
