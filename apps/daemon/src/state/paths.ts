import type { BuildId } from "../../../../packages/protocol/src/index";
import { stampOf, type Files } from "../../../../packages/world/src/index";

export const DATABASE = "state.db";

export const DATABASE_FILES: readonly string[] = [
  DATABASE,
  `${DATABASE}-wal`,
  `${DATABASE}-shm`,
];

export const databasePath = (dir: string): string => `${dir}/${DATABASE}`;

export const lockPath = (dir: string): string => `${dir}/writer.lock`;

export const BEFORE_SLOT = "before-";

export const beforeSlotOf = (dir: string, build: BuildId): string =>
  `${dir}/${BEFORE_SLOT}${build}`;

export const ASIDE = "aside-";

export const asideFolder = async (
  files: Files,
  dir: string,
  now: number,
): Promise<string> => {
  const stamp = stampOf(now).replaceAll(":", "-");
  let path = `${dir}/${ASIDE}${stamp}`;
  let tries = 1;
  while ((await files.kind(path)).kind !== "missing") {
    tries += 1;
    path = `${dir}/${ASIDE}${stamp}-${tries}`;
  }
  return path;
};
