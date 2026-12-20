import { useState } from "react";
import type { Acts, TendyRowHead } from "../../../../packages/view/src/index";
import { Icon } from "../kit/icons";
import { Press, pressClass } from "../kit/primitives";
import { FIELD } from "../settings/row";

export function MoveGarden({
  row,
  act,
  close,
}: {
  readonly row: TendyRowHead;
  readonly act: Acts;
  readonly close: () => void;
}) {
  const [chosen, setChosen] = useState<string>(row.moves.parent);
  const [why, setWhy] = useState("");
  const target = row.moves.parents.find(
    (one) => one.value === chosen && chosen !== row.moves.parent,
  );
  const move = (): void => {
    if (target === undefined || why.trim() === "") return;
    void act({
      kind: "move",
      tendy: row.id,
      parent: target.value,
      why: why.trim(),
    });
    close();
  };
  return (
    <div
      role="group"
      aria-label={`Move ${row.name}`}
      className="mb-2 flex min-w-0 flex-wrap items-end gap-2 rounded-card border border-line bg-surface p-3 text-meta text-muted"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <label className="flex min-w-0 flex-[1_1_9rem] flex-col gap-1">
        Garden
        <select
          autoFocus
          className={FIELD}
          value={chosen}
          onChange={(event) => setChosen(event.target.value)}
        >
          {row.moves.parents.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-w-0 flex-[2_1_12rem] flex-col gap-1">
        Why
        <input
          type="text"
          className={FIELD}
          value={why}
          onChange={(event) => setWhy(event.target.value)}
        />
      </label>
      <div className="ml-auto flex items-center gap-1">
        <Press kind="ghost" icon="x" onClick={close}>
          Cancel
        </Press>
        <button
          type="button"
          className={pressClass("primary")}
          disabled={target === undefined || why.trim() === ""}
          onClick={move}
        >
          <Icon name="send" size={14} />
          Ask to move
        </button>
      </div>
    </div>
  );
}
