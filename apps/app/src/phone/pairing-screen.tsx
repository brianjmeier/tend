import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { PAIRING_CODE_LETTERS } from "../../../../packages/protocol/src/phone";
import type {
  FindWords,
  PairingShown,
  PhoneWords,
  Phrase,
} from "../../../../packages/view/src/phone-line";
import type { Every } from "../conversation/transcript";
import { cx, Icon } from "../kit/icons";
import { Loader } from "../kit/loader";
import { BOX_FOCUS_RING, FOCUS_RING, pressClass } from "../kit/primitives";
import { TendMark } from "../kit/wordmark";
import { PEEK } from "../spawn/spawn";
import type { Camera, Watching } from "./camera";
import type { Looked } from "./nearby";
import type { NearbyComputer } from "./surface";

export type CodeTold =
  | { readonly kind: "none" }
  | { readonly kind: "trying" }
  | { readonly kind: "wrong" }
  | { readonly kind: "nobody" }
  | { readonly kind: "ended"; readonly words: string };

export type Card =
  | { readonly kind: "find" }
  | {
      readonly kind: "number";
      readonly computer: NearbyComputer;
      readonly number: string | null;
      readonly matched: boolean;
    }
  | { readonly kind: "scan"; readonly got: string | null }
  | { readonly kind: "code"; readonly typed: string; readonly told: CodeTold };

export type CardActs = {
  readonly pick: (computer: NearbyComputer) => void;
  readonly matched: () => void;
  readonly scan: () => void;
  readonly type: () => void;
  readonly back: () => void;
  readonly seen: (text: string) => void;
  readonly typed: (typed: string) => void;
};

export const SCAN_EVERY_MS = 250;

const CODE_LETTER = /[A-Z2-7]/;

export const codeLetters = (said: string): string =>
  [...said.toUpperCase()].filter((letter) => CODE_LETTER.test(letter)).join("");

const SAFE_PAGE =
  "min-h-dvh bg-paper bg-[radial-gradient(var(--color-line)_1px,transparent_1.2px)] bg-size-[20px_20px] dark:bg-[radial-gradient(var(--color-turn)_1px,transparent_1.2px)] pt-[max(var(--safe-area-inset-top),16px)] pr-[max(var(--safe-area-inset-right),16px)] pb-[max(var(--safe-area-inset-bottom),20px)] pl-[max(var(--safe-area-inset-left),16px)] text-ink";

const WIDE = cx(
  pressClass("line"),
  "min-h-11.5 w-full justify-center text-touch font-semibold",
);

const WIDE_PRIMARY = cx(
  pressClass("primary"),
  "min-h-11.5 w-full justify-center text-touch font-semibold",
);

const SAYS =
  "m-0 font-hand text-[25px] leading-[1.12] font-semibold text-balance text-accent-text tablet:text-[30px]";

const SUB = "m-0 text-ui text-muted text-pretty";

const shownNumber = (number: string): string =>
  `${number.slice(0, 3)} ${number.slice(3)}`;

function Said({ phrase }: { readonly phrase: Phrase }) {
  return phrase.map((piece, at) => {
    if (piece.kind === "name")
      return (
        <span key={at} className="inline-block max-w-full wrap-anywhere">
          {piece.text}
        </span>
      );
    if (piece.kind === "press")
      return (
        <b key={at} className="font-semibold text-ink">
          {piece.text}
        </b>
      );
    return piece.text;
  });
}

function Says({ children }: { readonly children: ReactNode }) {
  return (
    <h1 tabIndex={-1} className={cx(SAYS, "outline-none")}>
      {children}
    </h1>
  );
}

function Waiting({ words }: { readonly words: ReactNode }) {
  return (
    <p
      role="status"
      className="m-0 flex items-center justify-center gap-2 text-ui text-muted"
    >
      <Loader />
      <span>{words}</span>
    </p>
  );
}

function Looking({ words }: { readonly words: string }) {
  return (
    <div
      data-phone-looking=""
      className={cx(
        LIST,
        "flex-row items-center justify-center gap-2 bg-paper px-3 py-3 text-ui text-muted",
      )}
    >
      <Loader />
      <span>{words}</span>
    </div>
  );
}

function Told({ shown }: { readonly shown: PairingShown }) {
  if (shown.tone === "working") return <Waiting words={shown.words} />;
  return (
    <p
      role={shown.tone === "refused" ? "alert" : "status"}
      className={cx(
        "m-0 text-ui wrap-break-word",
        shown.tone === "refused" ? "text-red" : "text-muted",
      )}
    >
      {shown.words}
    </p>
  );
}

function OtherWays({
  words,
  acts,
  lead,
}: {
  readonly words: PhoneWords;
  readonly acts: CardActs;
  readonly lead: boolean;
}) {
  if (lead)
    return (
      <div className="flex flex-col gap-2">
        <button type="button" className={WIDE_PRIMARY} onClick={acts.scan}>
          <Icon name="scan" size={18} />
          {words.find.scanTheCode}
        </button>
        <button type="button" className={WIDE} onClick={acts.type}>
          {words.find.typeACode}
        </button>
      </div>
    );
  return (
    <div className="flex gap-2">
      <button type="button" className={WIDE} onClick={acts.scan}>
        <Icon name="scan" size={18} />
        {words.find.scanShort}
      </button>
      <button type="button" className={WIDE} onClick={acts.type}>
        {words.find.typeACode}
      </button>
    </div>
  );
}

const LIST =
  "m-0 flex list-none flex-col divide-y divide-line overflow-hidden rounded-[14px] border border-line p-0 text-left";

function Computers({
  computers,
  find,
  onPick,
}: {
  readonly computers: readonly NearbyComputer[];
  readonly find: FindWords;
  readonly onPick: (computer: NearbyComputer) => void;
}) {
  return (
    <ul role="list" className={LIST}>
      {computers.map((computer) => (
        <li key={`${computer.relay} ${computer.route}`}>
          <button
            type="button"
            data-phone-computer=""
            className={cx(
              "flex min-h-14 w-full cursor-pointer items-center gap-2.5 bg-paper px-3 py-3 text-left hover:bg-hover",
              FOCUS_RING,
            )}
            onClick={() => onPick(computer)}
          >
            <span
              aria-hidden="true"
              className="flex size-7.5 flex-none items-center justify-center rounded-[8px] bg-accent-wash text-touch text-accent-text"
            >
              ⌘
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-touch font-semibold wrap-break-word">
                {computer.name}
              </span>
              <span className="text-meta text-muted">{find.onThisWifi}</span>
            </span>
            <span aria-hidden="true" className="ml-auto text-faint">
              <Icon name="chevron_r" size={18} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const unfoundWords = (
  looked: Exclude<Looked, { readonly kind: "looking" | "found" }>,
  find: FindWords,
): readonly [says: string, how: string] => {
  if (looked.kind === "none") return [find.none, find.joinOrScan];
  if (looked.kind === "denied") return [find.denied, find.deniedHow];
  return [find.failed, find.failedHow(looked.why)];
};

function Find({
  words,
  looked,
  progress,
  acts,
}: {
  readonly words: PhoneWords;
  readonly looked: Looked;
  readonly progress: PairingShown | null;
  readonly acts: CardActs;
}) {
  const { find } = words;
  const told = progress === null ? null : <Told shown={progress} />;
  if (looked.kind === "found")
    return (
      <>
        <Says>{find.found}</Says>
        {told}
        <Computers
          computers={looked.computers}
          find={find}
          onPick={acts.pick}
        />
        <p className={SUB}>{find.notYours}</p>
        <OtherWays words={words} acts={acts} lead={false} />
      </>
    );
  if (looked.kind === "looking")
    return (
      <>
        <Says>{find.looking}</Says>
        {told}
        <Looking words={find.lookingHere} />
        <p className={SUB}>{find.sameWifi}</p>
        <OtherWays words={words} acts={acts} lead={false} />
      </>
    );
  const [says, how] = unfoundWords(looked, find);
  return (
    <>
      <Says>{says}</Says>
      {told}
      <p className={SUB}>{how}</p>
      <OtherWays words={words} acts={acts} lead />
    </>
  );
}

function AskedNumber({
  find,
  computer,
  number,
  matched,
  acts,
}: {
  readonly find: FindWords;
  readonly computer: NearbyComputer;
  readonly number: string | null;
  readonly matched: boolean;
  readonly acts: CardActs;
}) {
  return (
    <>
      <Says>{find.number}</Says>
      <div
        role="status"
        aria-live="polite"
        data-phone-asked=""
        className="flex min-h-[38px] items-center justify-center tablet:min-h-[48px]"
      >
        {number === null ? (
          <span className="flex items-center justify-center gap-2 text-ui text-muted">
            <Loader />
            <span>
              <Said phrase={find.reaching(computer.name)} />
            </span>
          </span>
        ) : (
          <span
            data-phone-number=""
            className="font-mono text-[38px] leading-none font-semibold tracking-[0.12em] text-ink tablet:text-[48px]"
          >
            {shownNumber(number)}
          </span>
        )}
      </div>
      <p className={SUB}>
        <Said phrase={find.pressPair(computer.name)} />
      </p>
      {number === null ? null : matched ? (
        <Waiting words={<Said phrase={find.waitingForPair(computer.name)} />} />
      ) : (
        <button type="button" className={WIDE_PRIMARY} onClick={acts.matched}>
          {find.itMatches}
        </button>
      )}
      <button type="button" className={WIDE} onClick={acts.back}>
        {find.cancel}
      </button>
    </>
  );
}

type Lens =
  | { readonly kind: "opening" }
  | { readonly kind: "open"; readonly watching: Watching }
  | { readonly kind: "refused" }
  | { readonly kind: "missing" };

const CORNER = "absolute size-[34px] border-white";

const CORNERS = [
  "top-0 left-0 rounded-tl-[20px] border-t-4 border-l-4",
  "top-0 right-0 rounded-tr-[20px] border-t-4 border-r-4",
  "bottom-0 left-0 rounded-bl-[20px] border-b-4 border-l-4",
  "right-0 bottom-0 rounded-br-[20px] border-r-4 border-b-4",
] as const;

function Viewfinder({ got }: { readonly got: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-phone-finder={got ? "got" : "looking"}
      className="absolute top-1/2 left-1/2 size-[150px] -translate-x-1/2 -translate-y-1/2 tablet:size-[200px]"
    >
      {CORNERS.map((corner) => (
        <span
          key={corner}
          className={cx(CORNER, corner, got && "border-[#5fd3a2]")}
        />
      ))}
    </span>
  );
}

function Scanner({
  words,
  camera,
  every,
  got,
  acts,
}: {
  readonly words: PhoneWords;
  readonly camera: Camera;
  readonly every: Every;
  readonly got: string | null;
  readonly acts: CardActs;
}) {
  const { find } = words;
  const video = useRef<HTMLVideoElement | null>(null);
  const [lens, setLens] = useState<Lens>({ kind: "opening" });
  const seen = useRef(acts.seen);
  seen.current = acts.seen;
  useEffect(() => {
    let gone = false;
    let held: Watching | null = null;
    void camera.open().then((opened) => {
      if (opened.kind !== "open") return gone ? undefined : setLens(opened);
      if (gone) return opened.watching.stop();
      held = opened.watching;
      setLens(opened);
    });
    return () => {
      gone = true;
      held?.stop();
    };
  }, [camera]);
  const watching = lens.kind === "open" ? lens.watching : null;
  const looking = got === null;
  useEffect(() => {
    const shown = video.current;
    if (watching === null || shown === null) return;
    watching.show(shown);
    if (!looking) return;
    return every(SCAN_EVERY_MS, () => {
      const text = watching.seen(shown);
      if (text !== null) seen.current(text);
    });
  }, [watching, looking, every]);
  if (lens.kind === "refused" || lens.kind === "missing")
    return (
      <>
        <Says>{find.scan}</Says>
        <p role="alert" className="m-0 text-ui text-red">
          {lens.kind === "refused" ? find.cameraRefused : find.cameraMissing}
        </p>
        <button type="button" className={WIDE_PRIMARY} onClick={acts.type}>
          {find.typeACode}
        </button>
      </>
    );
  return (
    <>
      <Says>{got === null ? find.scan : find.scanned}</Says>
      <div
        data-phone-camera=""
        className="relative h-[230px] overflow-hidden rounded-[16px] bg-[radial-gradient(circle_at_40%_45%,#3a4640,#121816_75%)] tablet:h-[250px]"
      >
        <video
          ref={video}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 size-full object-cover"
        />
        <Viewfinder got={got !== null} />
        {got === null ? null : (
          <span className="absolute bottom-3 left-1/2 flex max-w-[90%] -translate-x-1/2 items-center gap-1.5 rounded-full bg-[#5fd3a2] px-3 py-1.5 text-meta font-semibold text-[#0c2a1d]">
            <Icon name="check" size={14} />
            <span className="truncate">{got}</span>
          </span>
        )}
      </div>
      {got === null ? null : <Waiting words={find.pairing} />}
    </>
  );
}

const CELL =
  "flex h-11 w-8 rounded-[7px] bg-paper has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-accent-wash has-[:disabled]:opacity-60 tablet:h-12.5 tablet:w-9";

const LETTER =
  "size-full min-w-0 border-0 bg-transparent p-0 text-center font-mono text-[18px] font-semibold caret-accent outline-none tablet:text-[24px]";

function CodeBoxes({
  find,
  typed,
  wrong,
  busy,
  onTyped,
}: {
  readonly find: FindWords;
  readonly typed: string;
  readonly wrong: boolean;
  readonly busy: boolean;
  readonly onTyped: (typed: string) => void;
}) {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const next = Math.min(typed.length, PAIRING_CODE_LETTERS - 1);
  useEffect(() => {
    if (!busy) boxes.current[next]?.focus();
  }, [next, busy]);
  const changed = (at: number, said: string): void => {
    const letters = codeLetters(said);
    if (said === "") return onTyped(typed.slice(0, at));
    if (letters === "") return;
    onTyped((typed.slice(0, at) + letters).slice(0, PAIRING_CODE_LETTERS));
  };
  const keyed = (at: number, event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== "Backspace" || (typed[at] ?? "") !== "" || at === 0)
      return;
    event.preventDefault();
    onTyped(typed.slice(0, at - 1));
  };
  const pasted = (event: ClipboardEvent<HTMLInputElement>): void => {
    event.preventDefault();
    onTyped(
      codeLetters(event.clipboardData.getData("text")).slice(
        0,
        PAIRING_CODE_LETTERS,
      ),
    );
  };
  const box = (at: number): ReactNode => (
    <span
      key={at}
      className={cx(
        "border",
        CELL,
        BOX_FOCUS_RING,
        wrong ? "border-red" : "border-line",
      )}
    >
      <input
        ref={(held) => {
          boxes.current[at] = held;
        }}
        aria-label={find.codeLetter(at + 1)}
        aria-invalid={wrong}
        value={typed[at] ?? ""}
        disabled={busy}
        inputMode="text"
        autoCapitalize="characters"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="go"
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => changed(at, event.target.value)}
        onKeyDown={(event) => keyed(at, event)}
        onPaste={pasted}
        className={cx(LETTER, wrong ? "text-red" : "text-ink")}
      />
    </span>
  );
  const half = PAIRING_CODE_LETTERS / 2;
  return (
    <div
      role="group"
      aria-label={find.code}
      data-phone-code-boxes=""
      className="flex items-center justify-center gap-1 tablet:gap-1.75"
    >
      {Array.from({ length: half }, (_, at) => box(at))}
      <span aria-hidden="true" className="h-0.5 w-1.75 flex-none bg-faint" />
      {Array.from({ length: half }, (_, at) => box(at + half))}
    </div>
  );
}

function TypedCode({
  words,
  looked,
  typed,
  told,
  acts,
}: {
  readonly words: PhoneWords;
  readonly looked: Looked;
  readonly typed: string;
  readonly told: CodeTold;
  readonly acts: CardActs;
}) {
  const { find } = words;
  const live =
    looked.kind === "found"
      ? looked.computers
          .filter((computer) => computer.code)
          .map((computer) => computer.name)
      : [];
  return (
    <>
      <Says>{find.code}</Says>
      <CodeBoxes
        find={find}
        typed={typed}
        wrong={told.kind === "wrong"}
        busy={told.kind === "trying"}
        onTyped={acts.typed}
      />
      {told.kind === "trying" ? <Waiting words={find.pairing} /> : null}
      {told.kind === "wrong" ? (
        <p role="alert" className="m-0 text-ui text-red">
          {find.wrongCode}
        </p>
      ) : null}
      {told.kind === "ended" ? (
        <p role="alert" className="m-0 text-ui text-red wrap-break-word">
          {told.words}
        </p>
      ) : null}
      {told.kind === "nobody" ? (
        <>
          <p role="alert" className="m-0 text-ui text-red">
            {find.noCode}
          </p>
          <button type="button" className={WIDE_PRIMARY} onClick={acts.scan}>
            <Icon name="scan" size={18} />
            {find.scanInstead}
          </button>
        </>
      ) : null}
      {told.kind === "none" && live.length > 0 ? (
        <p className="m-0 flex items-center justify-center gap-2 text-meta text-muted">
          <span
            aria-hidden="true"
            className="size-2 flex-none rounded-full bg-accent"
          />
          <span>{find.foundCode(live)}</span>
        </p>
      ) : null}
    </>
  );
}

function Paired({
  find,
  computer,
}: {
  readonly find: FindWords;
  readonly computer: string;
}) {
  return (
    <>
      <Says>
        <Said phrase={find.paired(computer)} />
      </Says>
      <Waiting words={find.opening} />
    </>
  );
}

export type PairingScreenProps = {
  readonly words: PhoneWords;
  readonly card: Card;
  readonly looked: Looked;
  readonly progress: PairingShown | null;
  readonly paired: string | null;
  readonly camera: Camera;
  readonly every: Every;
  readonly acts: CardActs;
};

function CardBody({
  words,
  card,
  looked,
  progress,
  paired,
  camera,
  every,
  acts,
}: PairingScreenProps) {
  if (paired !== null) return <Paired find={words.find} computer={paired} />;
  if (card.kind === "number")
    return (
      <AskedNumber
        find={words.find}
        computer={card.computer}
        number={card.number}
        matched={card.matched}
        acts={acts}
      />
    );
  if (card.kind === "scan")
    return (
      <Scanner
        words={words}
        camera={camera}
        every={every}
        got={card.got}
        acts={acts}
      />
    );
  if (card.kind === "code")
    return (
      <TypedCode
        words={words}
        looked={looked}
        typed={card.typed}
        told={card.told}
        acts={acts}
      />
    );
  return <Find words={words} looked={looked} progress={progress} acts={acts} />;
}

const useHeadingFocused = (
  shown: Card["kind"] | "paired",
): RefObject<HTMLElement | null> => {
  const held = useRef<HTMLElement | null>(null);
  const was = useRef(shown);
  useEffect(() => {
    if (was.current === shown) return;
    was.current = shown;
    if (shown !== "code") held.current?.querySelector("h1")?.focus();
  }, [shown]);
  return held;
};

export function PairingScreen(props: PairingScreenProps) {
  const { words, card, paired, acts } = props;
  const away = paired === null && card.kind !== "find";
  const section = useHeadingFocused(paired === null ? card.kind : "paired");
  return (
    <main
      data-app=""
      data-phone-pairing=""
      className={cx(SAFE_PAGE, "flex flex-col")}
    >
      <header className="flex min-h-11 flex-none items-center text-accent-text">
        <TendMark />
        {away ? (
          <button
            type="button"
            aria-label={words.find.close}
            className={cx(
              "ml-auto flex size-8 cursor-pointer items-center justify-center rounded-full bg-accent-wash text-accent-text touch:size-11",
              FOCUS_RING,
            )}
            onClick={acts.back}
          >
            <Icon name="x" size={16} />
          </button>
        ) : null}
      </header>
      <div
        className={cx(
          "flex flex-1 flex-col py-4",
          card.kind === "code" && paired === null
            ? "justify-start"
            : "justify-center",
        )}
      >
        <div className="isolate mx-auto w-full max-w-md tablet:max-w-[32rem]">
          <div
            className={cx(
              "relative",
              card.kind === "code" && paired === null
                ? "h-15 tablet:h-[104px]"
                : "h-[82px] tablet:h-[104px]",
            )}
          >
            <img
              src={PEEK}
              alt=""
              draggable={false}
              className={cx(
                "pointer-events-none absolute left-1/2 z-2 -translate-x-1/2 select-none",
                card.kind === "code" && paired === null
                  ? "bottom-[-12px] w-28 tablet:bottom-[-21px] tablet:w-[190px]"
                  : "bottom-[-16.5px] w-[150px] tablet:bottom-[-21px] tablet:w-[190px]",
              )}
            />
          </div>
          <section
            ref={section}
            data-phone-card={paired === null ? card.kind : "paired"}
            className="relative z-1 flex flex-col gap-3 rounded-[24px] border border-line bg-surface px-3.5 pt-6.5 pb-3.5 text-center shadow-pop tablet:gap-3.5 tablet:px-6.5 tablet:pt-8.5 tablet:pb-5.5"
          >
            <CardBody {...props} />
          </section>
        </div>
      </div>
    </main>
  );
}
