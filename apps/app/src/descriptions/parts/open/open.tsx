import { Open } from "../../../../../../packages/kit/src/parts/open/open";
import type { Subject } from "../../../../../../packages/protocol/src/index";
import { printedFor, type Mods, type ShellCommand } from "../../../shell/keys";
import { KeyHint } from "../../../shell/key-hint";
import { useLive } from "../../live";
import { drawn, type PropsOf } from "../drawing";
import { PressButton, usePressShape } from "../../../kit/press-button";
import { GlyphPress } from "../../../kit/glyph-press";

const OPENED_BY: Readonly<
  Record<
    Subject["kind"],
    { readonly command: ShellCommand["kind"]; readonly mods: Mods } | null
  >
> = {
  home: null,
  tendy: null,
  settings: { command: "settings", mods: "⌘" },
  archive: null,
  health: null,
  kit: { command: "kit", mods: "none" },
  terminal: null,
};

export function OpenPress({ word, glyph, page }: PropsOf<typeof Open>) {
  const subject: Subject = { kind: page };
  const shape = usePressShape();
  const live = useLive();
  const command = OPENED_BY[page];
  const current = live.inView.kind === "page" && live.inView.page === page;
  const open = (): void => void live.act({ kind: "open", subject });
  if (shape === "glyph")
    return (
      <GlyphPress
        mark={null}
        glyph={glyph}
        words={word}
        keys={
          command === null ? null : printedFor(command.command, command.mods)
        }
        look="cell"
        current={current}
        disabled={false}
        onPress={open}
      />
    );
  return (
    <PressButton
      look="ghost"
      glyph={glyph}
      word={word}
      aria-current={current ? "page" : undefined}
      onPress={open}
    >
      {command === null ? null : (
        <KeyHint command={command.command} mods={command.mods} />
      )}
    </PressButton>
  );
}

export const DrawnOpen = drawn(Open, ({ props }) => <OpenPress {...props} />);
