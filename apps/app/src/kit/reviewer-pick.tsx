import { useState } from "react";
import {
  EMPTY_PROVIDER_CHOICE,
  chosenProvider,
  type ProviderChoice,
} from "../../../../packages/protocol/src/index";
import { fromPress } from "./dropdown";
import type { Notice } from "./refusal";
import {
  ModelMenu,
  OPENS_ON_ROUTE,
  PickerPress,
  type PickerHost,
  type Picks,
} from "./route-picker";
import { choiceName, choiceEffort, routeProvider } from "./provider-picker";
export function reviewerPicks(picks: Picks): Picks {
  if (picks.kind !== "read") return picks;
  const { options } = picks;
  return {
    ...picks,
    options: {
      ...options,
      next: null,
      current: null,
      providers: {
        ...options.providers,
        personal: null,
        defaults: EMPTY_PROVIDER_CHOICE,
        source: "home",
      },
    },
  };
}
export function ReviewerPick({
  picks,
  chosen,
  onChoose,
}: {
  readonly picks: Picks;
  readonly host: PickerHost;
  readonly chosen: ProviderChoice | null;
  readonly onChoose: (picked: ProviderChoice) => Promise<Notice | null>;
}) {
  const [open, setOpen] = useState(false);
  const reviewer = reviewerPicks(picks);
  const options = reviewer.kind === "read" ? reviewer.options : null;
  const provider = chosen && chosenProvider(chosen);
  const label =
    options && chosen
      ? [
          choiceName(options, chosen),
          choiceEffort(chosen),
          provider ? routeProvider([options], provider) : null,
          chosen && "routes" in chosen && chosen.routes.length > 1
            ? chosen.routes.length + " routes"
            : null,
        ]
          .filter(Boolean)
          .join(" · ") || "Program default"
      : "";
  return (
    <div data-reviewer-pick="" className="flex flex-wrap items-center gap-2">
      {label && (
        <span className="min-w-0 flex-1 text-row-title text-ink">{label}</span>
      )}
      {!chosen && options?.providers.catalog.some((c) => c.defaultAllowed) && (
        <button
          type="button"
          className="text-ui text-ink underline"
          onClick={() => void onChoose(EMPTY_PROVIDER_CHOICE)}
        >
          Use program default
        </button>
      )}
      <ModelMenu
        scope="Safety reviewer"
        title="What the reviewer runs on"
        from={fromPress(
          <PickerPress kind="quiet" icon="program">
            {chosen
              ? "Change what the reviewer runs on"
              : "Choose what the reviewer runs on"}
          </PickerPress>,
        )}
        open={open}
        onOpenChange={setOpen}
        picks={reviewer}
        value={() => chosen}
        opens={OPENS_ON_ROUTE}
        roleName="Safety reviewer"
        save={(value) => onChoose(value ?? EMPTY_PROVIDER_CHOICE)}
        onSettings={null}
      />
    </div>
  );
}
