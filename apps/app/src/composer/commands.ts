import type { ProgramCan } from "../../../../packages/protocol/src/index";

export type CommandRow = {
  readonly id: string;
  readonly description: string | null;
};

export const MENU_ROWS = 8;

const COMPACT: CommandRow = {
  id: "compact",
  description: "Compact the context",
};

export const TEND_COMMANDS: readonly CommandRow[] = [
  COMPACT,
  { id: "model", description: "Choose the model" },
  { id: "effort", description: "Set the thinking level" },
  { id: "fork", description: "Return to a previous message to edit it" },
  { id: "find", description: "Find words in this conversation" },
];

export const tendCommandsFor = (can: ProgramCan): readonly CommandRow[] =>
  can.compact ? TEND_COMMANDS : TEND_COMMANDS.filter((row) => row !== COMPACT);

export const isCommandLine = (words: string): boolean => words.startsWith("/");

export const slashQueryOf = (draft: string): string | null => {
  if (!draft.startsWith("/")) return null;
  const token = draft.slice(1);
  return /\s/.test(token) ? null : token;
};

export const commandRowsOf = (
  query: string,
  tend: readonly CommandRow[],
  program: readonly CommandRow[],
): readonly CommandRow[] => {
  const all = [
    ...tend,
    ...program.filter((row) => !tend.some((own) => own.id === row.id)),
  ];
  const lower = query.toLowerCase();
  const starts = all.filter((row) => row.id.toLowerCase().startsWith(lower));
  const holds = all.filter(
    (row) =>
      !row.id.toLowerCase().startsWith(lower) &&
      row.id.toLowerCase().includes(lower),
  );
  return [...starts, ...holds].slice(0, MENU_ROWS);
};

export const completeCommand = (row: CommandRow): string => `/${row.id} `;
