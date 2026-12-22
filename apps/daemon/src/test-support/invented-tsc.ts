import { dirname, relative } from "node:path";

import type {
  Command,
  Files,
  Output,
} from "../../../../packages/world/src/index";
import { wholeSdk } from "../../../pack/src/sdk-fixture";

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);
const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const write = (files: Files, path: string, text: string): Promise<void> =>
  files.writeAtomic(path, encoded(text));

const SDK_CONFIG_TEXT =
  '{ "compilerOptions": { "paths": { "tend": ["./packages/tend/src/index.ts"] } } }\n';

export const sdkAt = async (
  files: Files,
  root: string,
  exported: readonly string[],
): Promise<void> => {
  await wholeSdk(files, root);
  await write(files, `${root}/tsconfig.json`, SDK_CONFIG_TEXT);
  await write(
    files,
    `${root}/packages/tend/src/index.ts`,
    exported.map((name) => `export const ${name} = null\n`).join(""),
  );
};

const IMPORTED_FROM_TEND = /import \{([^}]*)\} from "tend"/;

const said = (code: number, lines: readonly string[]): Output => ({
  exit: { kind: "code", code },
  stdout: encoded(lines.map((line) => `${line}\n`).join("")),
  stderr: new Uint8Array(),
});

export const inventedTsc =
  (files: Files) =>
  async (command: Command): Promise<Output> => {
    const config = JSON.parse(decoded(await files.read(command.args[2]!))) as {
      readonly extends: string;
      readonly files: readonly string[];
    };
    const exports = decoded(
      await files.read(`${dirname(config.extends)}/packages/tend/src/index.ts`),
    );
    const found: string[] = [];
    for (const file of config.files) {
      const lines = decoded(await files.read(file)).split("\n");
      lines.forEach((line, at) => {
        const names = (IMPORTED_FROM_TEND.exec(line)?.[1] ?? "")
          .split(",")
          .map((name) => name.trim())
          .filter((name) => name !== "");
        for (const name of names.filter(
          (one) => !exports.includes(`export const ${one} `),
        ))
          found.push(
            `${relative(command.cwd, file)}(${at + 1},10): error TS2305: Module '"tend"' has no exported member '${name}'.`,
          );
        if (
          exports.includes("export const jobsRequired ") &&
          line.includes("defineToolkit({") &&
          !lines.some((one) => one.includes("jobs: []"))
        )
          found.push(
            `${relative(command.cwd, file)}(${at + 1},30): error TS2345: Argument of type '{ id: string; }' is not assignable to parameter of type 'ToolkitDeclaration'. Property 'jobs' is missing.`,
          );
        if (line.includes('const count: number = "'))
          found.push(
            `${relative(command.cwd, file)}(${at + 1},7): error TS2322: Type 'string' is not assignable to type 'number'.`,
          );
      });
    }
    return said(found.length === 0 ? 0 : 2, found);
  };
