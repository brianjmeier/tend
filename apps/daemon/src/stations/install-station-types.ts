/**
 * The editor contract (§12): `install-station-types` writes into a GIVEN
 * config directory a `tsconfig.json` and vendored declarations for the
 * modules the daemon serves a station's imports — `tend`,
 * `tend/terminals`, and the view's `tend/ui` — plus the Node builtins the
 * daemon-side bundle genuinely supports, so an editor opening
 * `<configDir>/stations/<dir>/tend.station.ts` or `tend.view.tsx`
 * typechecks it against exactly those surfaces.
 *
 * The vendoring is generation, not maintenance: the declarations are
 * emitted from the daemon's own module sources by the TypeScript compiler
 * at install time, so the vendored surface cannot drift from the served
 * one — there is nothing to pin because there is no second copy of the
 * truth. The cost is honest and accepted: installing needs the repo (its
 * sources and its node_modules), which the cutover has, because the
 * cutover runs from it.
 *
 * React rides along the same way a view does: `tend/ui`'s declarations
 * name React types, so the repo's `@types/react` (and its one dependency,
 * `csstype`, plus `@types/react-dom` for the modules a view may import)
 * are copied in beside them and mapped by path. `types/` and
 * `tsconfig.json` are the installer's artifacts, regenerated whole on
 * every run.
 *
 * The directory is always a parameter — nothing here knows or touches
 * `~/.config/tend/` — and every refusal is a plain Error with a speakable
 * sentence.
 */

import {
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"

import ts from "typescript"

import { STATION_VIEW_MODULES } from "../../../../packages/protocol/src/station-view-surface"
import {
  SERVED_MODULE_ENTRIES,
  VENDORED_TYPE_PACKAGES,
  stationTypesInstallSkipReason,
  installedByPath,
  installedStationTypesSentence,
  repositoryRoot,
} from "./install-station-types-plan"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"

/* The decision half — skip reasons, the stamp path, the shared sentence —
   lives in `install-station-types-plan.ts`, which the daemon may import;
   this module imports the TypeScript compiler and must never reach a
   daemon bundle (the Linux artifact is bounded at 2 MiB). */
export {
  stationTypesInstallSkipReason,
  installedStationTypesSentence,
} from "./install-station-types-plan"

const declarationPathFor = (entry: string): string =>
  `./types/modules/${entry.replace(/\.tsx?$/, ".d.ts")}`

const write = (path: string, content: string): void => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

/**
 * Installs the editor contract into `configDirectory`. Idempotent: the
 * `types/` tree and `tsconfig.json` are the installer's own artifacts and
 * are rewritten whole.
 */
export const installStationTypes = (configDirectory: string): void => {
  if (!existsSync(configDirectory)) {
    throw new Error(
      `The config directory ${configDirectory} does not exist — install-station-types writes into a directory you already have.`,
    )
  }
  const typesDirectory = join(configDirectory, "types")
  rmSync(typesDirectory, { recursive: true, force: true })

  emitServedModuleDeclarations(join(typesDirectory, "modules"))
  vendorTypePackages(join(typesDirectory, "vendor"))
  writeLucideFacade(join(typesDirectory, "modules", "lucide-react.d.ts"))
  /* `tend/testing` is the one served module your own tests RUN, not just
     typecheck — bun resolves it through the tsconfig paths, so the mapped
     file is the source itself (its imports are type-only and erase). */
  cpSync(
    join(repositoryRoot, SERVED_MODULE_ENTRIES["tend/testing"]!),
    join(typesDirectory, "modules", SERVED_MODULE_ENTRIES["tend/testing"]!),
  )
  write(
    join(configDirectory, "tsconfig.json"),
    `${JSON.stringify(editorTsconfig(), null, 2)}\n`,
  )
  /* The stamp is written by the same hand that writes the artifacts, so
     "stamp matches" always means "these contents" — for every caller. */
  writeFileSync(installedByPath(configDirectory), TEND_BUILD_ID)
}

/**
 * Best-effort installation: source-tree daemons can keep an editor's
 * contract current; bundled ones say why they cannot and carry on.
 */
export const installStationTypesIfPossible = (
  configDirectory: string,
): string => {
  try {
    const skip = stationTypesInstallSkipReason(configDirectory)
    if (skip !== null) return skip
    installStationTypes(configDirectory)
    return installedStationTypesSentence(configDirectory)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return `Station types were not installed: ${message}`
  }
}

/** Editors see exactly the five icons the runtime and bundler publish. This
 *  mirrors lucide-react's public icon type without copying its 39 MiB package
 *  tree into every config directory. */
const writeLucideFacade = (path: string): void => {
  const names = STATION_VIEW_MODULES["lucide-react"]
  write(
    path,
    [
      `import type { ForwardRefExoticComponent, RefAttributes, SVGProps } from "react"`,
      `export interface LucideProps extends RefAttributes<SVGSVGElement>, Partial<SVGProps<SVGSVGElement>> {`,
      `  size?: string | number`,
      `  absoluteStrokeWidth?: boolean`,
      `}`,
      `export type LucideIcon = ForwardRefExoticComponent<Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>>`,
      ...names.map((name) => `export declare const ${name}: LucideIcon`),
      ``,
    ].join("\n"),
  )
}

/* The declarations are one emit over the three entries; the compiler pulls
   in their in-repo dependency closure (the action schema, the client's
   board types, the wire vocabulary) and the output mirrors the repo's
   layout so the emitted relative imports keep resolving. */
const emitServedModuleDeclarations = (outDir: string): void => {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    skipLibCheck: true,
    declaration: true,
    emitDeclarationOnly: true,
    rootDir: repositoryRoot,
    outDir,
  }
  const program = ts.createProgram(
    Object.values(SERVED_MODULE_ENTRIES).map((entry) =>
      join(repositoryRoot, entry),
    ),
    options,
  )
  const emitted = program.emit(undefined, (fileName, text) =>
    write(fileName, text),
  )
  const problems = [
    ...ts.getPreEmitDiagnostics(program),
    ...emitted.diagnostics,
  ].filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
  if (problems.length > 0) {
    const first = ts.flattenDiagnosticMessageText(
      problems[0]!.messageText,
      "\n",
    )
    throw new Error(
      `The served modules did not declare cleanly (${problems.length} error${
        problems.length === 1 ? "" : "s"
      }; the first: ${first}). Fix the module surface — the installer refuses to vendor a broken contract.`,
    )
  }
}

const vendorTypePackages = (vendorDirectory: string): void => {
  for (const { name, directory } of VENDORED_TYPE_PACKAGES) {
    const source = join(repositoryRoot, directory)
    if (!existsSync(source)) {
      throw new Error(
        `The type package for "${name}" is missing at ${source} — install the repo's dependencies first.`,
      )
    }
    cpSync(source, join(vendorDirectory, name), {
      recursive: true,
      dereference: true,
    })
  }
}

const editorTsconfig = () => ({
  compilerOptions: {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "Bundler",
    jsx: "react-jsx",
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    /* Node's ambients are served because the daemon-side bundle really has
       them. The view build's fence keeps `node:` imports out of shipped views;
       Bun's globals remain a userland choice, not something the daemon serves. */
    typeRoots: ["./types/vendor"],
    types: ["node"],
    lib: ["ES2022", "DOM", "DOM.Iterable"],
    baseUrl: ".",
    paths: {
      tend: [declarationPathFor(SERVED_MODULE_ENTRIES.tend!)],
      "tend/terminals": [
        declarationPathFor(SERVED_MODULE_ENTRIES["tend/terminals"]!),
      ],
      "tend/agents": [
        declarationPathFor(SERVED_MODULE_ENTRIES["tend/agents"]!),
      ],
      "tend/settings": [
        declarationPathFor(SERVED_MODULE_ENTRIES["tend/settings"]!),
      ],
      "tend/testing": [
        `./types/modules/${SERVED_MODULE_ENTRIES["tend/testing"]!}`,
      ],
      "tend/kit": [declarationPathFor(SERVED_MODULE_ENTRIES["tend/kit"]!)],
      react: ["./types/vendor/react/index.d.ts"],
      "react/jsx-runtime": ["./types/vendor/react/jsx-runtime.d.ts"],
      "react/jsx-dev-runtime": ["./types/vendor/react/jsx-dev-runtime.d.ts"],
      "react-dom": ["./types/vendor/react-dom/index.d.ts"],
      "lucide-react": ["./types/modules/lucide-react.d.ts"],
      csstype: ["./types/vendor/csstype/index.d.ts"],
      /* The shared component layer (amendment, 2026-08-13): `@ui/…`
         resolves into the ui directory beside the stations root, exactly
         as the daemon's view build resolves it. */
      "@ui/*": ["./ui/*"],
    },
  },
  /* A root created before the station rename is still `contexts/` until its
     person moves it (ADR 2026-09-30); both are covered. */
  include: [
    "stations/**/*.ts",
    "stations/**/*.tsx",
    "contexts/**/*.ts",
    "contexts/**/*.tsx",
    "ui/**/*.ts",
    "ui/**/*.tsx",
  ],
})
