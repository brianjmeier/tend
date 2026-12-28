import type { ProjectLine } from "../../protocol/src/index";
import type { World } from "../../world/src/index";

export type ProjectShown =
  | {
      readonly kind: "rows";
      /** What acts by itself. */
      readonly rows: readonly ProjectLine[];
      /** What acts only where an agent makes use of it, and how much that is. */
      readonly folded: {
        readonly says: string;
        readonly rows: readonly ProjectLine[];
      } | null;
    }
  | { readonly kind: "unread"; readonly why: string };

export type ProjectPlace = {
  /** Where it was cloned from, or else its folder. It finds what was answered and proves nothing. */
  readonly project: string;
  /** The checkout its files stand in. */
  readonly folder: string;
};

/** What the person told the program itself about a project. */
export type KnownProject = {
  readonly folder: string;
  readonly project: string;
  readonly isTrusted: boolean;
  /** The tool servers approved by name, which is asked about apart there, or null for all of them. */
  readonly servers: readonly string[] | null;
};

/** One thing that needs the person's word. Its print is another once anything of it changes. */
export type ProjectPrint = {
  readonly print: string;
  /** The name of the tool server it is, and null for anything else. */
  readonly server: string | null;
};

/** What a project brings that needs the person's word where an agent works on it. */
export type Brings =
  | {
      readonly kind: "none";
      /** Null for a program whose projects Tend does not read. */
      readonly at: ProjectPlace | null;
    }
  | {
      readonly kind: "own";
      readonly at: ProjectPlace;
      /** Where it comes from, as a person knows it, or else its folder. */
      readonly called: string;
      readonly items: readonly ProjectPrint[];
      /** Another once any of them changes. */
      readonly print: string;
      readonly shown: ProjectShown;
    };

export type ProjectWorld = Pick<
  World,
  "clock" | "crypto" | "env" | "files" | "processes"
>;

/** A project as it was read for one start. What else it holds is for the program that read it. */
export type ProjectRead = {
  readonly brings: Brings;
  /** What Tend does not take over, whatever the answer. */
  readonly notUsed: readonly ProjectLine[];
  readonly renamed: readonly Renamed[];
};

/** A command of the project that an agent is given under another name. */
export type Renamed = {
  readonly from: string;
  readonly to: string;
  /** Whether it is only there with the person's yes. */
  readonly asks: boolean;
};

export type ReadsProject = (
  world: ProjectWorld,
  place: {
    readonly cwd: string;
    /** The home Tend keeps for the account an agent runs on, if any. */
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
  renamed: [],
});

/** Whether a start takes over what needs the person's word. */
export type ProjectUse =
  | {
      readonly kind: "agreed";
      /** The tool servers that stay off all the same. */
      readonly off: readonly string[];
    }
  | { readonly kind: "leftOut" };

export const WITHOUT: ProjectUse = { kind: "leftOut" };

/** The project a start takes over, just as it was read when the person's word was looked up. */
export type ProjectTaken = {
  readonly read: ProjectRead;
  readonly use: ProjectUse;
  /** Told why, where a start had to go without the project after all. */
  readonly missed: (why: string) => void;
};
