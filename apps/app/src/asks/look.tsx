import { opensOutside } from "../../../../packages/protocol/src/index";
import type { LookView } from "../../../../packages/view/src/asks";
import type { Acts, LookShows } from "../../../../packages/view/src/index";
import { cx, Icon } from "../kit/icons";
import { FACT } from "../kit/list-row";
import { PressButton } from "../kit/press-button";
import { pressClass } from "../kit/primitives";
import { KeyHint } from "../shell/key-hint";
import { LOOK_KEY } from "../shell/keys";
import { OutsideLink } from "../transcript/outside-link";
import { useWords } from "../transcript/words-context";
import { useAnswering } from "./answering";
import { CallFoot, OpenPress, WaitsForLink, ShowPress } from "./call-parts";
import { CLEAR_GLYPH } from "./clear-all";
import { LOOK_SHOWS, useLookKeys } from "./keys";
import { SaveCard } from "./save-review";
import { SkipPress } from "./skip";

function CopyPath({ path }: { readonly path: string }) {
  const { copy } = useWords();
  return (
    <PressButton
      look="plain"
      glyph="copy"
      word="Copy path"
      title={`Copy ${path}`}
      onPress={() => void copy(path)}
    >
      <KeyHint keys={LOOK_KEY} />
    </PressButton>
  );
}

function Shows({
  shows,
  asker,
  onAct,
}: {
  readonly shows: LookShows;
  readonly asker: string;
  readonly onAct: Acts;
}) {
  if (shows.kind === "page")
    return (
      <ShowPress
        shown={shows.page}
        asker={asker}
        hint={LOOK_KEY}
        onAct={onAct}
      />
    );
  if (shows.kind === "link" && opensOutside(shows.url))
    return (
      <OutsideLink href={shows.url} className={pressClass("quiet")}>
        <Icon name="external" size={14} />
        Open link
        <KeyHint keys={LOOK_KEY} />
      </OutsideLink>
    );
  if (shows.kind === "file") return <CopyPath path={shows.path} />;
  return null;
}

const plainWords = (shows: LookShows): string | null => {
  if (shows.kind === "file") return shows.path;
  return shows.kind === "link" && !opensOutside(shows.url) ? shows.url : null;
};

export const useLooking = (look: LookView, onAct: Acts) => {
  const { clear, held, pressed } = useAnswering(look, onAct);
  const saves = look.wants.shows.kind === "save";
  const seen = saves ? null : clear;
  return {
    keys: useLookKeys(seen),
    why: saves ? null : look.why,
    seen,
    going: pressed !== null && !held,
    disabled: held || pressed !== null,
  };
};

export function LookTarget({
  look,
  onAct,
}: {
  readonly look: LookView;
  readonly onAct: Acts;
}) {
  return (
    <span {...{ [LOOK_SHOWS]: "" }} className="contents">
      <Shows shows={look.wants.shows} asker={look.who.name} onAct={onAct} />
    </span>
  );
}

export function LookBody({
  look,
  sharedLink,
  looking: { seen, going, disabled },
  opens,
  onAct,
}: {
  readonly look: LookView;
  readonly looking: ReturnType<typeof useLooking>;
  readonly sharedLink: boolean;
  readonly opens: boolean;
  readonly onAct: Acts;
}) {
  const { shows } = look.wants;
  const words = plainWords(shows);
  return (
    <>
      {words === null ? null : (
        <p
          data-look-words=""
          className={cx(FACT, "m-0 line-clamp-3 [overflow-wrap:anywhere]")}
        >
          {words}
        </p>
      )}
      <WaitsForLink view={look} />
      <CallFoot ref={null} lined={seen !== null}>
        {seen === null ? (
          <SaveCard
            key={look.ask + "-" + look.version}
            request={{ ask: look.ask, version: look.version }}
          />
        ) : (
          <>
            <PressButton
              look="primary"
              glyph={going ? "busy" : CLEAR_GLYPH[look.clear.word]}
              word={look.clear.word}
              title={look.clear.says}
              aria-label={look.clear.says}
              aria-keyshortcuts="Enter"
              aria-busy={going || undefined}
              disabled={disabled}
              onPress={seen}
            >
              <KeyHint keys="↵" />
            </PressButton>
            {sharedLink ? null : <LookTarget look={look} onAct={onAct} />}
          </>
        )}
        <SkipPress call={look.key} />
        {opens ? <OpenPress view={look} onAct={onAct} /> : null}
      </CallFoot>
    </>
  );
}
