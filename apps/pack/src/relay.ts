import { posix } from "node:path";

import type { Files } from "../../../packages/world/src/index";

export const RELAY_MODE = "relay";
export const RELAY_MAIN = "apps/relay/src/main.ts";

const PLATFORM = /^(node|bun):/;

export type RelayFiles =
  | { readonly kind: "carried"; readonly paths: readonly string[] }
  | { readonly kind: "refused"; readonly why: string };

type Reached =
  | { readonly kind: "file"; readonly path: string }
  | { readonly kind: "platform" }
  | { readonly kind: "refused"; readonly why: string };

const candidatesOf = (from: string, specifier: string): readonly string[] => {
  const base = posix.normalize(posix.join(posix.dirname(from), specifier));
  return specifier.endsWith(".ts")
    ? [base]
    : [`${base}.ts`, `${base}/index.ts`];
};

const reachedBy = async (
  files: Pick<Files, "kind">,
  root: string,
  from: string,
  specifier: string,
): Promise<Reached> => {
  if (PLATFORM.test(specifier)) return { kind: "platform" };
  if (!specifier.startsWith("."))
    return {
      kind: "refused",
      why: `the relay's ${from} imports ${specifier}, which is not a file of Tend's repository, so the relay cannot be carried with nothing installed`,
    };
  const kinds = await Promise.all(
    candidatesOf(from, specifier).map(async (path) => ({
      path,
      kind: (await files.kind(`${root}/${path}`)).kind,
    })),
  );
  const found = kinds.find((one) => one.kind === "file");
  return found === undefined
    ? {
        kind: "refused",
        why: `the relay's ${from} imports ${specifier}, which is no file, so the relay cannot be carried`,
      }
    : { kind: "file", path: found.path };
};

export const relayFilesIn = async (
  files: Pick<Files, "kind" | "read">,
  root: string,
): Promise<RelayFiles> => {
  const transpiler = new Bun.Transpiler({ loader: "ts" });
  const reached = new Set<string>();
  const walk = async (path: string): Promise<string | null> => {
    if (reached.has(path)) return null;
    reached.add(path);
    const text = new TextDecoder().decode(await files.read(`${root}/${path}`));
    for (const { path: specifier } of transpiler.scanImports(text)) {
      const next = await reachedBy(files, root, path, specifier);
      if (next.kind === "refused") return next.why;
      const deeper = next.kind === "file" ? await walk(next.path) : null;
      if (deeper !== null) return deeper;
    }
    return null;
  };
  const refusal = await walk(RELAY_MAIN);
  return refusal === null
    ? { kind: "carried", paths: [...reached].sort() }
    : { kind: "refused", why: refusal };
};
