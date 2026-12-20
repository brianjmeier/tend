import type { Glyph } from "../../../../packages/kit/src/parts/press/press";
import { Icon } from "./icons";
import { afterInitial, Lettered, SproutT } from "./logo";

type Placed = { readonly words: string; readonly glyph: Glyph };

const FACE = "type-wordmark min-w-0 leading-none [overflow-wrap:anywhere]";

function Initial({ glyph }: { readonly glyph: Glyph }) {
  if (glyph === "sprout") return <SproutT />;
  return (
    <span className="inline-block align-[-0.04em]">
      <Icon name={glyph} size={14} />
    </span>
  );
}

function Beside({ words, glyph }: Placed) {
  return (
    <>
      <span aria-hidden="true" className="flex flex-none">
        <Icon name={glyph} size={18} />
      </span>
      <span className={FACE}>{words}</span>
    </>
  );
}

function AsInitial({ words, glyph }: Placed) {
  return (
    <Lettered
      words={words}
      initial={<Initial glyph={glyph} />}
      rest={afterInitial(words)}
      face={FACE}
    />
  );
}

const PLACED = { beside: Beside, initial: AsInitial } as const;

export function Mark(
  props: Placed & { readonly glyphAt: keyof typeof PLACED },
) {
  const Placed = PLACED[props.glyphAt];
  return (
    <div
      data-wordmark=""
      data-glyph-at={props.glyphAt}
      className="flex min-w-0 items-center gap-2 px-2 py-1"
    >
      <Placed words={props.words} glyph={props.glyph} />
    </div>
  );
}

export const TendMark = () => (
  <Mark words="Tend" glyph="sprout" glyphAt="initial" />
);
