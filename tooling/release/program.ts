import { closeSync, openSync } from "node:fs";
import { basename } from "node:path";

import { CommandFailed, start } from "./gate";

type Fed = { readonly input?: string };

const ended = async (
  command: readonly string[],
  child: Bun.Subprocess,
): Promise<void> => {
  const code = await child.exited;
  if (code !== 0)
    throw new CommandFailed(
      `${basename(command[0]!)} ended with ${child.signalCode ?? code}`,
    );
};

const begun = <Out extends "inherit" | "pipe" | number>(
  command: readonly string[],
  { input }: Fed,
  stdout: Out,
) =>
  start(() =>
    Bun.spawn([...command], {
      env: process.env,
      stdin: input === undefined ? "ignore" : Buffer.from(input),
      stdout,
      stderr: "inherit",
    }),
  );

export const run = (command: readonly string[], fed: Fed = {}) =>
  ended(command, begun(command, fed, "inherit"));

export const textOf = async (
  command: readonly string[],
  fed: Fed = {},
): Promise<string> => {
  const child = begun(command, fed, "pipe");
  const [text] = await Promise.all([
    new Response(child.stdout).text(),
    ended(command, child),
  ]);
  return text.replace(/\n+$/, "");
};

export const runInto = async (
  path: string,
  command: readonly string[],
  fed: Fed = {},
): Promise<void> => {
  const file = openSync(path, "w", 0o600);
  try {
    await ended(command, begun(command, fed, file));
  } finally {
    closeSync(file);
  }
};
