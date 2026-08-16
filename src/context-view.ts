/**
 * How a context's own React view becomes something the renderer can import.
 *
 * A context may ship `tend.view.tsx` beside `tend.context.ts` and own its
 * region's interior. It is bundled here — browser-target, one module — and
 * served over the daemon socket per fingerprint; the renderer imports it inside
 * an error boundary and falls back to the default view when it throws.
 *
 * React, `tend/ui`, and the lucide icons that design system uses are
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

import { stat } from "node:fs/promises"
import { builtinModules } from "node:module"
import { basename, dirname, join, relative, resolve, sep } from "node:path"

import {
  CONTEXT_VIEW_MODULES,
  DAEMON_SDK_SPECIFIERS,
  MAXIMUM_CONTEXT_VIEW_BYTES,
  SHARED_UI_ALIAS,
} from "./context-view-surface"
import { MAXIMUM_DETAIL_LENGTH } from "./loop-host"
import {
  buildContextViewStyles,
  contextViewStylesSnippet,
} from "./context-view-styles"

/**
 * Where a context's shared components live: the `ui` directory beside the
 * contexts root. A context directory is one level under that root, so the
 * rule is one derivation everywhere — discovery, hosting, and the editor
 * types all agree by construction.
 *
 * The derivation takes the **logical** context directory, the path the board
 * addresses, never its realpath: a context directory that is a symlink still
 * belongs to the contexts root it is linked into, and canonicalizing first
 * would send discovery to a `ui` directory beside the link's target while the
 * view built against the one beside the root.
 */
export const sharedUiRootFor = (contextDirectory: string): string =>
  resolve(contextDirectory, "..", "..", "ui")

const isFile = async (path: string): Promise<boolean> => {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

/** The probe order for a context's shared components: the carried copy a
 *  transfer materialized inside the tree first, then the authored root
 *  beside the contexts directory. */
export const sharedUiProbeRootsFor = (
  contextDirectory: string,
): readonly string[] => [
  join(contextDirectory, ".tend-ui"),
  sharedUiRootFor(contextDirectory),
]

/**
 * Resolves one `@ui/…` specifier to a real file under the first probe root
 * that holds it, or throws the speakable sentence the build surfaces. The
 * alias accepts plain descending paths only — no `..`, no absolute
 * segments — so a view can never alias its way out of the shared directory.
 */
export const resolveSharedUiModule = async (
  specifier: string,
  probeRoots: readonly string[],
): Promise<string> => {
  const rest = specifier.slice(SHARED_UI_ALIAS.length)
  const segments = rest.split("/")
  if (
    rest.length === 0 ||
    segments.some(
      (segment) => segment === "" || segment === "." || segment === "..",
    )
  ) {
    throw new Error(
      `"${specifier}" is not a shared component path — the alias takes a plain path inside the shared ui directory, like "@ui/button".`,
    )
  }
  for (const root of probeRoots) {
    const base = join(root, ...segments)
    for (const candidate of [
      base,
      `${base}.tsx`,
      `${base}.ts`,
      join(base, "index.tsx"),
      join(base, "index.ts"),
    ]) {
      if (await isFile(candidate)) return candidate
    }
  }
  const authored = probeRoots[probeRoots.length - 1] ?? "the shared ui directory"
  throw new Error(
    `The view imports "${specifier}", but ${join(
      authored,
      ...segments,
    )}.tsx (or .ts) does not exist in the shared ui directory.`,
  )
}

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

/** What `describeViewBuildFailure` prepends — the fence's chain budget
 *  subtracts it so the whole recorded line survives `clampDetail`. */
const VIEW_BUILD_FAILURE_PREFIX = "context view build failed: "

const escapePattern = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const specifierAlternation = (specifiers: readonly string[]): RegExp =>
  new RegExp(`^(${specifiers.map(escapePattern).join("|")})$`)

const externalSpecifierPattern = specifierAlternation(
  Object.keys(CONTEXT_VIEW_MODULES),
)

/**
 * The view-world fence. A context directory is one tree compiled for two
 * worlds, and nothing marks which files belong to which — so the fence is
 * inferred from what the code does: a view may import local modules and the
 * served vocabulary, but the graph it reaches may not touch `node:` (Bun's
 * browser target would silently stub it — `homedir()` compiles to a function
 * returning "/") or the daemon SDK. The refusal names the import chain,
 * because the offending import is usually hops away from the view and
 * invisible from it.
 *
 * The sentence is built for where it lands: a recorded view failure keeps
 * its first line, `MAXIMUM_DETAIL_LENGTH` characters (`clampDetail`,
 * `loop-host.ts`), so the chain is shortened from the middle to fit one
 * line under that bound less this module's own failure prefix. Separators
 * are plain ASCII — Bun re-encodes non-ASCII in resolver errors.
 */
const modulePathKey = (path: string): string =>
  path.replace(/\.(?:ts|tsx|js|jsx)$/, "")

/* The served table claims its members before the fence sees them, so the
   builtin list needs no carve-outs. */
const bareBuiltinSpecifierPattern = specifierAlternation(
  builtinModules.filter((specifier) => !specifier.startsWith("node:")),
)

const daemonSdkSpecifierPattern = specifierAlternation(DAEMON_SDK_SPECIFIERS)

const viewImportChain = (
  viewPath: string,
  importer: string,
  specifier: string,
  parents: ReadonlyMap<string, string>,
  paths: ReadonlyMap<string, string>,
): string => {
  const entry = modulePathKey(viewPath)
  const modules = [modulePathKey(importer)]
  let missingParent = false
  while (modules[0] !== entry) {
    const parent = parents.get(modules[0] ?? "")
    if (parent === undefined) {
      /* No recorded parent and not the entry file itself: a hop the
         recorder never saw (an aliased import, say) — show the gap. */
      if (basename(paths.get(modules[0] ?? "") ?? "") !== basename(viewPath)) {
        missingParent = true
        modules.unshift(entry)
      }
      break
    }
    modules.unshift(modulePathKey(parent))
  }
  const entryPath = paths.get(modules[0] ?? "") ?? viewPath
  const displayPath = (module: string): string =>
    relative(dirname(entryPath), paths.get(module) ?? module)
      .split(sep)
      .join("/")
  const chain = modules.map(displayPath)
  if (missingParent) chain.splice(1, 0, "...")
  chain.push(specifier)
  return chain.join(" -> ")
}

const shortenViewImportChain = (
  chain: string,
  maximumLength: number,
): string => {
  const hops = chain.split(" -> ")
  const candidates = [
    chain,
    ...(hops.length >= 4
      ? [[hops[0], "...", hops.at(-2), hops.at(-1)].join(" -> ")]
      : []),
    ...(hops.length >= 3 ? [[hops[0], "...", hops.at(-1)].join(" -> ")] : []),
  ]
  return (
    candidates.find((candidate) => candidate.length <= maximumLength) ??
    candidates.at(-1)!
  )
}

const viewWorldFencePlugin = (viewPath: string): Bun.BunPlugin => ({
  name: "tend-context-view-world-fence",
  setup(build) {
    const parents = new Map<string, string>()
    const paths = new Map([[modulePathKey(viewPath), viewPath]])
    /* `onResolve` hands over one hop; the chain needs them all. This
       recorder claims nothing (always defers) and remembers parent edges
       so a refusal can walk back to the entry. */
    build.onResolve({ filter: /.*/ }, ({ path, importer }) => {
      if (importer !== "") {
        paths.set(modulePathKey(importer), importer)
        if (path.startsWith(".")) {
          parents.set(modulePathKey(resolve(dirname(importer), path)), importer)
        }
      }
      return undefined
    })
    const refuse = (specifier: string, importer: string, remedy: string) => {
      const maximumChainLength =
        MAXIMUM_DETAIL_LENGTH -
        VIEW_BUILD_FAILURE_PREFIX.length -
        " -- ".length -
        remedy.length
      const chain = shortenViewImportChain(
        viewImportChain(viewPath, importer, specifier, parents, paths),
        maximumChainLength,
      )
      throw new Error(`${chain} -- ${remedy}`)
    }
    const browserRemedy = (specifier: string): string =>
      `a view renders in the browser, where ${specifier} does not exist; do that work in tend.context.ts and put its result in the draw.`
    build.onResolve({ filter: /^node:/ }, ({ path, importer }) =>
      refuse(path, importer, browserRemedy(path)),
    )
    build.onResolve({ filter: bareBuiltinSpecifierPattern }, ({ path, importer }) =>
      refuse(path, importer, browserRemedy(path)),
    )
    build.onResolve({ filter: daemonSdkSpecifierPattern }, ({ path, importer }) =>
      refuse(
        path,
        importer,
        "the daemon SDK does not reach the browser; a view receives its data through the draw and answers through dispatch.",
      ),
    )
  },
})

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

/** The user's component layer: `@ui/…` resolves into the shared ui roots —
 *  real files, bundled into the view like its own local modules. */
export const sharedUiResolvePlugin = (
  probeRoots: readonly string[],
): Bun.BunPlugin => ({
  name: "tend-context-view-shared-ui",
  setup(build) {
    build.onResolve(
      { filter: new RegExp(`^${SHARED_UI_ALIAS.replace("/", "\\/")}`) },
      async ({ path }) => ({
        path: await resolveSharedUiModule(path, probeRoots),
      }),
    )
  },
})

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
      plugins: [
        contextViewBuildPlugin,
        sharedUiResolvePlugin(sharedUiProbeRootsFor(dirname(viewPath))),
        viewWorldFencePlugin(viewPath),
      ],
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
  const bundledSource = await output.text()
  let source: string
  try {
    const { css, hash } = await buildContextViewStyles(dirname(viewPath))
    source = `${contextViewStylesSnippet(css, hash)}\n${bundledSource}`
  } catch (error) {
    throw new Error(describeViewBuildFailure(error))
  }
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
    : `${VIEW_BUILD_FAILURE_PREFIX}${messages.join("; ")}`
}
