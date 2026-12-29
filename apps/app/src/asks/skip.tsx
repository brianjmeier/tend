import { createContext, useContext } from "react";

import { PressButton } from "../kit/press-button";
import { KeyHint } from "../shell/key-hint";

export type Skips = (call: string) => void;

export const Skipping = createContext<Skips | null>(null);

export const SKIP = {
  word: "Skip for now",
  says: "Leave this waiting, as it is, and go to the next thing that needs you",
} as const;

export function SkipPress({ call }: { readonly call: string }) {
  const skips = useContext(Skipping);
  if (skips === null) return null;
  return (
    <PressButton
      look="plain"
      glyph="skip"
      opens={SKIP.word}
      title={SKIP.says}
      onClick={(event) => {
        event.stopPropagation();
        skips(call);
      }}
    >
      <KeyHint command="skip" mods="none" />
    </PressButton>
  );
}
