import { createContext, type ComponentType, type ReactNode } from "react";

import type { MenuItem } from "../kit/menu";
import type { RowStatus } from "./status-row";

export type ProgramParts = {
  readonly open: boolean | null;
  readonly list: string;
  readonly onOpen: () => void;
  readonly names: string;
  readonly standing: RowStatus | null;
  readonly items: readonly MenuItem[];
  readonly body: ReactNode;
};

export type WithParts = (draw: (parts: ProgramParts) => ReactNode) => ReactNode;

export const AccountsHere = createContext<ReadonlyMap<string, WithParts>>(
  new Map(),
);

export type MachineFrameProps = {
  readonly machine: string;
  readonly programs: readonly string[];
  readonly children: ReactNode;
};

export const MachineFrame =
  createContext<ComponentType<MachineFrameProps> | null>(null);
