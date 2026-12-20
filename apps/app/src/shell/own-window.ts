import { TendyId, type Subject } from "../../../../packages/protocol/src/index";
import { HOME, tabKey, workspaceOf } from "./layout";
import type { BoardWindows, Opening, Place } from "./tabs";

export const BOARD_QUERY = "board";

export const MAIN_PLACE = "tend.panes";

export const OWN_WINDOW_SIZE = { width: 900, height: 640 } as const;

export type WindowAddress = { readonly query: string; readonly name: string };

export const boardWindowAddress = (tab: Subject): WindowAddress => ({
  query: `${BOARD_QUERY}=${encodeURIComponent(tabKey(tab))}`,
  name: `tend-board-${tabKey(tab).replace(/[^A-Za-z0-9_-]/g, "-")}`,
});

export const boardOfQuery = (search: string): Subject | null => {
  const value = new URLSearchParams(search).get(BOARD_QUERY);
  if (value === null) return null;
  if (value === "home") return HOME;
  if (!value.startsWith("tendy:")) return null;
  const parsed = TendyId.parse(value.slice("tendy:".length));
  return parsed.kind === "id" ? { kind: "tendy", tendy: parsed.id } : null;
};

export type WindowWorld = {
  readonly keptAt: (key: string) => Place;
  readonly windows: BoardWindows;
  readonly reload: () => void;
};

export const ownWindowOpening = (
  search: string,
  world: WindowWorld,
): Opening => {
  const board = boardOfQuery(search);
  if (board === null)
    return {
      start: workspaceOf([HOME], HOME),
      place: world.keptAt(MAIN_PLACE),
      windows: world.windows,
      reload: world.reload,
    };
  return {
    start: workspaceOf([board], board),
    place: world.keptAt(`${MAIN_PLACE}.${tabKey(board)}`),
    windows: world.windows,
    reload: world.reload,
  };
};
