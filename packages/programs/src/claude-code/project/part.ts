import type { World } from "../../../../world/src/index";
import type { Fields } from "../../fields";
import { inside } from "../../launch-refusals";
import type { ProjectLine } from "../../../../protocol/src/index";
import type { Renamed } from "../../project-settings";
import type { PageField } from "./page";
import type { Held } from "./below";
import type { Place } from "./place";
import { under, whyUnread, type Reading } from "./reading";
import { within, written, type Row } from "./rows";

/** A file of a skill as it was read for the person's word. */
export type Copy = {
  /** Its path in the folder of the skill. */
  readonly at: string;
  readonly bytes: Uint8Array;
  readonly isProgram: boolean;
};

/** One thing a launch is given, already as Claude Code takes it. */
export type Hand =
  | {
      readonly gives: "setting";
      readonly path: readonly string[];
      readonly value: unknown;
    }
  | { readonly gives: "style"; readonly name: string; readonly page: string }
  | { readonly gives: "env"; readonly name: string; readonly value: string }
  | { readonly gives: "hooks"; readonly event: string; readonly group: Fields }
  | {
      readonly gives: "rule";
      readonly list: "ask" | "deny";
      readonly rule: string;
    }
  | { readonly gives: "plugin"; readonly name: string; readonly value: unknown }
  | { readonly gives: "server"; readonly name: string; readonly server: Fields }
  /** Keeps a tool server off, whoever brings it. */
  | { readonly gives: "off"; readonly server: string }
  | { readonly gives: "agent"; readonly name: string; readonly agent: Fields }
  | {
      readonly gives: "skill";
      readonly name: string;
      /** The name it goes by where another skill has the first. */
      readonly otherwise: string;
      /** What Claude Code itself calls it, as in /team:ship, where that is another name. */
      readonly was: string | null;
      readonly fields: readonly PageField[];
      readonly body: string;
      /** Its own folder in the project, and null for a page that has none. */
      readonly folder: string | null;
      /** All of that folder where it runs something by itself, exactly as agreed to. */
      readonly copies: readonly Copy[];
    }
  | { readonly gives: "words"; readonly text: string }
  | { readonly gives: "folder"; readonly path: string };

/** What the table below makes of one thing it finds, so that nothing is decided about it anywhere else. */
export type Part =
  | { readonly kind: "plain"; readonly hand: Hand }
  | {
      readonly kind: "asks";
      readonly hand: Hand;
      /** All of it, so that no two that differ are taken for one. */
      readonly whole: readonly unknown[];
      readonly rows: readonly Row[];
      /** Whether it acts by itself or where an agent makes use of it. */
      readonly acts: "itself" | "used";
    }
  | { readonly kind: "notUsed"; readonly row: ProjectLine }
  | { readonly kind: "renamed"; readonly renamed: Renamed }
  /** Without this Tend cannot tell what the project wants denied or asked. */
  | { readonly kind: "unread"; readonly why: string };

export type SettingsFile = {
  readonly folder: string;
  readonly path: string;
  /** What it holds, or why it cannot be read. */
  readonly read: Fields | string;
};

export type Finding = {
  readonly world: Pick<World, "crypto" | "files">;
  readonly place: Place;
  readonly reading: Reading;
  /** The folders an agent starts in, from the outermost of the checkout to its own, without the person's home. */
  readonly levels: readonly string[];
  /** Whether the settings in a folder are the person's own. */
  readonly isPersons: (folder: string) => boolean;
  /** The person's own settings for everything. */
  readonly persons: Fields;
  /** The project's settings files, which are read before all else. */
  readonly settings: readonly SettingsFile[];
  /** Asked before anything waits for it. */
  readonly git: Promise<Held>;
};

/** Finds the things of one kind and says of each what becomes of it. */
export type Kind = (finding: Finding) => Promise<readonly Part[]>;

export const plain = (hand: Hand): Part => ({ kind: "plain", hand });

const NAMES_AT_MOST = 200;

/** What stays out only has to be recognised, so a long one is cut. */
export const notUsed = (says: string, code: string | null): Part => {
  const short =
    code !== null && code.length > NAMES_AT_MOST
      ? `${code.slice(0, NAMES_AT_MOST)}…`
      : code;
  return {
    kind: "notUsed",
    row: { says, code: short === null ? null : written(short) },
  };
};

/** What cannot be read is not used, and the rest is. */
export const orNotUsed = async (
  says: string,
  read: () => Promise<readonly Part[]>,
): Promise<readonly Part[]> => {
  try {
    return await read();
  } catch (error) {
    return [notUsed(`${says}: ${whyUnread(error)}`, null)];
  }
};

export const eachOf = async <One>(
  all: readonly One[],
  read: (one: One) => Promise<readonly Part[]>,
): Promise<readonly Part[]> => {
  const parts: Part[] = [];
  for (const one of all) parts.push(...(await read(one)));
  return parts;
};

/** The same in every worktree and clone of the project. */
export const namedIn = ({ root, main }: Place, path: string): string => {
  const at = [root, main].find((one) => inside(path, one)) ?? "";
  return path.slice(at === "" ? 0 : under(at, "").length);
};

export const unknownIn = (
  who: string,
  fields: readonly PageField[],
  isKnown: (name: string) => boolean,
): readonly Part[] => {
  const unknown = fields.filter(
    (one) => one.name === null || !isKnown(one.name),
  );
  return unknown.length === 0
    ? []
    : [notUsed(within(who), unknown.map((one) => one.text).join("\n"))];
};
