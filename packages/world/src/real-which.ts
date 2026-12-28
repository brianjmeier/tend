import { accessSync, constants as fileConstants } from "node:fs";

import type { Command } from "./index";

export const pathVarOf = (cmd: Command): string | undefined => {
  let found: string | undefined;
  for (const [name, value] of cmd.env) if (name === "PATH") found = value;
  return found;
};

export type Which = (
  program: string,
  cwd: string,
  path: string | null,
) => string | null;

export const bunWhich: Which = (program, cwd, path) =>
  path === null
    ? Bun.which(program, { cwd })
    : Bun.which(program, { cwd, PATH: path });

export type OnPath = (
  program: string,
  cwd: string,
  path: string | null,
) => boolean;

const runnable = (at: string): boolean => {
  try {
    accessSync(at, fileConstants.X_OK);
    return true;
  } catch {
    return false;
  }
};

export const programsOnPath = (which: Which): OnPath => {
  const found = new Map<string, string>();
  return (program, cwd, path) => {
    const searched = path ?? process.env.PATH ?? "";
    const relative = searched
      .split(":")
      .some((entry) => !entry.startsWith("/"));
    const key = [program, searched, relative ? cwd : ""].join("\0");
    const known = found.get(key);
    if (known !== undefined && runnable(known)) return true;
    const located = which(program, cwd, path);
    if (located === null) found.delete(key);
    else found.set(key, located);
    return located !== null;
  };
};
