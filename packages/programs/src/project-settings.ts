import type { ProjectLine } from "../../protocol/src/index";
import type { World } from "../../world/src/index";

export type ProjectShown =
  | {
      readonly kind: "rows";
      readonly rows: readonly ProjectLine[];
      readonly folded: {
        readonly says: string;
        readonly rows: readonly ProjectLine[];
      } | null;
    }
  | { readonly kind: "unread"; readonly why: string };

export type ProjectPlace = {
  readonly project: string;
  readonly folder: string;
};

export type KnownProject = {
  readonly folder: string;
  readonly project: string;
  readonly isTrusted: boolean;
  readonly servers: readonly string[] | null;
};

export type ProjectPrint = {
  readonly print: string;
  readonly server: string | null;
};

export type Brings =
  | {
      readonly kind: "none";
      readonly at: ProjectPlace | null;
    }
  | {
      readonly kind: "own";
      readonly at: ProjectPlace;
      readonly called: string;
      readonly items: readonly ProjectPrint[];
      readonly print: string;
      readonly shown: ProjectShown;
    };

export type ProjectWorld = Pick<
  World,
  "clock" | "crypto" | "env" | "files" | "processes"
>;

export type ProjectRead = {
  readonly brings: Brings;
  readonly notUsed: readonly ProjectLine[];
};

export type ReadsProject = (
  world: ProjectWorld,
  place: {
    readonly cwd: string;
    readonly account: string | null;
  },
) => Promise<ProjectRead>;

export type ReadsKnownProjects = (
  world: Pick<World, "clock" | "env" | "files">,
) => Promise<readonly KnownProject[]>;

export const knowsNoProjects: ReadsKnownProjects = async () => [];

export const readsNothing: ReadsProject = async () => ({
  brings: { kind: "none", at: null },
  notUsed: [],
});

export type ProjectUse =
  | {
      readonly kind: "agreed";
      readonly off: readonly string[];
    }
  | { readonly kind: "leftOut" };

export const WITHOUT: ProjectUse = { kind: "leftOut" };

export type ProjectTaken = {
  readonly read: ProjectRead;
  readonly use: ProjectUse;
  readonly missed: (why: string) => void;
};
