import { tokenOf, type Random } from "../../world/src/index";

const SERVER_PREFIX = "tend_";

const SERVER_BYTES = 8;

export const serverName = (random: Random): string =>
  `${SERVER_PREFIX}${tokenOf(random, SERVER_BYTES)}`;

const TENDS = /^mcp__tend_[0-9a-f]{16}__(.+)$/;

export const tendTool = (name: string): string | null =>
  TENDS.exec(name)?.[1] ?? null;
