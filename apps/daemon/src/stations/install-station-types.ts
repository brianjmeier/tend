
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
  VENDORED_TYPE_PACKAGES,
  type ServedSurface,
  stationTypesInstallSkipReason,
  installedByPath,
  installedStationTypesSentence,
  repositoryRoot,
} from "./install-station-types-plan"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"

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

export const installStationTypes = (
  configDirectory: string,
  surface: ServedSurface,
  build: string,
): void => {
  if (!existsSync(configDirectory)) {
    throw new Error(
      `The config directory ${configDirectory} does not exist — install-station-types writes into a directory you already have.`,
    )
  }
  const typesDirectory = join(configDirectory, "types")
  rmSync(typesDirectory, { recursive: true, force: true })

  const emitted = emitServedModuleDeclarations(
    join(typesDirectory, "modules"),
    surface,
  )
  vendorTypePackages(join(typesDirectory, "vendor"))
  writeLucideFacade(join(typesDirectory, "modules", "lucide-react.d.ts"))
  cpSync(
    join(surface.root, surface.entries["tend/testing"]!),
    join(typesDirectory, "modules", surface.entries["tend/testing"]!),
  )
  const tsconfig = editorTsconfig(surface.entries)
  write(
    join(configDirectory, "tsconfig.json"),
    `${JSON.stringify(tsconfig, null, 2)}\n`,
  )
  refuseBrokenContract(configDirectory, tsconfig.compilerOptions, emitted)
  writeFileSync(installedByPath(configDirectory), build)
}

export const installStationTypesIfPossible = (
  configDirectory: string,
  surface: ServedSurface,
): string => {
  try {
    const skip = stationTypesInstallSkipReason(configDirectory)
    if (skip !== null) return skip
    installStationTypes(configDirectory, surface, TEND_BUILD_ID)
    return installedStationTypesSentence(configDirectory)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return `Station types were not installed: ${message}`
  }
}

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

const emitServedModuleDeclarations = (
  outDir: string,
  surface: ServedSurface,
): string[] => {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    skipLibCheck: true,
    declaration: true,
    emitDeclarationOnly: true,
    noCheck: true,
    rootDir: surface.root,
    outDir,
  }
  const program = ts.createProgram(
    Object.values(surface.entries).map((entry) => join(surface.root, entry)),
    options,
  )
  const written: string[] = []
  const emitted = program.emit(undefined, (fileName, text) => {
    write(fileName, text)
    written.push(fileName)
  })
  refuseProblems([
    ...program.getOptionsDiagnostics(),
    ...program.getGlobalDiagnostics(),
    ...program
      .getSourceFiles()
      .filter((file) => !file.isDeclarationFile)
      .flatMap((file) => program.getSyntacticDiagnostics(file)),
    ...emitted.diagnostics,
  ])
  return written
}

const refuseBrokenContract = (
  configDirectory: string,
  compilerOptions: ReturnType<typeof editorTsconfig>["compilerOptions"],
  declarations: readonly string[],
): void => {
  const { options, errors } = ts.convertCompilerOptionsFromJson(
    compilerOptions,
    configDirectory,
  )
  refuseProblems(errors)
  const program = ts.createProgram(declarations, {
    ...options,
    skipLibCheck: false,
  })
  refuseProblems([
    ...program.getGlobalDiagnostics(),
    ...declarations.flatMap((declaration) =>
      program.getSemanticDiagnostics(program.getSourceFile(declaration)),
    ),
  ])
}

const refuseProblems = (diagnostics: readonly ts.Diagnostic[]): void => {
  const problems = diagnostics.filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
  )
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

const editorTsconfig = (entries: ServedSurface["entries"]) => ({
  compilerOptions: {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "Bundler",
    jsx: "react-jsx",
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    typeRoots: ["./types/vendor"],
    types: ["node", "bun"],
    lib: ["ES2022", "DOM", "DOM.Iterable"],
    baseUrl: ".",
    paths: {
      tend: [declarationPathFor(entries.tend!)],
      "tend/terminals": [
        declarationPathFor(entries["tend/terminals"]!),
      ],
      "tend/agents": [
        declarationPathFor(entries["tend/agents"]!),
      ],
      "tend/settings": [
        declarationPathFor(entries["tend/settings"]!),
      ],
      "tend/testing": [
        `./types/modules/${entries["tend/testing"]!}`,
      ],
      "tend/kit": [declarationPathFor(entries["tend/kit"]!)],
      react: ["./types/vendor/react/index.d.ts"],
      "react/jsx-runtime": ["./types/vendor/react/jsx-runtime.d.ts"],
      "react/jsx-dev-runtime": ["./types/vendor/react/jsx-dev-runtime.d.ts"],
      "react-dom": ["./types/vendor/react-dom/index.d.ts"],
      "lucide-react": ["./types/modules/lucide-react.d.ts"],
      csstype: ["./types/vendor/csstype/index.d.ts"],
      "@ui/*": ["./ui/*"],
    },
  },
  include: [
    "stations/**/*.ts",
    "stations/**/*.tsx",
    "contexts/**/*.ts",
    "contexts/**/*.tsx",
    "ui/**/*.ts",
    "ui/**/*.tsx",
  ],
})
