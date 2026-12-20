import { useState, useSyncExternalStore } from "react";

import { Segmented, type SegmentedOption } from "../../../kit/segmented";
import type { Appearance, Appearances } from "../../../settings/appearance";
import { cx } from "../../../kit/icons";
import { ROW, WRAPPED_LABEL } from "../../../settings/row";

const APPEARANCE_OPTIONS: readonly SegmentedOption<Appearance>[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

export function AppearanceSection({
  appearance,
}: {
  readonly appearance: Appearances;
}) {
  const chosen = useSyncExternalStore(appearance.watch, appearance.chosen);
  const [refusal, setRefusal] = useState<string | null>(null);
  return (
    <div className={cx(ROW, "flex-wrap")}>
      <span className={WRAPPED_LABEL}>Appearance</span>
      <Segmented
        label="Appearance"
        value={chosen}
        options={APPEARANCE_OPTIONS}
        onChange={(next) => {
          setRefusal(null);
          void appearance.choose(next).then(setRefusal);
        }}
      />
      {refusal === null ? null : (
        <p role="alert" className="m-0 basis-full text-meta text-red">
          {refusal}
        </p>
      )}
    </div>
  );
}
