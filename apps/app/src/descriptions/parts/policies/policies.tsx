import type { ChangeKind } from "../../../../../../packages/kit/src/parts/diagram/shared";
import {
  EVERY_ROW,
  policiesOf,
  Policies,
  POLICY_OPERATIONS,
  type PolicyOperation,
  type PolicyRule,
  type PolicyTable,
  type RowSecurity,
} from "../../../../../../packages/kit/src/parts/policies/policies";
import { cx, Icon } from "../../../kit/icons";
import { Trouble } from "../../could-not-draw";
import { CHIP, TONE_LOOK } from "../badge/chip";
import { drawn } from "../drawing";

const MAY: Readonly<Record<PolicyOperation, string>> = {
  select: "Read",
  insert: "Add",
  update: "Edit",
  delete: "Delete",
};

const SECURITY: Readonly<
  Record<RowSecurity, { readonly words: string; readonly look: string } | null>
> = {
  "": null,
  off: { words: "Row security off", look: "bg-paper-deep text-muted" },
  "turned on": { words: "+ Row security", look: TONE_LOOK.good },
  "turned off": { words: "− Row security", look: TONE_LOOK.warn },
};

const CHANGE: Readonly<
  Record<
    ChangeKind,
    {
      readonly mark: string;
      readonly says: string;
      readonly look: string;
      readonly ink: string;
    }
  >
> = {
  same: { mark: "", says: "", look: "", ink: "text-ink" },
  added: { mark: "+", says: "New", look: "bg-green-wash", ink: "text-green" },
  removed: {
    mark: "−",
    says: "Gone",
    look: "bg-amber-wash",
    ink: "text-amber",
  },
  changed: {
    mark: "~",
    says: "Changed",
    look: "bg-changed/10",
    ink: "text-changed",
  },
};

const NO_POLICIES = "No policy in this change";

function May({ may }: { readonly may: readonly PolicyOperation[] }) {
  return (
    <ul className="m-0 flex list-none flex-wrap gap-1 p-0">
      {POLICY_OPERATIONS.map((one) => {
        const allowed = may.includes(one);
        return (
          <li
            key={one}
            aria-hidden={!allowed}
            data-may={allowed ? one : undefined}
            className={cx(
              "rounded-chip border px-1.5 text-meta",
              allowed
                ? "border-line-strong bg-paper font-semibold text-ink"
                : "border-dashed border-line text-muted opacity-60",
            )}
          >
            {MAY[one]}
          </li>
        );
      })}
    </ul>
  );
}

function Rows({ rows }: { readonly rows: string }) {
  const isOpen = rows.startsWith(EVERY_ROW);
  const rest = isOpen ? rows.slice(EVERY_ROW.length) : rows;
  return rows === "" ? null : (
    <p className="m-0 min-w-0 [overflow-wrap:anywhere]">
      {isOpen ? (
        <span className="text-meta font-semibold text-amber">Every row</span>
      ) : null}
      {rest === "" ? null : (
        <code className="font-mono text-fact text-muted">{rest}</code>
      )}
    </p>
  );
}

function RuleRow({ rule }: { readonly rule: PolicyRule }) {
  const { mark, says, look, ink } = CHANGE[rule.change];
  return (
    <li
      data-policy={rule.name}
      data-policy-change={rule.change}
      className={cx("flex min-w-0 gap-1.5 px-2.5 py-2", look)}
    >
      <span className={cx("w-3 flex-none font-mono text-meta", ink)}>
        <span aria-hidden="true">{mark}</span>
        {says === "" ? null : <span className="sr-only">{says}: </span>}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span
            className={cx(
              "min-w-0 font-mono text-meta font-semibold [overflow-wrap:anywhere]",
              ink,
              rule.change === "removed" && "line-through",
            )}
          >
            {rule.name}
          </span>
          {rule.who === "" ? null : (
            <span className="inline-flex min-w-0 items-center gap-1 text-meta text-ink [overflow-wrap:anywhere]">
              <Icon name="person" size={12} />
              {rule.who}
            </span>
          )}
        </div>
        {rule.may.length === 0 ? null : <May may={rule.may} />}
        <Rows rows={rule.rows} />
      </div>
    </li>
  );
}

function TableBox({ one }: { readonly one: PolicyTable }) {
  const security = SECURITY[one.security];
  return (
    <section
      aria-label={one.table}
      data-policies-on={one.table}
      className="flex min-w-0 flex-col overflow-clip rounded-card border border-line-strong bg-paper"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5">
        <h4 className="m-0 min-w-0 font-mono text-row-title font-semibold text-ink [overflow-wrap:anywhere]">
          {one.table}
        </h4>
        {security === null ? null : (
          <span className={cx(CHIP, security.look)}>{security.words}</span>
        )}
      </div>
      {one.rules.length === 0 ? (
        <p className="m-0 border-t border-line px-2.5 py-1.5 text-meta text-muted">
          {NO_POLICIES}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-line border-t border-line p-0">
          {one.rules.map((rule, at) => (
            <RuleRow key={at} rule={rule} />
          ))}
        </ul>
      )}
    </section>
  );
}

export const DrawnPolicies = drawn(Policies, ({ props }) => {
  const tables = policiesOf(props.tables);
  if (tables.kind === "wrong")
    return (
      <Trouble
        words={`Policies could not draw: ${tables.reasons.join("; ")}`}
      />
    );
  return (
    <div data-policies="" className="flex w-full min-w-0 flex-col gap-2.5">
      {tables.value.map((one, at) => (
        <TableBox key={`${one.table}-${at}`} one={one} />
      ))}
    </div>
  );
});
