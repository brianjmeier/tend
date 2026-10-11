import ts from "typescript"

export type Source = { readonly path: string; readonly text: string }
export type DirectoryLink = { readonly from: string; readonly to: string }

export const normalize = (path: string) => {
  const parts: string[] = []
  for (const part of path.replaceAll("\\", "/").split("/")) {
    if (part === "..") parts.pop()
    else if (part !== "" && part !== ".") parts.push(part)
  }
  return `/${parts.join("/")}`
}
export const programOf = (sources: readonly Source[], libs: readonly Source[], links: readonly DirectoryLink[]) => {
  const aliases = links.map(({ from, to }) => ({ from: normalize(from), to: normalize(to) })).sort((a, b) => b.from.length - a.from.length)
  const canonical = (path: string): string => {
    let current = normalize(path)
    const seen = new Set<string>()
    while (!seen.has(current)) {
      seen.add(current)
      const alias = aliases.find(({ from }) => current === from || current.startsWith(`${from}/`))
      if (alias === undefined) return current
      current = normalize(`${alias.to}${current.slice(alias.from.length)}`)
    }
    throw new Error(`Directory alias cycle: ${path}`)
  }
  const files = new Map([...sources, ...libs].map((source) => [normalize(source.path), ts.createSourceFile(source.path, source.text, ts.ScriptTarget.Latest, true)]))
  const directories = new Set<string>()
  for (const path of files.keys()) {
    let directory = path.slice(0, path.lastIndexOf("/"))
    while (directory !== "") {
      directories.add(directory)
      directory = directory.slice(0, directory.lastIndexOf("/"))
    }
  }
  const firstLib = libs[0]
  let libDirectory = "/"
  if (firstLib !== undefined) {
    const path = normalize(firstLib.path)
    libDirectory = path.slice(0, path.lastIndexOf("/"))
  }
  const host: ts.CompilerHost = {
    getSourceFile: (path) => files.get(canonical(path)),
    getDefaultLibFileName: () => `${libDirectory}/lib.es2022.d.ts`,
    getDefaultLibLocation: () => libDirectory,
    writeFile: () => {},
    getCurrentDirectory: () => "/",
    getDirectories: () => [],
    directoryExists: (path) => path === "/" || directories.has(canonical(path)),
    fileExists: (path) => files.has(canonical(path)),
    readFile: (path) => files.get(canonical(path))?.text,
    getCanonicalFileName: canonical,
    realpath: canonical,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
  }
  return ts.createProgram({ rootNames: sources.map((source) => normalize(source.path)), options: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true, lib: libs.map((source) => normalize(source.path)), types: [], noEmit: true }, host })
}
