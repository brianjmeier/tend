export const SERVER_PREFIX = "tend_";

export const SERVER_BYTES = 8;

export const TENDS_SERVER = `${SERVER_PREFIX}[0-9a-f]{${SERVER_BYTES * 2}}`;

const TENDS_TOOL = new RegExp(`^mcp__${TENDS_SERVER}__(\\S+)$`);

export const tendTool = (name: string): string | null =>
  TENDS_TOOL.exec(name)?.[1] ?? null;
