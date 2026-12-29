import type { RoleId, TendyId } from "../../../../packages/protocol/src/index";
import type { Choice } from "../../../../packages/view/src/index";
import type { ProgramsRead } from "../../../../packages/view/src/set-up";
import type { FolderPlace } from "../kit/folder-picker";
import type { PickerHost } from "../kit/route-picker";
import type { ViewerClock } from "../transcript/turn-time";
import type { ReadCarried } from "./carrying";
import type { FieldPlace } from "./kind-fields";
import { NO_SERVERS, type ItemOffers } from "./item-entry";
import type { ReadMachinePicks } from "./machine-picks";
import type { ReviewerPlace } from "./safety-row";
import type { ReadStarts } from "./starting";
import type { ReadHosts } from "./use-hosts";
import type { Stashes } from "../composer/stash";

/** What Home's rules do on the computer the person sits at, by what that computer says. */
export type HomeRules = "count" | "only refuse" | "not known";

export type ReadHomeRules = () => Promise<HomeRules>;

export type RowFacts = {
  readonly machines: readonly Choice<string>[];
  readonly roles: readonly Choice<RoleId>[];
  readonly mapRoles: readonly Choice<RoleId>[];
  readonly gardens: readonly Choice<TendyId>[];
  /** Every garden a kept value may name, offered or not. */
  readonly known: readonly Choice<TendyId>[];
  readonly secrets: string;
  /** What the computer the person sits at is called in this window. */
  readonly satAt: string;
  readonly now: number;
  readonly viewer: ViewerClock;
};

export type RowCalls = {
  readonly stashes: Stashes;
  readonly picker: PickerHost;
  readonly hosts: ReadHosts;
  readonly folders: FolderPlace;
  readonly programsOn: (machine: string) => Promise<ProgramsRead>;
};

export type GardenCalls = {
  readonly readPicks: ReadMachinePicks;
  readonly readCarried: ReadCarried;
  readonly readStarts: ReadStarts;
  readonly readHomeRules: ReadHomeRules;
  readonly reviewer: ReviewerPlace;
};

type RowShared = {
  readonly name: string;
  readonly nameOf: (at: TendyId) => string;
  readonly facts: RowFacts;
  readonly calls: RowCalls;
};

export type MachineRowAt = RowShared & {
  readonly marks: "machine";
  readonly here: { readonly kind: "machine" };
};

export type HeldWas = {
  readonly words: string | null;
  readonly changed: boolean;
};

export type Drawn =
  { readonly kind: "live" } | { readonly kind: "held"; readonly was: HeldWas };

export type GardenRowAt = RowShared & {
  readonly marks: "home" | "garden";
  readonly drawn: Drawn;
  readonly here: { readonly kind: "chosen"; readonly at: TendyId };
  readonly garden: GardenCalls;
};

export type RowAt = MachineRowAt | GardenRowAt;

export const fieldPlaceOf = (at: RowAt): FieldPlace => ({
  machines: at.facts.machines,
  roles: at.facts.roles,
  timeZone: at.facts.viewer.timeZone,
  folders: at.calls.folders,
  hosts: at.calls.hosts,
});

export const offersOf = (at: RowAt): ItemOffers => ({
  ...fieldPlaceOf(at),
  programsOn: at.calls.programsOn,
  toolsOf: async () => NO_SERVERS,
});
