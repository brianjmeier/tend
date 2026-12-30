import { z } from "zod/v4";

import {
  all,
  given,
  isWords,
  read,
  thisOneIs,
  wrong,
  type Read,
} from "../../given";
import { bothWidths, part } from "../../part";
import { CHANGES, type ChangeKind } from "../diagram/shared";
import { SIGNED } from "./policies.signature";

export const POLICY_OPERATIONS = [
  "select",
  "insert",
  "update",
  "delete",
] as const;

export type PolicyOperation = (typeof POLICY_OPERATIONS)[number];

export const ROW_SECURITY = ["", "off", "turned on", "turned off"] as const;

export type RowSecurity = (typeof ROW_SECURITY)[number];

export const EVERY_ROW = "every row";

export type PolicyRule = {
  readonly name: string;
  readonly who: string;
  readonly may: readonly PolicyOperation[];
  readonly rows: string;
  readonly change: ChangeKind;
};

export type PolicyTable = {
  readonly table: string;
  readonly security: RowSecurity;
  readonly rules: readonly PolicyRule[];
};

const RULE_SHOWN =
  '["read_own", "member", ["select"], "owner = me()", "added"]';

const TABLE_SHOWN = `["plots", "turned on", [${RULE_SHOWN}]]`;

const isOneOf = <T extends string>(
  words: readonly T[],
  value: unknown,
): value is T => (words as readonly unknown[]).includes(value);

const ruleOf = (value: unknown): Read<PolicyRule> => {
  if (Array.isArray(value) && value.length === 5) {
    const [name, who, may, rows, change] = value as readonly unknown[];
    if (
      isWords(name) &&
      name.trim() !== "" &&
      isWords(who) &&
      Array.isArray(may) &&
      may.every((one) => isOneOf(POLICY_OPERATIONS, one)) &&
      isWords(rows) &&
      isOneOf(CHANGES, change)
    )
      return read({ name, who, may, rows, change });
  }
  return wrong(
    thisOneIs(
      `a policy is its name, who it is for, what they may do ("select", "insert", "update" or "delete"), the rows it covers and its change, as ${RULE_SHOWN}`,
      value,
    ),
  );
};

const tableOf = (value: unknown): Read<PolicyTable> => {
  if (Array.isArray(value) && value.length === 3) {
    const [table, security, written] = value as readonly unknown[];
    if (
      isWords(table) &&
      table.trim() !== "" &&
      isOneOf(ROW_SECURITY, security) &&
      Array.isArray(written)
    ) {
      const rules = all(written.map(ruleOf));
      return rules.kind === "read"
        ? read({ table, security, rules: rules.value })
        : rules;
    }
  }
  return wrong(
    thisOneIs(
      `a table is its name, what happens to its row security ("turned on", "turned off", "off" or "") and its policies, as ${TABLE_SHOWN}`,
      value,
    ),
  );
};

export const policiesOf = (value: unknown): Read<readonly PolicyTable[]> =>
  Array.isArray(value) && value.length > 0
    ? all(value.map(tableOf))
    : wrong("Policies holds at least one table");

export const policyWords = ({
  name,
  who,
  may,
  rows,
  change,
}: PolicyRule): string =>
  [
    change === "same" ? "" : `${change}:`,
    name,
    who === "" ? "" : `for ${who}`,
    may.length === 0 ? "" : `may ${may.join(", ")}`,
    rows === "" ? "" : `on ${rows}`,
  ]
    .filter(Boolean)
    .join(" ");

export const Policies = part({
  name: "Policies",
  description: `Who may reach the rows of each table, and what differs: a list of tables, each ${TABLE_SHOWN}. A policy names who it is for, what they may do, the rows it covers ("${EVERY_ROW}" when it covers them all, which stands out) and its change ("same", "added", "removed" or "changed").`,
  props: z.object({ tables: given(policiesOf, `[${TABLE_SHOWN}]`) }),
  controls: {},
  signed: SIGNED,
  sample: bothWidths(
    "stack",
    "access",
    'access = Policies([["plots", "turned on", [["read_own", "member", ["select"], "keeper_id = current_member()", "added"], ["keepers_edit", "keeper", ["select", "insert", "update"], "every row", "changed"], ["open_to_all", "", [], "", "removed"]]], ["weather", "off", []]])',
  ),
});
