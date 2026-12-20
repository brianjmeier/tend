import { KIT_DESCRIBER } from "../../../packages/kit/src/describer";
import type { SourceTakes } from "../../../packages/protocol/src/index";
import {
  describedBy,
  type Describing,
} from "../../../packages/tend/src/describe";

// No toolkit publishes in a scene: a Fact in one names the sources it is given.
export const TAKES_NOTHING: SourceTakes = () => null;

const describedWith = (
  kept: string,
  describing: Describing,
  takes: SourceTakes,
): string => {
  const written = describedBy(
    KIT_DESCRIBER,
    kept,
    describing,
    { standingOf: () => "here", kept: () => [] },
    takes,
  );
  if (written.described === null || written.described.kind !== "described")
    throw new Error(JSON.stringify(written.answer));
  return written.described.text;
};

export const noted = (
  kept: string,
  note: Extract<Describing, { readonly kind: "note" }>,
  takes: SourceTakes,
): string => describedWith(kept, note, takes);

export const described = (kept: string, statements: string): string =>
  describedWith(kept, { kind: "statements", statements }, TAKES_NOTHING);
