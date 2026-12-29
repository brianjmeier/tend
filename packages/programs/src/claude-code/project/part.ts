import type { World } from "../../../../world/src/index";
import type { Fields } from "../../fields";
import { inside } from "../../launch-refusals";
import type { ProjectLine } from "../../../../protocol/src/index";
import type { PageField } from "./page";
import type { Held } from "./below";
import type { Place } from "./place";
import { under, whyUnread, type Reading } from "./reading";
import { within, written, type Row } from "./rows";

export type Copy = {
  readonly at: string;
  readonly bytes: Uint8Array;
  readonly isProgram: boolean;
};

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
  | { readonly gives: "off"; readonly server: string }
  | { readonly gives: "agent"; readonly name: string; readonly agent: Fields }
  | {
      readonly gives: "skill";
      readonly name: string;
      readonly otherwise: string;
      readonly was: string | null;
      readonly fields: readonly PageField[];
      readonly body: string;
      readonly folder: string | null;
      readonly copies: readonly Copy[];
    }
  | { readonly gives: "words"; readonly text: string }
  | { readonly gives: "folder"; readonly path: string };

export type Part =
  | { readonly kind: "plain"; readonly hand: Hand }
  | {
      readonly kind: "asks";
      readonly hand: Hand;
      readonly whole: readonly unknown[];
      readonly rows: readonly Row[];
      readonly acts: "itself" | "used";
    }
  | { readonly kind: "notUsed"; readonly row: ProjectLine }
  | { readonly kind: "unread"; readonly why: string };

export type SettingsFile = {
  readonly folder: string;
  readonly path: string;
  readonly read: Fields | string;
};

export type Finding = {
  readonly world: Pick<World, "crypto" | "files">;
  readonly place: Place;
  readonly reading: Reading;
  readonly levels: readonly string[];
  readonly isPersons: (folder: string) => boolean;
  readonly persons: Fields;
  readonly settings: readonly SettingsFile[];
  readonly git: Promise<Held>;
};

export type Kind = (finding: Finding) => Promise<readonly Part[]>;

export const plain = (hand: Hand): Part => ({ kind: "plain", hand });

const NAMES_AT_MOST = 200;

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
