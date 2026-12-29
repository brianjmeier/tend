import type { ReactNode } from "react";

import type { ListedSetting } from "../../../../packages/protocol/src/index";
import { FieldDescription } from "../kit/field-description";
import { titleOf } from "./setting-names";

export function ExplainedSetting({
  one,
  children,
}: {
  readonly one: ListedSetting;
  readonly children: ReactNode;
}) {
  return (
    <FieldDescription
      value={titleOf(one) === one.setting.label ? undefined : one.setting.label}
    >
      {children}
    </FieldDescription>
  );
}

export function WhatTheyDo({
  items,
}: {
  readonly items: readonly ListedSetting[];
}) {
  const more = items.filter((one) => titleOf(one) !== one.setting.label);
  return more.length === 0 ? null : (
    <details className="border-t border-line py-3 text-meta text-muted row-inset">
      <summary className="cursor-pointer text-accent-text">
        What these settings do
      </summary>
      <dl className="mb-0 flex flex-col gap-3">
        {more.map((one) => (
          <div key={one.setting.id}>
            <dt className="font-medium text-ink">{titleOf(one)}</dt>
            <dd className="m-0">{one.setting.label}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
